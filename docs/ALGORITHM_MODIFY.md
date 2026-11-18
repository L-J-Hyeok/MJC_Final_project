# 기기로움 (Kikirowum) — AI 추천·자연어 알고리즘 수정/추가 내역 및 검증 결과 (2026-11-18)



---

## 1. 수정목록 (기존 로직 결함 · 버그 수정 내역)

| 파일 | 기존 문제점 | 수정한 내용 |
|---|---|---|
| [ai-adapter.js](../backend/services/ai-adapter.js) | • 단일 금액 정규식만 있어 범위 예산(`100~150만원`), 한글 수사(`팔십만원`), 만원대(`100만원 초반`), 과거 구매가(*"작년에 80만원 주고 산 폰인데 이번에 150만원 이하"*)를 잘못 파싱함<br>• Gemini `ANALYSIS_PURCHASE_SCHEMA`에 `spending_intent`와 `budget_unlimited`가 빠져 있고 `SYSTEM_RECOMMEND_INSTRUCTION`에 공용 카탈로그 근거 코드가 누락됨 | • 과거 구매가 문구를 마스킹한 뒤 `parseBudgetRangeKrw`로 상·하한·구어체·한글 수사를 정확히 분리 추출<br>• `ANALYSIS_PURCHASE_SCHEMA`, `SYSTEM_ANALYSIS_INSTRUCTION`, `SYSTEM_RECOMMEND_INSTRUCTION`을 6대 제품군 전체 근거 코드와 4단계 소비 성향 스키마로 동기화 |
| [recommendation-validator.js](../backend/services/recommendation-validator.js) | • LLM이 부정문(`아이폰 말고`, `게임 안 해`)을 놓치거나 환각으로 되살리면 그대로 통과됨<br>• `1499999`원 1원 오차 및 페르소나 추론 누락 발생 | • 원문 대조 사후 검증(`detectNegations`, `detectUnsupportedRequirements`, `detectSpendingIntent`, `detectImplicitPersonaScenarios`, `detectLogicalConflicts`)으로 부정된 조건 강제 제거 및 1원 오차 자동 보정 |
| [recommendation-ranker.js](../backend/services/recommendation-ranker.js) | • 항상 저렴할수록(`headroom`) 가점을 받아 *"돈을 더 주더라도 최고급"* 요청에서도 중저가·보급기가 유리해지거나, 동일 스펙인데 가격만 비싼 SKU가 올라올 수 있었음<br>• `value_focus: 'camera'` 시 브랜드 선호가 없으면 가중치가 `0`으로 초기화됨<br>• 타인 선물용 요청에도 로그인 사용자의 `ecosystem`이 개입함 | • `budget_saver` / `value` / `balanced` / `premium` 4단계 가중치·점수 분기 및 `premium`에서 비싸기만 한 동일 스펙 가점 제거 + 기본 무게 감점 완화로 `Ultra` 등 최상위 라인업 정상 1위 선정<br>• `value_focus: 'camera'` 가중치를 `storage`·`display`·`battery` 체급 가중치로 분산 반영<br>• 선물 맥락(`부모님/효도폰/입학 선물` 등) 시 개인 `ecosystem` 격리 |
| [smartphone-ranking.js](../backend/services/smartphone-ranking.js) | • `premium`일 때 단순히 비쌀수록(`b.price - a.price`, `price/budget`) 가산점을 받아 동일 사양 고가 판매처가 유리해질 수 있었음 | • 가격 상승 보너스를 제거하고 실제 플래그십 하드웨어(RAM·저장용량·배터리·주사율) 기준으로 채점하며, 동점 시 더 합리적인(낮은) 가격을 우선 |
| [catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js) | • 노트북 화면은 무조건 `17인치`, 워치 케이스는 무조건 `44mm`가 고득점<br>• `computeWeightedScore`에 결측치 보정이 없어 빈약한 행이 `1.0`점으로 인플레이션됨<br>• `maxPowerW` 등 단일 아웃라이어에 의해 일반 제품 점수 변별력이 뭉개짐<br>• `soft.preferred_os`가 공용 카탈로그 채점에 반영되지 않고, `buildCatalogRelaxationQuestions`가 무게·주사율·GPU 및 실제 탈락 건수를 안 알려줌 | • 휴대성/대화면 선호에 따른 **양방향 크기 점수**(14인치 노트북·40mm 워치 vs 16인치·47mm)<br>• 결측 커버리지 보정(`0.78 + 0.22 * coverageRatio`) 및 로그 블렌딩 아웃라이어 정규화(`normalizeOutlierScale`)<br>• 스마트워치 프로필 OS(`android`/`ios`) 불일치 방어 및 `soft.preferred_os` 가산점 반영<br>• `no_match` 시 실제 탈락 원인 건수 집계 및 완화 질문 생성 |
| [budget-alternatives.js](../backend/services/budget-alternatives.js) | • 예산 초과 대안에 *"예산 초과"* 주의사항만 붙고 얼마가 더 들고 무슨 스펙이 좋아지는지 안내가 없음 | • 정확한 초과 금액과 함께 상향되는 핵심 사양(RAM·저장용량·고주사율)을 `pros`/`cons`에 사실 기반으로 명시 |
| [upgrade-advisor.js](../backend/services/upgrade-advisor.js) & [catalog-upgrade-advisor.js](../backend/services/catalog-upgrade-advisor.js) | • `168g → 163g`, `4000mAh → 4100mAh` 같은 5% 미만 미세 차이도 교체(`REPLACE`) 개선 근거로 과대 계산 | • 무게·배터리 용량 5% 미만 변화는 `improvements`로 부풀리지 않고 체감 제한 주의(`cautions`)로 정직하게 분리 |
| [RecommendView.vue](../front/src/views/RecommendView.vue) & [recommendations.js](../backend/routes/recommendations.js) | • UI 대화 흐름에서 `draft.soft.spending_intent` / `value_focus`가 추천 API 요청 본문에서 누락됨<br>• `no_match` 라우트가 `excluded_candidates`를 완화 질문 함수에 전달하지 않음 | • `RecommendView.vue` 요청 본문에 `spending_intent` / `value_focus` 전달 복원<br>• `recommendations.js`에서 `rankingResult.excluded_candidates` 전달 연동 |

---

## 2. 추가목록 (자연어 · 소비 스펙트럼 · 페르소나 · RecSys 알고리즘)

### 2.1 전체 추천 파이프라인 구조 (7단계)

```mermaid
flowchart TD
    A["사용자 자연어 입력 (예: '200만 원 이하 최고급 스마트폰' / '14인치 한컴용 노트북')"] --> B["1단계: 입력 정규화 및 스키마 검증 (validateAnalysisInput)"]
    B --> C["2단계: 자연어 의도·예산·부정어·페르소나·성향 추출 (ai-adapter.js)"]
    C --> D["3단계: 다중 경우의 수 교정·논리충돌·미지원 차단 (validateAnalysisOutput)"]
    D --> E["4단계: 사용자 확정 조건 전달 (RecommendView / conversation)"]
    E --> F["5단계: Hard 필수 필터링 & 예산 경계 검증 (smartphone-catalog / catalog-engine)"]
    F --> G["6단계: 소비 성향 4단계 분기 & RecSys 가중치 순위 산정"]
    G --> H["7단계: AI 설명 생성 및 사실 무결성 2차 검증 (validateRecommendationOutput)"]
    H -->|검증 통과| I["Top 3 추천 결과 + 객관적 근거(evidence) 반환"]
    H -->|실패/타임아웃| J["서버 결정적 템플릿 폴백 설명 반환"]
```

### 2.2 단계별 신규 추가 기능 요약 (`Stage 1~4`, `Step A~C`, `Stage 5~6`)

| 단계 | 핵심 구현 함수 | 추가된 기능 상세 |
|---|---|---|
| **Stage 1: 예산·수치 다중 파싱** | `parseBudgetRangeKrw`, `parseKoreanBudgetKrw`, `parseRamGb`, `parseStorageGb`, `parseMaxWeightG`, `parseMinRefreshHz` | • 범위(`100~150만원`, `80만원 이상 130만원 이하`), 만원대/초·중·후반(`80만원대`, `100만원 초반`), 복합(`120만 5천원`), 쉼표 원화, 한글 수사(`백오십만원`), 구어체(`안팎/전후/선/언더`), 과거 구매가 제외<br>• RAM(`메모리 64기가`)과 저장용량(`1테라`, `512기가`) 분리, 무게(`g`/`kg`), 주사율(`Hz`) 인식 |
| **Stage 2: 부정문·제외 역전 방지** | `detectNegations` + Validator 교정 | • 브랜드/시리즈(`아이폰 말고`, `갤럭시 워치 빼고`, `레노버 제외`, `중국 브랜드 빼고`), 폼팩터/등급(`폴더블/플립·폴드 말고`, `보급형/A시리즈 말고`), OS(`iOS 말고`, `윈도우 빼고`), 용도(`게임 안 함`), 무게(`벽돌폰 싫어`) 역전 방지 |
| **Stage 3: 논리 충돌·미지원 차단** | `detectLogicalConflicts`, `detectUnsupportedRequirements` | • 브랜드-OS 모순(`삼성만 + iOS`, `갤럭시폰 연동 + 애플워치`), 초저가 vs 고사양(`50만원 이하 + RTX + 1TB`), macOS 강제 vs 한컴/관공서 충돌 질문 생성<br>• DB 미지원 필수 조건(`SD카드`, `3.5mm 단자`, `착탈식 배터리`, `IR 리모컨`, `물리 듀얼 SIM`, `플래그십 필수`) 차단 |
| **Step A & B: 소비 성향 4단계 스펙트럼** | `detectSpendingIntent` + 3대 랭킹 엔진 | • **`budget_saver`**: *"무조건 제일 싼, 최저가"* → 필수 조건 내 최저가 1위<br>• **`value`**: *"성능/카메라 가성비"* → 가격 대비 품질 효율 1위<br>• **`balanced`**: 일반 균형 추천<br>• **`premium`**: *"돈 더 주더라도 최고급/끝판왕/타협 없이/보급형 말고"* → 저가 보너스·무게 감점 없이 순수 하드웨어 최상위 모델(동급 사양 시 합리적 가격) 1위 |
| **Step C & Stage 5-B: 암묵적 페르소나 & 한국 실생활 함정** | `detectImplicitPersonaScenarios` | 1. **부모님 효도폰/어르신**: `communication` + `video`, `display` + `battery` 우선<br>2. **콘서트 직캠/반려동물/여행 브이로그**: `camera` 용도·우선순위 + `battery`<br>3. **구체적 게임 타이틀(`원신`, `배그`, `붕괴`, `롤체`, `스팀 게임`)**: `gaming` + `performance` + `display`<br>4. **배달 라이더/내비게이션/외근**: `work` + `communication`, `battery` + `display`<br>5. **출퇴근 지하철/독서실/비행기**: `portability` + `battery`, 이어폰 시 **`require_anc: true`**<br>6. **대학생 새내기/조별 과제/공시생**: `work` + `video`, `portability` + `battery`<br>7. **창작·강의 필기(`프로크리에이트`, `굿노트`, `삼성노트`, `PDF 필기`)**: 태블릿 시 **`require_pen: true`** 자동 활성화<br>8. **개발자 툴(`도커`, `안드로이드 스튜디오`, `Xcode`, `딥러닝`)**: `coding` + `work`, `performance`<br>9. **한국형 생태계·실외 함정**: 워치 *"갤럭시 쓰는데"*→`android`, 노트북 *"한컴/관공서/엑셀 매크로"*→`windows` 선호, 러닝 워치→`require_gps: true`, 수영/헬스장/캠핑→`require_water_resistance: true`, 양보절(*"게임은 가끔 하고 주로 문서"*)·줄임말(`아패`, `맥프`, `갤탭`) |
| **Stage 5-C & 6-B/C: RecSys 정규화 & 실용 안내** | 3대 랭킹 · 대안 · 업그레이드 엔진 | 결측 인플레이션 보정, 아웃라이어 로그 스케일링, 워치 OS 불일치 보호, 선물 격리, 3년 경과 모델 업데이트 안내, 5% 미만 업그레이드 과대 포장 방지, `no_match` 병목 원인 집계 |

---

## 3. 결과 (테스트 & 실제 Supabase DB 검증 결과)

### 3.1 자동화 테스트 통과 결과 (최종 수정 후 실행 기준)
- **백엔드 단위·계약·랭킹·업그레이드 전체 테스트**: **46/46 실행 테스트 100% 통과 (실패 0)** *(격리 DB 환경 전용 2건 정책 SKIP)*
  - 검증 파일: `test/recommendation.test.js`, `test/smartphone-ranking.test.js`, `test/catalog-recommendation.test.js`, `test/budget-alternatives.test.js`, `test/upgrade.test.js`, `test/upgrade-flow.test.js`
- **프론트엔드 UI·가격·요청 계약 전체 테스트**: **40/40 전체 통과 (실패 0)**
  - 검증 파일: `test/recommendation-ui.test.cjs`, `test/home-ui.test.cjs`, `test/danawa-price-display.test.cjs`, `test/price-trend-saved.test.cjs`, `test/unified-catalog.test.cjs`
- **Supabase PostgreSQL 헬스체크 (`npm run db:check`)**: `DB_CONNECTION_OK (POSTGRES)`, `SELECT 1 RESULT: 1`, SSL 활성 확인

### 3.2 실제 팀 공용 Supabase DB(6개 제품군) 읽기 전용 시연 결과
실제 DB 후보 풀(스마트폰 310 SKU, 태블릿 28, 노트북 22, 스마트워치 12, 무선이어폰 13, 스피커 2)에서 자연어 한 줄 입력 시 아래와 같이 의도대로 정확히 분기됨을 확인했습니다.

| 제품군 | 입력 자연어 | 엔진 해석 (`hard` / `soft`) | 실제 DB Top 추천 결과 |
|---|---|---|---|
| **스마트폰 (최저가)** | *"200만원 이하에서 무조건 제일 싼 스마트폰"* | `spending_intent: "budget_saver"` | **#1** Galaxy A15 LTE (`337,000원`)<br>**#2** Galaxy A16 LTE (`503,000원`) |
| **스마트폰 (가성비)** | *"200만원 이하에서 성능 가성비 좋은 게임용 폰"* | `value_focus: "performance"`, `usages: ["gaming"]` | **#1** Galaxy S26 FE (`844,330원`)<br>**#2** Galaxy S25 FE (`1,000,000원`) |
| **스마트폰 (프리미엄)** | *"200만원 이하에서 돈 더 주더라도 제일 좋은 최고급 스마트폰"* | `spending_intent: "premium"` | **#1** Galaxy S26 Ultra (`1,719,900원`)<br>**#2** Galaxy S25 Ultra (`1,763,200원`)<br>**#3** Galaxy S24 Ultra (`1,772,700원`) |
| **스마트폰 (효도폰)** | *"120만원 이하 부모님 효도폰으로 드릴 글씨 크고 배터리 오래가는 폰"* | `usages: ["communication","video"]`, `priorities: ["battery","display"]` | **#1** Galaxy S26 FE (6.7", `844,330원`) |
| **태블릿** | *"120만원 이하 굿노트로 대학 강의 PDF 필기할 태블릿"* | `require_pen: true` 자동 활성화 | **#1** Apple iPad (A16) Wi-Fi 256GB (`834,870원`) |
| **노트북 (한컴/휴대)** | *"180만원 이하 한컴오피스랑 관공서 사이트 써야 하는 14인치 가벼운 대학생 노트북"* | `preferred_os: "windows"`, `portability` 우선 | **#1** LG gram 14 (16GB/256GB 14", `1,507,790원`) |
| **노트북 (고급RTX)** | *"350만원 이하 외장그래픽 RTX 탑재 최고급 크리에이터 노트북"* | `require_discrete_gpu: true`, `spending_intent: "premium"` | **#1** LG gram Pro 16 (`2,851,590원`) |
| **노트북 (`no_match`)** | *"50만원 이하 외장그래픽 RTX에 1000g 이하 게이밍 노트북"* | `no_match` 병목 원인 집계 | `가격 정보 없음 13건, 예산 초과 9건 제외` 안내 + 예산·무게·외장GPU 완화 질문 생성 |
| **스마트워치 (작은손목)** | *"60만원 이하 아이폰 연동 40mm 여자 손목용 작은 스마트워치"* | `compatible_os: "ios"`, `portability` | **#1** Apple Watch Series 10 42mm (`484,000원`) *(더 싼 45mm보다 42mm 우선)* |
| **무선이어폰** | *"30만원 이하 독서실이랑 지하철 출퇴근할 때 낄 무선이어폰"* | `require_anc: true` 자동 활성화 | **#1** Galaxy Buds3 (`129,000원`)<br>**#2** Bose QC Earbuds (`195,000원`) |
| **스피커** | *"20만원대 캠핑 야외에서 쓸 방수 블루투스 스피커"* | `require_water_resistance: true` | **#1** JBL Flip 7 35W (`129,120원`) |

---


## 4. 검증 테스트 실행 명령어

```powershell
# 1. 백엔드 AI·추천·랭킹·대안·업그레이드 전체 테스트 (46/46 통과)
cd backend
node --test test/recommendation.test.js test/smartphone-ranking.test.js test/catalog-recommendation.test.js test/budget-alternatives.test.js test/upgrade.test.js test/upgrade-flow.test.js

# 2. 프론트엔드 추천·홈·가격 UI 및 요청 계약 테스트 (40/40 통과)
cd ../front
node --test test/recommendation-ui.test.cjs test/home-ui.test.cjs test/danawa-price-display.test.cjs test/price-trend-saved.test.cjs test/unified-catalog.test.cjs

# 3. Supabase PostgreSQL 연결 헬스체크
cd ../backend
npm run db:check
```
