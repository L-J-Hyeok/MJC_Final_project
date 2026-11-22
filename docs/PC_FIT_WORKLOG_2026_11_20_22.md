# 기기로움 (Kikirowum) — 조립 PC (`PC-FIT`) 통합 작업 기록서 (2026-11-20 ~ 2026-11-22)

> **작성 목적**: 2026년 11월 20일부터 22일까지 수행한 조립 PC 맞춤 견적(`/pc`, `/api/pc/*`) 통합 개발, 실제 다나와 시세·이미지 연동, Supabase DB 동기화, 초보자 중심 UX 개편, 팀원 최신 커밋(`40d3146`, `6e3576f`) 연동 및 최종 알고리즘/QA 검증 내역을 팀원이 한눈에 파악하고 인수인계·유지보수할 수 있도록 정리한 문서입니다.

---

## 1. 작업 개요 및 핵심 원칙

- **작업 기간**: 2026-11-20 ~ 2026-11-22
- **작업 목표**: 기존 기기로움 6개 제품군(스마트폰·태블릿·노트북·스마트워치·이어폰·스피커)의 코드·디자인·테스트·공용 DB를 전혀 훼손하지 않으면서, 조립 PC 8대 부품 추천 · 12대 호환성 검증 · 동일 기준 벤치마크 비교 · 보유 PC 부품 진단(`KEEP`/`REPLACE`/`CLARIFY`) 기능을 통합 구현
- **보안 및 공용 DB 격리 준수 (`AGENTS.md`)**:
  - `.env` 및 비밀값 일체 비접근·비노출
  - 팀 공용 Supabase PostgreSQL DB에 임의 쓰기/마이그레이션 금지 → 신규 테이블 DDL은 `backend/db/migration-drafts/006-pc-catalog.draft.sql`에 격리 보관
  - 기존 `/compare` 디자인, `/api/*` 계약, `HomeView.vue` / `game-requirements-2026-11-19.json` 회귀 테스트 100% 보존

---

## 2. 일자별 작업 타임라인

### 2026년 11월 20일 (목) — 기반 구축 · 엔진 · API · 프론트엔드 1차 통합

1. **브랜드 파비콘 교체 및 개발 환경 정비**
   - 기본 Vue CLI 파비콘을 기기로움 브랜드 마크(`g.`, `#0077FF`)로 교체 (`front/public/favicon.svg`, `front/public/favicon.ico`, `front/public/index.html`)
   - 외부 참고 저장소(`pc-fit/`, `pc-sources/`)를 `.gitignore`에 등록해 저장소 오염 방지
2. **Step 1 — DB 스키마 초안 격리 및 게임 요구사양 서플리먼트 구축**
   - `backend/db/migration-drafts/006-pc-catalog.draft.sql`: `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations`, `pc_builds` 4개 테이블 PostgreSQL DDL 초안 작성 (팀 합의 전 공용 DB 미적용)
   - `backend/data/pc/pc-game-requirements-supplement.json`: 기존 `game-requirements-2026-11-19.json`을 수정하지 않고 Windows PC 게임 14종의 데스크톱 CPU/GPU 상대성능 지수 및 `high`/`ultra` 티어 보강
3. **Step 2 — 멀티 오픈소스 ETL & 정예 카탈로그/벤치마크 구축**
   - `backend/scripts/build-pc-catalog.js`: `BuildCores OpenDB` 등 오픈소스 하드웨어 스펙 + 국내 인기 부품 데이터를 통합·정규화
   - `backend/data/pc/pc-parts-catalog.json` (8개 카테고리 316개 부품 초기 구축) 및 `backend/data/pc/pc-part-benchmarks.json` (64자 SHA-256 `protocol_key` 기반 271건 실측 벤치마크) 생성
4. **Step 3 & Step 4 — 백엔드 결정적 추천 엔진 및 `/api/pc/*` 라우터 구축**
   - `backend/services/pc/catalog.js`, `backend/services/pc/engine.js`:
     - **12대 물리·전력 호환성 검증** (CPU↔보드 소켓, RAM DDR 규격, 슬롯/최대용량, 쿨러 소켓, 쿨러 냉각성능 vs CPU 최대부스트 전력, 파워 피크 전력 여유율, 12VHPWR 보조전원, 케이스 보드 폼팩터, GPU 길이/두께, 쿨러 높이/라디에이터, 파워 길이, M.2 슬롯 및 내장그래픽 출력 검증)
     - **7차원 동적 가중치 2-Stage Beam Search**: CPU·GPU·RAM·SSD 핵심 조합 탐색 후 12대 호환성 통과 Top 1~3 견적 산출 (내부 점수/가중치는 응답에서 제거)
     - **자연어 + 위저드 하이브리드 파서 (`parsePcNaturalLanguage`)**, **부품 교체 및 연쇄 불일치 일괄 자동수정 (`auto_fix_all`)**, **동일 `protocol_key` 2부품 벤치마크 비교**, **보유 PC 진단 (`KEEP`/`REPLACE`/`CLARIFY`)**, **AI 설명 Validator** 구현
   - `backend/routes/pc.js` 작성 및 `backend/app.js`에 `/api/pc` 마운트 (`16KB` 바디 제한 준수를 위해 경량 `part_ids` 페이로드 채택, 기존 CSRF/Origin 미들웨어 자동 보호)
5. **Step 5 — 프론트엔드 `/pc` 페이지 연결 및 1차 라이브 QA 버그 수정**
   - `front/src/api/pc.js`, `front/src/views/PcBuilderView.vue` 작성 및 `front/src/router/index.js`의 `/pc` 라우트 연결
   - 로컬 서버(`127.0.0.1:3000` · `127.0.0.1:8080`) 실행 후 브라우저 QA에서 발견된 런타임 결함 즉시 수정:
     - 자연어 입력이 기본 위저드 폼 값에 덮어써지던 버그 수정 (`applied_constraints` 반환 및 03단계 UI 동기화)
     - 보유 부품 `KEEP` 고정 상태에서 비보유 부품 교체 시 `0원 · 보유 부품 재사용` 상태가 유실되던 버그 수정 (`keep_owned_part_ids` 유지)
     - 미매칭 진단 부품의 브랜드 중복 표기(`980 980 PRO 1TB`) 수정 및 비교 모달 배경 불투명화

---

### 2026년 11월 21일 (금) — 실제 DB·다나와 실측 연동 · 초보자 UX 개편 · 코드 리뷰 · 최종 QA

1. **실제 Supabase PostgreSQL DB 우선 동기화 연동**
   - `backend/services/pc/catalog.js`에 `ensureDbSynced(db)` 추가:
     - 이미 공용 DB에 구축된 `games` · `game_platforms` · `game_requirements` 테이블에서 **실시간 Windows 공식 요구사양 조회** (`data_source.games: "supabase_db"`)
     - 추후 팀 합의 후 `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations` 테이블이 생성되면 **코드 수정 없이 자동으로 DB 우선 조회로 전환**, 미생성(`42P01`) 시 로컬 정예 카탈로그로 안전 폴백
2. **실제 다나와 최저가 · 상품 코드(`pcode`) · 실물 이미지 일괄 동기화**
   - `backend/scripts/sync-pc-danawa-prices.js` 작성 및 실행 (`danawa-cli` 3.0.0 활용):
     - 기존 추정 가격(예: RTX 5070 90만 원 → 실제 다나와 140.8만 원) 괴리 문제 해결
     - 실제 다나와 최저가, 실제 `danawa_pcode`, 실제 상품 이미지(`img.danuri.io/...`)가 검증된 **122종 부품** 구축 (국내 시판 인기 부품인 삼성전자 DDR5/DDR4, 마이크론 DDR5, 삼성 990 EVO Plus 1TB, SK하이닉스 Gold P31, ASUS H610M-K D4, 마이크로닉스 600W, 앱코 G30, PCCOOLER PALADIN 400, MSI RTX 5060 Ti 등 포함)
     - 이상치(파워 17,000원, 쿨러 13,500원, 500GB SSD 344,990원 리셀러 가격) 및 중복 `danawa_pcode` 정리
     - `engine.js`에서 실제 다나와 가격(`> 0`)이 없는 미매칭 부품은 추천·교체 후보에서 원천 제외
     - 카드의 `다나와 상품 보기` 링크가 통합검색 대신 **실제 상품 상세 페이지(`prod.danawa.com/info/?pcode=...`)**로 직통 연결되도록 개선
3. **초보자 친화적 제품 중심 UI 개편 (AI 티 제거 및 가독성 강화)**
   - `front/src/utils/pcPartVisuals.js` 작성: 8대 부품별 역할 설명(`컴퓨터의 두뇌`, `게임·영상 화질`, `작업 공간(RAM)` 등), 쉬운 한국어 스펙 요약, 실물 이미지 미보유 시 브랜드 포인트 컬러 SVG 폴백 제공
   - `PcBuilderView.vue` 개편:
     - 세로 줄글 목록 → **2열 제품 중심 카드 그리드** + 흰색 실물 상품 이미지 프레임(`referrerpolicy="no-referrer"`)
     - 상단 추천 요약 **간략 보기(2줄) ↔ `상세 이유 보기` 토글** 분리
     - 우측 호환성 검사 **핵심 3줄 요약 ↔ `전체 검사 모두 보기` 토글** 및 `sticky` 고정
     - **`? 부품 역할 쉽게 보기`** 버튼 및 초보자용 8대 부품 역할 설명 팝업 모달 추가
     - 우측 게임 실행 판정 카드에 **실제 비교 수치 근거 1줄**(`메모리 권장 16GB → 현재 16GB · 그래픽 메모리 8GB → 현재 8GB`) 추가
     - 내 PC 부품 진단 탭도 썸네일 + `KEEP · 유지 가능` / `REPLACE · 교체 권장` / `CLARIFY · 모델 확인` 카드 레이아웃으로 통일
4. **시니어 코드 리뷰(`/ponytail-review`) 및 5건 개선**
   - 부품 교체(`POST /api/pc/builds/swap`) 시 `target_games`/`game_tier`를 함께 전달해 게임 실행 판정 배지를 즉시 재계산하도록 수정
   - `backend/routes/pc.js` 상단 공통 `router.use` 미들웨어로 모든 `/api/pc/*` 라우트가 동일한 DB 동기화 상태를 보도록 통합
   - 일시적 DB 오류 시 5분 캐시(`lastDbSyncAt`)가 오염되지 않도록 수정
   - Step 2에서 목표 게임 변경 후 진단 탭 재진입 시 `lastDiagnosedKey` 비교로 자동 재진단
   - 미사용 `formatPartSpec` 함수 삭제
5. **실전 구매자 시뮬레이션 QA 및 7가지 결함 최종 수정**
   - 자연어 `"롤이랑 오버워치"`에서 `리그 오브 레전드` 누락 수정
   - 위저드 `맞춤 8부품 견적 산출` 버튼과 상단 자연어 `바로 견적 산출` 버튼 분리 (잔존 자연어 덮어쓰기 방지)
   - Step 01에서 `사무 · 가정용` 선택 시 기본 게임(`배그`, `사이버펑크`) 자동 해제
   - `메모리 슬롯(1/undefined)` 표기 오류 수정 (`ms.ram_slots || ms.memory_slots || 2`)
   - 사무용 내장그래픽 케이스 안내에서 `(-mm)` 플레이스홀더 제거
   - `예산 소폭 초과 대안`에서 1순위와 동일한 CPU+GPU 중복 추천 및 게이밍 GPU 성능 역행 차단
   - 내 PC 진단 탭의 `REPLACE — 성능 균형 우수` 모순 문구 제거 (`summary_message` 도입) 및 기본 예시 SSD 실재 모델 교체

### 2026년 11월 22일 (일) — 팀원 최신 커밋 연동 · DB 스키마 정합성 · 알고리즘 최종 보정

1. **팀원 최신 `origin/main` (`40d3146`, `6e3576f`) 연동 및 교차 검증**
   - 성용운 팀원의 커뮤니티·관리자 콘텐츠 커밋(`40d3146`, 42개 파일) 및 yechang465-sketch 팀원의 알고리즘·게임 사양 커밋(`6e3576f`, 9개 파일)을 베이스로 안전하게 연동
   - `backend/app.js`에 `/api/pc` 1줄만 추가해 경로·미들웨어 충돌 없이 공존 확인
   - 3대 기능 축(기존 홈·비교·추천 + 팀원 커뮤니티 `/community`, `/news`, `/notices` + 내 `/pc`) 라이브 브라우저 전 구간 교차 점검 통과 (콘솔 에러 0건)
2. **DB 스키마 정합성 및 `CHECK` 제약 일치화**
   - `backend/services/pc/catalog.js`의 `syncCatalogFromDb` SQL이 `006-pc-catalog.draft.sql`에 실제 존재하는 컬럼만 조회하고 `status = 'normal'` 필터를 적용하도록 수정
   - `sync-pc-danawa-prices.js`와 `pc-parts-catalog.json`의 `image_source` 값을 DB `CHECK` 제약과 일치하는 `'danawa_verified'`로 통일하고 단위 테스트 추가
3. **알고리즘 가중치 · 예산 초과 대안 · 이상치 최종 보정**
   - `backend/data/pc/pc-parts-catalog.json`에서 완본체/리셀러 오매칭 CPU(`AMD Ryzen 7 7700X`, 204만 원) 제외 (실제 다나와 최저가 + 실물 이미지 검증 부품 **121종** 확정)
   - `backend/services/pc/engine.js`: `budget_saver`/일반 게이밍에서 44만 원대 Gen5 SSD 과잉 선택을 방지하도록 Stage 1 가중치 보정 (`210만 절약` 169.6만 원, `300만 고사양` `Ryzen 7 7800X3D + RX 9070 XT 16GB` 정석 조합 산출)
   - 모든 용도에서 예산 초과 대안이 현재 1순위 대비 GPU 성능·VRAM이 낮아지는 역행 추천을 차단하고, 요약 문구 괄호 중첩 제거

---

## 3. 사용 기술 및 아키텍처

| 계층 | 사용 기술 / 패턴 | 역할 |
|---|---|---|
| **Frontend** | Vue 3 (`<script setup>`), Vue Router 4, CSS Custom Properties (다크/화이트 테마 연동) | `/pc` 조립 PC 빌더 UI, 2열 카드 그리드, 비교/도움말 모달, 보유 PC 진단 |
| **Backend** | Node.js, Express 4, Sequelize (PostgreSQL 읽기 전용 동기화), 기존 CSRF/Origin/Rate-Limit 미들웨어 | `/api/pc/*` 7개 REST API, 결정적 추천·호환성·진단 엔진 |
| **Data & Price** | `danawa-cli` v3.0.0, BuildCores OpenDB (CC BY-NC-SA 4.0), Supabase PostgreSQL (`games`, `game_requirements`, `owned_devices`) | 실제 다나와 최저가·`pcode`·상품 이미지 동기화 및 공식 게임 요구사양 실시간 조회 |
| **Algorithm** | 2-Stage Beam Search, 7차원 동적 가중치, 12대 물리·전력 호환성 규칙, SHA-256 `protocol_key` 격리 비교 | 서버 주도 결정적 순위 산정, 병목 계산, 연쇄 호환성 자동 수정(`auto_fix_all`) |
| **Testing** | Node.js 내장 `node:test`, `@vue/compiler-sfc`, `@vue/server-renderer`, Vue Custom Renderer, 라이브 브라우저 E2E 시뮬레이션 | 백엔드 단위/통합 테스트, 프론트엔드 SSR/인터랙티브 마운트 테스트, 회귀 테스트 |

---

## 4. 신규 생성 및 수정 파일 목록

### 신규 생성 파일
- `backend/db/migration-drafts/006-pc-catalog.draft.sql` — PC 카탈로그/벤치마크/참고가/견적 4개 테이블 PostgreSQL DDL 초안 (미적용 격리)
- `backend/data/pc/pc-game-requirements-supplement.json` — Windows PC 게임 14종 데스크톱 CPU/GPU 상대성능 지수 보강 데이터
- `backend/data/pc/pc-parts-catalog.json` — 총 324개 부품 카탈로그 (실제 다나와 최저가·`pcode`·실물 이미지 122종 검증 완료)
- `backend/data/pc/pc-part-benchmarks.json` — 271건 SHA-256 `protocol_key` 기반 벤치마크 실측 데이터
- `backend/scripts/build-pc-catalog.js` — 멀티 오픈소스 + 국내 인기 부품 ETL 스크립트
- `backend/scripts/sync-pc-danawa-prices.js` — `danawa-cli` 기반 실제 다나와 최저가·`pcode`·이미지 동기화 스크립트
- `backend/services/pc/catalog.js` — 카탈로그 로더, Supabase DB 우선 동기화(`ensureDbSynced`), `protocol_key` 2부품 비교, 게임 사양 평가
- `backend/services/pc/engine.js` — 12대 호환성, 병목, 자연어 파서, 2-Stage Beam Search 추천, 교체/자동수정, 보유 PC 진단, AI Validator
- `backend/routes/pc.js` — `/api/pc/*` 7개 REST API 라우터
- `backend/test/pc-catalog-step1-2.test.js` — Step 1~2 스키마·카탈로그·벤치마크·게임 서플리먼트 무결성 테스트
- `backend/test/pc-engine.test.js` — 12대 호환성, 추천, 사무용/보유부품 유지, 비교/교체/진단/Validator 단위 테스트
- `backend/test/pc-routes.integration.test.js` — Express 앱 CSRF/Origin 및 `/api/pc/*` 전체 통합 테스트
- `front/src/api/pc.js` — `/api/pc/*` 프론트엔드 API 클라이언트
- `front/src/utils/pcPartVisuals.js` — 8대 부품 SVG 폴백 일러스트, 초보자용 스펙 요약, 선정 이유 생성 헬퍼
- `front/src/views/PcBuilderView.vue` — `/pc` 조립 PC 견적 추천 · 호환성 검사 · 내 PC 진단 메인 화면
- `front/test/pc-builder-ui.test.cjs` — `/pc` 라우터, API 래퍼, SSR 렌더링, 백엔드 엔진 연동 인터랙티브 마운트 테스트
- `front/public/favicon.svg` — 기기로움(`g.`) 벡터 파비콘

### 기존 수정 파일
- `backend/app.js` — `app.use('/api/pc', require('./routes/pc'))` 라우터 1줄 마운트
- `front/src/router/index.js` — `/pc` 경로를 `PcBuilderView.vue`로 연결 (기존 `/recommend`, `/upgrade` 가드 유지)
- `front/public/favicon.ico`, `front/public/index.html` — 브랜드 파비콘 교체
- `.gitignore` — `pc-fit/`, `pc-sources/` 제외 규칙 추가

---

## 5. `/api/pc/*` REST API 요약

| 메서드 및 경로 | 설명 | 주요 입력/특징 |
|---|---|---|
| `GET /api/pc/parts` | PC 부품 검색/목록 조회 | `?category=cpu&q=7800X3D&limit=30`, `data_source` 반환 |
| `POST /api/pc/builds/recommend` | Top 1~3 맞춤 8부품 견적 산출 | 자연어(`text`) 또는 `hard`/`soft` 조건, CSRF/Origin 검증, 분당 15회 Rate Limit |
| `POST /api/pc/compatibility` | 12대 물리·전력 호환성 및 병목 계산 | 경량 `part_ids` 객체 (`< 500B`) |
| `POST /api/pc/builds/swap` | 개별 부품 교체 · 연쇄 자동수정 · 게임 재판정 | `part_ids`, `swap_category`, `direction`/`target_part_id`, `auto_fix_all`, `keep_owned_part_ids`, `target_games` |
| `POST /api/pc/compare` | 동일 `protocol_key` 2부품 벤치마크·가격 비교 | `part_ids: [idA, idB]` (다른 규격 벤치마크 혼합 금지) |
| `GET /api/pc/owned/diagnosis` | 로그인 사용자 `owned_devices` 기반 PC 부품 진단 | 세션 인증 필수(`401`), `?games=...&tier=...` |
| `POST /api/pc/owned/diagnosis` | 게스트/임시 입력 기반 보유 PC 부품 진단 | `owned_devices` 배열(최대 20개), `KEEP`/`REPLACE`/`CLARIFY` 판정 |

---

## 6. 최종 검증 결과 (2026-11-22 기준)

- **백엔드 통합 테스트 (팀원 최신 커밋 + PC-FIT)**: `47/47 PASS` (실패 `0`, 격리 DB 전용 2건 정상 스킵) + PC 단독 `10/10 PASS`
  - `pc-catalog-step1-2.test.js`, `pc-engine.test.js`, `pc-routes.integration.test.js`, `community-details.test.js`, `comment-aliases.test.js`, `editorial-postgres.test.js`, `admin-storage-postgres.test.js`, `game-requirements-engine.test.js`, `catalog-recommendation.test.js`, `catalog-performance-comparison.test.js`
- **프론트엔드 주요 UI 테스트**: `49/49 PASS` (실패 `0`, Python Pillow 미설치 1건 정상 스킵)
  - `pc-builder-ui.test.cjs`, `editorial-ui.test.cjs`, `home-ui.test.cjs`, `compare-ui.test.cjs`, `recommendation-ui.test.cjs` 모두 통과
- **프론트엔드 프로덕션 빌드 (`vue-cli-service build`)**: `DONE Build complete` (컴파일 에러 `0`)
- **라이브 브라우저 3대 기능 축 교차 점검**:
  - `/`, `/community`, `/news`, `/notices`, `/compare`, `/pc`, `/recommend` 전 구간 콘솔 에러 `0`건, 예상치 못한 4xx/5xx `0`건
  - `/favicon.svg`·`/favicon.ico` 로드, 8개 부품 실물 이미지 로드, 다나와 직통 `pcode` 링크, `data_source.games: "supabase_db"`, 자연어/위저드/부품교체/벤치마크비교/내 PC 진단 시나리오 모두 통과

---

## 7. 팀원 인수인계 및 운영 가이드

1. **다나와 시세·이미지 주기적 갱신 방법**:
   ```bash
   node backend/scripts/sync-pc-danawa-prices.js
   ```
   - `danawa-cli`를 통해 `backend/data/pc/pc-parts-catalog.json`의 최저가·`pcode`·이미지를 최신화합니다.
2. **추후 공용 Supabase DB에 PC 테이블 반영 시**:
   - 팀원과 합의 후 `backend/db/migration-drafts/006-pc-catalog.draft.sql`을 정식 마이그레이션(`backend/db/migrations/postgres/`)으로 승격·적용하고 부품 데이터를 적재하면, `backend/services/pc/catalog.js`의 `ensureDbSynced()`가 코드 수정 없이 자동으로 `supabase_db` 모드로 전환됩니다.
3. **로컬 실행 방법**:
   - 백엔드: `cd backend && node ./bin/www` (`http://127.0.0.1:3000`)
   - 프론트엔드: `cd front && npm run serve` (`http://127.0.0.1:8080/pc`)
