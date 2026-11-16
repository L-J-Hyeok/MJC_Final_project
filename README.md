# 기기로움 (Kikirowum)

> **AI 기반 개인 성향 맞춤형 IT 기기 추천·비교·업그레이드 컨설팅 플랫폼**

기기로움은 사용자의 생활 스타일, 소비 성향, 브랜드 선호, 예산, 그리고 **현재 보유 중인 기기**를 종합적으로 분석하여 적합한 IT 기기를 추천하고 객관적인 사양·가격 비교 및 유지/교체(`KEEP` / `REPLACE` / `DEFER` / `CLARIFY`) 판단을 제공하는 웹 서비스입니다.

---

## 1. 프로젝트 소개

### 지원 제품군 (6개 카테고리)
| 코드 | 제품군 | DB 구조 |
|---|---|---|
| `smartphone` | 스마트폰 | 스마트폰 전용 테이블 (`smartphones`, `smartphone_variants`, `price_observations`) |
| `tablet` | 태블릿 | 공통 카탈로그 (`catalog_models`, `catalog_skus`, `catalog_price_observations`) |
| `laptop` | 노트북 | 공통 카탈로그 |
| `smartwatch` | 스마트워치 | 공통 카탈로그 |
| `earbuds` | 무선이어폰 | 공통 카탈로그 |
| `speaker` | 스피커 | 공통 카탈로그 |

*(참고: `/pc` 조립 PC 추천 경로는 향후 확장용 플레이스홀더(`PlaceholderView.vue`)로만 등록되어 있습니다.)*

### 주요 사용자 기능
1. **회원가입 · 로그인 · 세션 보안**: CSRF 토큰 및 `Origin` 검증, `scrypt` 비밀번호 해시, DB 세션 기반 인증
2. **성향 프로필 관리**: 자연어 입력 기반 소비 성향·용도·선호 브랜드 분석 및 프로필 저장
3. **보유 기기 관리 및 업그레이드 알림**: 보유 기기 등록, 출시일 경과 여부 판단 및 유지/교체 제안
4. **AI 맞춤 제품 추천**: 서버 결정적 점수/순위 산정 + Gemini AI 자연어 의도 분석 및 추천 사유 설명 (예산 소폭 초과 대안 포함)
5. **제품 스펙·가격 비교**: 6개 제품군 스펙 비교 및 다나와 기준 최저가·상품 링크 연동
6. **관리자 후보 검수 (`/admin`)**: 관리자 이메일 권한 기반 신규 기기 후보 조회·승인

### 기술 스택
- **Frontend**: Vue 3 (`^3.2.13`), Vuetify 3 (`3.0.0-beta.0`), Vue Router 4, Vuex 4, Vue CLI 5
- **Backend**: Node.js, Express (`~4.16.1`), Sequelize (`6.37.8`), `pg` (`^8.23.1`) / `pg-hstore`
- **Database**: Supabase PostgreSQL (운영 테이블 15개)
- **AI Engine**: Google Gemini API (`gemini-3.5-flash-lite`, `gemini-3.6-flash`) 및 오프라인/테스트용 `mock` 어댑터

---

## 2. 현재 구현 상태

> 아래 구분은 실제 검증을 마친 범위와 아직 팀원이 이어서 검증·개발해야 할 범위를 명확히 나눈 것입니다.

### 완료된 구현 및 검증 완료 항목
- **실제 팀 Supabase 읽기 전용 검증 완료**:
  - `GET /api/health/db` → `HTTP 200` (`{"data":{"database":"connected"}}`)
  - 15개 운영 테이블 생성 및 카테고리 마스터 6건, 제품 모델·SKU·가격 데이터 695건 적재 확인
  - 프론트엔드 개발 서버(`:8080`) API 프록시를 통한 6개 제품군 목록·상세·비교 조회 API 연동 확인
- **격리 PostgreSQL 검증 완료**:
  - `users`, `sessions`, `profiles`, `owned_devices`, `recommendations` 등 읽기/쓰기 스키마 및 마이그레이션 호환성 검증
- **실제 Gemini API 1회 검증 완료**:
  - `gemini-3.5-flash-lite` 호출 `HTTP 200`, JSON 파싱 및 `validateRecommendationOutput()` 통과, 입력 사양/예산/브랜드 일치 확인 (총 1,345 토큰)
- **핵심 단위 테스트 정비**:
  - PostgreSQL 마이그레이션 가드(`db.test.js`), 성능 측정 단위(`smartphone-performance.test.js`), 판매처 가격(`danawa-seller-prices.test.js`) 검증 통과

### 미검증 또는 조원이 이어서 개발·검증할 항목
- **실제 팀 Supabase 대상 쓰기 E2E 흐름 미검증**: 회원가입 → 로그인 → 프로필 저장 → 보유 기기 등록 → 추천 생성/이력 저장의 실운영 DB 쓰기 시나리오는 아직 별도 E2E 검증이 필요합니다.
- **Windows 환경 로컬 실행 미검증**: 현재까지 Mac 환경에서만 서버 기동 및 프록시 연동이 확인되었습니다.
- **다나와 실시간 가격 주기적 재수집 운영**: 현재 DB에 적재된 가격 관측치는 이관 시점 스냅샷이며, 주기적 재수집 운영 정책은 팀 협의가 필요합니다.
- **조립 PC 추천 (`/pc`)**: 현재 안내 화면(`PlaceholderView.vue`) 상태이며 추후 확장 기능입니다.
- **일부 레거시 MySQL 테스트 보류**: `common-catalog.mysql.test.js`, `danawa-price-integration.test.js`, `smartphone-registration-isolated.test.js`는 PostgreSQL 통합 테스트로 대체되기 전까지 검증 공백 방지를 위해 보류되어 있습니다.

---

## 3. 프로젝트 구조

```text
final_project_team/
├── AGENTS.md                 # AI 협업 규칙 및 보안 격리 진입점
├── README.md                 # 팀원 온보딩 및 실행 안내서 (현재 문서)
├── backend/
│   ├── app.js                # Express 앱 엔트리포인트 (미들웨어, 라우터 마운트)
│   ├── bin/www               # HTTP 서버 실행 스크립트 (기본 포트 3000)
│   ├── auth/                 # 세션, CSRF, scrypt 비밀번호, 관리자 권한, 요청 제한
│   ├── config/               # 환경변수 로더(loadEnv.js) 및 DB 설정(database.js)
│   ├── routes/               # Express API 라우터 (auth, member, catalog, smartphones, recommendations 등)
│   ├── services/             # 추천 엔진, AI 어댑터, 순위·검증기, 업그레이드 분석, 가격 처리
│   ├── db/                   # Sequelize 연결·모델, PostgreSQL 스키마 및 마이그레이션 실행기
│   ├── data/                 # 공식 제품 시드 JSON(4종) 및 런타임 참조용 JSON
│   ├── scripts/              # Supabase PostgreSQL 시드 복구 및 카탈로그 Import CLI
│   └── test/                 # 백엔드 단위·통합 테스트
├── front/
│   ├── public/               # 정적 HTML 및 제품 대표 이미지 (images/products, images/official)
│   ├── scripts/              # 공식 렌더 이미지 처리 유틸리티
│   ├── src/                  # Vue 3 SPA (views, components, api, router, store, utils, styles)
│   ├── test/                 # 프론트엔드 SSR 및 UI 테스트 (.cjs)
│   └── vue.config.js         # 개발 서버(127.0.0.1:8080) 및 /api 프록시 설정
└── docs/                     # 설계, DB 스키마, 데이터 수집 표준, 필드 매핑 문서 및 CSV 템플릿
```

---

## 4. 주요 파일 안내

| 파일 경로 | 역할 | 수정이 필요한 상황 |
|---|---|---|
| `backend/app.js` | Express 미들웨어, JSON 크기 제한, `/api/*` 라우터 마운트 | 신규 API 라우터 추가, 전역 에러 처리/CORS/요청 제한 조정 시 |
| `backend/routes/recommendations.js` | AI 추천 요청, 대화 흐름, 추천 이력 조회·저장 API | 추천 API 입력/응답 스키마 변경, 추천 흐름 확장 시 |
| `backend/services/ai-adapter.js` | Gemini API 호출, 프롬프트 구성, `mock` 어댑터 분기 | 허용 모델 목록, 프롬프트, AI 응답 파싱 규칙 조정 시 |
| `backend/services/budget-alternatives.js` | 예산 소폭 초과 대안 후보 추출 (`RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW`) | 예산 초과 대안 허용 폭·선정 조건 변경 시 |
| `backend/db/connection.js` | Sequelize 인스턴스 싱글톤, PostgreSQL 버전 검증(`13+`) | DB 연결 풀 옵션, 타임아웃, 모델 등록 방식 변경 시 |
| `front/src/router/index.js` | Vue Router 경로 정의 및 인증 가드(`requiresAuth`) | 신규 화면 추가, 접근 권한(로그인 필수 여부) 변경 시 |
| `front/vue.config.js` | 프론트 개발 서버(`127.0.0.1:8080`) 및 `/api` → `127.0.0.1:3000` 프록시 | 백엔드 포트 변경, 웹팩/개발 서버 설정 조정 시 |

*(각 계층의 상세 API 계약 및 연동 방법은 추후 작성될 `docs/BACKEND.md` 및 `docs/FRONTEND_INTEGRATION.md`에서 다룰 예정입니다.)*

---

## 5. 팀원 로컬 실행

### 사전 준비
- **Node.js** (프로젝트 개발 기준 `v26.3.0`에서 확인됨, 최신 LTS 권장) 및 **npm**
- 백엔드 실행 전 `backend/.env` 파일이 로컬에 준비되어 있어야 합니다. (`backend/.env.example` 참고)

### 1) 의존성 설치
저장소 루트에서 `backend/`와 `front/` 각각의 의존성을 설치합니다.

```bash
cd backend
npm install

cd ../front
npm install
```

### 2) 백엔드 실행 (`backend/package.json`)
`backend/package.json`의 실제 실행 스크립트는 다음과 같습니다.
- `npm run start` (`node ./bin/www`): 기본 포트 `3000`에서 Express API 서버 기동
- `npm run db` / `npm run db:check` (`node db/check.js`): Supabase PostgreSQL 연결 및 버전 읽기 전용 점검
- `npm run db:migrate` (`node db/migrate-postgres.js`): 안전 가드가 적용된 PostgreSQL 스키마 실행기 (옵션 없이는 중단)

> **TLS 인증서 자동 적용 (Mac · Windows 공통)**:
> 백엔드는 Supabase 호스트 접속 시 저장소 내 공개 CA 인증서(`backend/certs/prod-ca-2021.crt`)를 자동 로드하여 `pg` `ssl.ca` + `rejectUnauthorized: true` 검증을 수행합니다. 팀원이 별도로 `NODE_EXTRA_CA_CERTS`를 설정할 필요 없이 Mac과 Windows 모두 바로 `npm run db:check` 및 `npm run start`를 실행하면 됩니다.

```bash
cd backend
npm run start
```

### 3) 프론트엔드 실행 (`front/package.json`)
`front/package.json`의 실제 실행 스크립트는 다음과 같습니다.
- `npm run serve` (`vue-cli-service serve`): `http://127.0.0.1:8080`에서 Vue 개발 서버 기동
- `npm run build` (`vue-cli-service build`): 프로덕션 빌드

```bash
cd front
npm run serve
```

### 4) API 프록시 및 백엔드 헬스체크
- 프론트엔드(`http://127.0.0.1:8080`)로 들어오는 `/api/...` 요청은 `front/vue.config.js` 프록시 설정에 의해 자동으로 `http://127.0.0.1:3000` 백엔드로 전달됩니다.
- 브라우저 또는 `curl`로 아래 경로를 호출해 `{"data":{"database":"connected"}}` (`HTTP 200`)가 반환되면 백엔드·DB·프록시가 모두 정상입니다.
  - 백엔드 직접 확인: `http://127.0.0.1:3000/api/health/db`
  - 프론트 프록시 경유 확인: `http://127.0.0.1:8080/api/health/db`

### Mac과 Windows 실행 시 차이점
| 항목 | Mac (`zsh` / `bash`) | Windows (`PowerShell` / `CMD`) |
|---|---|---|
| 환경변수 파일 복사 | `cp backend/.env.example backend/.env` | `copy backend\.env.example backend\.env` (CMD) 또는 `Copy-Item` (PowerShell) |
| 경로 표기 | `/` 사용 | `\` 또는 `/` (Node.js 코드 내부는 `path.join` 사용으로 호환) |
| 임시 환경변수 실행 | `AI_PROVIDER=mock npm run start` | PowerShell: `$env:AI_PROVIDER="mock"; npm run start` |
| 브라우저 Origin 주의 | `http://127.0.0.1:8080`과 `http://localhost:8080`은 다른 Origin으로 취급됨. `backend/.env`의 `APP_ORIGIN`과 브라우저 주소창 호스트(`127.0.0.1` 권장)를 반드시 일치시켜야 CSRF/로그인 요청이 통과함. | 동일 |

---

## 6. 환경변수 안내

실제 API 키·DB 비밀번호·세션 시크릿은 절대 저장소에 포함하지 않으며, 각 팀원이 `backend/.env.example`을 복사해 로컬 `backend/.env`에 직접 입력해야 합니다. 아래는 소스 코드(`backend/config/`, `backend/auth/`, `backend/services/`)에서 참조하는 주요 환경변수 이름입니다.

### Supabase PostgreSQL 연결
- `DB_DIALECT`: `postgres`
- `DB_HOST`: Supabase PostgreSQL 호스트 (세션 풀러 호스트)
- `DB_PORT`: `5432`
- `DB_NAME`: 데이터베이스 이름 (예: `postgres`)
- `DB_USER`: Supabase 접속 사용자명
- `DB_PASSWORD`: Supabase DB 비밀번호 *(팀원 개별 입력)*
- `DB_SSL`: 기본값 TLS 강제(`rejectUnauthorized: true`, Supabase 접속 시 `backend/certs/prod-ca-2021.crt` 자동 검증). `false` 설정은 `NODE_ENV=test` 및 루프백(`127.0.0.1`, `::1`) 환경에서만 허용

### 서버 · 인증 · 관리자
- `PORT`: 백엔드 포트 (기본값 `3000`)
- `NODE_ENV`: `development` 또는 `production`
- `SESSION_SECRET`: 32바이트 이상 무작위 문자열 *(팀원 개별 생성)*
- `APP_ORIGIN`: 프론트엔드 브라우저 Origin (로컬 개발 시 `http://127.0.0.1:8080` 등 접속 주소와 일치)
- `TRUST_PROXY_LOOPBACK`: 역방향 프록시 신뢰 여부 (`true` / `false`)
- `ADMIN_USER_IDS`: `/api/admin` 접근을 허용할 관리자 `users.id` (64비트 양의 정수) 목록 *(일반 회원가입으로는 관리자 권한을 얻을 수 없으며, 명시적으로 승인된 ID만 허용)*

### AI 및 추천 정책
- `AI_PROVIDER`: `gemini` 또는 `mock` (테스트·오프라인 시 `mock`)
- `GEMINI_API_KEY`: Google Gemini API 키 *(팀원 개별 입력)*
- `GEMINI_MODEL`: 허용 모델명 (`gemini-3.5-flash-lite` 기본값, 또는 `gemini-3.6-flash`)
- `RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW`: 예산 초과 대안 허용 상한(원 단위 양의 정수, 예: `100000`)
- `UPGRADE_SNOOZE_DAYS`: 업그레이드 알림 유예 기간(일)
- `ALLOW_DEVELOPMENT_PRICES`, `ALLOW_DANAWA_REFERENCE_PRICES`: 개발/참고 가격 폴백 플래그

---

## 7. 공용 DB 구조 및 사용 주의사항

### 공용 DB 현황
- **연결 구조**: `Vue 3 → Express → PostgreSQL` 직접 연결 방식을 사용하며, Supabase Data API는 비활성화되어 있습니다. 따라서 PostgreSQL 직접 연결을 위해 팀원 각자의 로컬 `backend/.env`에 별도 DB 접속 인증정보 설정이 필요합니다. (`backend/certs/prod-ca-2021.crt`는 공개 CA 인증서로 비밀값이 아니며, 향후 CA 갱신 시 저장소를 통해 배포됩니다.)
- **DBMS**: Supabase PostgreSQL (팀 공용 DB 1개를 전체 팀원이 공유)
- **운영 테이블 (총 15개)**:
  - 사용자/서비스(5): `users`, `sessions`, `profiles`, `owned_devices`, `recommendations`
  - 스마트폰 전용(4): `smartphones`, `smartphone_variants`, `price_observations`, `smartphone_performance_measurements`
  - 공통 카탈로그(6): `catalog_categories`, `catalog_models`, `catalog_price_groups`, `catalog_skus`, `catalog_price_observations`, `catalog_admin_events`
- **적재된 공식 데이터**:
  - **카테고리 마스터**: **6건** (`catalog_categories`)
  - **제품 모델 · SKU · 가격 데이터**: **695건**
    - 스마트폰 전용: 모델 `53`건 + 옵션 `352`건 + 가격 `93`건 = `498`건 (`backend/data/smartphones.json`, `smartphone_variants.json`, `price_observations.json`)
    - 공통 카탈로그(5개 제품군): 모델 `64`건 + SKU `77`건 + 가격 `56`건 = `197`건 (`backend/data/common-catalog-teammate-8-2-5.json`)

> [!CAUTION]
> **팀 공용 Supabase DB 주의사항**:
> 팀 공용 Supabase에는 이미 15개 테이블 스키마와 695건+6건의 데이터가 구축되어 있습니다.
> **일반적인 `git clone` 후 로컬 실행 과정에서는 마이그레이션(`db:migrate -- --apply`)이나 시드 스크립트(`migrate-*-postgres.js`)를 절대 다시 실행하지 마세요.**

### 기존 팀 공용 DB 연결 vs 별도 신규 DB 재구축 구분
1. **일반 팀원 (기존 팀 공용 DB에 연결해 개발하는 경우)**:
   - `backend/.env`에 공용 Supabase 접속 정보 입력 → `npm run db:check`로 연결 확인 → 바로 `npm run start` 및 `front`의 `npm run serve` 실행.
2. **새 빈 PostgreSQL DB를 처음부터 구축하는 경우 (재구축/격리 테스트 전용)**:
   - `backend/db/migrations/postgres/001-supabase-schema.sql` 적용: `npm run db:migrate -- --apply`
   - 스마트폰 498건 시드 복구: `node scripts/migrate-smartphones-postgres.js`
   - 공통 카탈로그 197건 시드 복구: `node scripts/migrate-common-catalog-postgres.js`

---

## 8. 개발 시 주의사항

1. **실제 제품 데이터 임의 생성 금지**: 공식 출처나 DB에 없는 스펙·가격·모델을 추측으로 채우지 말고, 확인 불가 항목은 `null`로 유지합니다.
2. **추천 점수는 서버에서 계산**: 후보 필터링, 점수 산정, 순위 결정은 서버(`recommendation-ranker.js`, `catalog-recommendation-engine.js`)가 수행합니다.
3. **Gemini는 자연어 분석·설명 지원**: AI는 사용자 의도 파싱과 추천 이유 설명에만 관여하며, 서버가 확정한 순위·가격·ID를 임의로 바꾸지 않습니다.
4. **내부 점수 노출 금지**: API 응답 및 프론트엔드 화면에 내부 가중치나 산출 점수를 노출하지 않습니다.
5. **가격 미보유 시 임의 추정 금지**: 유효한 가격 관측치가 없는 제품은 가격을 추정하지 않고 안내 정책(`price_status` 등)을 따릅니다.
6. **기존 API 계약 유지**: 프론트-백엔드 연동 중인 `/api/*` 응답 형식을 임의로 깨뜨리지 않습니다.
7. **DB 스키마 변경 시 팀원 협의**: 공용 Supabase 스키마를 공유하므로 테이블·컬럼 변경 전 반드시 팀원 합의 후 마이그레이션을 작성합니다.
8. **비밀키 Git 업로드 금지**: `.env`, API 키, DB 비밀번호, 연결 문자열은 절대 커밋하지 않습니다.

---

## 9. 문서 안내

| 문서 | 역할 및 상태 |
|---|---|
| [AGENTS.md](AGENTS.md) | AI 에이전트 작업 규칙 및 보안·격리 진입점 *(유지 중)* |
| [docs/BACKEND.md](docs/BACKEND.md) | 백엔드 API 명세, 인증/CSRF 보안 계약, 추천·가격·TLS 정책 안내 |
| [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md) | 프론트엔드 라우팅, 상태 관리, 비교 디자인 유지 원칙, API 연동 가이드 |
| [docs/DB_SCHEMA.md](docs/DB_SCHEMA.md) | Supabase PostgreSQL 15개 운영 테이블 구조 및 보안·복구 가이드 |
| [docs/DATA_COLLECTION_GUIDE.md](docs/DATA_COLLECTION_GUIDE.md) | 조원용 제품 데이터 수집 규격, CSV 작성, Import 절차 |
| [docs/CATALOG_FIELD_MAP.md](docs/CATALOG_FIELD_MAP.md) | 6개 제품군 DB 컬럼·`JSONB`·추천/비교/업그레이드 엔진 매핑 기준 |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | 기기 비교 화면 기존 팀 디자인 보존 기준 문서 |
