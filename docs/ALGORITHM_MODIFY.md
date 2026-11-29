# 기기로움 (Kikirowum) — 추천·성능·비교·게임 사양 알고리즘 개발 현황 및 인계 문서

> 최종 갱신: 2026-11-28  
> 대상: 백엔드 AI 자연어 분석·추천·업그레이드·기기 비교·25축 초정밀 복합 체(Sieve) 필터 알고리즘 및 프론트엔드 연동

---

## 0. 한눈에 보는 현재 상태

> [!TIP]
> **공용 DB 테이블(`003`/`004`) 생성, 실측 성능·게임 요구사양 데이터 적재(`ea3746d`), 그리고 실 DB 연동 보정까지 완료되었습니다.**  
> `ea3746d` 커밋으로 공용 Supabase DB에 `games`(25건)·`game_platforms`(43건)·`game_requirements`(65건)·`catalog_performance_measurements`(231건)·`smartphone_performance_measurements`(167건)가 적재되었고, 실 DB 스키마·slug·신형 모바일 칩셋 세대 비교 불일치(`game-requirements.js`)까지 수정 및 검증을 마쳤습니다.

| 구분 | 항목 | 상태 | 비고 |
|---|---|---|---|
| **완료** | 자연어 파싱·부정어·충돌·4단계 소비 성향·한국형 페르소나 | 완료 | [nl-parser.js](../backend/services/nl-parser.js), [ai-adapter.js](../backend/services/ai-adapter.js), [recommendation-validator.js](../backend/services/recommendation-validator.js) |
| **완료** | 6개 전 제품군 실측 성능 평가 & 업그레이드(`REPLACE`) 연동 | 완료 | [catalog-performance.js](../backend/services/catalog-performance.js), [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) · 실 DB 적재 완료 |
| **완료** | 개인화 배제 4분류 객관적 기기 비교 API 및 `/compare` UI | 완료 | `기기 1 우세 / 기기 2 우세 / 동등 / 비교 불가` 배지 + 실측 비교 표 ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 유지) |
| **완료** | 알고리즘 전 구간 심층 점검(버그 수정·품질 개선·리팩토링) | 완료 | `excluded_brands`, `exclude_foldable`, `value_focus`, `nl-parser.js` 순환참조 제거 등 |
| **완료** | 게임 최소·권장·상급 사양 평가·실 DB 연동 보정 & 랭킹·대안 연결 | 완료 | [game-requirements.js](../backend/services/game-requirements.js), [003-game-requirements.sql](../backend/db/migrations/postgres/003-game-requirements.sql) 기준 |
| **완료** | 공용 Supabase DB 신규 테이블 생성 & 실측/게임 사양 데이터 적재 | 완료 (`ea3746d`) | `games` 25 / `game_platforms` 43 / `game_requirements` 65 / `catalog_performance_measurements` 231 / `smartphone_performance_measurements` 167 ([DEVICE_DATA_MANAGEMENT.md](DEVICE_DATA_MANAGEMENT.md)) |
| **운영** | 스마트폰 `purchase_verified` 24h 가격 갱신(선택) & 배포 전 격리 DB(`RUN_ISOLATED_DB_TESTS=1`) 통합 검증 | 운영/배포 전 | `retained_observation: true`로 42종(95옵션) 추천은 정상 동작; `purchase_verified` 갱신·격리 DB `POST` 3건·`/compare` 다크모드 표 가독성 참고 |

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
- **예산·수치 다중 파싱 및 최소 예산 하한(`budget_min_krw`) 정식 도입 (`Stage 1`, `2026-11-26~27` 보강)**:
  - 범위(`100~150만원`, `100만원 넘고/초과/이상 150만원 이하`, `최소 90만원 최대 130만원`), 하한 단독(`100만원 이상`), 만원대(`±10만 원` 여유: `150만원대 → 140~160만원`, `80만원대 → 70~90만원`, `20만원대 → 10~30만원`, `100만원대 → 90~190만원`), 초·중·후반(`100만원 초반/중반/후반`), 한글 수사(`백오십만원`), 구어체(`안팎/언더`), 과거 구매가 마스킹, RAM(`64기가`)·저장용량(`1테라`)·무게(`g`/`kg`)·주사율(`Hz`) 분리 추출
  - `hard.budget_min_krw`를 `ai-adapter.js`, `recommendation-validator.js`(Gemini 사후 보정 포함), `smartphone-catalog.js`, `recommendation-ranker.js`, `catalog-recommendation-engine.js`(`UNDER_BUDGET`), `RecommendationQuestions.vue`, `RecommendView.vue` 전 구간에 연결하여 하한 미만 저가 모델 혼입 차단
  - 공용 `scoring-utils.js`의 `computeBudgetHeadroomRatio()`로 예산 구간(`budget_min_krw` ~ `budget_max_krw`) 및 하한 단독 요청 시 무조건 하한 턱걸이 저가 제품에 점수가 쏠리지 않도록 밴드 중앙 균형 평가를 추가하고, `budget-alternatives.js`에 하한 단독(`budget_max_krw` 미지정) 시 소폭 하향 대안 탐색을 보완함
- **`/compare` 개인화 맞춤 비교 백엔드 어댑터 신설 (`2026-11-27` 보강)**:
  - `backend/services/compare-personalization.js` 및 `backend/routes/compare-personalization.js` (`POST /api/compare/personalized-insights`, `POST /api/compare/personalized-report`) 추가 — 기존 객관 비교(`/api/catalog/:category/compare`)를 수정하지 않고 선택된 2~3개 기기 한정으로 사용자 성향·보유 기기 기준 추천 1순위(`preferred_item_id`)와 항목별 승자(`field_recommendations`)·리포트를 반환 ([WORK_SUMMARY.md](WORK_SUMMARY.md))
- **다중 우선순위(`soft.priorities`) 1·2·3순위 등장·강조 순서 정렬 (`2026-11-26` 보강)**:
  - `extractOrderedPriorities()`([nl-parser.js](../backend/services/nl-parser.js)) 신설 및 Gemini 시스템 프롬프트·사후 검증기 연동
  - `"제일/가장/젤 중요"`, `"최우선"`, `"무엇보다"`, `"특히"`, `"1순위"`, `"핵심"`, `"위주/중심/우선"`(구어체 강조 부사 `정말/진짜/겁나/존나/엄청/완전/무조건` 포함)이 붙은 항목을 1순위로 승격하고, 나머지는 문장 내 등장 위치(`index`) 순서대로 `1·2·3순위` 정렬 (줄임말 `겜폰/겜용/겜트북` 인식 포함)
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

### 2.4 게임 최소·권장·상급 사양(Game Requirements) 추천 연동 및 실 DB 정렬(`2026-11-20`)
- **평가 엔진 신설 및 실 DB 스키마·데이터 정렬** ([game-requirements.js](../backend/services/game-requirements.js)):
  - 자연어에서 DB 등록 게임 타이틀(25종 기반 + 모바일 분기 별칭)과 목표 등급(`minimum`/`recommended`/`high`/`ultra`) 추출 (`배그`→PC `pubg-battlegrounds` / 모바일 `pubg-mobile`, `롤체`↔`롤` 오탐 방지)
  - `ea3746d` 실 DB 반영 후 확인된 3가지 불일치를 수정:
    1. `003-game-requirements.sql`의 `public.games` 테이블에 없는 `g.platforms_supported` 컬럼 조회로 `42703` 폴백(`[]`)이 발생하던 SQL을 제거하고, `game_platforms.is_supported` 조인 집계(`platforms_supported`)로 전환
    2. `GAME_ALIAS_RULES`를 실 DB `slug`에 맞춰 보정(`overwatch-2` → `overwatch`, 신규 9종 `crimson-desert`, `dokkaebi-world`, `call-of-duty-modern-warfare-4`, `starcraft-remastered`, `sudden-attack`, `goddess-of-victory-nikke`, `block-blast`, `royal-match`, `grand-theft-auto-vi` 추가)
    3. 모바일 칩셋 요구사양 비교(`checkChipsetListMatch`)에 세대 점수 비교(`parseMobileChipTier`: Apple A/M 시리즈, Snapdragon 6xx/7xx/8xx/8+ Gen/8s Gen/Elite/Elite Gen N, Dimensity)를 추가해 신형 SoC(`Snapdragon 8 Elite`, `8 Elite Gen 5`, `8+ Gen 1`, `Apple A19` 등)가 구형 기준 칩셋을 충족하도록 보정
  - `verified`/`partial` 사양만 정량 평가하고 `unverified`/`unpublished`는 추정 금지(`score: null`), Apple 비공개 RAM(`ram_gb === null`)은 `unknown` 보존, `console_only`·미지원 OS는 `unsupported_platform` 처리
- **추천·업그레이드·예산 초과 대안 전 경로 연결**:
  - 자연어 게임 언급 시 `gaming` 페르소나 자동 활성화 및 `soft.target_games`/`soft.game_tier` 검증·전달 (`nl-parser.js`, `ai-adapter.js`, `recommendation-validator.js`, `smartphone-catalog.js`, `RecommendView.vue`)
  - 미지원 OS 후보는 `GAME_PLATFORM_UNSUPPORTED`로 제외(예: 발로란트 요청 시 macOS 제외)하고 완화 질문에 안내 포함
  - 검증된 게임 적합도(`game_fit`)를 랭킹 가중치(스마트폰 `0.22`, 공통 카탈로그 `0.24`)에 블렌딩하고 응답에 `game_compatibility` 및 장·단점 요약 문구 반영
  - `no_match` 발생 시 **예산 초과 대안(`budget_alternatives`)** 경로([recommendations.js](../backend/routes/recommendations.js))에도 `gameRequirements`와 실측 성능을 전달해 미지원 OS 기기 유입 차단
  - **추가 정밀 수정 (`2026-11-20` 전체 알고리즘 점검)**:
    - [nl-parser.js](../backend/services/nl-parser.js) `parseWaterResistanceRank()`를 물·먼지 등급 분리 계산(`waterLevel * 10 + ipDust`)으로 개선해 `IP54` < `IP55` < `IP57`, `IPX4` < `IP54`, `5 ATM / IP68` < `10 ATM / IP68`, `50m 방수 / IP6X`를 정확히 구분 (`catalog-comparison.js`·`catalog-upgrade-advisor.js` 공용 재사용)
    - [ai-adapter.js](../backend/services/ai-adapter.js) `getRecommendResponseSchema()`에서 카탈로그/스마트폰별 `evidence[].field` 허용 목록(`enum`)을 검증기([catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js))와 일치시켜 `anc`·`codecs` 등으로 인한 `INVALID_EVIDENCE_ENTRY` 차단 및 진단 메시지(`INVALID_EVIDENCE_ENTRY:<sku>:<field>`) 개선
    - [recommendation-validator.js](../backend/services/recommendation-validator.js)·[nl-parser.js](../backend/services/nl-parser.js)·[ai-adapter.js](../backend/services/ai-adapter.js)에서 무선이어폰 `LDAC`/`aptX`/`SSC`/고음질 코덱이 `unsupported_requirements`로 오분류되지 않도록 차단하고 음악 감상 기본 용도(`video`)·음질 우선순위(`performance`) 보완
    - [catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js)에서 공식 배터리 사양(`battery_mah`/`battery_hours`)이 `null`인 모델(예: `Apple Watch Ultra 2` 3600분)도 검증된 `battery_runtime` 실측 점수를 직접 반영하도록 보정
- **마이그레이션 번호 정리**: 가이드의 [003-game-requirements.sql](../backend/db/migrations/postgres/003-game-requirements.sql)과 충돌하지 않도록 성능 테이블 마이그레이션을 [004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql)로 번호 재정렬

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
| **마이그레이션·문서** | [003-game-requirements.sql](../backend/db/migrations/postgres/003-game-requirements.sql), [004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql) | 게임 요구사양·공통 카탈로그 실측 성능 테이블 DDL *(공용 DB 적용 완료)* |
| | [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) | 데이터 담당 조원용 전 제품군 성능 수집·등록 규격서 |
| **신규 테스트** | [catalog-performance-comparison.test.js](../backend/test/catalog-performance-comparison.test.js), [game-requirements-engine.test.js](../backend/test/game-requirements-engine.test.js) | 실측 성능·객관 비교·알고리즘 점검·게임 요구 사양 단위 테스트 |

---

## 4. 검증 결과 및 테스트 실행 명령어

### 4.1 최신 자동화·실서버·Gemini 검증 결과 (2026-11-20 기준)
- **백엔드 알고리즘 핵심 테스트 (13개 파일)**: **100/100 실행 케이스 통과** *(총 103건 중 실패 0, 격리 DB 전용 3건 정책 SKIP; 마지막 수정 이후 재실행 확인)*
- **프론트엔드 영향 범위 테스트 (3개 파일)**: **39/39 실행 케이스 통과** *(총 40건 중 실패 0, Python Pillow 미설치 1건 SKIP)*
- **라우트·서비스 모듈 로딩 스모크 체크**: **통과 (`ROUTES_OK`)**
- **공용 Supabase 읽기 전용 실 DB & 가격 정책 검증**:
  - 적재 확인: `games` 25건, `game_platforms` 43건, `game_requirements` 65건, `catalog_performance_measurements` 231건, `smartphone_performance_measurements` 167건
  - 실 DB 게임 질의 연동: `cyberpunk-2077`(`req_rows=4`, `meets_recommended`), `valorant`(`dbLoaded=1`, `meets_target_tier`), `overwatch`+`starcraft-remastered`(`dbLoaded=2`, `meets_recommended`), `crimson-desert`(`dbLoaded=1`, `meets_recommended`), 태블릿 `genshin-impact`(`dbLoaded=1`, `meets_recommended`)
  - 스마트폰 가격 유지 정책(`retained_observation: true`): 공용 DB 329개 승인 변형 중 **42개 모델(95개 옵션)** 이 현재 그대로 `effectiveBudgetPriceKrw()`를 통과해 추천 가능 확인 (`collect-live-danawa-prices.js --colors SM-S931N` 드라이런 `exit 0` 확인)
- **실제 Gemini API (`gemini-3.5-flash-lite`) 6개 제품군 스모크 체크**: `analyze`(earbuds·smartphone) 및 `recommend`(earbuds·smartwatch·laptop·tablet·speaker·smartphone) 전건 `valid=true` (`0 failure`) *(이후 `catalog-recommendation-engine.js`의 `battery_runtime` `null` 폴백 3줄 추가는 100/100 단위 테스트로 회귀 검증)*
- **실서버 HTTP(`3000` + `8080`) 브라우저 조회·비교 점검**:
  - 전 6개 카테고리 조회(`/products`), `/compare?category=earbuds` (`AirPods Pro 2 IP54` vs `AirPods Pro 3 IP57` → `기기 2 우세` · 실측 배터리 `343분 vs 522분`), `/recommend` 비로그인 리다이렉트 정상 확인

### 4.2 테스트 실행 명령어
```powershell
# 1. 백엔드 추천·랭킹·성능·비교·업그레이드·게임 사양 전체 단위 테스트 (100 pass, 3 skip)
cd backend
node --test test/game-requirements-engine.test.js test/catalog-performance-comparison.test.js test/catalog-recommendation.test.js test/catalog-upgrade.test.js test/recommendation.test.js test/smartphone-ranking.test.js test/budget-alternatives.test.js test/upgrade.test.js test/upgrade-flow.test.js test/cross-verification.test.js test/hybrid-recommendation.test.js test/smartphone-performance.test.js test/external-performance.test.js

# 2. 백엔드 라우트 로딩 체크
node -e "require('./routes/recommendations'); require('./routes/catalog'); require('./services/game-requirements'); console.log('ROUTES_OK');"

# 3. 프론트엔드 추천·비교·통합 카탈로그 UI 테스트 (39 pass, 1 skip)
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
| **태블릿 (드로잉)** | *"프로크리에이트 그림용 120Hz 태블릿 비싸도 됨"* | `required_os: "ios"`, `require_pen: true`, `min_refresh_hz: 120` | **#1** Apple iPad Pro 13 (M5) (`2,046,840원`) |
| **노트북 (한컴/휴대)** | *"180만원 이하 한컴오피스랑 관공서 사이트 써야 하는 14인치 가벼운 대학생 노트북"* | `preferred_os: "windows"`, `portability` 우선, `14인치` 매칭 | **#1** LG gram 14 (`1,507,790원`) |
| **노트북 (고급RTX)** | *"350만원 이하 외장그래픽 RTX 탑재 최고급 크리에이터 노트북"* | `require_discrete_gpu: true`, `spending_intent: "premium"` | **#1** LG gram Pro 16 (`2,851,590원`) |
| **스마트워치** | *"60만원 이하 아이폰 연동 40mm 여자 손목용 작은 스마트워치"* | `compatible_os: "ios"`, `portability`, `40mm` 매칭 | **#1** Apple Watch Series 10 42mm (`484,000원`) |
| **무선이어폰 (LDAC)** | *"음질 끝판왕 LDAC 되는 무선이어폰 비싸도 됨"* | `spending_intent: "premium"`, `requested_codecs: ["LDAC"]` | **#1** JBL Live Beam 3 (`143,000원`) |
| **스피커** | *"20만원대 캠핑 야외에서 쓸 방수 블루투스 스피커"* | `require_water_resistance: true` | **#1** JBL Flip 7 35W (`129,120원`) |

---

## 6. 조합형(Compositional) 자연어 제약 추출 및 다단계 캐스케이딩 필터 엔진 (2026-11-27 고도화)

문장 단위 하드코딩 대신 **직교하는 6대 제약 축(6 Orthogonal Constraint Axes) × 다단계 캐스케이딩 게이트(6-Stage Cascading Filter Funnel)** 구조로 고도화하여, 사용자가 어떤 구어체·신조어·복합 조건으로 질문하더라도 가볍고 일관되게 정확한 결과를 도출합니다.

1. **Stage A — 조합형 자연어 정규화 및 6대 축 추출 ([nl-normalizer.js](../backend/services/nl-normalizer.js), [nl-parser.js](../backend/services/nl-parser.js) `extractCanonicalConstraints`)**:
   - **축 1 (제조사·OS 극성)**: `allowed_brands`(`만/무조건`), `excluded_brands`(`<제조사/라인업 별칭> + <꺼/거/모델> + <말고/빼고/제외/싫>`), `preferred_brands`, `required_os`, `preferred_os`, `compatible_os`(워치·태블릿 앱 생태계 매핑: 프로크리에이트/애플펜슬 → `ios`, 삼성노트/S펜 → `android`).
   - **축 2 (예산 구간·소비 성향)**: `budget_min_krw`, `budget_max_krw`, `budget_unlimited`, `spending_intent`(`budget_saver` / `value` / `balanced` / `premium`), `value_focus`(`performance` / `camera`).
   - **축 3 (수치 하드웨어 하한/상한)**: `min_storage_gb`, `min_ram_gb`, `max_weight_g`, `min_refresh_hz`.
   - **축 4 (불리언 기능 필수 게이트)**: `require_5g`, `require_wireless_charging`, `require_pen`, `require_keyboard`, `require_anc`, `require_cellular`, `require_water_resistance`, `require_gps`, `require_discrete_gpu`, `exclude_foldable`.
   - **축 5 (세부 스펙 매칭 신호 `featureSignals`)**: `requested_codecs`(`LDAC`, `aptX`, `SSC`, `LC3`), `wants_multipoint`, `wants_multipairing`, `target_screen_inches`(`14인치`, `16인치` 등), `target_case_size_mm`(`40mm`, `44mm` 등).
   - **축 6 (용도·우선순위 순서·타겟 게임)**: 강조 부사(`제일/가장/1순위/특히`) + 문장 언급 순서 기반 `priorities` 차등 가중치(`1순위 > 2순위 > 3순위`), `target_games`, `game_tier`.
2. **Stage B — Gemini 엄격 Enum 스키마 + 사전 추출 신호(`pre_extracted_signals`) 주입 ([ai-adapter.js](../backend/services/ai-adapter.js))**:
   - `ANALYSIS_PROFILE_SCHEMA` 및 `ANALYSIS_PURCHASE_SCHEMA`의 모든 배열·문자열 필드에 허용 `enum` 제약을 명시하고, Gemini 호출 시 `normalized_text`와 `pre_extracted_signals`를 함께 전달해 LLM의 문맥 이해력과 결정적 파서의 정확도를 결합했습니다.
3. **Stage C — 서버 사후 검증 및 누락 조건 100% 결정적 복원 ([recommendation-validator.js](../backend/services/recommendation-validator.js))**:
   - Gemini가 일부 제약 필드를 누락하더라도 `validateAnalysisOutput`이 `extractCanonicalConstraints` 결과로 모든 `hard`/`soft` 제약을 결정적으로 복원합니다.
4. **Stage D — 다단계 캐스케이딩 조건 필터 및 세부 스펙 스코어링 ([catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js), [recommendation-ranker.js](../backend/services/recommendation-ranker.js))**:
   - `Gate 1(공개·검증·출시일)` → `Gate 2(제외 브랜드·폴더블 제외)` → `Gate 3(허용 브랜드·필수/호환 OS·게임 플랫폼)` → `Gate 4(예산 하한~상한)` → `Gate 5(저장용량·RAM·무게·주사율·펜·키보드·ANC·셀룰러·방수·GPS·외장GPU)` → `Gate 6(코덱·멀티포인트·멀티페어링·화면/케이스 크기·실측 벤치마크·우선순위 가중치)` 순서로 후보를 단계별로 걸러냅니다.

## 7. RecSys 파이프라인 심층 고도화 (`Filter → Scorer → Selector` 분리, 2026-11-27)

`recsys-pipeline-architect` 패턴(후보 격리 점수 산정 + 별도 단계 다양성 리랭킹) 및 `ai-prompt-regression-testing` 고정 평가 세트 절차를 적용해 4대 핵심 알고리즘을 보강했습니다.

1. **양보절·무관심 축 감지기 (`detectConcededAxes`, [nl-parser.js](../backend/services/nl-parser.js))**:
   - `"무거워도 상관없어"`, `"배터리는 포기"`, `"카메라 안 중요"`, `"비싸도 괜찮아"` 등 양보·무관심 표현이 걸린 축은 `priorities` 추출과 AI 사후 검증([recommendation-validator.js](../backend/services/recommendation-validator.js))에서 제거하고, 가중치를 억제합니다.
   - 노트북·태블릿의 복합 지표 `battery_portability`는 무게 양보 시 배터리 비중을 `0.90`으로, 배터리 양보 시 휴대성 비중을 `0.90`으로 동적 전환합니다.
2. **다중 우선순위 Soft-Min 약점 페널티 (`computeWeightedScore`, [scoring-utils.js](../backend/services/scoring-utils.js))**:
   - 사용자가 2개 이상의 핵심 우선순위(`criticalMetrics`)를 동시 요청한 경우, 후보 격리(Candidate Isolation) 방식으로 한 축이 극단적 바닥 점수(`0.35` 미만)인 비균형 후보에 최대 18% 감점을 적용해 파레토 균형 후보가 1위를 차지하도록 보정합니다.
3. **DB 검증 정형 사양 기반 변별력 강화**:
   - **태블릿**: `display` 점수에 검증 주사율(`refresh_hz`, 120Hz vs 60Hz)을 반영
   - **스마트워치·무선이어폰·스피커**: 방수 등급을 단순 유무 대신 `parseWaterResistanceRank`(`10ATM/EN13319 > 5ATM > IP68 > IP67 > IPX4`)로 정량 차등화
   - **스마트폰**: 검증된 `details_json.wired_charging_w`(45W+ 고속 유선충전)를 배터리 보조 지표로 미세 반영
4. **분리된 Selector 단계 Top-3 다양성 보정 (`selectDiverseTopCandidates`, [scoring-utils.js](../backend/services/scoring-utils.js))**:
   - **1순위**는 순수 최고점 후보를 절대 보존하고, **2·3순위** 선정 시에만 근소 격차(`λ = 0.022`) 범위 내에서 타 브랜드·다른 가격대 대안에 미세 MMR 다양성 보정을 적용합니다. (`allowed_brands.length === 1` 단일 브랜드 잠금 시에는 가격대 다양성만 적용)
5. **고정 평가 세트 회귀 테스트 ([recsys-pipeline-regression.test.js](../backend/test/recsys-pipeline-regression.test.js))**:
   - `RECSYS-001` ~ `RECSYS-008` 고정 케이스 ID로 위 4대 로직 및 후보 격리 결정성을 자동 검증합니다.

## 8. 25축 초정밀 복합 Hard-Filter 체(Sieve) & 프로덕션 AI 자연어 방어 엔진 (2026-11-28 고도화)

복합 자연어 조건(예: 7~11개 제약 동시 중첩)에서 오차 없이 조건을 100% 만족하는 제품만 남기고, `no_match` 병목 진단·프론트 조건 칩 해제·자연어 증분 패치(`previous_draft`)까지 종단간 연결했습니다.

1. **6개 기기 제품군 18종 신규 Hard-Filter 게이트 + 양보 축(`conceded_axes`) 종단간 강제**:
   - **디스플레이**: `min_screen_inches`, `max_screen_inches` (`SCREEN_SIZE_BELOW_MIN`, `SCREEN_SIZE_ABOVE_MAX`)
   - **배터리·전력·충전**: `min_battery_mah` (`BATTERY_MAH_BELOW_MIN`), `min_battery_wh` (`BATTERY_WH_BELOW_MIN`), `min_battery_hours` (`BATTERY_HOURS_BELOW_MIN`), `min_wired_charging_w` (`WIRED_CHARGING_BELOW_MIN`), `min_power_w` (`POWER_W_BELOW_MIN`)
   - **방수·GPU·크기·연식**: `min_water_resistance_rank` (`WATER_RESISTANCE_BELOW_RANK`, IPX4=40 / IP67=76 / IP68=77 / 5ATM=90 / 10ATM=100), `min_gpu_tier` (`GPU_TIER_BELOW_MIN`, RTX 3050~5090), `min_case_size_mm`·`max_case_size_mm` (`CASE_SIZE_OUT_OF_RANGE`), `min_release_year` (`RELEASE_YEAR_BELOW_MIN`)
   - **오디오·포트·연결성**: `required_codecs` (`CODEC_NOT_SUPPORTED`: LDAC/aptX/SSC/LC3), `required_ports` (`PORT_NOT_SUPPORTED`: HDMI/Thunderbolt/USB-A/SD/LAN), `require_multipoint` (`MULTIPOINT_REQUIRED`), `require_transparency_mode` (`TRANSPARENCY_MODE_REQUIRED`), `require_multipairing` (`MULTIPAIRING_REQUIRED`)
   - **스마트폰 RAM 하한**: `min_ram_gb` (`RAM_BELOW_MIN`)를 스마트폰 후보 검증·랭커에 정식 연결
2. **조립 PC (`/pc`) 8종 신규 Hard-Filter 빔 서치 게이트 ([pc/engine.js](../backend/services/pc/engine.js))**:
   - `require_x3d`(3D V-Cache CPU), `gpu_brand`(`nvidia`/`amd`), `min_vram_gb`, `min_ram_gb`, `min_storage_gb`, `memory_type`(`DDR4`/`DDR5`), `cooler_type`(`AIR`/`AIO`), `min_psu_wattage_w`를 자연어에서 추출해 빔 서치 부품 풀 단계에서 엄격히 필터링합니다.
3. **프로덕션 AI 자연어 방어 & 서킷브레이커**:
   - **Hard-Filter Grounding Gate** ([recommendation-validator.js](../backend/services/recommendation-validator.js)): 원문에 근거가 없는 Gemini 환각 Hard 필터를 차단하고, 단일 축 최상급(`"배터리 제일 좋은"`)을 `spending_intent: "premium"`으로 오판하지 않도록 방어하며, 소프트 브랜드 언급(`"삼성 스마트폰"`)을 `preferred_brands`로 유지합니다.
   - **Gemini 서킷브레이커 & 로컬 폴백** ([ai-adapter.js](../backend/services/ai-adapter.js)): 연속 3회 일시 장애 시 30초간 서킷을 개방해 즉시 `local-nl-fallback-v1`(`degraded_fallback: true`)으로 무중단 응답합니다.
   - **자연어 증분 패치(`applyNaturalLanguageRefinement`)**: `POST /api/analysis`의 `previous_draft`를 통해 `"예산 20만원 올리고 무게 제한 빼줘"` 같은 다턴 후속 수정을 LLM 재호출 없이 즉시 패치합니다.
4. **`no_match` 25축 병목 진단기 & 프론트엔드 조건 칩 연동**:
   - [smartphone-catalog.js](../backend/services/smartphone-catalog.js) `buildRelaxationQuestions` 및 [catalog-recommendation-engine.js](../backend/services/catalog-recommendation-engine.js) `buildCatalogRelaxationQuestions`가 신규 18종 탈락 사유 건수를 집계해 병목 요약과 완화 질문을 생성합니다.
   - [RecommendView.vue](../front/src/views/RecommendView.vue), [PcBuilderView.vue](../front/src/views/PcBuilderView.vue), [HistoryView.vue](../front/src/views/HistoryView.vue), [RecommendationDetailView.vue](../front/src/views/RecommendationDetailView.vue)에서 25축 조건 칩 표시, 개별 `✕` 해제, `no_match` 원클릭 완화, `previous_draft` 후속 수정이 모두 동작합니다.

---

## 5. 앞으로 남은 작업 (체크리스트 & 팀 인계 사항)

### 5.1 완료된 DB 구축 및 데이터 적재 (`ea3746d` 반영)
- [x] **게임 요구 사양 테이블([003-game-requirements.sql](../backend/db/migrations/postgres/003-game-requirements.sql)) 생성 & 데이터 적재**
  - `games` 25건, `game_platforms` 43건, `game_requirements` 65건 적재 완료 ([import-game-requirements.js](../backend/scripts/import-game-requirements.js))
- [x] **공통 카탈로그·스마트폰 실측 성능 테이블([004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql)) 생성 & 데이터 적재**
  - `catalog_performance_measurements` 231건([import-catalog-performance.js](../backend/scripts/import-catalog-performance.js)), `smartphone_performance_measurements` 167건([import-smartphone-performance.js](../backend/scripts/import-smartphone-performance.js)) 적재 완료

### 5.2 운영·배포 전 확인 항목 (2026-11-29 검증 완료)
- [x] **스마트폰 24시간 실시간 실구매가(`purchase_verified`) 수집기 무결성 점검 완료** ([DEVICE_DATA_MANAGEMENT.md](DEVICE_DATA_MANAGEMENT.md))
  - `node backend/scripts/collect-live-danawa-prices.js --plan` 읽기 전용 점검(`totalGroups: 98`, `dbWritesAttempted: 0`) 통과. 현재도 `retained_observation: true` 정책으로 42종(95옵션) 추천이 정상 동작하며, 운영 환경에서 24시간 내 최신 `purchase_verified` 배지가 필요할 때만 `--live --apply`를 선택 실행합니다.
- [x] **오프라인 격리 Mock-DB 라우트 종단간 통합 테스트(`ROUTE-E2E-01`) 구축 완료**
  - 공용 Supabase DB에 0건의 쓰기를 보장하면서 `POST /api/analysis`(초기 분석 + `previous_draft` 다턴 수정), `POST /api/recommendations`(원자적 `processing` → `recommend` 트랜잭션 + 25축 `no_match` `filter_diagnostics` 및 완화 질문), `GET /api/recommendations`, `GET /api/recommendations/:id`, `DELETE /api/recommendations/:id`를 검증하는 라우트 통합 테스트를 [api-contract-and-security.test.js](../backend/test/api-contract-and-security.test.js)에 추가 완료.
- [x] **`/compare` 다크모드 상세 사양표 글자 명암비 개선 및 회귀 테스트 완료**
  - [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 레이아웃·구조를 100% 유지하면서 [home-theme.css](../front/src/styles/home-theme.css), [CatalogComparison.vue](../front/src/components/CatalogComparison.vue), [SpecComparison.vue](../front/src/components/SpecComparison.vue), [CompareView.vue](../front/src/views/CompareView.vue)의 다크모드 표 좌측 항목명(`th[scope="row"]`, `.spec-label-cell`), 그룹 헤더(`.group-heading th`, `.category-header-row th`), 개인화 배지(`.verdict-personal-key`, `.cell-personal-tag`: `var(--acc2, #1d4ed8)`) 명암비를 개선하고 [compare-ui.test.cjs](../front/test/compare-ui.test.cjs) 회귀 검증을 통과했습니다.

### 5.3 의도적으로 제외한 선택 항목 (진행 안 함)
- 스마트폰 `/compare`(`SpecComparison.vue`)의 별도 실측 성능 표 API 연결: 백엔드 `/api/catalog/smartphone/compare` 연동 및 화면 4분류 정형 사양 배지만 유지

---

## 9. 사용자 지정 우선순위 랭킹(`priority_mode`) 및 4단계 엔진 리팩토링 (2026-11-29 완료)

- **사용자 지정 우선순위 정책 (`scoring-utils.js#resolvePriorityPolicy`)**:
  - 6개 기기 제품군(`/recommend`)과 조립 PC 견적(`/pc`) 공통으로 `priority_mode` (`auto` | `ranked` | `equal`) 및 `priority_order` 지원.
  - `auto`: 기존 성향·질의 기반 자동 가중치 유지.
  - `ranked`: 사용자가 지정한 순서대로 선두 집중 가중치 부여.
  - `equal`: 모든 평가 축 동일 비중 적용.
  - 프론트엔드 `PriorityRankerBar.vue`에서 1순위 강조/대비 시각 계층을 제공하며 `RecommendView.vue`, `PcBuilderView.vue`, `HistoryView.vue`, `RecommendationDetailView.vue`와 양방향 동기화.
- **엔진 모듈 분리 및 SSOT 정비**:
  - `scoring-utils.js`: `resolvePriorityPolicy`, `summarizeExclusionDiagnostics` 단일화.
  - `smartphone-catalog.js`: `checkSmartphoneSpecHardConditions` 공통화.
  - `catalog-explainer.js` *(신규 분리)*: 추천 이유·근거·트레이드오프·개인화 요약·`no_match` 완화 질문 생성을 `catalog-recommendation-engine.js`에서 분리 (기존 export 100% 보존).
  - `pc/compatibility.js` *(신규 분리)*: 조립 PC 12대 호환성 규칙·스왑 진단·Stage 2 메인보드 `socket:memory_type` 사전 인덱싱을 `pc/engine.js`에서 분리.
  - `routes/recommendations.js`: 추천 즉시 저장/비동기 완료/실패 처리 헬퍼(`saveImmediateRecommendation`, `finalizeProcessingRecommendation`, `markProcessingFailed`) 일원화.
