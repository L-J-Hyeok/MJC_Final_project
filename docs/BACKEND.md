# 기기로움 백엔드 가이드 (`docs/BACKEND.md`)

> 기준 코드: `backend/` (저장소 루트 기준 상대 경로)  
> 이 문서는 실제 현존하는 백엔드 코드, 라우터, 서비스, DB 스키마, `package.json`을 기준으로 작성되었습니다.

---

## 1. 백엔드 전체 구조

기기로움 백엔드는 **Node.js + Express (`~4.16.1`)** 기반의 REST API 서버이며, 공식 데이터베이스로 팀 공용 **Supabase PostgreSQL**을 사용합니다.

| 계층 | 기술 / 모듈 | 담당 역할 |
|---|---|---|
| **HTTP / 라우팅** | Express (`app.js`, `routes/*.js`) | 요청 파싱(기본 `16kb`, `/api/pc/builds/*` `64kb`), 세션/CSRF 검증, 입력 유효성 검사, HTTP 응답 직렬화 |
| **인증 / 보안** | `auth/*` | DB 기반 세션 쿠키(`sid`), `Origin`/CSRF 토큰 검증, `scrypt` 비밀번호 해시, LRU IP/계정 요청 제한, 관리자 권한 판별 |
| **ORM / DB 접근** | Sequelize (`6.37.8`) + `pg` (`db/*`) | PostgreSQL 연결 풀 관리(`DB_POOL_MAX`, `statement_timeout`), 기본 15개 모델 매핑 + 확장 테이블 파라미터 바인딩 쿼리 |
| **로컬 추천 · 비교 · 업그레이드 엔진** | `services/*` | 후보 필터링(`hard`), 개인화 가중치 계산, 결정적 순위 산정, 예산 초과 대안, `KEEP`/`REPLACE`/`DEFER`/`CLARIFY` 판정 |
| **AI 어댑터** | `services/ai-adapter.js`, `recommendation-validator.js` | 사용자 자연어 의도 파싱 및 추천 사유 설명문 생성 (`gemini` / `mock`). **순위·가격·SKU는 서버가 결정하고 AI 출력은 검증기로 강제 검증** |

> **중요**: Gemini AI는 **자연어 해석과 설명 생성만 담당**합니다. 후보 필터링, 점수 계산, 순위 결정, 가격 선택은 모두 백엔드 서버 코드가 수행합니다.

---

## 2. 실제 파일별 역할

### 2-1. 진입점 · 설정 · HTTP 유틸리티

| 파일 경로 | 담당 기능 | 주요 함수 / 처리 흐름 | 연결 파일 | 수정하는 상황 / 주의사항 |
|---|---|---|---|---|
| `backend/bin/www` | HTTP 서버 기동 | `PORT`(기본 `3000`) 바인딩, DB 연결 확인, 15분 주기 만료 세션/스테일 `processing` 정리, Graceful Shutdown | `app.js`, `auth/store.js` | 포트/하우스키핑/종료 정책 변경 시 |
| `backend/app.js` | Express 앱 구성 | `loadEnv()` 호출, 표준 HTTP 보안 헤더, `X-Request-Id`, 전역 `16kb`(`/api/pc/builds` `64kb`) 제한, PII-safe 슬로우/5xx 구조화 로그, `/api` 인증 미들웨어 및 API 라우터 마운트 | `config/loadEnv.js`, `services/ops-metrics.js`, `auth/*`, `routes/*` | 신규 API 라우터 마운트, 전역 에러/보안 헤더/로깅 정책 변경 시 |
| `backend/http/request-abort.js` | 요청 취소 전파 | 클라이언트 조기 연결 종료 시 `AbortSignal` 발생 | `routes/recommendations.js`, `routes/pc.js` | 장시간 AI 호출 취소 처리 시 |
| `backend/config/loadEnv.js` | 환경변수 로더 | `backend/.env`를 읽어 `process.env`에 미설정 키만 주입 | `app.js`, `db/connection.js` | 환경변수 로딩 우선순위 변경 시. 실제 비밀값 로그 출력 절대 금지 |
| `backend/config/database.js` | DB 설정 · TLS CA 검증 | `readConfig(env)`, `loadSupabaseCa()` — Supabase 접속 시 `backend/certs/prod-ca-2021.crt` 자동 로드·지문 검증 후 `pg` `ssl: { rejectUnauthorized: true, ca }` 적용 | `db/connection.js`, `backend/certs/prod-ca-2021.crt` | 풀 크기, 타임아웃, CA 갱신 시. `DB_SSL=false`는 `NODE_ENV=test` 루프백 전용. `NODE_EXTRA_CA_CERTS` 수동 설정 불필요 |
| `backend/http/async-handler.js` | 비동기 라우트 래퍼 | `async` 핸들러 예외를 Express `next(err)`로 전달 | `routes/*.js`, `auth/middleware.js` | 공통 에러 전달 방식 변경 시 |

### 2-2. 인증 · 보안 (`backend/auth/`)

| 파일 경로 | 담당 기능 | 주요 함수 / 처리 흐름 | 연결 파일 | 수정하는 상황 / 주의사항 |
|---|---|---|---|---|
| `backend/auth/config.js` | 인증 환경 설정 | `SESSION_SECRET`(32바이트 이상), `APP_ORIGIN`, `TRUST_PROXY_LOOPBACK` 검증 | `app.js`, `auth/middleware.js` | 쿠키 `SameSite`/`Secure`, Origin 정책 변경 시 |
| `backend/auth/password.js` | 비밀번호 해싱 | `scrypt` (`N=131072, r=8, p=1`, 16바이트 salt, 64바이트 키) | `routes/auth.js` | 해시 파라미터 상향 시. 평문·해시 로그 노출 금지 |
| `backend/auth/store.js` | DB 세션 저장소 | `sessions` 테이블(`sid_hash` `BYTEA`/`BLOB` PK) 생성·조회·만료 삭제 | `auth/middleware.js`, `routes/auth.js` | 세션 TTL·회전 정책 변경 시 |
| `backend/auth/middleware.js` | 요청 인증 · CSRF | 쿠키 파싱, 상태 변경 요청의 `Content-Type`, `Origin`, `X-CSRF-Token` 검증 | `app.js`, `auth/store.js`, `auth/limiter.js` | 인증 예외 경로 추가, CSRF 규칙 변경 시 |
| `backend/auth/limiter.js` | 요청 속도 제한 | 메모리 기반 IP/계정 분당 요청 제한 | `auth/middleware.js`, `routes/auth.js`, `routes/recommendations.js` | 레이트 리밋 임계치 조정 시 |
| `backend/auth/admin.js` | 관리자 권한 검증 | `parseAdminUserIds()`, `requireAdmin()` — `ADMIN_USER_IDS` 환경변수에 명시 승인된 64비트 양의 정수 `users.id`만 허용 | `routes/admin-candidates.js` | 관리자 ID 승인 정책 변경 시. 일반 회원가입(`POST /api/auth/register`)으로는 관리자 권한을 얻을 수 없음 |

### 2-3. API 라우터 (`backend/routes/`)

| 파일 경로 | 마운트 경로 | 담당 기능 | 연결 서비스 / 모듈 | 수정하는 상황 |
|---|---|---|---|---|
| `backend/routes/db-health.js` | `/api/health/db` | `makeHandler()` — DB `SELECT 1` 연결 상태 반환 (`200` / `503`) | `db/connection.js` | 헬스체크 응답·오류 코드 마스킹 조정 시 |
| `backend/routes/auth.js` | `/api/auth/*` | CSRF 발급, 회원가입, 로그인, 내 정보, 로그아웃 | `auth/password.js`, `auth/store.js`, `auth/limiter.js` | 인증 API 스펙·세션 회전 변경 시 |
| `backend/routes/member.js` | `/api/*` | 성향 프로필 CRUD, 보유 기기 옵션 조회 및 CRUD | `services/member-validation.js`, `services/product-publication.js` | 프로필 스키마, 보유 기기 등록 규칙 변경 시 |
| `backend/routes/smartphones.js` | `/api/*` | 스마트폰 목록/상세, 추천 후보 조회 (`POST /recommendation-candidates`) | `services/smartphone-catalog.js`, `smartphone-price-preview.js`, `danawa-seller-prices.js`, `product-publication.js` | 스마트폰 필터·상세 DTO·가격 미리보기 변경 시 |
| `backend/routes/catalog.js` | `/api/catalog/*` | 6개 제품군 카테고리, 모델/SKU 목록·상세, 모델·SKU 비교 | `services/catalog-comparison.js`, `catalog-price-availability.js`, `catalog-validation.js`, `product-publication.js` | 공통 카탈로그 조회·비교 API 확장 시 |
| `backend/routes/upgrade-offers.js` | `/api/*` | 보유 스마트폰 3년 경과 업그레이드 알림 조회 및 유예/숨김 상태 저장 | `services/upgrade-advisor.js`, `smartphone-catalog.js` | 업그레이드 알림 노출 조건·스누즈 기간 변경 시 |
| `backend/routes/recommendations.js` | `/api/*` | 성향 분석, AI 추천(스마트폰/공통 카탈로그), 대화형 질문·답변, 이력 CRUD | `services/ai-adapter.js`, `recommendation-ranker.js`, `catalog-recommendation-engine.js`, `catalog-explainer.js`, `recommendation-validator.js`, `budget-alternatives.js`, `upgrade-advisor.js`, `catalog-upgrade-advisor.js`, `recommendation-conversation.js` | 추천 흐름, 이력 저장 구조, 대화형 추천 변경 시 |
| `backend/routes/admin-candidates.js` | `/api/admin/*` | 관리자 세션 확인, 후보 기기 목록·상세, 검수/DB 등록 | `auth/admin.js`, `services/smartphone-candidate-*.js`, `admin-storage-postgres.js` | 관리자 후보 검수·승인 절차 변경 시 |
| `backend/routes/admin-dashboard.js` | `/api`, `/api/admin/*` | 공개 공지/소식/네비게이션 조회 및 관리자 대시보드·회원·공지·가격스냅샷 관리 | `services/admin-dashboard.js`, `admin-storage-postgres.js`, `editorial-postgres.js` | 관리자 통계·공지·소식·메뉴 설정 변경 시 |
| `backend/routes/community.js` | `/api/editorial/community*`, `/api/admin/community*` | 커뮤니티 글·익명 댓글·추천/조회수·기기태그·모더레이션 | `services/editorial-postgres.js`, `community-details.js`, `comment-aliases.js` | 커뮤니티 상호작용/모더레이션 변경 시 |
| `backend/routes/pc.js` | `/api/pc/*` | 조립 PC 부품 조회, 자연어+가중치 Top-3 견적 추천, 12대 호환성·스왑, AI 설명, 보유 PC 진단, 견적 저장 | `services/pc/catalog.js`, `services/pc/engine.js`, `services/pc/compatibility.js`, `services/ai-adapter.js` | 조립 PC 견적·호환성·저장 API 변경 시 |

### 2-4. 핵심 서비스 (`backend/services/`)

- **추천 · 순위 · 검증 엔진**:
  - `scoring-utils.js`: 추천·업그레이드·PC-FIT 엔진 공통 점수/가중치/숫자 정규화 및 정책 유틸(`isPlainObject`, `clamp01`, `toFiniteNumber`, `normalizeWeights`, `computeWeightedScore`, `resolvePriorityPolicy`, `summarizeExclusionDiagnostics`).
  - `recommendation-ranker.js`: 스마트폰 가중치(`computeUserMetricWeights`), 자격 검증(`validateCandidateEligibility`), 결정적 점수/순위 산정(`rankSmartphoneCandidates`), 내부 점수 제거(`stripInternalRankingFields`), AI 실패 시 폴백(`buildFallbackRecommendationOutput`).
  - `catalog-recommendation-engine.js`: 비스마트폰 5개 제품군(`COMMON_CATEGORIES`) 및 전체 6개 제품군 입력 검증, 후보 조회(`fetchPublicCatalogCandidates`), `hard` 조건 검사, `rankCatalogCandidates`, `validateCatalogRecommendationOutput`, `buildCatalogFallbackRecommendationOutput`.
  - `catalog-explainer.js`: 6개 제품군 추천 근거·이유·트레이드오프·개인화 요약 및 `no_match` 완화 질문 생성(`buildCatalogRecommendationExplanation`, `buildCatalogRelaxationQuestions` 등 — `catalog-recommendation-engine.js`에서도 re-export).
  - `pc/compatibility.js`: 조립 PC 12대 호환성 규칙·스왑 진단·`socket:memory_type` 사전 인덱싱(`pc/engine.js`와 분리된 순수 호환성 모듈).
  - `recommendation-validator.js`: `validateAnalysisInput/Output`, `validateRecommendationOutput` — Gemini 응답이 서버 제공 `variant_id`, `rank`, `ALLOWED_REASON_CODES`, `ALLOWED_PROFILE_REFS`, 수치 `evidence`를 위반하면 즉시 거부.
  - `budget-alternatives.js`: `alternativeHard()`, `build()` — `RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW` 설정 시 예산 소폭 초과 대안 생성 (`official_launch` 및 `development_only` 제외).
  - `recommendation-conversation.js`: 인메모리(TTL) 기반 다중 턴 추천 질문/답변 세션 관리.
  - `ai-adapter.js`: `createAiAdapter()` — `AI_PROVIDER` (`gemini` | `mock`)에 따라 `analyze()`(요청 `AbortSignal` 전달)와 `recommend()` 제공. 허용 모델은 `gemini-3.5-flash-lite`(기본), `gemini-3.6-flash`.
  - `ai-response-cache.js`: `createAiResponseCache()` — SHA-256 정규화 키 LRU/TTL 캐시 + 참조 카운트 `AbortSignal` Singleflight (`/api/analysis`, `/api/recommendations`, 대화 시작 분석 공용).
  - `ops-metrics.js`: `recordRequest()`, `recordAiCall()`, `recordAdminAudit()`, `snapshot()` — PII-safe HTTP/AI P50·P95 지연, 캐시 히트·폴백, 슬로우/5xx 알림 및 관리자 감사 로그 링 버퍼(`/api/admin/ops-health`에서 DB 풀·커버리지·`community_photos` 집계와 함께 노출).
  - `gemini-check.js`: 팀원용 `GEMINI_API_KEY` 모델 접근 확인 CLI 스크립트 (`node services/gemini-check.js`).
- **업그레이드 · 성능 분석**:
  - `upgrade-advisor.js`: 스마트폰 출시 3년 경과 판정(`evaluateReleaseElapsed`), `KEEP`/`REPLACE`/`DEFER`/`CLARIFY` 결정(`evaluateUpgradeDecision`), 스누즈 상태 검증.
  - `catalog-upgrade-advisor.js`: 6개 제품군 보유 기기 식별(`resolveAndIdentifyOwnedDevice`), 사양 비교(`compareCatalogOwnedAndCandidate`), `evaluateCatalogUpgradeDecision`.
  - `smartphone-performance.js`, `external-performance.js`, `chipset-performance.js`, `performance-discovery.js`: 실측/외부 벤치마크 성능 정규화 및 동일 프로토콜 비교. *(참고: `smartphone-price-preview.test.js`는 단위 테스트 파일로 `services/` 내에 위치)*
- **제품 · 가격 · 공개 게이트 · 다나와 어댑터**:
  - `smartphone-catalog.js`: 스마트폰 조회 조건 검증, 가격 관측치 평가(`evaluateObservation`), 최적가 선택(`selectBestPrice`), `matchesHardConditions`, `buildEligibleReasons`.
  - `smartphone-price-preview.js`: `selectPrice()`, `buildCandidatePriceObject()` — 실측 관측가 우선, 개발 플래그(`ALLOW_DEVELOPMENT_PRICES` / `ALLOW_DANAWA_REFERENCE_PRICES`) 시 참고 가격 폴백. *(내부에서 `data/normalized-smartphones.json`, `data/smartphone-color-price-review-2026-11-11.json` 직접 로드)*
  - `product-publication.js`: `sql()`, `predicate()`, `isPublic()` — `verified IS TRUE` AND `is_test IS FALSE` 및 판매 채널 조건을 강제하는 공개 게이트 (PostgreSQL `BOOLEAN`/`JSONB` 지원).
  - `smartphone-sales-channel.js`: 국내 자급제/통신사 전용 채널 분류(`CARRIERS`).
  - `catalog-comparison.js`, `catalog-validation.js`, `catalog-price-availability.js`: 공통 카탈로그 모델/SKU 비교 및 가격 상태(`available`, `no_new_seller` 등) 판별. *(`catalog-price-availability.js`는 모듈 로드 시 `data/common-catalog-teammate-report-8-2-5.json`을 `require`)*
  - `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js`, `danawa-seller-prices.js`: `danawa-cli` 연동, 모델번호/용량/RAM/색상 엄격 매칭, 24시간 TTL 및 이력 보존 저장.
  - `catalog-import.js`: `prepare()`, `apply()` — 공통 카탈로그 JSON 검증 및 DB 적재 엔진 (PostgreSQL/MySQL 겸용).
  - `member-validation.js`: 프로필 및 보유 기기 입력 검증, `watch` → `smartwatch` 정규화(`toDbCategory`).
  - `smartphone-candidate-discovery.js`, `verifier.js`, `review-store.js`, `registration.js`: 관리자 후보 기기 발굴·검증·검수 상태 저장(`data/smartphone-verification-report-2026-11-12.json`)·DB 등록.
  - `catalog-danawa-matcher.js`, `teammate-catalog-converter.js`: 조원 데이터 변환 및 매칭 유틸 (`common-catalog.mysql.test.js`에서 사용).

### 2-5. 데이터베이스 · 스크립트 · 테스트 (`backend/db/`, `backend/scripts/`, `backend/test/`)

- **`backend/db/`**:
  - `connection.js`: Sequelize 싱글톤 연결, `pg`/`mysql2` 분기, `assertVersion()`(PostgreSQL `13+`), `publicCode()` 에러 마스킹.
  - `models.js`, `catalog-models.js`: 15개 운영 테이블 Sequelize 모델 정의.
  - `check.js`: `npm run db:check` 실행 스크립트.
  - `migrate-postgres.js`: PostgreSQL 공식 DDL(`migrations/postgres/001-supabase-schema.sql`) 실행기 (`--apply` 필수, 기존 테이블 발견 시 중단).
  - `migrate-catalog.js`, `test-smartphone-import.js`, `migrations/001~007`, `migration-drafts/002~005`: 보류 중인 레거시 MySQL 테스트들이 참조하는 파일.
- **`backend/scripts/`**:
  - **PostgreSQL 시드/Import CLI (3개)**: `migrate-smartphones-postgres.js`(498건), `migrate-common-catalog-postgres.js`(197건), `import-common-catalog.js`(범용 JSON 적재 CLI).
  - **가격/후보 관리 및 테스트 연계 스크립트 (9개)**: `collect-live-danawa-prices.js`, `supplement-missing-prices.js`, `danawa-price-dry-run.js`, `discover-smartphone-candidates.js`, `prepare-price-collection-targets.js`, `verify-smartphone-candidates.js`, `prepare-smartphone-model-merge.js`, `prepare-smartphone-upsert.js`, `prepare-smartphone-upsert.test.js`.
- **`backend/test/`**: 총 37개 테스트 파일 보유 (상세 실행 명령은 7절 참조).

---

## 3. 주요 API 명세 (실제 라우터 기준)

| 기능 영역 | HTTP 메서드 및 전체 경로 | 핵심 요청 필드 | 핵심 응답 필드 |
|---|---|---|---|
| **DB 헬스체크** | `GET /api/health/db` | 없음 | `{ data: { database: "connected" } }` (`503` 시 `error.code`) |
| **인증 · 세션 · CSRF** | `GET /api/auth/csrf`<br>`POST /api/auth/register`<br>`POST /api/auth/login`<br>`GET /api/auth/me`<br>`POST /api/auth/logout` | `{ email, password }` (`Origin`, `X-CSRF-Token`, `sid` 쿠키 필요) | `csrf_token`, `user: { id, email }`, 로그아웃 `204` |
| **프로필 · 보유 기기** | `GET /api/profile`, `PUT /api/profile`, `DELETE /api/profile`<br>`GET /api/owned-device-options`<br>`GET/POST /api/owned-devices`<br>`PUT/DELETE /api/owned-devices/:id` | `version`, `common`, `smartphone` / `category`, `brand`, `model_name`, `released_on_kr` 등 | `profile` (낙관적 버전 관리), `options`, `owned_devices` 목록/단건 |
| **스마트폰 조회** | `GET /api/smartphones`<br>`GET /api/smartphones/:variantId`<br>`POST /api/recommendation-candidates` | 쿼리 필터(`brand`, `os`, `min_storage_gb`, `max_price_krw` 등) / `hard` 조건 | 공개 검증된 스마트폰 옵션 목록, 상세 사양·가격 요약(`price`), 적격 후보 목록 |
| **6개 제품군 조회 · 비교 · 가격 추이** | `GET /api/catalog/categories`<br>`GET /api/catalog/:category/models`<br>`GET /api/catalog/:category/models/:modelId`<br>`GET /api/catalog/:category/models/:modelId/price-history`<br>`GET /api/catalog/:category/models/:modelId/skus`<br>`GET /api/catalog/:category/compare` | `:category` (`smartphone`~`speaker`), `compare` 쿼리(`items`), `price-history` (`range`, `sku_id`) | 카테고리 6종, 모델/SKU 목록·상세, 시계열 가격 추이, 일괄 조회 기반 사양 비교표 |
| **추천 · 분석 · 이력** | `POST /api/analysis`<br>`POST /api/recommendations`<br>`POST /api/catalog/:category/recommendation-candidates`<br>`POST /api/catalog/:category/recommendations`<br>`GET/POST /api/recommendations/conversation`<br>`GET /api/recommendations`, `GET/DELETE /api/recommendations/:id` | 자연어 `text` / `conditions` (`hard`, `soft`), `upgrade_context`, `conversation_id`, `answers` | `status` (`recommend`/`clarify`), `items` (순위·사유코드·증빙·설명), `budget_alternatives`, `upgrade_decision`, `questions`, 이력 목록/상세 |
| **조립 PC (`PC-FIT`)** | `GET /api/pc/parts`<br>`POST /api/pc/builds/recommend`, `/builds/explain`<br>`POST /api/pc/compatibility`, `/builds/swap`<br>`POST /api/pc/compare`, `GET/POST /api/pc/owned/diagnosis`<br>`POST /api/pc/builds/save`, `GET /builds/saved`, `POST /builds/saved/:id/share`, `GET /builds/shared/:token`, `DELETE /builds/saved/:id` | `text`/`hard`/`soft`, `part_ids`, `swap_category`, `owned_devices`, `ai_report` | 8부품 Top-3 견적(What-If 제안), 12대 호환성·병목·게임 충족, AI 설명 캐시, 저장 견적 CRUD 및 HMAC 공유 |
| **커뮤니티 · 공지 · 소식** | `GET /api/navigation-settings`, `/api/announcements`, `/api/editorial/:channel`<br>`GET /api/editorial/community/:id/comments`<br>`POST /api/editorial/community/:id/view`<br>`PUT /api/editorial/community/:id/recommendation`<br>`POST/PUT/DELETE /api/editorial/community*` | 게시글(`title`, `body`, `category`, `device`), 댓글(`body`), `recommended` | 익명 닉네임·연결 기기·조회/추천 수, 댓글 익명 번호(`익명 1..N` / `작성자`) |
| **IT 뉴스 사진** | `GET /api/editorial/news-photos` | 공개 읽기 요청 | `data` 배열의 기사 ID·원문 URL·사진 URL·대체 텍스트·캡션·제공처·사진 출처·이용 조건 |
| **업그레이드 알림** | `GET /api/upgrade-offer`<br>`PUT /api/upgrade-offer/state` | `owned_device_id`, `action` (`snooze`, `dismiss`, `reset`) | 3년 경과 알림 노출 대상 기기, `snooze_until`, 상태 업데이트 결과 |
| **관리자 대시보드 · 검수** | `GET /api/admin/overview`, `/ops-health`, `/activity`, `/users`, `/price-targets`<br>`POST /api/admin/price-snapshot`, `PUT /api/admin/navigation-settings`<br>`GET/POST/PUT/DELETE /api/admin/announcements*`, `/editorial*`<br>`GET /api/admin/session`, `/candidates*` | 관리자 세션 + 공지/소식/가격스냅샷/후보검수(`approve`, `hold`, `reject`) | 운영 통계·헬스(DB 풀·HTTP/AI 지연·감사 로그·커버리지), 회원 목록/삭제, 수동 가격 스냅샷 |

---

## 4. 핵심 기능 흐름

### 4-1. 추천 요청 → 후보 조회 → 로컬 점수 계산 → Gemini 설명 → 결과 검증
1. `routes/recommendations.js`가 인증·프로필·입력 조건(`hard`/`soft`)을 검증합니다.
2. 스마트폰은 `smartphone-catalog.js` + `product-publication.js`로 공개 DB 후보를 조회하고, 비스마트폰(또는 통합 카탈로그)은 `catalog-recommendation-engine.js`의 `fetchPublicCatalogCandidates()`가 후보를 조회합니다.
3. **서버 로컬 엔진**(`recommendation-ranker.js` 또는 `catalog-recommendation-engine.js`)이 필수 조건을 필터링하고 가중치 기반 점수 및 **결정적 순위(`rank`)**를 확정합니다.
4. 확정된 후보 목록(사양·가격·허용 사유 코드 `eligible_reasons`)만 `ai-adapter.js`로 전달해 Gemini가 자연어 설명(`explanation`)과 근거 매핑을 생성합니다 (`AI_PROVIDER=mock`이면 로컬 생성).
5. `recommendation-validator.js` (`validateRecommendationOutput` / `validateCatalogRecommendationOutput`)가 AI 응답의 `variant_id`/`sku_id`, `rank`, `reason_codes`, 수치 `evidence`가 서버 원본과 100% 일치하는지 검증한 뒤(위반 시 차단/폴백) DB `recommendations`에 스냅샷을 저장하고, `stripInternalRankingFields()`로 내부 점수를 제거해 응답합니다.

### 4-2. 예산 초과 대안 생성
- 기본 예산(`budget_max_krw`) 내 추천 처리 후, `RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW`가 양의 정수로 설정되어 있으면 `budget-alternatives.js`의 `alternativeHard()`가 상한을 확장한 후보군을 선별해 `build()`로 대안 추천을 추가 생성합니다 (`official_launch`, `development_only` 가격은 제외).

### 4-3. 제품 · 가격 데이터 조회 및 비교 사양 생성
- 스마트폰 가격은 `smartphone-catalog.js`의 `selectBestPrice()`와 `smartphone-price-preview.js`의 `selectPrice()`가 실측 관측가(`price_observations`)를 우선 선택합니다.
- 6개 제품군 비교는 `routes/catalog.js` → `catalog-comparison.js` (`parseSelections`, `compare`) 및 `catalog-price-availability.js` (`priceAvailability`)가 담당하며, 누락 사양은 임의 보간 없이 `null`로 유지합니다.

### 4-4. `KEEP` / `REPLACE` / `DEFER` / `CLARIFY` 판단
- 보유 스마트폰은 `upgrade-advisor.js` (`evaluateReleaseElapsed`, `evaluateUpgradeDecision`)가 국내 공식 출시일 기준 3년 경과 여부, 만족/불만 요소, 사양 개선 폭을 평가합니다.
- 공통 6개 제품군은 `catalog-upgrade-advisor.js` (`resolveAndIdentifyOwnedDevice`, `compareCatalogOwnedAndCandidate`, `evaluateCatalogUpgradeDecision`)가 보유 기기와 추천 후보를 비교해 `KEEP`(유지), `REPLACE`(교체), `DEFER`(보류), `CLARIFY`(추가 질문) 중 하나로 판정합니다.

### 4-5. 사용자 인증 및 세션 검증
- `GET /api/auth/csrf`로 익명 세션과 CSRF 토큰을 발급받고, `POST /api/auth/login` 성공 시 `auth/password.js`의 `scrypt` 검증 후 `auth/store.js`가 `sessions` 테이블에 새 `sid_hash`를 저장합니다. 이후 상태 변경 요청은 `auth/middleware.js`가 `sid` 쿠키 + `Origin` + `X-CSRF-Token`을 모두 검증합니다.

### 4-6. 제품 Import 및 관리자 검증
- **CLI Import**: `scripts/import-common-catalog.js`가 JSON 입력을 받아 `services/catalog-import.js` (`prepare` → `apply`)로 검증 후 DB에 반영합니다.
- **관리자 검수**: `routes/admin-candidates.js`가 `auth/admin.js`로 관리자 권한을 확인한 뒤 `smartphone-candidate-discovery.js`, `verifier.js`, `review-store.js`, `registration.js`를 통해 후보를 검수하고 공식 테이블에 등록합니다.

---

## 5. DB 및 데이터 관리

- **공식 DB**: 팀 공용 **Supabase PostgreSQL** (총 **36개** 운영 테이블 — 기본 15개 + 확장 마이그레이션 `002`~`011` 21개)
  - 사용자/서비스(5): `users`, `sessions`, `profiles`, `owned_devices`, `recommendations`
  - 스마트폰 전용(4): `smartphones`, `smartphone_variants`, `price_observations`, `smartphone_performance_measurements`
  - 공통 카탈로그(6): `catalog_categories`, `catalog_models`, `catalog_price_groups`, `catalog_skus`, `catalog_price_observations`, `catalog_admin_events`
  - 확장 마이그레이션(21, `002`~`011`): `admin_announcements`, `games`, `game_platforms`, `game_requirements`, `catalog_performance_measurements`, `editorial_posts`, `editorial_comments`, `admin_storage_documents`, `admin_candidate_review_history`, `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations`, `pc_builds`, `editorial_post_devices`, `editorial_post_metrics`, `editorial_post_views`, `editorial_post_recommendations`, `editorial_comment_aliases`, `editorial_news_metadata`, `community_photos`, `editorial_news_photos`
- **데이터 구성**: 카테고리 마스터 **6건**(`catalog_categories`) + 공개 완제품 **190모델**(실측 성능 **484건**, 가격 관측 **230건**) + 조립 PC 8대 부품 **340건**(벤치마크 **271건**, 다나와 참고가 **196건**). *(상세 최신 기준선은 [`docs/DEVICE_DATA_MANAGEMENT.md`](DEVICE_DATA_MANAGEMENT.md) 및 [`docs/PC_FIT_IMPLEMENTATION_SUMMARY.md`](PC_FIT_IMPLEMENTATION_SUMMARY.md) 참조)*
- **Sequelize 모델 위치**: `backend/db/models.js` 및 `backend/db/catalog-models.js`.
- **PostgreSQL 마이그레이션 및 Import 도구**:
  - DDL 실행기: `backend/db/migrate-postgres.js` (`001-supabase-schema.sql`)
  - 시드 복구: `backend/scripts/migrate-smartphones-postgres.js`, `backend/scripts/migrate-common-catalog-postgres.js`
  - 범용 Import: `backend/scripts/import-common-catalog.js`
- **팀 Supabase에 마이그레이션·시드 재실행 금지 이유**: 공용 Supabase에는 이미 36개 운영 테이블(기본 15개 + 확장 21개)과 카탈로그·가격·벤치마크 데이터가 적재되어 있습니다. 재실행 시 중복 시도·운영 중단 위험이 있으므로 신규 빈 PostgreSQL 구축 시에만 사용합니다.
- **보류 중인 MySQL 전용 테스트 상태**: `common-catalog.mysql.test.js`, `danawa-price-integration.test.js`, `smartphone-registration-isolated.test.js` 3종은 PostgreSQL용 통합 테스트로 대체되기 전까지 검증 공백 방지를 위해 보류 중입니다.

---

## 6. 기능별 수정 가이드

| 작업 유형 | 확인할 파일 및 수정 순서 |
|---|---|
| **추천 정책 수정** | ① `services/smartphone-catalog.js` 또는 `catalog-recommendation-engine.js` (`hard`/필터) → ② `recommendation-ranker.js` (가중치·순위) → ③ `recommendation-validator.js` (허용 `reason_code`) → ④ `test/recommendation.test.js`, `test/catalog-recommendation.test.js` |
| **제품 데이터 추가** | ① `docs/DATA_COLLECTION_GUIDE.md` & `CATALOG_FIELD_MAP.md` 규격 확인 → ② JSON 준비 → ③ `scripts/import-common-catalog.js <file.json>` (Dry-run) → ④ 팀 합의 후 적용 또는 관리자 `/admin` 검수 등록 |
| **가격 갱신** | ① `services/danawa-price-adapter.js` & `danawa-price-matcher.js` (매칭 규칙) → ② `danawa-price-sync.js` (TTL/이력) → ③ `smartphone-price-preview.js` (표시 우선순위) → ④ `test/danawa-price.test.js`, `test/danawa-seller-prices.test.js` |
| **새로운 API 추가** | ① `routes/*.js`에 라우트 핸들러 추가 (`http/async-handler.js` 사용) → ② `app.js` 마운트 확인 → ③ 인증 필요 시 `auth/middleware.js` 적용 범위 확인 → ④ 프론트 `front/src/api/*` 계약 일치 확인 |
| **Gemini 설명 방식 변경** | ① `services/ai-adapter.js` (`PROMPT_VERSION`, 프롬프트, `ALLOWED_GEMINI_MODELS`) → ② 새 `reason_code` 사용 시 `recommendation-validator.js`와 동기화 → ③ `AI_PROVIDER=mock` 단위 테스트 먼저 검증 |
| **업그레이드 조건 수정** | ① 스마트폰: `services/upgrade-advisor.js` / 공통: `catalog-upgrade-advisor.js` → ② `routes/upgrade-offers.js` & `routes/recommendations.js` → ③ `test/upgrade.test.js`, `test/catalog-upgrade.test.js` |
| **인증 관련 오류 수정** | ① `auth/config.js` (`APP_ORIGIN`, `SESSION_SECRET`) → ② `auth/middleware.js` (CSRF/`Origin`) → ③ `auth/store.js` (`sessions` DB) → ④ `test/auth.test.js` |

---

## 7. 테스트 및 주의사항

### `backend/package.json` 실제 실행 명령
- `npm run start` (`node ./bin/www`)
- `npm run db` / `npm run db:check` (`node db/check.js`)
- `npm run db:migrate` (`node db/migrate-postgres.js`, 안전상 `--apply` 없이 DB 변경 불가)
- `npm run check:syntax` (`node scripts/run-tests.js --syntax`, 백엔드 전체 JS 문법 검사)
- `npm test` (`node scripts/run-tests.js`, 기본 `AI_PROVIDER=mock`, `test/`·`services/`·`scripts/` 전체 테스트 통합 실행)
- `npm run test:pc` (`node scripts/run-tests.js --filter pc-`, PC-FIT 테스트 전용)
- `npm run test:db` (`node --test test/db.test.js test/env.test.js`)
- `npm run test:auth`, `test:member`, `test:smartphone`, `test:recommendation`, `test:upgrade`, `test:gemini-live`
- `npm run pc:sync`, `npm run pc:sync:full` (PC 부품 다나와 가격 동기화 및 카탈로그 반영)
- CI 워크플로: `.github/workflows/backend-ci.yml` (`backend/**` 변경 시 `npm ci` → `npm run check:syntax` → `AI_PROVIDER=mock npm test` 자동 실행)

### 필수 준수 사항
1. **변경 영향 테스트만 실행**: 수정한 모듈에 직접 연결된 테스트 파일만 `node --test <file>`로 실행합니다.
2. **실제 Supabase 쓰기 테스트 금지**: DB 쓰기 테스트는 반드시 격리된 테스트 DB 또는 Mock DB를 사용합니다.
3. **Gemini API 호출 최소화**: 일상 개발·테스트는 `AI_PROVIDER=mock`을 사용하며, 실호출(`test:gemini-live`)은 명시적 승인 시에만 최소 실행합니다.
4. **비밀정보 보호**: `.env` 파일 열람·출력 및 API 키·비밀번호 로깅을 절대 금지합니다.
5. **API 계약 유지**: 프론트엔드 연동 응답 구조를 임의로 변경하지 않습니다.
