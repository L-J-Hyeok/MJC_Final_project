# 기기로움 백엔드 가이드 (`docs/BACKEND.md`)

> **프로젝트**: 기기로움(Gigirowoom) — 6대 IT 기기 통합 탐색·비교·AI 추천 & 조립 PC(`PC-FIT`) REST API 서버  
> **기준 코드**: `backend/` (Node.js 22 + Express 4 + Sequelize 6 + `pg` + Gemini AI)  
> **관련 문서**: [프로젝트 소개 (`README.md`)](../README.md) · [프론트엔드 가이드 (`docs/FRONTEND.md`)](FRONTEND.md) · [데이터베이스 가이드 (`docs/DATABASE.md`)](DATABASE.md)

---

## 1. 백엔드 아키텍처 개요

기기로움 백엔드는 **Node.js + Express (`~4.16.1`)** 기반의 단일 REST API 서버이며, 공용 **Supabase PostgreSQL 17**과 TLS 암호화(`backend/certs/prod-ca-2021.crt`)로 직접 연결됩니다.

```mermaid
flowchart LR
    FE["Vue 3 프론트엔드 (:8080)\n/api 프록시"] --> MW["Express App (:3000)\n보안 헤더 · Request-ID · CSRF · 세션"]
    MW --> RT["13개 도메인 라우터\nroutes/*.js"]
    RT --> ENG["결정적 로컬 엔진\n6대 기기 추천 · 비교 · 업그레이드 · PC-FIT"]
    RT --> AI["AI 어댑터 + 변조 차단 검증기\nGemini / Mock · LRU 캐시"]
    ENG --> DB[("Supabase PostgreSQL 17\n36개 테이블 · RLS")]
    AI -. "자연어 해석 · 설명 생성 전용" .-> ENG
```

| 계층 | 기술 / 모듈 | 담당 역할 |
|---|---|---|
| **HTTP / 미들웨어** | `app.js`, `bin/www`, `http/*` | 보안 헤더(`nosniff`, `DENY`, `HSTS`), `X-Request-Id`, 요청 크기 제한(기본 `16kb`, `/api/pc/builds` `64kb`), PII-safe 구조화 로그, 15분 주기 세션·스테일 작업 정리 |
| **인증 / 보안** | `auth/*` | DB 세션 쿠키(`sid`), `scrypt` 비밀번호 해시, `Origin` + `X-CSRF-Token` 이중 검증, IP/계정 레이트 리밋, `ADMIN_USER_IDS` 기반 관리자 검증 |
| **DB / ORM** | `db/*`, `config/database.js` | Sequelize 6 + `pg` 연결 풀, Supabase CA 인증서 자동 검증, 기본 15개 모델 + 확장 테이블 파라미터 바인딩 쿼리 |
| **도메인 엔진** | `services/*`, `services/pc/*` | 공개 게이트, 6대 기기 가중치 추천/비교/업그레이드(`KEEP`/`REPLACE`/`DEFER`/`CLARIFY`), 조립 PC 8부품 2-Stage Beam Search & 12대 호환성 검사 |
| **AI 어댑터** | `services/ai-adapter.js`, `recommendation-validator.js`, `ai-response-cache.js` | 자연어 의도 파싱 및 설명문 생성(`gemini` / `mock`). **순위·가격·SKU·부품 조합은 100% 서버 결정**, AI 응답 변조 시 즉시 차단·폴백 |

---

## 2. 디렉토리 및 핵심 모듈 구성

### 2-1. 진입점 · 설정 · 인증 (`backend/bin/`, `config/`, `auth/`, `http/`)

| 경로 | 역할 |
|---|---|
| `bin/www` | 포트(`PORT`, 기본 `3000`) 바인딩, 기동 시 DB 연결 검증, 15분 주기 만료 세션 및 스테일 `processing` 정리, Graceful Shutdown |
| `app.js` | 환경변수 로드, 보안 헤더, `ops-metrics` 요청 계측, 13개 라우터 마운트, 표준 에러 코드 매핑(`Cache-Control: no-store`) |
| `config/loadEnv.js` | `backend/.env` 파싱 및 미설정 환경변수 주입 (비밀값 로그 출력 금지) |
| `config/database.js` | PostgreSQL 연결 설정 + `backend/certs/prod-ca-2021.crt` 지문/유효기간 검증 (`DB_SSL=false`는 `NODE_ENV=test` 루프백 전용) |
| `auth/config.js`, `password.js`, `store.js`, `middleware.js`, `require-user.js`, `limiter.js`, `admin.js` | `scrypt(N=131072)` 해시, SHA-256 `sid_hash` DB 세션, CSRF/Origin 검증, 공통 로그인 사용자 검증(`requireUser`), LRU 레이트 리밋, `ADMIN_USER_IDS` 관리자 판별 |
| `http/async-handler.js`, `app-error.js`, `error-handler.js`, `request-abort.js` | 비동기 예외 전달, 공통 에러 생성(`appError`), 표준 API 에러 코드/메시지 일원화, 클라이언트 연결 해제 시 `AbortSignal` 전파 |

### 2-2. 13개 API 라우터 (`backend/routes/`)

| 라우터 | 마운트 경로 | 주요 엔드포인트 및 기능 |
|---|---|---|
| `db-health.js` | `/api/health/db` | `GET /api/health/db` — DB `SELECT 1` 상태 확인 (`200` / `503`) |
| `auth.js` | `/api/auth` | `GET /csrf`, `POST /register`, `POST /login`, `GET /me`, `POST /logout` |
| `member.js` | `/api` | `GET/PUT/DELETE /profile`, `GET /owned-device-options`, `GET/POST/PUT/DELETE /owned-devices` |
| `smartphones.js` | `/api` | `GET /smartphones`, `GET /smartphones/:variantId`, `GET /smartphones/variants/:variantId/price-history`, `POST /recommendation-candidates` |
| `catalog.js` | `/api/catalog` | `GET /categories`, `GET /:category/models`, `/:category/models/:modelId`, `/:category/models/:modelId/skus`, `/:category/models/:modelId/price-history`, `/:category/compare` |
| `compare-personalization.js` | `/api/compare` | `POST /personalized-insights`, `POST /personalized-report` (로그인 사용자 성향 기반 맞춤형 비교 인사이트/리포트) |
| `recommendations.js` | `/api` | `POST /analysis`, `POST /recommendations`, `POST /catalog/:category/recommendation-candidates`, `POST /catalog/:category/recommendations`, `GET/POST /recommendations/conversation`, `GET /recommendations`, `GET/DELETE /recommendations/:id` |
| `upgrade-offers.js` | `/api` | `GET /upgrade-offer`, `PUT /upgrade-offer/state` (보유 기기 3년 경과 업그레이드 알림·스누즈) |
| `pc.js` | `/api/pc` | `GET /parts`, `POST /builds/recommend`, `POST /builds/explain`, `POST /compatibility`, `POST /builds/swap`, `POST /compare`, `GET/POST /owned/diagnosis`, `POST/GET/DELETE /builds/save(d)`, `POST /builds/saved/:id/share`, `GET /builds/shared/:token` |
| `media-reviews.js` | `/api/media-reviews` | `GET /pc`, `GET /device` (기기/PC 리뷰 미디어 검색, 레이트 리밋 적용) |
| `community.js` | `/api` | 커뮤니티 게시글·익명 댓글(`익명 1..N`/`작성자`)·조회/추천·기기 태그·사진 업로드/조회 및 관리자 모더레이션 |
| `admin-candidates.js` | `/api/admin` | `GET /session`, `GET /candidates`, `GET /candidates/:id`, `POST /candidates/:id/review`, `POST /candidates/:id/register` |
| `admin-dashboard.js` | `/api`, `/api/admin` | 공개 공지/뉴스/네비게이션/뉴스사진 조회 + 관리자 대시보드(`/overview`, `/ops-health`, `/activity`, `/users`, `/price-targets`, `/price-snapshot`, `/announcements`, `/editorial`, `/navigation-settings`) |

### 2-3. 핵심 서비스 계층 (`backend/services/`)

- **6대 기기 추천 · 비교 · 업그레이드**:
  - `scoring-utils.js`, `recommendation-ranker.js`, `catalog-recommendation-engine.js`, `catalog-explainer.js`, `budget-alternatives.js`, `profile-preference-alternatives.js` (자연어 1순위 우선 적용 + 성향 불일치 시 접이식 대안 제안), `recommendation-conversation.js`
  - `upgrade-advisor.js`, `catalog-upgrade-advisor.js` (`KEEP` / `REPLACE` / `DEFER` / `CLARIFY` 판정)
  - `catalog-comparison.js`, `compare-personalization.js`, `smartphone-catalog.js`, `smartphone-price-preview.js`, `catalog-price-availability.js`, `price-history.js`, `product-publication.js`, `smartphone-sales-channel.js`
- **검증 성능 · 게임 요구사양**:
  - `smartphone-performance.js`, `catalog-performance.js`, `external-performance.js`, `chipset-performance.js`, `performance-discovery.js`, `game-requirements.js`
- **조립 PC (`services/pc/`)**:
  - `catalog.js` (Supabase `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations`, `games` 조회)
  - `compatibility.js` (12대 물리·전력 호환성 규칙 및 스왑 진단)
  - `engine.js` (7차원 동적 가중치 + 2-Stage Beam Search 8부품 조합 + 예산/게임 적합도 평가)
- **AI · 자연어 · 운영 관측**:
  - `ai-adapter.js` (BAZE 게이트웨이 1차 호출 → Gemini 무료 모델 자동 폴백 + 서킷 브레이커), `ai-mock-adapter.js` (테스트·오프라인용 Mock 어댑터), `ai-prompts.js`, `ai-response-cache.js` (SHA-256 정규화 LRU/TTL + Singleflight), `recommendation-validator.js`, `nl-normalizer.js`, `nl-parser.js`, `ops-metrics.js`
- **콘텐츠 · 커뮤니티 · 관리자 · 가격 동기화**:
  - `editorial-postgres.js`, `editorial-store.js`, `editorial-policy.js`, `community-details.js`, `comment-aliases.js`, `community-photos.js`, `community-photo-image.js`, `community-photo-storage.js`, `news-metadata.js`, `news-photos.js`, `review-media.js`, `product-image-resolver.js`
  - `admin-dashboard.js`, `admin-storage-postgres.js`, `smartphone-candidate-*.js`
  - `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js`, `danawa-seller-prices.js`, `catalog-danawa-price-sync.js`, `catalog-danawa-matcher.js`, `catalog-import.js`, `teammate-catalog-converter.js`

---

## 3. 핵심 알고리즘 및 AI 역할 분리 원칙

### 3-1. 6대 기기 추천 파이프라인 (`Filter → Scorer → Selector`)
1. **조합형 자연어 파싱 & 프롬프트 인젝션 방어**: `nl-normalizer.js` / `nl-parser.js`가 조합형 제약(예산·브랜드·용량·게임·무게 등)과 근사 예산 표현(`정도`/`안팎`/`전후`/`내외` ±8% 쿠션)을 정규화합니다. `ai-adapter.js`는 `detectPromptInjection` / `sanitizeUntrustedTextForPrompt`로 프롬프트 탈옥·SQL·제어문자를 선제 차단합니다.
2. **25축 복합 Hard-Filter 체(Sieve) & 공개 게이트**: 인증·프로필·`hard`(필수)/`soft`(선호) 조건 검증 후 DB에서 공개·검증된 후보(`verified = true`, `is_test = false`)만 조회해 필수 조건과 공식 게임 사양을 단계적으로 필터링합니다.
3. **결정적 로컬 순위 산정 (`Scorer → Selector`)**: 4단계 소비 성향(`budget_saver` / `value` / `balanced` / `premium`)과 사용자 지정 우선순위 모드(`priority_mode`: `ranked` 순번 차등 vs `equal` 균등)를 반영한 가중치에 실측 성능(동일 `protocol_key` 내 정규화)을 결합해 최종 순위(`rank`)를 확정합니다.
4. **예산 소폭 초과 대안**: `RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW` 설정 시 예산 내 결과와 구분해 합리적 대안을 추가 산출합니다.
5. **AI 설명 생성 및 변조 차단 검증**: Gemini(`gemini-3.5-flash-lite` 기본, `gemini-3.6-flash` 허용)는 자연어 파싱과 한국어 설명문 작성만 담당합니다. `recommendation-validator.js`가 `variant_id`/`sku_id`, `rank`, 허용 사유 코드, 수치 근거의 100% 일치를 검증하며, 위반 시 즉시 차단하고 서버 안전 폴백으로 전환합니다.
6. **내부 점수 비노출**: 응답 직전 `stripInternalRankingFields()`로 내부 점수와 가중치를 제거합니다.

### 공통 사용 목적 계약

`services/usage-options.js`의 `USAGES`를 프로필 검증, 스마트폰·공통 카탈로그 추천 검증, AI 응답 스키마·검증에 사용합니다. 기존 `communication`, `video`, `coding`, `gaming`, `camera`, `work`에 `music`, `study`, `fitness`, `creative`를 추가했으며 최대 10개를 중복 없이 허용합니다. 프로필은 1개 이상, 선택 항목인 보유 기기 메타데이터는 0개 이상을 허용합니다.

새 키는 `profiles.common_json.usages`와 추천 입력·스냅샷에 그대로 보존하므로 DB 마이그레이션 없이 기존 프로필과 호환됩니다. 학습·제작 목적은 점수 계산 시 기존 업무용 생산성 기준을 재사용하며, 동일 업무 신호를 중복 가산하지 않습니다. 음악·운동 목적은 상담 문맥으로 전달하되 새로운 음질·건강 정확도 점수를 추정하지 않습니다. `common.mobility`의 기존 휴대성 판단은 유지합니다.

### 제품군별 선호 저장·추천 계약

- 공통 계약은 저장소 루트의 `shared/device-preferences.json`입니다. 프론트엔드 빌드와 백엔드 배포 모두 이 파일을 포함해야 합니다. 서버 구현은 `services/device-preferences.js`에서 검증·제품군 분리·선호 적용을 담당합니다.
- 스마트폰 선호는 기존 `profiles.smartphone_json`에 유지합니다. 다른 5개 제품군은 `profiles.common_json.device_preferences.{tablet,laptop,smartwatch,earbuds,speaker}`에 저장합니다. 신규 컬럼·DB 마이그레이션은 필요 없습니다. 과거 프로필은 새 영역이 없으면 미설정으로 처리합니다.
- `/api/profile`의 기존 `{expected_version, common, smartphone}` 요청 구조를 유지합니다. 서버는 제품군별 필드·enum·양수 범위·단위·최대 3개 중복 없는 우선순위를 검증합니다. 구형 클라이언트가 `common.device_preferences`를 생략하면 이미 저장된 다른 기기 설정을 보존합니다. 명시적 빈 카테고리 `{}`는 해당 기기만 초기화합니다. 기존 버전 충돌 및 스마트폰 내부 `_upgrade_state` 보존 정책도 유지합니다.
- 저장된 브랜드·OS는 해당 제품군 순위 산정의 선택적 기본값입니다. 저장된 선호 브랜드로 후보 선택 풀을 제한하지 않습니다. 확인 가능한 용량·RAM·화면·무게·CPU 계열·GPU 구성·케이스 mm·배터리 시간·센서·GPS·방수·ANC·코덱·전원·연결·치수·출력만 작은 스펙 일치 보조값으로 반영하며, 미확인 사양은 일치로 처리하지 않습니다.
- 저장된 우선순위는 기존 제품군 평가 지표의 비중을 조절합니다. 참고용 항목은 스펙 점수에 반영하지 않습니다. 사용자의 이번 필수 조건·선호·자연어·양보한 항목이 우선이며 선물용 요청에는 개인 기기 선호를 적용하지 않습니다. 저장된 스마트폰 용량을 대화형 상담의 필수 용량으로 자동 승격하던 동작은 제거했습니다.
- AI 분석·설명에는 활성 제품군의 프로필만 전달합니다. 비스마트폰 요청에는 스마트폰 선호를 전달하지 않습니다. 프롬프트 버전은 `kikirowum-nl-v5`로 갱신했으며 전체 프로필이 캐시 키에 포함돼 저장 변경 시 기존 응답을 재사용하지 않습니다.

### 3-2. 조립 PC (`PC-FIT`) 8부품 추천 & 12대 호환성 검증
- **2-Stage Beam Search**: Stage 1에서 `CPU × GPU × RAM × SSD` 상위 조합과 게임 공식 사양(`games` / `game_requirements`)을 선별하고, Stage 2에서 `메인보드 × 쿨러 × 파워 × 케이스`를 결합해 Top-3 견적을 산출합니다.
- **7차원 동적 가중치**: `예산 적합`, `게이밍`, `작업/AI`, `병목 균형`, `발열/소음`, `업그레이드성`, `저장/메모리`에 소비 성향 및 우선순위 배율을 적용합니다.
- **12대 물리·전력 호환성 검사 (`checkBuildCompatibility`)**:
  1. CPU ↔ 메인보드 소켓 (`AM4`/`AM5`/`LGA1700`/`LGA1851`)
  2. RAM ↔ 메인보드 메모리 규격 (`DDR4`/`DDR5`)
  3. RAM 모듈 수·총 용량 ≤ 메인보드 슬롯·최대 용량
  4. 쿨러 ↔ CPU 소켓 브래킷 지원
  5. 쿨러 냉각 성능(TDP) ≥ CPU 전력
  6. 파워 정격 용량 ≥ 시스템 피크 전력 × 안전계수 (`1.2x` 최소 / `1.45x` 권장)
  7. GPU `12VHPWR` 포트 ↔ 파워 ATX 3.x 지원
  8. 케이스 ↔ 메인보드 폼팩터 (`ATX`/`mATX`/`ITX`)
  9. GPU 길이(mm)·두께 ≤ 케이스 허용치
  10. 공랭 쿨러 높이·RAM 간섭 / 수랭 라디에이터 규격 ↔ 케이스 지원
  11. 파워 규격(`ATX`/`SFX`)·길이 ≤ 케이스 챔버
  12. 화면 출력 경로(외장 GPU 없을 시 내장그래픽 필수) + M.2 슬롯 수
- **비동기 2단계 AI 리포트 & 견적 저장/공유**: 견적과 가격을 먼저 반환한 뒤 `/api/pc/builds/explain`으로 비동기 Gemini 리포트를 제공하며, 저장 시(`/api/pc/builds/save`) 서버가 가격·12대 호환성을 재검증해 `pc_builds`에 기록합니다.

### 3-3. 커뮤니티 · 사진 첨부 · 운영 보호 정책
- **속도 및 분량 제한**: 일반 회원은 커뮤니티(`community`)만 작성 가능(뉴스·공지는 관리자 전용). 글 3건/분·댓글 10건/분 제한, 제목 100자·본문 2500자·댓글 1000자, 30분 조회수 중복 방지 및 1인 1추천 제약을 적용합니다.
- **콘텐츠·사진 보안**: `editorial-policy.js`로 금칙어·과도한 URL을 필터링하며, 커뮤니티 사진은 Supabase 비공개 Storage 버킷(`community_photos` 메타 연동)을 거쳐 Express 권한 검증 후 제공합니다.

---

## 4. 자동화 워크플로우 및 운영 스크립트

### 4-1. GitHub Actions (`.github/workflows/`)

| 워크플로우 | 트리거 상태 | 역할 |
|---|---|---|
| `backend-ci.yml` | **활성** (`backend/**` push / PR) | Node 22 환경에서 `npm ci` → `npm run check:syntax` → `AI_PROVIDER=mock npm test` 자동 검증 |
| `refresh-danawa-prices.yml` | **수동 실행 전용** (`workflow_dispatch`, 정기 cron 비활성화) | 6대 기기 다나와 가격 갱신 파이프라인 (`plan` / `live-dry-run` / `apply`, 요청 상한·지연 제한 적용) |
| `refresh-pc-danawa-prices.yml` | **수동 실행 전용** (`workflow_dispatch`, 정기 cron 비활성화) | 조립 PC 8부품 다나와 가격 갱신 파이프라인 (`plan` / `live-dry-run` / `apply`) |

> **가격 자동 수집 정책**: 다나와 보안·약관 이슈 대응을 위해 두 가격 워크플로우의 정기 `schedule` cron은 의도적으로 주석 비활성화되어 있으며, 기존 Supabase DB에 수집된 유효 가격을 유지합니다. 필요 시 GitHub Actions 수동 실행(`workflow_dispatch`)으로 안전하게 점검(`plan`) 또는 갱신할 수 있습니다.

### 4-2. 주요 `npm` 스크립트 (`backend/package.json`)

| 명령 | 용도 |
|---|---|
| `npm run start` | Express API 서버 실행 (`http://127.0.0.1:3000`) |
| `npm run db:check` | 공용 Supabase PostgreSQL 연결·버전·TLS 인증서 상태 확인 |
| `npm run check:syntax` | `backend/` 전체 JS 파일 문법 검사 (`node --check`) |
| `npm test` | 오프라인 백엔드 전체 단위·통합 테스트 실행 (`70`개 테스트 파일, `AI_PROVIDER=mock`) |
| `npm run test:pc` | PC-FIT 전용 테스트 필터 실행 |
| `npm run db:migrate` | 신규 빈 PostgreSQL DB 스키마 적용 CLI (`--apply` 필수, 공용 DB 재실행 금지) |
| `npm run pc:sync` / `pc:sync:full` | 조립 PC 부품 다나와 참고가 보강 동기화 + Supabase 멱등 업서트 |

---

## 5. 환경변수 설정 및 로컬 실행

`backend/.env`에 아래 키를 설정합니다 *(실제 비밀값은 Git에 커밋하지 않습니다)*.

| 변수명 | 필수 여부 | 설명 |
|---|:---:|---|
| `DB_DIALECT`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | 필수 | 공용 Supabase PostgreSQL 접속 정보 (`DB_DIALECT=postgres`, TLS CA 자동 검증) |
| `SESSION_SECRET` | 필수 | 32바이트 이상 랜덤 세션 서명 키 |
| `APP_ORIGIN` | 권장 | 프론트엔드 허용 출처 (기본 `http://127.0.0.1:8080`) |
| `AI_PROVIDER` | 선택 | `gemini` (실제 Gemini 호출) 또는 `mock` (오프라인/테스트용 로컬 응답) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | `gemini` 시 필수 | Google Gemini API 키 및 허용 모델(`gemini-3.5-flash-lite` 기본) |
| `ADMIN_USER_IDS` | 선택 | 관리자 대시보드(`/admin`) 접근이 허용된 `users.id` 쉼표 구분 목록 |
| `PORT` | 선택 | API 서버 포트 (기본 `3000`) |

```bash
cd backend

# 1. 의존성 설치
npm install

# 2. DB 연결 확인
npm run db:check

# 3. 문법 검사 및 전체 테스트
npm run check:syntax
AI_PROVIDER=mock npm test

# 4. API 서버 실행 (http://127.0.0.1:3000)
npm run start
```
