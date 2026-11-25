# 백엔드 고도화 및 보안·성능 점검 정리 (2026-11-23)

> 작업 기준일: `2026-11-23` (Asia/Seoul)  
> 범위: `backend/` 전역, `.github/workflows/backend-ci.yml`, `README.md`, `docs/`  
> 원칙: 기존 프론트엔드(`/api/*`) 계약 100% 하위 호환 유지, 팀 공용 Supabase DB 쓰기·마이그레이션 미실행, `.env` 비밀정보 비접근

---

## 1. 작업 요약 (영역별)

### 1-1. 보안 · 안정성 · 운영 가드
- **HTTP 보안 응답 헤더 일괄 적용** (`backend/app.js`)
  - 모든 응답에 `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()` 적용 (`x-powered-by` 비활성화 유지).
  - HTTPS 요청(또는 운영 `x-forwarded-proto: https`) 시 `Strict-Transport-Security: max-age=31536000; includeSubDomains` 추가.
- **요청 추적 · 본문 제한 · 에러 매핑** (`backend/app.js`)
  - `X-Request-Id` 생성·전파, `/api/pc/builds` JSON 본문 상한 `64kb`(기타 API `16kb`), `INCOMPATIBLE_BUILD`(422) / `SAVED_LIMIT_REACHED`(409) 안전 한글 에러 매핑, 비-API 404 JSON 폴백.
  - 미사용 Express 제너레이터 스캐폴딩(`routes/index.js`, `routes/users.js`, `views/*.jade`) 및 `jade` 의존성 제거.
- **레이트 리미터 DoS 방어** (`backend/auth/limiter.js`)
  - 매 요청 O(N) 전체 스캔을 60초 주기 지연 `prune` + LRU 퇴출로 교체해 1만 키 포화 시 정상 사용자 차단 방지.
- **DB 풀 · 타임아웃 · 세션 정리 · 정상 종료** (`backend/config/database.js`, `backend/auth/store.js`, `backend/bin/www`, `backend/http/request-abort.js`)
  - PostgreSQL 기본 `DB_POOL_MAX=3`, `DB_STATEMENT_TIMEOUT_MS=15000` 적용.
  - `pruneExpiredSessions()` 추가 및 `bin/www` 15분 주기 만료 세션·스테일 `processing` 정리, Graceful Shutdown(유휴 연결 종료 + 강제 종료 타임아웃).
  - 클라이언트 조기 연결 해제 시 `AbortSignal` 전파(`request-abort.js`) 및 `ai-adapter.js` `analyze()` `signal` 전달 보완.
- **PC 카탈로그 RLS 동기화** (`backend/db/migrations/postgres/006-pc-catalog.sql`)
  - 라이브 Supabase 정책과 일치하도록 `ENABLE ROW LEVEL SECURITY` 및 `REVOKE ALL ... FROM PUBLIC, anon, authenticated` 명시.
- **커뮤니티 조회수 어뷰징 방지** (`backend/routes/community.js`)
  - `POST /api/editorial/community/:id/view`에 전용 레이트 리미터(`429 RATE_LIMITED`) 추가.
  - 비로그인 요청은 `sessionID` 대신 `anon-ip:<ip>`로 식별 고정해 쿠키 삭제 반복으로 인한 조회수 조작 차단(로그인 사용자는 기존 `user:<id>` 유지).

### 1-2. 성능 · DB 쿼리 · AI 비용 최적화
- **카탈로그 비교 N+1 제거** (`backend/routes/catalog.js`)
  - `GET /api/catalog/:category/compare`를 `compareItems()` 배치 조회(`IN` 절 최대 3회 쿼리)로 전환.
- **보유 기기 목록 N+1 제거** (`backend/routes/member.js`)
  - `GET /api/owned-devices`를 `deviceViews()` 배치 로더(`variantsByIds`, `catalogSkusByIds`, `catalogModelsByIds`)로 전환해 기기 수(최대 20건)와 무관하게 최대 3회 `IN (...)` 쿼리(빈 목록 시 0회)로 처리. 기존 단건 `deviceView()` 시그니처 100% 유지.
- **추천 이력 정리 부하 완화** (`backend/routes/recommendations.js`)
  - `GET /api/recommendations`의 90일 보존 삭제 쿼리를 첫 페이지 조회 시에만 실행하도록 제한.
- **어드민 대시보드 SQL 최적화** (`backend/routes/admin-dashboard.js`, `backend/services/admin-dashboard.js`)
  - `GET /api/admin/activity`의 일별 상관 서브쿼리(30일 기준 60회 스캔)를 KST 경계 CTE + `GROUP BY` + `LEFT JOIN`(2회 범위 스캔)으로 재작성.
  - `getDashboardOverview()`의 최근 8일 추천 집계를 SQL `GROUP BY`로 이전하고 12개 쿼리에 동시성 상한(`runBounded(..., 2)`) 적용.
- **전 구간 AI 응답 캐시 + Singleflight** (`backend/services/ai-response-cache.js`, `backend/routes/recommendations.js`, `backend/routes/pc.js`)
  - `/api/pc/builds/explain`과 동일하게 `POST /api/analysis`(TTL 5분), `POST /api/recommendations`·`POST /api/catalog/:category/recommendations`(TTL 10분), 대화형 시작 분석에 SHA-256 정규화 키 기반 LRU 캐시 + 참조 카운트 `AbortSignal` Singleflight 적용.
  - 원문 텍스트 미저장(해시 키만 사용), `acquireAiSlot` 레이트 리밋 유지, 캐시 히트 시에도 `recommendation-validator.js` 재검증 강제, 검증 실패/오류 응답 캐시 금지, `setAiAdapter()` 호출 시 캐시 자동 초기화.

### 1-3. 기능 고도화 · 관측성 · 감사 로그
- **PII-safe 운영 메트릭 & 관리자 감사 로그** (`backend/services/ops-metrics.js`, `backend/routes/admin-dashboard.js`, `backend/routes/community.js`)
  - `GET /api/admin/ops-health` 신설: DB 연결/지연, 커넥션 풀, PC 카탈로그 가격 커버리지, RSS 메모리, HTTP/AI P50·P95 지연, 캐시 히트·폴백·타임아웃, 슬로우(`>= 1000ms`)/5xx 알림(쿼리스트링·ID·토큰 제거 경로) 제공.
  - 회원 삭제, 공지 CRUD/토글, 수동 가격 스냅샷, 메뉴 설정, 에디토리얼 CRUD, 커뮤니티 제재/완전삭제에 PII-safe 감사 로그(`request_id`, `actor_id`, `action`, `target`, 허용 메타) 기록 및 최근 20건 노출.
- **조립 PC(`PC-FIT`) 엔진 · 공유 · 정합성 강화** (`backend/routes/pc.js`, `backend/services/pc/engine.js`, `backend/services/pc/catalog.js`)
  - `/builds/save` 8개 카테고리 검증, 미가격 부품 `null` 처리, 사용자별 `pg_advisory_xact_lock`, NL/규칙/AI 병합 우선순위(`explicit > rule > AI`), 한글 폴백 사유 라벨, `overwatch-2`→`overwatch` 정규화.
  - 소형 케이스(`ITX`/`mATX`/`compact_size`) 가점, 다중 기기 `diagnoseOwnedPc` RAM 합산, 결정적 `computeWhatIfSuggestions`(`step_up` / `budget_saver`), HMAC 기반 저장 견적 공유 API(`POST /builds/saved/:id/share`, `GET /builds/shared/:token`).
  - `SUPP_GAMES_FILE` 1회 캐싱, `syncCatalogFromDb` 원자적 교체, `PC_GAME_SLUGS` 공용화.
- **가격 추이 요약 지표 보강** (`backend/services/price-history.js`)
  - 기존 응답 구조를 유지하면서 `summary`에 `prev_krw`, `delta_krw`, `delta_pct`, `range_position_pct`, `is_near_low`, `trend` 추가.
- **테스트·구문 검사 스크립트 & CI 표준화** (`backend/scripts/run-tests.js`, `backend/package.json`, `.github/workflows/backend-ci.yml`)
  - Windows/macOS/Linux 공용 러너 추가(`npm test`, `npm run test:pc`, `npm run check:syntax`). 기존 누락되던 `services/smartphone-price-preview.test.js`, `scripts/prepare-smartphone-upsert.test.js`(35건)까지 `npm test`에 통합.
  - `backend/**` 변경 시 Node 22 환경에서 `npm ci` → `npm run check:syntax` → `AI_PROVIDER=mock npm test`를 실행하는 GitHub Actions 워크플로 추가.

---

## 2. 호환성 및 기존 기능 영향 검토

| 점검 항목 | 하위 호환 여부 | 근거 |
|---|---|---|
| 기존 `/api/*` 요청·응답 스키마 | **유지 (비파괴적 확장만 적용)** | 신규 필드는 모두 선택적(additive) 확장(`ai_meta.cache_hit`, `price-history.summary.*`, `metrics.http.*`, `recent_admin_audit`, `/api/admin/ops-health`, `/api/pc/builds/shared/:token`). 기존 필드 삭제·타입 변경 없음. |
| 인증 · CSRF · 세션 · 레이트 리밋 | **유지** | `auth/middleware.js`, `auth/config.js`, `routes/auth.js` 계약 보존. `acquireAiSlot` 및 `csrf` 검증 순서 그대로 유지. |
| 프론트엔드(`front/`) 코드 | **미수정 / 호환 유지** | `front/` 기존 API 호출 경로·파라미터·응답 키 변경 없음. 커뮤니티 `author_id`도 프론트 전환 전까지 유지. |
| 공용 Supabase DB 스키마·데이터 | **무변경** | 공용 DB에 쓰기·마이그레이션·시드 재실행 일체 없음. |
| 기존 `npm` 스크립트 | **유지** | `start`, `db`, `db:check`, `db:migrate`, `test:*`, `pc:sync*` 전부 그대로 보존하고 `test`, `test:pc`, `check:syntax`만 추가. |

---

## 3. 실제 실행한 검증 결과

- **구문 검사** (`cd backend && npm run check:syntax`):
  - **111개 백엔드 JS 파일 문법 오류 0건** 통과
- **PC-FIT 전용 테스트** (`cd backend && npm run test:pc`):
  - **11 pass / 0 fail / 0 skipped**
- **백엔드 전체 통합 테스트** (`cd backend && npm test`, `AI_PROVIDER=mock`, `NODE_ENV=test`):
  - **총 313 tests (2 suites): 301 pass / 0 fail / 12 skipped** (약 4.0초)
  - 신규 추가 테스트:
    - `backend/test/member.test.js`: `GET /api/owned-devices` 배치 쿼리(N+1 제거) 및 빈 목록 0쿼리 검증
    - `backend/test/ai-response-cache.test.js`: LRU/TTL/Singleflight/ref-counted AbortSignal, `POST /api/analysis` 캐시·병합, `recommendExplainWithCache` 캐시 및 변조 응답 비캐시 검증(5건)
    - `backend/test/ops-hardening.test.js`: 경로 새니타이즈, HTTP 지연·슬로우 알림, 보안 헤더, 커뮤니티 `/view` IP 고정·429 제한·감사 로그 검증(4건)
    - `backend/test/admin-dashboard.test.js`: `/admin/activity` CTE, `/admin/ops-health`, 관리자 감사 로그(PII 미노출) 검증 보강
    - `backend/test/catalog-performance-comparison.test.js`, `backend/test/auth.test.js`, `backend/test/db.test.js`, `backend/test/price-history.test.js`, `backend/test/pc-*.test.js`: 각 개선 사항 회귀 테스트 추가

### 미검증 항목 (명시적 범위 외)
- **스킵 12건**:
  - `RUN_ISOLATED_DB_TESTS !== '1'` 격리 PostgreSQL 통합 테스트 **8건**
  - `RUN_LIVE_GEMINI_TESTS !== '1'` 실 Gemini API 호출 테스트 **1건**
  - 레거시 MySQL 전용 보류 테스트 **3건**
- **프론트엔드 브라우저 통합 테스트**: 백엔드 전용 작업으로 `front/` 빌드·실브라우저 E2E는 이번 단계에서 실행하지 않음.

---

## 4. 변경 파일 목록 (오늘 백엔드·CI·문서 작업분)

- **신규 추가**:
  - `backend/http/request-abort.js`
  - `backend/services/ai-response-cache.js`
  - `backend/services/ops-metrics.js`
  - `backend/scripts/run-tests.js`
  - `backend/test/ai-response-cache.test.js`
  - `backend/test/ops-hardening.test.js`
  - `.github/workflows/backend-ci.yml`
  - `docs/BACKEND_WORK_SUMMARY_2026_11_23.md`
- **수정**:
  - `backend/app.js`, `backend/bin/www`, `backend/package.json`
  - `backend/config/database.js`, `backend/auth/limiter.js`, `backend/auth/store.js`
  - `backend/routes/member.js`, `backend/routes/catalog.js`, `backend/routes/recommendations.js`, `backend/routes/pc.js`, `backend/routes/admin-dashboard.js`, `backend/routes/community.js`
  - `backend/services/ai-adapter.js`, `backend/services/admin-dashboard.js`, `backend/services/admin-storage-postgres.js`, `backend/services/price-history.js`, `backend/services/pc/catalog.js`, `backend/services/pc/engine.js`
  - `backend/db/migrations/postgres/006-pc-catalog.sql`
  - `backend/test/admin-dashboard.test.js`, `backend/test/helpers/admin-dashboard-fixture.js`, `backend/test/auth.test.js`, `backend/test/catalog-performance-comparison.test.js`, `backend/test/db.test.js`, `backend/test/member.test.js`, `backend/test/pc-catalog-step1-2.test.js`, `backend/test/pc-engine.test.js`, `backend/test/pc-routes.integration.test.js`, `backend/test/price-history.test.js`
  - `README.md`, `docs/BACKEND.md`, `docs/DB_SCHEMA.md`, `docs/DEVELOPMENT_LOG.md`
- **삭제 (미사용 Express 초기 템플릿)**:
  - `backend/routes/index.js`, `backend/routes/users.js`, `backend/views/error.jade`, `backend/views/index.jade`, `backend/views/layout.jade`

---

## 5. 후속 팀·운영 참고 항목

1. **커밋**: 현재 변경분은 작업 트리에 미커밋 상태입니다 (`AGENTS.md` 6.6 원칙에 따라 명시적 요청 시 커밋).
2. **PC 견적 가격 갱신**: `pc_parts` 미가격·만료 항목은 필요 시 `npm run pc:sync`로 갱신할 수 있습니다(공용 DB 쓰기 수반).
3. **공용 DB FK 인덱스 마이그레이션**: 팀 합의 후 `009-fk-indexes.sql` (`CREATE INDEX IF NOT EXISTS`)로 18개 미인덱스 외래키 보강 권장.
4. **격리 PG 통합 테스트**: 로컬 PostgreSQL(`kiki_test_*`, `backend/db/test-db-policy.js` 기준) 구성 후 `RUN_ISOLATED_DB_TESTS=1`로 스킵 8건 실행 가능.
