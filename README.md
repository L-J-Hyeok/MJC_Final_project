> 2026-11-22: 소식·댓글·관리자 메뉴·후보 검수 저장을 Supabase에 적용했습니다. 적용 결과·이전·검증 한계는 [CONTENT_STORAGE.md](docs/CONTENT_STORAGE.md)를 확인하세요.

# 기기로움 (Kikirowum)

관리자 기본 화면은 `/admin`이며 기존 test2 운영 대시보드로 통합했습니다. test1 전환 메뉴는 제거했으며 `/admin/test2`의 기존 주소는 조회 조건을 유지해 `/admin`으로 이동합니다.

관리자 대시보드·휴대폰 이야기·IT 뉴스·공지사항 통합 범위, Supabase와 파일 저장 경계, 실행·검증 결과는 [관리자·콘텐츠 통합 기록](docs/ADMIN_CONTENT_INTEGRATION.md)을 참고하세요.

> **AI 기반 개인 성향 맞춤형 IT 기기 추천·비교·업그레이드 컨설팅 플랫폼**

기기로움은 스마트폰 전용 서비스가 아니라, 사용자의 생활 스타일·소비 성향·브랜드 선호·예산과 **현재 보유 중인 기기**를 종합적으로 분석하여 6개 IT 기기 제품군에서 적합한 제품을 추천하고, 객관적인 스펙·가격 비교 및 유지/교체(`KEEP` / `REPLACE` / `DEFER` / `CLARIFY`) 판단을 제공하는 플랫폼입니다.

---

## 1. 프로젝트 소개

### 지원 제품군 (6개 카테고리)
| 코드 | 제품군 | DB 저장 구조 |
|---|---|---|
| `smartphone` | 스마트폰 | 스마트폰 전용 테이블 (`smartphones`, `smartphone_variants`, `price_observations`) |
| `tablet` | 태블릿 | 공통 카탈로그 (`catalog_models`, `catalog_skus`, `catalog_price_observations`) |
| `laptop` | 노트북 | 공통 카탈로그 |
| `smartwatch` | 스마트워치 | 공통 카탈로그 |
| `earbuds` | 무선이어폰 | 공통 카탈로그 |
| `speaker` | 스피커 | 공통 카탈로그 |

*(조립 PC `/pc` 맞춤 견적 · 12대 호환성 · 다나와 참고가 연동도 함께 지원합니다.)*

### 주요 사용자 기능
- **회원가입 · 로그인 · 세션 보안**: DB 세션(`sid` 쿠키), `Origin`/CSRF 토큰 검증, `scrypt` 비밀번호 해시
- **성향 프로필 및 보유 기기 관리**: 자연어 성향 분석 저장, 보유 기기 검색/등록 및 출시일 경과 업그레이드 알림
- **AI 맞춤 제품 추천**: 서버 결정적 점수/순위 산정 + Gemini AI 자연어 의도 분석 및 추천 사유 설명 (예산 소폭 초과 대안 포함)
- **조립 PC 추천 · 호환성 검사 (`/pc`)**: 8부품 조합, 12대 물리·전력 호환성 검사, 보유 PC 부품 진단 및 견적 저장
- **제품 스펙 · 가격 비교 (`/compare`) 및 가격 추이**: 6개 제품군 스펙 비교, 가격 변동 추이 그래프, 다나와 기준 최저가·상품 링크 연동
- **커뮤니티 · 소식 (`/editorial`) 및 관리자 대시보드 (`/admin`)**: 게시글·익명 댓글·추천/조회수 집계, 공지/메뉴 제어, 후보 기기 검수

### 기술 스택
- **Frontend**: Vue 3 (`^3.2.13`), Vuetify 3 (`3.0.0-beta.0`), Vue Router 4, Vuex 4, Vue CLI 5
- **Backend**: Node.js, Express (`~4.16.1`), Sequelize (`6.37.8`), `pg` (`^8.23.1`) / `pg-hstore`
- **Database**: Supabase PostgreSQL (총 35개 운영 테이블 — 기본 15개 + 확장 마이그레이션 `002`~`010` 20개)
- **AI Engine**: Google Gemini API (`gemini-3.5-flash-lite`, `gemini-3.6-flash`) 및 테스트/오프라인용 `mock` 어댑터

### 현재 구현 및 검증 상태
- **완료·검증된 범위**: 실제 팀 Supabase 연동 검증(`GET /api/health/db` 200 OK, 총 35개 테이블 — 기본 15개 + 확장 `002`~`010` 20개, 공개 완제품 190모델·실측 벤치마크 484건·가격 관측 230건), 다나와 CLI 기반 가격 수집·검증·GitHub Actions 순환 자동화 구현(**기본 OFF**), 대표 6개 제품군 1회 실저장 및 DB→API→브라우저 가격·이력 차트 검증 완료, 조립 PC(`/pc`) 12대 호환성·추천·저장 API, 커뮤니티·뉴스·공지·관리자 DB 저장 연동, 격리 PostgreSQL 스키마/시드 검증, 실제 Gemini API(`gemini-3.5-flash-lite`) 검증(HTTP 200, 검증기 통과).
- **미검증·후속 과제**: 실제 팀 Supabase 대상 회원가입·로그인·추천 저장 쓰기 E2E 및 로그인 전용 추천 화면 브라우저 점검, 커뮤니티 사진 첨부(`010` 테이블 적용 완료, `sharp`·Supabase Storage 환경변수 설정 후 활성화), 254개 전체 그룹 가격 최신화 및 다나와 정기 자동 수집 활성화 여부 결정(현재 OFF), `pc:sync` 주기적 가격 재수집 운영.

---

## 2. 개발 환경 준비

팀원이 프로젝트를 내려받아 실행하려면 아래 도구와 권한이 필요합니다.

| 준비 항목 | 확인 및 필요 사항 |
|---|---|
| **Git** | Private 저장소 클론용 |
| **Node.js & npm** | `package.json`에 `"engines"` 필드는 별도 명시되어 있지 않으나, `backend/config/loadEnv.js`가 `node:util`의 `parseEnv`를 사용하므로 **Node.js `v20.12.0` 이상(또는 최신 LTS, 개발 확인 버전 `v26.3.0`)**이 필요합니다. |
| **코드 편집기** | VS Code 등 |
| **GitHub 접근 권한** | Private 저장소(`MJC_Final_project`) 팀원 초대 수락 필요 |
| **Supabase DB 접속정보** | 팀 공용 Supabase PostgreSQL Session Pooler 접속정보(DB 담당자/팀장에게 별도 전달받음) |

### 설치 여부 확인 명령
- **Mac (터미널 / `zsh`)**:
  ```bash
  git --version
  node -v
  npm -v
  ```
- **Windows (PowerShell)**:
  ```powershell
  git --version
  node -v
  npm -v
  ```

---

## 3. GitHub 프로젝트 클론

GitHub Private 저장소 초대를 수락한 뒤, Mac 터미널 또는 Windows PowerShell에서 원하는 작업 폴더로 이동해 클론합니다.

```bash
git clone https://github.com/L-J-Hyeok/MJC_Final_project.git
cd MJC_Final_project
```

---

## 4. 폴더 구조

```text
MJC_Final_project/
├── AGENTS.md                 # AI 에이전트 공통 작업 규칙 및 보안 격리 기준
├── README.md                 # 팀원 온보딩 및 설치·실행 안내서
├── backend/
│   ├── app.js                # Express 앱, 16kb JSON 제한, /api 미들웨어 및 라우터 마운트
│   ├── bin/www               # HTTP 서버 진입점 (DB 연결 성공 시 기본 포트 3000 오픈)
│   ├── auth/                 # 세션, CSRF/Origin 검증, scrypt, 관리자(ADMIN_USER_IDS)
│   ├── certs/                # Supabase 공식 공개 CA 인증서 (prod-ca-2021.crt)
│   ├── config/               # 환경변수 로더(loadEnv.js), DB·TLS 설정(database.js)
│   ├── routes/               # auth, member, smartphones, catalog, recommendations 등 API 라우터
│   ├── services/             # 로컬 추천 엔진, AI 어댑터, 검증기, 업그레이드·비교·가격 처리
│   ├── db/                   # Sequelize 모델, PostgreSQL 연결(connection.js)·진단(check.js)·DDL
│   ├── data/                 # 공식 제품 시드 JSON 4종 및 런타임 참조 JSON
│   ├── scripts/              # PostgreSQL 시드 복구 및 카탈로그 Import CLI
│   └── test/                 # 백엔드 단위·통합 테스트
├── front/
│   ├── public/               # index.html, 제품 대표 이미지(images/products, images/official)
│   ├── src/                  # Vue 3 SPA (views, components, api, router, store, utils, design)
│   ├── test/                 # 프론트엔드 SSR/UI 테스트 (.cjs)
│   └── vue.config.js         # 개발 서버(127.0.0.1:8080) 및 /api -> 127.0.0.1:3000 프록시
└── docs/                     # BACKEND.md, FRONTEND_INTEGRATION.md, DB_SCHEMA.md, DESIGN_SYSTEM.md 등
```

---

## 5. 백엔드 설치

프로젝트 루트에서 `backend` 폴더로 이동해 패키지를 설치합니다.

```bash
cd backend
npm install
```

*(참고: `backend/package-lock.json`이 포함되어 있으므로 버전을 엄격히 고정해 재설치할 때는 `npm ci`도 사용할 수 있습니다. 처음 설치하는 경우에는 `npm install`을 권장합니다.)*

---

## 6. Supabase 연결 설정 (로컬 `backend/.env` 작성)

> **중요**: Supabase Dashboard에 팀원으로 초대받는 것과, 로컬 Express 백엔드가 PostgreSQL DB에 직접 연결하는 것은 **별개**입니다. Express 서버가 실행되려면 각 팀원의 PC에 `backend/.env` 파일이 있어야 합니다.

### 환경설정 파일 생성
`backend/.env.example`을 복사해 `backend/.env`를 만든 뒤 팀원 각자가 직접 값을 입력합니다.

- **Mac**:
  ```bash
  cp backend/.env.example backend/.env
  ```
- **Windows (PowerShell)**:
  ```powershell
  Copy-Item backend\.env.example backend\.env
  ```
- **Windows (CMD)**:
  ```cmd
  copy backend\.env.example backend\.env
  ```

### 환경변수 목록 (실제 코드 기준)
> **주의**: Supabase 대시보드의 프로젝트 HTTPS URL(`https://...supabase.co`)이 아니라, **PostgreSQL Session Pooler 호스트**(`...pooler.supabase.com`)와 포트 `5432`를 입력해야 합니다.

| 변수명 | 설명 | 입력 형식 / 기본값 | 필수 여부 |
|---|---|---|---|
| `DB_DIALECT` | 데이터베이스 종류 | `postgres` | 필수 |
| `DB_HOST` | Supabase PostgreSQL Session Pooler 호스트 | 예: `aws-0-...pooler.supabase.com` | 필수 |
| `DB_PORT` | PostgreSQL 포트 | `5432` | 필수 |
| `DB_NAME` | 데이터베이스 이름 | 예: `postgres` | 필수 (`영문/숫자/_`만 허용) |
| `DB_USER` | PostgreSQL 접속 사용자명 | Pooler 사용자명 | 필수 |
| `DB_PASSWORD` | PostgreSQL 접속 비밀번호 | DB 담당자로부터 별도 전달 *(Git/채팅 업로드 금지)* | 필수 |
| `DB_SSL` | TLS 사용 여부 | 미설정 시 `rejectUnauthorized: true` 자동 적용 (`false`는 `NODE_ENV=test` 루프백 전용) | 선택 |
| `SESSION_SECRET` | 세션 서명 비밀키 | 32바이트 이상 무작위 문자열 *(팀원 개별 생성)* | 백엔드 기동 시 필수 |
| `APP_ORIGIN` | 프론트엔드 허용 Origin | 미설정 시 개발 모드에서 `:3000` 및 `:8080` 로컬 Origin 자동 허용 | 선택(운영 시 필수) |
| `TRUST_PROXY_LOOPBACK` | 로컬 역방향 프록시 신뢰 | `true` 또는 `false` | 선택 |
| `AI_PROVIDER` | AI 어댑터 모드 | `gemini` 또는 `mock` (API 키 없이 테스트 시 `mock`) | 선택 (기본 `gemini`) |
| `GEMINI_API_KEY` | Google Gemini API 키 | Google AI Studio 발급 키 *(Git/채팅 업로드 금지)* | `AI_PROVIDER=gemini` 시 필수 |
| `GEMINI_MODEL` | 사용할 Gemini 모델 | `gemini-3.5-flash-lite` (기본) 또는 `gemini-3.6-flash` | 선택 |
| `RECOMMENDATION_MAX_BUDGET_OVERRUN_KRW` | 예산 초과 대안 상한(원) | 양의 정수 (예: `100000`) | 선택 |
| `UPGRADE_SNOOZE_DAYS` | 업그레이드 알림 유예 일수 | 양의 정수 | 선택 |
| `ALLOW_DEVELOPMENT_PRICES` | 개발용 참고가 폴백 허용 | `true` 또는 `false` | 선택 |
| `ADMIN_USER_IDS` | 관리자 권한 `users.id` 목록 | 쉼표 구분 64비트 양의 정수 ID *(프로세스 환경변수로 주입)* | 선택 |

> **보안 경고**: DB 비밀번호, `GEMINI_API_KEY`, `SESSION_SECRET` 및 `backend/.env` 파일은 절대 GitHub, `README`, 팀 채팅방에 올리지 마세요. DB 담당자는 향후 팀원용 최소 권한 접속 계정 분리를 검토해 운영하는 것을 권장합니다.

---

## 7. TLS 인증서 자동 적용

- `backend/config/database.js`는 Supabase 호스트(`*.pooler.supabase.com` 또는 `db.*.supabase.co`) 접속 시 저장소에 포함된 **`backend/certs/prod-ca-2021.crt`**를 자동으로 읽어 `pg` 드라이버의 `ssl.ca`에 전달하고 **`rejectUnauthorized: true`**로 호스트명 및 CA 인증서를 검증합니다.
- 따라서 팀원이 Mac이나 Windows에서 **`NODE_EXTRA_CA_CERTS`를 수동으로 설정할 필요가 없습니다.**
- `backend/certs/prod-ca-2021.crt`는 DB 비밀번호가 아닌 **공개 CA 검증 인증서**이므로 저장소에 함께 포함되어 있어야 하며, 인증서 파일이 누락(`DB_TLS_CA_MISSING`)되거나 유효하지 않으면(`DB_TLS_CA_INVALID`) 보안을 위해 연결이 실패합니다.

---

## 8. DB 연결 확인

`backend/` 폴더에서 아래 명령으로 Supabase PostgreSQL 연결만 읽기 전용으로 점검합니다.

```bash
cd backend
npm run db:check
```

정상 연결 시 아래와 유사한 출력이 나타나며 종료 코드 `0`으로 끝납니다.

```text
=== Supabase PostgreSQL 연결 성공 ===
DB_CONNECTION_OK (POSTGRES)
SELECT 1 RESULT: 1
DATABASE VERSION: PostgreSQL ...
SSL ENABLED: true
```

- **연결 실패 시 확인 순서**:
  1. `backend/.env` 파일이 존재하는지, `DB_PASSWORD` 등 필수 값이 비어 있지 않은지 확인
  2. `DB_HOST`가 HTTPS URL이 아닌 Session Pooler 호스트인지, `DB_PORT=5432`, `DB_DIALECT=postgres`인지 확인
  3. `backend/certs/prod-ca-2021.crt` 파일이 누락되거나 수정되지 않았는지 확인

---

## 9. 백엔드 실행

`backend/` 폴더에서 서버를 실행합니다.

```bash
cd backend
npm run start
```

- 기본 포트는 **`3000`**입니다. (`backend/bin/www`가 DB 연결 성공 후 포트 `3000`을 엽니다.)
- **서버가 실행된 터미널 창은 닫지 말고 그대로 유지**해야 합니다.
- 브라우저 또는 API 도구로 아래 URL을 열어 `{"data":{"database":"connected"}}` (`HTTP 200`)가 나오면 백엔드가 정상 동작 중입니다.
  - `http://localhost:3000/api/health/db` (또는 `http://127.0.0.1:3000/api/health/db`)

---

## 10. 프론트엔드 실행

**새 터미널 창을 하나 더 열어** 프로젝트 루트(`MJC_Final_project`)에서 실행합니다.

```bash
cd front
npm install
npm run serve
```

*(참고: `front/package-lock.json`이 있으므로 `npm ci`도 가능하지만, 기본 설치는 `npm install`을 권장합니다.)*

- 프론트엔드 개발 서버 기본 포트는 **`8080`**입니다.
- 브라우저 접속 주소: **`http://localhost:8080`** 또는 **`http://127.0.0.1:8080`**
- `front/vue.config.js`가 `/api`로 시작하는 모든 요청을 `http://127.0.0.1:3000` 백엔드로 자동 프록시하므로, **백엔드(`:3000`)와 프론트엔드(`:8080`) 터미널 두 개가 동시에 켜져 있어야** 정상 동작합니다.

---

## 11. 최초 실행 확인 체크리스트

1. GitHub Private 저장소 클론 (`git clone ...`)
2. 백엔드 패키지 설치 (`cd backend && npm install`)
3. `backend/.env` 생성 및 Supabase 접속정보·`SESSION_SECRET` 입력
4. DB 연결 검사 (`npm run db:check` → `DB_CONNECTION_OK` 확인)
5. 백엔드 서버 실행 (`npm run start`, 터미널 유지)
6. 새 터미널에서 프론트 패키지 설치 (`cd front && npm install`)
7. 프론트 개발 서버 실행 (`npm run serve`, 터미널 유지)
8. 브라우저에서 `http://localhost:8080` 접속
9. `/compare` 등에서 6개 제품군 목록 조회 확인
10. 추천(`/recommend`) 및 비교(`/compare`) 화면 접근 확인

> **쓰기 테스트 주의**: 팀 공용 Supabase DB에 데이터를 생성하는 **회원가입 · 프로필 저장 · 보유 기기 등록 · 추천 이력 생성** 테스트는 팀 관리자의 사전 승인을 받은 경우에만 진행하세요.

---

## 12. 자주 발생하는 오류와 해결 방법

| 문제 / 오류 코드 | 증상 | 가능한 원인 | 확인 방법 | 해결 방법 |
|---|---|---|---|---|
| **`npm` 명령을 찾을 수 없음** | `command not found: npm` 또는 인식 불가 | Node.js 미설치 또는 PATH 미등록 | `node -v` 실행 | Node.js LTS(`v20.12.0` 이상) 설치 후 새 터미널 열기 |
| **`npm install` 실패** | 패키지 설치 중 네트워크/권한 오류 | 네트워크 차단, 구버전 Node.js | `node -v` 및 오류 메시지 확인 | Node.js 버전 확인 후 해당 폴더(`backend` 또는 `front`)에서 재실행 |
| **`node_modules` 미설치** | `Cannot find module '...'` | `npm install`을 안 했거나 루트에서 실행함 | `backend/node_modules`, `front/node_modules` 존재 여부 확인 | `backend/`와 `front/` 폴더 각각에서 `npm install` 실행 |
| **Private 저장소 `clone` 실패** | `Repository not found` / `Permission denied` | GitHub 팀원 초대 미수락 또는 다른 계정 로그인 | GitHub 웹사이트에서 저장소 열람 가능 여부 확인 | 초대 수락 후 GitHub 로그인/자격증명 재확인 |
| **`DB_CONNECTION_FAILED`** (`DB_CONFIG_INVALID` / `DB_UNAVAILABLE`) | `db:check` 실패(종료 코드 1) 또는 서버 미기동 | `backend/.env` 누락, 비밀번호 오타, `DB_HOST`에 HTTPS URL 입력 | `backend/.env`의 `DB_HOST`, `DB_PORT=5432`, `DB_DIALECT=postgres`, `DB_PASSWORD` 점검 | Session Pooler 호스트와 정확한 DB 비밀번호 입력 후 `npm run db:check` 재실행 |
| **`DB_TLS_CA_MISSING`** | `DB_TLS_CA_MISSING: backend/certs/prod-ca-2021.crt` | CA 인증서 파일 누락 | `backend/certs/prod-ca-2021.crt` 파일 존재 확인 | 저장소에서 누락된 인증서 파일 복구 |
| **`DB_TLS_CA_INVALID`** | `DB_TLS_CA_INVALID` 오류 | 인증서 파일 변형/손상 또는 유효기간 만료 | `backend/certs/prod-ca-2021.crt` 무결성 확인 | 저장소 원본 인증서로 복구(또는 만료 시 DB 담당자 갱신본 반영) |
| **DB 접속 인증 실패** | `password authentication failed` 성격의 연결 실패 | 잘못된 `DB_USER` 또는 `DB_PASSWORD` | 팀장/DB 담당자에게 전달받은 계정 정보 대조 | `backend/.env`의 `DB_USER`/`DB_PASSWORD` 수정 |
| **프론트는 열리지만 API 실패** | 화면은 뜨지만 데이터 조회 시 네트워크 오류 | 백엔드(`:3000`) 미실행 또는 DB 연결 실패로 종료됨 | 백엔드 터미널 상태 및 `http://localhost:3000/api/health/db` 확인 | 백엔드 터미널에서 `npm run start` 정상 실행 상태 유지 |
| **`CSRF_INVALID` (`403`)** | 로그인/저장 등 변경 요청 시 403 반환 | `APP_ORIGIN`에 없는 주소/포트 접속, 또는 쿠키/CSRF 토큰 불일치 | 브라우저 주소창(`localhost:8080` 또는 `127.0.0.1:8080`)과 `backend/.env` `APP_ORIGIN` 확인 | `http://localhost:8080` 또는 `http://127.0.0.1:8080`으로 접속하고 새로고침 후 재시도 |
| **`3000` / `8080` 포트 충돌** | `EADDRINUSE` 오류로 서버 종료 | 이미 다른 터미널이나 프로그램이 3000/8080 포트 점유 | Mac: `lsof -i :3000` / Windows: `netstat -ano \| findstr :3000` | 기존 실행 프로세스 종료 후 다시 실행 |
| **Windows · Mac 환경 차이** | 명령어/환경변수 문법 오류 | PowerShell에서 `cp` 또는 `VAR=val npm start` 등 Unix 문법 사용 | 사용 중인 셸(PowerShell/CMD/zsh) 확인 | 본 문서 6절의 PowerShell(`Copy-Item`, `$env:VAR="val"`) 문법 사용 |

---

## 13. 팀 공동 개발 주의사항

1. **공용 Supabase 단일 DB 공유**: 모든 팀원이 하나의 Supabase PostgreSQL 프로젝트(총 35개 운영 테이블 — 기본 15개 + 확장 `002`~`010` 20개)를 공유합니다. DB 변경은 다른 조원에게도 즉시 영향을 미칩니다.
2. **무단 마이그레이션 · 시드 · 쓰기 테스트 금지**: 공용 DB에는 이미 스키마와 데이터가 구축되어 있으므로 `npm run db:migrate -- --apply`나 `migrate-*-postgres.js`를 임의로 재실행하지 말고, 공용 DB 대상으로 통합 쓰기 테스트(`RUN_ISOLATED_DB_TESTS=1` 등)를 실행하지 마세요.
3. **비밀파일 업로드 금지**: `backend/.env`와 API 키·DB 비밀번호는 절대 GitHub에 커밋하지 마세요.
4. **작업 전 최신 코드 확인**: 작업 시작 전 GitHub 저장소의 최신 변경사항을 먼저 확인하세요.
5. **AI 규칙 및 비교 화면 디자인 유지**:
   - AI 협업·보안·테스트 규칙은 [AGENTS.md](AGENTS.md)를 참고하세요.
   - 기기 비교 화면(`/compare`)은 [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md)에 정의된 기존 팀 디자인을 그대로 유지합니다.
6. **관리자 권한 및 추천 원칙**:
   - 관리자 권한(`/admin`)은 `ADMIN_USER_IDS`에 명시 승인된 사용자 ID만 허용되며, 일반 회원가입으로는 자동 획득할 수 없습니다.
   - 추천 점수와 순위는 서버에서 결정하며 내부 점수를 화면에 노출하지 않고, 없는 가격·사양을 임의로 생성하지 않습니다.

---

## 14. 주요 문서 안내

### 완제품 DB 데이터 관리 및 보강

스마트폰·노트북·태블릿·스마트워치·무선이어폰·스피커의 데이터 수집, 모델·SKU 매칭, 완제품 실측 벤치마크 검증·오차 허용 기준, 보강 이력 및 보류 현황(Track B 등)은 [`docs/DEVICE_DATA_MANAGEMENT.md`](docs/DEVICE_DATA_MANAGEMENT.md)를 참고하세요. DB 관련 데이터를 수집하거나 등록·정정하는 조원 및 AI 에이전트는 작업 전에 반드시 이 문서를 확인해야 합니다. *(이 문서는 백엔드 구조와 DB 스키마를 설명하는 `docs/BACKEND.md`, `docs/DB_SCHEMA.md`를 대체하지 않으며, 완제품 DB 데이터 운영·보강에 관한 상세 기준 문서입니다.)*

### 기기 DB·가격 데이터 관리

기기로움 서비스의 6개 제품군(스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커) 가격 조회·수집·이력 관리 및 자동화 정책은 아래 통합 문서에서 관리합니다.

- **가격 조회·수집·이력 구조**:
  - 기존 `danawa-cli` 기반 수집·매칭 파이프라인(`backend/scripts/refresh-danawa-prices.js`, `danawa-price-matcher.js`, `catalog-danawa-price-sync.js`)으로 국내 신품·자급제·SKU 구성을 검증한 참고가격만 Supabase(`price_observations`, `catalog_price_observations`)에 누적 `INSERT`합니다.
  - 기존 관측 이력은 덮어쓰거나 삭제하지 않고 시계열 추이(`/price-history`, `PriceTrendChart.vue`)에 활용합니다.
  - **24시간 신선도 및 보존 정책**: 24시간을 초과한 관측값은 최신 확정 판매가로 취급하지 않고 수집 시각이 명시된 과거 참고가격으로 유지하며, 수집 실패 시에도 기존 마지막 정상 관측 이력을 그대로 보존합니다.
  - 대표 6개 제품군 각 1개 SKU 대상 승인된 1회 실저장(신규 6건 누적, `MacBook Air 13 (M5)` `id=126` 오매핑 `status='invalid'` 정정) 및 DB→API→웹페이지·2포인트 이력 차트 검증을 완료했습니다(254개 전체 그룹 일괄 최신화는 미실행).
- **GitHub Actions 가격 자동화 상태 (현재 기본 OFF)**:
  - 워크플로 [`.github/workflows/refresh-danawa-prices.yml`](.github/workflows/refresh-danawa-prices.yml)에 매일 09:17 KST(`17 0 * * *`) 순환 갱신(요청 간격 15초, 동시 요청 1개, 실행당 최대 40회, `403`/`429` 즉시 중단, `actions/cache@v4` 순환 상태 유지)이 구현되어 있습니다.
  - **현재 자동 가격 갱신은 OFF 상태**이며, 단일 GitHub Repository Variable **`PRICE_AUTO_REFRESH_ENABLED`**(기본값/미설정 = `false`)로만 제어합니다. 향후 이용 조건 확인 후 해당 변수만 `true`로 변경하면 예약 실행이 활성화됩니다.
  - 수동 실행(`workflow_dispatch`)은 자동 갱신 OFF 상태에서도 가능하며 **`plan`**(기본, 외부 요청·DB 쓰기 없음) / **`live-dry-run`**(DB 쓰기 없음) / **`apply`**(별도 승인 참조값 필수) 모드로 엄격히 분리되어 있습니다.

- [기기 DB·가격 데이터 통합 관리 가이드](docs/DEVICE_DATA_MANAGEMENT.md)
  - 6개 제품군의 기기 DB·실측 성능(433건)·가격 관측 이력(230건) 현황
  - 스마트폰 색상 무관 `capacity_common` 매칭 및 노트북 CPU·GPU·RAM·SSD 검증 규칙
  - 24시간 유효기간·만료 참고가격 유지·수집 실패 폴백 정책
  - GitHub Actions 254개 그룹 순환 갱신(기본 OFF) 및 수동 실행 절차
  - 대표 6개 제품군 실저장·`id=126` 정정 및 날짜별 작업 이력

### 기타 기술 문서

| 문서 | 역할 |
|---|---|
| [AGENTS.md](AGENTS.md) | AI 에이전트 공통 개발 규칙 및 보안·격리 지침 |
| [docs/BACKEND.md](docs/BACKEND.md) | 백엔드 구조, 파일별 역할, API 명세, 수정 가이드 |
| [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md) | 프론트엔드 화면별 API 연동 및 비교 디자인 유지 가이드 |
| [docs/DB_SCHEMA.md](docs/DB_SCHEMA.md) | Supabase PostgreSQL 35개 운영 테이블(기본 15개 + 확장 20개) 및 보안·복구 가이드 |
| [docs/DATA_COLLECTION_GUIDE.md](docs/DATA_COLLECTION_GUIDE.md) | 6개 제품군 데이터 수집 규격, CSV 작성, Import 절차 |
| [docs/CATALOG_FIELD_MAP.md](docs/CATALOG_FIELD_MAP.md) | 6개 제품군 DB 컬럼·`JSONB`·추천/비교/업그레이드 엔진 매핑 |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | 기기 비교 화면 기존 팀 디자인 보존 기준 |
