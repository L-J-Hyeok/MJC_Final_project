# 기기로움 (Kikirowum) — 추천·성능·비교·게임 사양 알고리즘 개발 현황 및 인계 문서

> 최종 갱신: 2026-11-19  
> 대상: 백엔드 AI 자연어 분석·추천·업그레이드·기기 비교 알고리즘 및 프론트엔드 연동

---

## 0. 한눈에 보는 현재 상태

> [!TIP]
> **알고리즘·API·비교 UI 코드 작업은 모두 완료되었습니다.**  
> 현재 남아 있는 작업은 **팀 협의 후 공용 DB 테이블 2개 생성**과 **데이터 담당 조원의 실측/게임 사양 데이터 적재**입니다.  
> 두 테이블 모두 미존재 시 안전 폴백(`[]`)이 적용되어 있어, 테이블 생성 전에도 기존 추천·업그레이드·비교 기능은 오류 없이 정상 동작합니다.

| 구분 | 항목 | 상태 | 비고 |
|---|---|---|---|
| **완료** | 자연어 파싱·부정어·충돌·4단계 소비 성향·한국형 페르소나 | 완료 | [nl-parser.js](../backend/services/nl-parser.js), [ai-adapter.js](../backend/services/ai-adapter.js), [recommendation-validator.js](../backend/services/recommendation-validator.js) |
| **완료** | 6개 전 제품군 실측 성능 평가 & 업그레이드(`REPLACE`) 연동 | 완료 | [catalog-performance.js](../backend/services/catalog-performance.js), [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) |
| **완료** | 개인화 배제 4분류 객관적 기기 비교 API 및 `/compare` UI | 완료 | `기기 1 우세 / 기기 2 우세 / 동등 / 비교 불가` 배지 + 실측 비교 표 ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 유지) |
| **완료** | 알고리즘 전 구간 심층 점검(버그 수정·품질 개선·리팩토링) | 완료 | `excluded_brands`, `exclude_foldable`, `value_focus`, `nl-parser.js` 순환참조 제거 등 |
| **완료** | 게임 최소·권장·상급 사양 평가 및 추천·예산 초과 대안 연동 | 완료 | [game-requirements.js](../backend/services/game-requirements.js), [GAME_REQUIREMENTS_GUIDE.md](GAME_REQUIREMENTS_GUIDE.md) 기준 |
| **대기** | 공용 Supabase DB 신규 테이블 2개 생성 (팀 협의 후 1회 실행) | 보류 | `003-game-requirements.sql` *(병합 대기)*, [004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql) |
| **대기** | 실제 성능 실측 점수 & 게임 공식 사양 데이터 DB 등록 | 조원 작업 | DB 적재 완료 시 별도 코드 수정 없이 즉시 추천·업그레이드·비교에 반영 |
| **대기** | 격리 DB(`RUN_ISOLATED_DB_TESTS=1`) 실 통합 검증 | 배포 전 | 위 테이블·데이터 준비 후 1회 실행 |

---

## 1. 전체 알고리즘 파이프라인 구조

```mermaid
flowchart TD
    A["사용자 자연어 입력 (예: '사이버펑크 권장 사양 200만원 이하 노트북')"] --> B["1단계: 자연어 파싱 · 부정어 · 페르소나 · 게임 타이틀 추출 (nl-parser.js / game-requirements.js)"]
    B --> C["2단계: AI 분석 & 원문 대조 사후 검증 · 논리충돌/미지원 차단 (ai-adapter.js / recommendation-validator.js)"]
    C --> D["3단계: 다턴 상담 및 확정 조건 전달 (RecommendView / recommendation-conversation.js)"]
    D --> E["4단계: Hard 필수 필터 + 게임 OS 호환 차단 (smartphone-catalog / catalog-recommendation-engine)"]
    E --> F["5단계: 소비 성향 4단계 + 실측 성능 + 게임 적합도 서버 랭킹 · 업그레이드 판정"]
    F -->|후보 있음| G["6단계: AI 설명 생성 & 사실 무결성 2차 검증 (실패 시 서버 폴백)"]
    F -->|후보 없음| H["예산 초과 대안 산출 (budget-alternatives.js, 게임 OS/실측 조건 유지) + 병목 완화 질문"]
    G --> I["Top 3 추천 결과 + 객관적 근거 · 게임 적합성 · 실측 성능 반환"]
```

---

## 2. 지금까지 완료한 작업 내역

### 2.1 자연어 분석 · 4단계 소비 성향 · 페르소나 · RecSys 고도화
- **예산·수치 다중 파싱 (`Stage 1`)**: 범위(`100~150만원`), 만원대/초·중·후반(`80만원대`, `100만원 초반`), 한글 수사(`백오십만원`), 구어체(`안팎/언더`), 과거 구매가 마스킹, RAM(`64기가`)·저장용량(`1테라`)·무게(`g`/`kg`)·주사율(`Hz`) 분리 추출
- **부정문·논리 충돌·미지원 조건 방어 (`Stage 2~3`)**:
  - 브랜드·OS·용도·폼팩터 부정어(`아이폰 말고`, `레노버 빼고`, `중국 브랜드 제외`, `폴더블 말고`, `게임 안 해`)를 사후 검증으로 강제 반영해 LLM 환각 차단
  - 브랜드-OS 모순(`삼성만 + iOS`, `갤럭시폰 + 애플워치`), 초저가 vs 고사양 충돌 질문 생성 및 DB 미지원 필수 조건(`SD카드`, `3.5mm 단자`, `물리 듀얼 SIM` 등) 차단
- **소비 성향 4단계 스펙트럼 (`Step A~B`)**:
  - `budget_saver`(최저가 우선) / `value`(성능·카메라 가성비 효율) / `balanced`(균형) / `premium`(저가 보너스·무게 감점 없이 순수 하드웨어 최상위, 동급 사양 시 합리적 가격 우선)
- **암묵적 페르소나 & 한국형 실생활 맥락 (`Step C`, `Stage 5~6`)**:
  - 효도폰, 콘서트 직캠, 구체적 게임 타이틀, 배달 내비, 독서실/출퇴근(`require_anc: true`), 대학생 과제, 굿노트/프로크리에이트(`require_pen: true`), 개발자 툴(`도커`/`Xcode`), 한컴/관공서(`windows`), 러닝(`require_gps: true`), 수영/캠핑(`require_water_resistance: true`), 선물 요청 시 개인 생태계 격리
- **RecSys 정규화 & 정직성 강화**:
  - 결측치 인플레이션 보정(`0.78 + 0.22 * coverageRatio`), 아웃라이어 로그 스케일링(`normalizeOutlierScale`), 휴대성/대화면 양방향 크기 점수, 5% 미만 무게·배터리 차이 과대 포장 금지(업그레이드 `cautions` 분리), `no_match` 실제 탈락 원인 건수 집계

### 2.2 하드웨어 실측 성능 평가 & 전 제품군 객관적 기기 비교 확장
- **공통 카탈로그 실측 성능 엔진 신설** ([catalog-performance.js](../backend/services/catalog-performance.js), [chipset-performance.js](../backend/services/chipset-performance.js)):
  - 태블릿·노트북·스마트워치·무선이어폰·스피커 5개 제품군 검증 실측 성능 정규화·조회·비교·점수화
  - `protocol_key`에 `evidence_kind`(`device_measured` vs `chipset_reference`)와 `graphics_api`(`metal`/`vulkan`/`opencl`/`dx12`/`cuda`)를 포함해 서로 다른 기준의 혼합 비교 원천 차단
  - 노트북·태블릿 CPU/GPU, 전 제품군 `battery_runtime`, 이어폰 `anc_attenuation`을 동일 프로토콜 검증 시에만 랭킹에 블렌딩 *(실측 0건 시 기존 랭킹 100% 불변)*
  - 업그레이드 판단([catalog-upgrade-advisor.js](../backend/services/catalog-upgrade-advisor.js))에서 동일 프로토콜 `device_measured` +10% 이상 향상 시 객관적 교체(`REPLACE`) 근거 반영 (`chipset_reference` 단독은 참고 주의 문구로 분리)
- **개인화 배제 4분류 객관적 기기 비교 & `/compare` UI 확장**:
  - [catalog-comparison.js](../backend/services/catalog-comparison.js), [catalog.js](../backend/routes/catalog.js): 프로필·예산·성향을 완전 배제하고 항목별 4분류 우세 판정(`a_leads`/`b_leads`/`leader`/`tie`/`not_comparable`)과 `performance_comparisons` 제공 *(기존 `higher_sku_ids` 호환 유지)*
  - 스마트폰 망원 카메라(`telephoto_cameras`) 배열·문자열 혼재 버그 수정, 단순 화소 수 단독 화질 우세 판정 금지, 동일 시험 조건 확인된 `battery_hours`만 우세 판정
  - [CatalogComparison.vue](../front/src/components/CatalogComparison.vue), [SpecComparison.vue](../front/src/components/SpecComparison.vue): [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 디자인을 유지하면서 상세 비교표에 `기기 1 우세 / 기기 2 우세 / 동등 / 비교 불가` 배지 및 하단 **하드웨어 실측 성능 비교** 섹션 추가
- **데이터 수집 규격서 확정**: [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) 작성 완료

### 2.3 알고리즘 전 구간 심층 점검 (버그 수정 · 업그레이드 · 리팩토링)
- **버그 수정**:
  1. 비스마트폰 브랜드 제외 부정어(`레노버 빼고`, `중국 브랜드 말고` 등)가 실제 후보 필터에서 제외되도록 `hard.excluded_brands` (`BRAND_EXCLUDED`) 백엔드·프론트·완화 질문 전체 연결
  2. 공통 카탈로그 `soft.value_focus`(`performance`/`camera`) 가중치·예산 효율 반영, `feature_preference` 선호 미지정 시 `0` 처리(지정 시 `+0.08` 부스트), `budget_limit_met` 및 폴백 `profile_refs` 보강
  3. 스마트폰 `mockAnalyze`에서 예산 무제한(`budget_unlimited`) 시 불필요한 예산 질문 제거
- **품질 업그레이드**:
  1. 스마트폰 `priorities`에 `'camera'` 포함 시 체급 가중치(`storage`/`display`/`battery`) 분산 반영
  2. 스마트폰 `"플립/폴드 말고"` 요청 시 `hard.exclude_foldable` (`FOLDABLE_EXCLUDED`) 실제 필터 적용
  3. 공통 카탈로그 `priorities` 순위별 차등 계수(`[1.0, 0.72, 0.48, ...]`) 적용 및 `premium` 노트북·태블릿 휴대성 미요청 시 무게 감점 완화
- **리팩토링**:
  - 순수 자연어 파서·부정어·충돌·성향·페르소나 및 공통 유틸(`isGiftQuery`, `isFoldableModel`, `parseWaterResistanceRank`)을 [nl-parser.js](../backend/services/nl-parser.js)로 분리해 `recommendation-validator.js`의 런타임 순환 `require('./ai-adapter')` 9곳과 중복 정규식 제거 (`ai-adapter.js` re-export로 호환 100% 유지)

### 2.4 게임 최소·권장·상급 사양(Game Requirements) 추천 연동
- **평가 엔진 신설** ([game-requirements.js](../backend/services/game-requirements.js)):
  - 자연어에서 게임 타이틀 24종(최대 5개 표준 `slug`)과 목표 등급(`minimum`/`recommended`/`high`/`ultra`) 추출 (`배그`→PC `pubg-battlegrounds` / 모바일 `pubg-mobile` 자동 분기, `롤체`↔`롤` 오탐 방지)
  - `public.games` + `game_platforms` + `game_requirements(is_current = TRUE)` 조회 및 테이블 미존재(`42P01`/`ER_NO_SUCH_TABLE`/`42703`) 시 `[]` 폴백
  - `verified`/`partial` 사양만 정량 평가하고 `unverified`/`unpublished`는 추정 금지(`score: null`), Apple 비공개 RAM(`ram_gb === null`)은 `unknown` 보존, `console_only`·미지원 OS는 `unsupported_platform` 처리
- **추천·업그레이드·예산 초과 대안 전 경로 연결**:
  - 자연어 게임 언급 시 `gaming` 페르소나 자동 활성화 및 `soft.target_games`/`soft.game_tier` 검증·전달 (`nl-parser.js`, `ai-adapter.js`, `recommendation-validator.js`, `smartphone-catalog.js`, `RecommendView.vue`)
  - 미지원 OS 후보는 `GAME_PLATFORM_UNSUPPORTED`로 제외(예: 발로란트 요청 시 macOS 제외)하고 완화 질문에 안내 포함
  - 검증된 게임 적합도(`game_fit`)를 랭킹 가중치(스마트폰 `0.22`, 공통 카탈로그 `0.24`)에 블렌딩하고 응답에 `game_compatibility` 및 장·단점 요약 문구 반영
  - `no_match` 발생 시 **예산 초과 대안(`budget_alternatives`)** 경로([recommendations.js](../backend/routes/recommendations.js))에도 `gameRequirements`와 실측 성능을 전달해 미지원 OS 기기 유입 차단
- **마이그레이션 번호 정리**: 가이드의 `003-game-requirements.sql`과 충돌하지 않도록 성능 테이블 마이그레이션을 [004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql)로 번호 재정렬

---

## 3. 주요 변경·신규 파일 요약

| 영역 | 파일 | 역할 |
|---|---|---|
| **신규 백엔드 서비스** | [nl-parser.js](../backend/services/nl-parser.js) | 자연어 예산·수치·부정어·충돌·성향·페르소나 파싱 및 공통 유틸 |
| | [catalog-performance.js](../backend/services/catalog-performance.js) | 5개 제품군 실측 성능 정규화·조회·동일 프로토콜 비교·점수화 |
| | [game-requirements.js](../backend/services/game-requirements.js) | 게임 타이틀/등급 추출, 공식 요구 사양 조회, 기기 정량 적합성 평가 |
| **핵심 백엔드 엔진** | [ai-adapter.js](../backend/services/ai-adapter.js), [recommendation-validator.js](../backend/services/recommendation-validator.js) | AI 스키마·프롬프트 동기화 및 사후 검증·보정 |
| | [recommendation-ranker.js](../backend/services/recommendation-ranker.js), [smartphone-catalog.js](../backend/services/smartphone-catalog.js) | 스마트폰 필터링·4단계 소비 성향·실측·게임 적합도 랭킹 |
| | [catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js), [catalog-comparison.js](../backend/services/catalog-comparison.js), [catalog-upgrade-advisor.js](../backend/services/catalog-upgrade-advisor.js) | 5개 공통 카탈로그 추천·객관 비교 4분류·실측 업그레이드 판정 |
| | [recommendations.js](../backend/routes/recommendations.js), [catalog.js](../backend/routes/catalog.js), [catalog-models.js](../backend/db/catalog-models.js) | 추천·업그레이드·예산 초과 대안·비교 API 라우트 및 Sequelize 모델 |
| **프론트엔드** | [RecommendView.vue](../front/src/views/RecommendView.vue), [recommendations.js](../front/src/api/recommendations.js) | `spending_intent`/`value_focus`/`excluded_brands`/`target_games`/`game_tier` 전달 |
| | [CatalogComparison.vue](../front/src/components/CatalogComparison.vue), [SpecComparison.vue](../front/src/components/SpecComparison.vue) | 4분류 객관 우세 배지 및 동일 프로토콜 실측 성능 비교 표 |
| **마이그레이션·문서** | [004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql) | 공통 카탈로그 실측 성능 테이블 DDL *(공용 DB 적용 보류)* |
| | [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) | 데이터 담당 조원용 전 제품군 성능 수집·등록 규격서 |
| **신규 테스트** | [catalog-performance-comparison.test.js](../backend/test/catalog-performance-comparison.test.js), [game-requirements-engine.test.js](../backend/test/game-requirements-engine.test.js) | 실측 성능·객관 비교·알고리즘 점검·게임 요구 사양 단위 테스트 |

---

## 4. 검증 결과 및 테스트 실행 명령어

### 4.1 최신 자동화 검증 결과 (2026-11-19 기준)
- **백엔드 영향 범위 전체 테스트 (10개 파일)**: **73/73 통과** *(실패 0, 격리 DB 전용 2건 정책 SKIP)*
- **프론트엔드 영향 범위 테스트 (3개 파일)**: **39/39 통과** *(실패 0, Python Pillow 미설치 1건 SKIP)*
- **라우트·서비스 모듈 로딩 스모크 체크**: **통과 (`ROUTES_OK`)**

### 4.2 테스트 실행 명령어
```powershell
# 1. 백엔드 추천·랭킹·성능·비교·업그레이드·게임 사양 전체 단위 테스트 (73/73)
cd backend
node --test test/game-requirements-engine.test.js test/catalog-performance-comparison.test.js test/recommendation.test.js test/smartphone-ranking.test.js test/catalog-recommendation.test.js test/budget-alternatives.test.js test/upgrade.test.js test/upgrade-flow.test.js test/smartphone-performance.test.js test/external-performance.test.js

# 2. 백엔드 라우트 로딩 체크
node -e "require('./routes/recommendations'); require('./routes/catalog'); require('./services/game-requirements'); console.log('ROUTES_OK');"

# 3. 프론트엔드 추천·비교·통합 카탈로그 UI 테스트 (39/39)
cd ../front
node --test test/recommendation-ui.test.cjs test/compare-ui.test.cjs test/unified-catalog.test.cjs
```

### 4.3 실제 Supabase DB(6개 제품군) 읽기 전용 시연 기준 결과 (참고)

| 제품군 | 입력 자연어 | 엔진 해석 (`hard` / `soft`) | 실제 DB Top 추천 결과 |
|---|---|---|---|
| **스마트폰 (최저가)** | *"200만원 이하에서 무조건 제일 싼 스마트폰"* | `spending_intent: "budget_saver"` | **#1** Galaxy A15 LTE (`337,000원`) |
| **스마트폰 (가성비)** | *"200만원 이하에서 성능 가성비 좋은 게임용 폰"* | `value_focus: "performance"`, `usages: ["gaming"]` | **#1** Galaxy S26 FE (`844,330원`) |
| **스마트폰 (프리미엄)** | *"200만원 이하에서 돈 더 주더라도 제일 좋은 최고급 스마트폰"* | `spending_intent: "premium"` | **#1** Galaxy S26 Ultra (`1,719,900원`) |
| **스마트폰 (효도폰)** | *"120만원 이하 부모님 효도폰으로 드릴 글씨 크고 배터리 오래가는 폰"* | `usages: ["communication","video"]`, `priorities: ["battery","display"]` | **#1** Galaxy S26 FE (6.7", `844,330원`) |
| **태블릿** | *"120만원 이하 굿노트로 대학 강의 PDF 필기할 태블릿"* | `require_pen: true` 자동 활성화 | **#1** Apple iPad (A16) Wi-Fi 256GB (`834,870원`) |
| **노트북 (한컴/휴대)** | *"180만원 이하 한컴오피스랑 관공서 사이트 써야 하는 14인치 가벼운 대학생 노트북"* | `preferred_os: "windows"`, `portability` 우선 | **#1** LG gram 14 (`1,507,790원`) |
| **노트북 (고급RTX)** | *"350만원 이하 외장그래픽 RTX 탑재 최고급 크리에이터 노트북"* | `require_discrete_gpu: true`, `spending_intent: "premium"` | **#1** LG gram Pro 16 (`2,851,590원`) |
| **스마트워치** | *"60만원 이하 아이폰 연동 40mm 여자 손목용 작은 스마트워치"* | `compatible_os: "ios"`, `portability` | **#1** Apple Watch Series 10 42mm (`484,000원`) |
| **무선이어폰** | *"30만원 이하 독서실이랑 지하철 출퇴근할 때 낄 무선이어폰"* | `require_anc: true` 자동 활성화 | **#1** Galaxy Buds3 (`129,000원`) |
| **스피커** | *"20만원대 캠핑 야외에서 쓸 방수 블루투스 스피커"* | `require_water_resistance: true` | **#1** JBL Flip 7 35W (`129,120원`) |

---

## 5. 앞으로 남은 작업 (체크리스트 & 팀 인계 사항)

### 5.1 [팀 협의 필요] 공용 Supabase DB 신규 테이블 생성 (2건)
> [!IMPORTANT]
> `AGENTS.md §4.4~4.5`에 따라 공용 Supabase DB에는 신규 테이블 마이그레이션을 아직 실행하지 않고 보류해 두었습니다.

- [ ] **게임 요구 사양 테이블 (`003-game-requirements.sql`)**
  1. 담당 조원이 작성한 `003-game-requirements.sql` 및 `import-game-requirements.js`를 저장소에 병합
  2. 팀 합의 후 공용 Supabase PostgreSQL에 1회 적용 (`games`, `game_platforms`, `game_requirements`)
- [ ] **공통 카탈로그 실측 성능 테이블 ([004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql))**
  1. 팀원과 `catalog_performance_measurements` 테이블 추가 최종 합의
  2. 공용 Supabase PostgreSQL에 1회 적용 *(Sequelize 모델은 [catalog-models.js](../backend/db/catalog-models.js)에 이미 반영됨)*

### 5.2 [데이터 담당 조원 몫] 실제 데이터 수집 및 DB 등록 (2종)
- [ ] **하드웨어 실측 성능 점수 수집·등록** *(현재 DB 0건)*
  - [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) 규격(출처 URL, 모델번호·SKU 일치, 동일 `protocol_key`, `verification_status = 'verified'`)에 맞춰 벤치마크·배터리·ANC 실측 점수 등록
  - 등록 완료 시 별도 코드 수정 없이 추천 랭킹·업그레이드 판정·`/compare` 실측 비교 섹션에 자동 반영
- [ ] **게임 공식 요구 사양 데이터 검증·임포트**
  - [GAME_REQUIREMENTS_GUIDE.md](GAME_REQUIREMENTS_GUIDE.md) 규격에 맞춰 게임별 최소·권장·상급 사양 JSON을 검증(`--dry-run`) 후 DB에 적재
  - 적재 완료 시 별도 코드 수정 없이 게임별 OS 차단·사양 적합도 랭킹·`game_compatibility` 응답이 자동 활성화

### 5.3 [배포 전 최종 확인] 격리 DB 실 통합 테스트
- [ ] 위 테이블 생성 및 데이터 적재 완료 후, 팀 공용 DB가 아닌 격리 테스트 PostgreSQL 환경(`RUN_ISOLATED_DB_TESTS=1`)에서 실 DB 조회 통합 테스트 1회 실행

### 5.4 의도적으로 제외한 선택 항목 (진행 안 함)
- 성능 점수 일괄 등록 CLI 스크립트(Importer): 현재는 서비스 함수(`storeMeasurement()`)만 유지
- 스마트폰 `/compare`(`SpecComparison.vue`)의 별도 실측 성능 표 API 연결: 백엔드 `/api/catalog/smartphone/compare` 연동 및 화면 4분류 정형 사양 배지만 유지
