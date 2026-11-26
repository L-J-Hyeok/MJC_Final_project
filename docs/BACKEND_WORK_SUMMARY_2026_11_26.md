# 백엔드 교차 검증 수정 · Track B 90개 모델 DB 반영 · 감사 개선 정리 (2026-11-26)

## 1. `catalog-validation.js` 및 교차 계층 필드 정합성 수정

팀원 요청으로 엔진이 이미 참조 중인 6개 필드와 추가 점검에서 확인된 3개 필드를 [backend/services/catalog-validation.js](backend/services/catalog-validation.js) 허용 키 목록에 반영했습니다.

- **추가 허용된 `specs_json` 키 (총 9개)**:
  - `tablet`: `refresh_hz` (양의 정수), `os`, `ports`
  - `smartwatch`: `battery_hours` (양수), `battery_condition`
  - `earbuds`: `case_battery_hours` (양수), `multipoint` (boolean/text), `transparency_mode`
  - `speaker`: `multipairing` (boolean/text)
  - 공통 날짜 검증: `dateOnly` 캘린더 왕복 검증 강화 (`2026-02-30` 등 비정상 날짜 차단)
- **연관 교차 계층 보완**:
  - [backend/services/member-validation.js](backend/services/member-validation.js): 보유 기기 검증에 `multipairing`, `battery_condition` 허용
  - [backend/services/catalog-recommendation-engine.js](backend/services/catalog-recommendation-engine.js): `wireless_dongle` 및 `case_battery_hours` 매핑 보완
  - [backend/services/catalog-upgrade-advisor.js](backend/services/catalog-upgrade-advisor.js): `battery_condition`, `multipairing` null/boolean 포맷 보존 및 `compareRuntime` 폴백 보완
  - [docs/CATALOG_FIELD_MAP.md](CATALOG_FIELD_MAP.md) 동기화 및 [backend/test/catalog-validation.test.js](../backend/test/catalog-validation.test.js) 추가

---

## 2. Track B 90개 모델 공용 DB 반영 완료

- 대상 데이터: `backend/data/engine-enrichment-v2-conditional-2026-11-25.json` (**총 90개 모델**)
  - `tablet`: 31건 (`refresh_hz`)
  - `smartwatch`: 15건 (`battery_hours`, `battery_condition`)
  - `earbuds`: 30건 (`case_battery_hours`, `multipoint`)
  - `speaker`: 14건 (`multipairing`)
- 반영 스크립트: `backend/scripts/apply-engine-enrichment-v2.js` (`--apply --include-conditional`)
- 반영 후 재검증:
  - `--dry-run --include-conditional` 기준 `already_applied: 90`, `planned_if_approved: 0`, `validator_conflicts_confirmed: 0`, `errors: []`
  - `pc_fit`, `price`, `user_app` 테이블 쓰기 0건(`PASS`)
  - 실서버 읽기 전용 HTTP 스모크 조회에서 태블릿 `refresh_hz` 31건, 스마트워치 `battery_hours` 15건, 이어폰 `case_battery_hours` 30건, 스피커 `multipairing` 14건 정상 반환 확인

---

## 3. 백엔드 감사 개선 내역 (1~5단계)

1. **보안(TLS 검증) 통일**: `apply-engine-enrichment-v2.js`, `apply-laptop-benchmark-enrichment.js`의 `rejectUnauthorized: false` 및 수동 `.env` 파싱 제거 → `config/loadEnv` + `db/connection`(`loadSupabaseCa()` + SHA-256 지문 검증) 사용으로 통합
2. **HTTP 에러 코드 매핑 수정**: [backend/app.js](backend/app.js)에 `ADMIN_REGISTRATION_DISABLED`(403), `CATALOG_IMPORT_CONFLICT`(409), `AUTH_CONFIG_INVALID`(503) 등록 (`503` 오변환 해소)
3. **커뮤니티 N+1 쿼리 제거 및 회원 세션 검증 통일**: [backend/services/community-details.js](backend/services/community-details.js)의 다중 게시글 기기 조회를 `IN (:ids)` 배치 쿼리로 통합하고, [backend/routes/community.js](backend/routes/community.js)·[backend/routes/pc.js](backend/routes/pc.js) 쓰기/개인 조회에 `users.findByPk` 기반 활성 회원 검증 적용
4. **카탈로그·가격·이미지 조회 최적화**:
   - [backend/routes/smartphones.js](backend/routes/smartphones.js): 유효한 직접 관측가가 있는 SKU는 4중 self-join peer 가격 조회에서 제외
   - [backend/services/catalog-recommendation-engine.js](backend/services/catalog-recommendation-engine.js)·[backend/routes/recommendations.js](backend/routes/recommendations.js): `verifyCatalogSnapshotFreshness`가 대표 `skuIds`만 재조회하도록 최적화
   - [backend/services/product-image-resolver.js](backend/services/product-image-resolver.js): `fs.statSync` TTL 캐싱 적용
5. **중복 AI 캐시 및 미사용 의존성 정리**: `routes/pc.js`의 독자 AI 캐시를 `createAiResponseCache`로 통합하고 `app.js`/`package.json`의 미사용 `cookie-parser`, `pg-hstore` 제거
6. **테스트 및 문서**: [backend/test/backend-audit-fixes.test.js](../backend/test/backend-audit-fixes.test.js) 추가, [docs/BACKEND.md](BACKEND.md) 현행화, 미참조 `2026-11-19` supplement 8개 파일 정리, [front/test/admin-candidates-ui.test.cjs](../front/test/admin-candidates-ui.test.cjs) mock 보완

---

## 4. 검증 요약

- `npm --prefix backend run check:syntax`: 116개 백엔드 JS 파일 0 errors
- `npm --prefix backend test` (`AI_PROVIDER=mock`, `NODE_ENV=test`): 346 tests (2 suites) — **333 pass / 0 fail / 13 skipped**
- `npm --prefix front run build`: 프로덕션 빌드 성공
- `front/test/` 11개 테스트 파일: 모두 0 fail (`compare-ui` 1건만 Windows Python3 환경 조건부 스킵)
- 실DB + 로컬 개발 서버(`127.0.0.1:8080` / `3000`) 읽기 전용 점검:
  - 태블릿 `120Hz+` 필터 추천(Top 3: Galaxy Tab S11 Ultra / S10 Ultra / S9 Ultra) 및 워치·이어폰·스피커 업그레이드 비교 정상 동작
  - 브라우저 E2E(`/` · `/compare` · `/pc` · `/community` · `/login`): 전 경로 렌더링 및 데이터 조회 정상 (`tablet` 31, `smartwatch` 15, `earbuds` 30, `speaker` 14, PC 8부품 호환 견적 산출, 커뮤니티 상세/댓글/연결 기기)
  - 참고 관찰 사항: `/compare` 태블릿 비교에서 `refresh_hz`는 `디스플레이` 행 내부 텍스트로 표시되며, 다크 모드 상세 사양 표 왼쪽 `rowheader` 대비 개선 여지가 있음

---

## 5. 후속 점검 · 대비 수정 · 보안 강화 · FK 인덱스 초안 (2026-11-26 오후)

1. **`/compare` 다크모드 상세 사양 표 대비 수정**:
   - [front/src/styles/global.css](front/src/styles/global.css): 레거시 `.comparison-table tbody th{background:#f7f8fa}`를 듀얼 테마 토큰(`--card-inner`, `--text`)으로 오버라이드
   - [front/src/components/CatalogComparison.vue](front/src/components/CatalogComparison.vue): `th[scope="row"]`와 `.group-heading, .group-heading th`에 테마 토큰 명시 ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 레이아웃 100% 보존)
   - [front/test/compare-ui.test.cjs](front/test/compare-ui.test.cjs): 다크모드 `rowheader`·그룹 헤더 회귀 테스트 추가
   - 실브라우저(`http://127.0.0.1:8081`) 읽기 전용 검증: `/`, `/compare?category=tablet`(다크/라이트 `#catalog-detail` 22개 `rowheader`·5개 그룹 헤더 대비 정상), `/products`, `/pc`, `/community`, `/news` 전 경로 콘솔 에러 0건 확인
2. **문서 ↔ 실제 코드 정합성 현행화**:
   - [docs/DB_SCHEMA.md](DB_SCHEMA.md), [docs/BACKEND.md](BACKEND.md), [docs/FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md), [README.md](../README.md)를 실제 운영 기준(35개 테이블 `001`~`010`, `/pc` 정식 구현, `/admin` 단일 통합, 16개 뷰·21개 프론트 테스트)으로 동기화
3. **실DB 읽기 전용 성능·보안 감사 및 FK 인덱스 초안**:
   - 공용 Supabase PostgreSQL 읽기 전용 점검: `public` 스키마 **35개 전 테이블 RLS 활성화**, 중복 인덱스 0건, 핵심 조회 `EXPLAIN` 7~9ms, 미인덱스 외래키 정확히 **18개** 확인
   - 팀 합의용 비파괴 초안 [backend/db/migration-drafts/011-fk-indexes.draft.sql](../backend/db/migration-drafts/011-fk-indexes.draft.sql) 작성(공용 DB 미적용) 및 [backend/test/db.test.js](../backend/test/db.test.js) 정적 검증 테스트 추가
4. **핵심 API 입력 검증 · 관리자 감사 로그 보강**:
   - [backend/routes/pc.js](../backend/routes/pc.js): `POST /builds/saved/:id/share`, `DELETE /builds/saved/:id`에 정규 양의 정수 검증(`parsePositiveBuildId`) 적용 + [backend/test/pc-routes.integration.test.js](../backend/test/pc-routes.integration.test.js) 회귀 테스트 추가
   - [backend/routes/admin-dashboard.js](../backend/routes/admin-dashboard.js): `/api/admin/activity` `days` 정규 문자열(`/^(7|14|30)$/`) 검증 + [backend/test/admin-dashboard.test.js](../backend/test/admin-dashboard.test.js) 회귀 테스트 추가
   - [backend/routes/admin-candidates.js](../backend/routes/admin-candidates.js): 후보 검수(`/review`)·등록(`/register`)에 `opsMetrics.recordAdminAudit` 기록 추가
5. **최종 검증 실적**:
   - 백엔드 구문 검사: 124개 JS 파일 0오류
   - 백엔드 전체 테스트(`AI_PROVIDER=mock`, `NODE_ENV=test`): **357 pass / 0 fail / 13 skipped** (이후 알고리즘 리팩토링 52/52, 관리자/운영/사진 19/19, 커뮤니티 사진 12/12 개별 재검증 통과)
   - 프론트엔드 전체 테스트(21개 파일): **140 pass / 0 fail / 1 skipped** + 프로덕션 빌드(`vue-cli-service build`) 성공
6. **추가 리팩토링 · 커뮤니티 사진 운영 지표 · 프론트 번들 최적화 · 문서 정리 (2026-11-26 오후 후속)**:
   - **커뮤니티 사진 운영 헬스·활성 검증**: [backend/routes/admin-dashboard.js](../backend/routes/admin-dashboard.js) `GET /api/admin/ops-health`에 `community_photos`(`enabled`, `total`, `attached`, `orphan_pending_cleanup`) 지표 추가 + [backend/test/admin-dashboard.test.js](../backend/test/admin-dashboard.test.js) 회귀 테스트 추가. 로컬 환경 `check-community-photos.js` `upload_ready: true` 및 실브라우저(`/community`) 첨부 사진 2건 `HTTP 200` 로드 확인
   - **추천·PC-FIT 알고리즘 공통화 및 분해**: [backend/services/scoring-utils.js](../backend/services/scoring-utils.js) + [backend/test/scoring-utils.test.js](../backend/test/scoring-utils.test.js)(5/5 pass) 신설로 5개 엔진 파일의 중복 유틸 제거, `catalog-recommendation-engine.js`의 `evaluateCategoryCandidate`를 카테고리별 5개 순수 함수(`CATEGORY_METRIC_EVALUATORS`)로 분리 (알고리즘 테스트 52/52 pass)
   - **프론트엔드 초기 번들 경량화**: [front/src/router/index.js](../front/src/router/index.js) `HomeView.vue` 지연 로딩 + [front/src/components/home/HeroTrophyStage.vue](../front/src/components/home/HeroTrophyStage.vue) `three` 동적 임포트 적용 → 초기 진입 JS **1,194.3 KB → 312.4 KB (-73.8%)**, `app.js` **349.6 KB → 38.9 KB (-88.9%)**, `app.css` **65.8 KB → 43.0 KB (-34.7%)**. 실브라우저 E2E(`/`, `/community`, `/products`, `/compare?category=tablet`) 콘솔 에러 0건 및 슬라이드 2 `chunk-three.js` 지연 로드·3D 캔버스 렌더링 확인
   - **`docs/` 정리**: 구형 계획서·작업로그 9건 삭제, [docs/README.md](README.md) 목차 신설, 전체 깨진 내부 링크 복구 (`DOCS_COUNT: 21`, `BROKEN_DELETED_REFS: 0`, `BROKEN_MD_LINKS: 0`)

---

## 6. 최소 예산 하한(`budget_min_krw`) · `~만원대`(`±10만원`) · 우선순위 정렬 · 추천 UI 수정 (2026-11-26 추가)

1. **추천 화면(`/recommend`) UI 및 상담 조건 확인 카드 레이아웃 수정**:
   - [front/src/views/RecommendView.vue](../front/src/views/RecommendView.vue): 상단 안내 문구(`.recommend-page .member-heading p`)의 `max-width: 640px` 제한을 해제하고 `word-break: keep-all`을 적용해 마지막 `"려요."`만 줄바꿈되던 현상 해결
   - [front/src/components/RecommendationQuestions.vue](../front/src/components/RecommendationQuestions.vue): 누락되어 있던 `<style scoped>` 및 블록 폼 레이아웃(`.rq-card`, `.rq-confirmed-list`, `.rq-chip`, `.rq-control`, `.rq-actions`, `.rq-secondary-btn`)을 추가해 질문 `<select>`·`<input>`·`<AppButton>`·보조 버튼 간 겹침을 해소하고 라이트/다크 듀얼 테마 및 모바일 반응형 적용 (`최소 예산 N원` 칩 표시 추가)
2. **최소 예산 하한(`hard.budget_min_krw`) 전 구간 정식 도입**:
   - [backend/services/nl-parser.js](../backend/services/nl-parser.js): `"100만원 넘고/초과/이상 150만원 이하"`, `"최소 90만원 최대 130만원"`, 하한 단독(`"100만원 이상"`), 그리고 `"~만원대"` 전 가격대 `±10만 원` 여유 범위(`150만원대 → 140~160만 원`, `80만원대 → 70~90만 원`, `20만원대 → 10~30만 원`, `100만원대 → 90~190만 원`) 파싱 적용
   - [backend/services/ai-adapter.js](../backend/services/ai-adapter.js) & [backend/services/recommendation-validator.js](../backend/services/recommendation-validator.js): `ANALYSIS_PURCHASE_SCHEMA` 및 `mock` 분석기에 `budget_min_krw`를 추가하고, 실제 Gemini 응답에서도 원문(`sourceText`)의 범위·`~만원대`를 `parseBudgetRangeKrw()`로 사후 보정
   - [backend/services/smartphone-catalog.js](../backend/services/smartphone-catalog.js), [backend/services/recommendation-ranker.js](../backend/services/recommendation-ranker.js), [backend/services/catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js), [front/src/views/RecommendView.vue](../front/src/views/RecommendView.vue): 6개 전 제품군 후보 필터링에서 `budget_min_krw` 미만 후보 제외(`UNDER_BUDGET`) 및 `no_match` 완화 질문 연동
3. **다중 우선순위(`soft.priorities`) 강조 + 등장 순서 1·2·3순위 정렬**:
   - [backend/services/nl-parser.js](../backend/services/nl-parser.js) `extractOrderedPriorities()` 신설: 강조 표현(`제일/가장/젤 중요`, `최우선`, `무엇보다`, `특히`, `1순위`, `핵심`, `위주/중심/우선` 및 구어체 강조 부사 `겁나/존나/엄청/완전/무조건`)이 붙은 항목을 1순위로 승격하고 나머지는 문장 내 등장 순서(`index`)대로 정렬 (`겜폰/겜용/겜트북` 줄임말 인식 추가)
   - [backend/services/ai-adapter.js](../backend/services/ai-adapter.js) Gemini 시스템 프롬프트 및 `mock` 분석기, [backend/services/recommendation-validator.js](../backend/services/recommendation-validator.js) 사후 보정에 연동
4. **검증 결과**:
   - [backend/test/recommendation.test.js](../backend/test/recommendation.test.js): 신규 회귀 테스트 포함 **18/18 통과** (`0 fail`)
   - [front/test/recommendation-ui.test.cjs](../front/test/recommendation-ui.test.cjs): **16/16 통과** (`0 fail`)
   - **100개 사용자 프롬프트 실DB(읽기 전용) 시뮬레이션**: 추천 84건 / 의도된 `clarify`·`no_match` 16건, 필수 조건(하한·상한·브랜드·OS·스펙) 위반 **0건 (`HARD_VIOLATIONS: 0`)** 확인
