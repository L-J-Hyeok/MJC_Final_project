# 기기로움 (Kikirowum) — 추천·성능·비교·게임 사양 알고리즘 개발 현황 및 인계 문서

> 최종 갱신: 2026-11-26  
> 대상: 백엔드 AI 자연어 분석·추천·업그레이드·기기 비교 알고리즘 및 프론트엔드 연동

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
- **예산·수치 다중 파싱 및 최소 예산 하한(`budget_min_krw`) 정식 도입 (`Stage 1`, `2026-11-26` 보강)**:
  - 범위(`100~150만원`, `100만원 넘고/초과/이상 150만원 이하`, `최소 90만원 최대 130만원`), 하한 단독(`100만원 이상`), 만원대(`±10만 원` 여유: `150만원대 → 140~160만원`, `80만원대 → 70~90만원`, `20만원대 → 10~30만원`, `100만원대 → 90~190만원`), 초·중·후반(`100만원 초반/중반/후반`), 한글 수사(`백오십만원`), 구어체(`안팎/언더`), 과거 구매가 마스킹, RAM(`64기가`)·저장용량(`1테라`)·무게(`g`/`kg`)·주사율(`Hz`) 분리 추출
  - `hard.budget_min_krw`를 `ai-adapter.js`, `recommendation-validator.js`(Gemini 사후 보정 포함), `smartphone-catalog.js`, `recommendation-ranker.js`, `catalog-recommendation-engine.js`(`UNDER_BUDGET`), `RecommendationQuestions.vue`, `RecommendView.vue` 전 구간에 연결하여 하한 미만 저가 모델 혼입 차단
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
| **노트북 (한컴/휴대)** | *"180만원 이하 한컴오피스랑 관공서 사이트 써야 하는 14인치 가벼운 대학생 노트북"* | `preferred_os: "windows"`, `portability` 우선 | **#1** LG gram 14 (`1,507,790원`) |
| **노트북 (고급RTX)** | *"350만원 이하 외장그래픽 RTX 탑재 최고급 크리에이터 노트북"* | `require_discrete_gpu: true`, `spending_intent: "premium"` | **#1** LG gram Pro 16 (`2,851,590원`) |
| **스마트워치** | *"60만원 이하 아이폰 연동 40mm 여자 손목용 작은 스마트워치"* | `compatible_os: "ios"`, `portability` | **#1** Apple Watch Series 10 42mm (`484,000원`) |
| **무선이어폰** | *"30만원 이하 독서실이랑 지하철 출퇴근할 때 낄 무선이어폰"* | `require_anc: true` 자동 활성화 | **#1** Galaxy Buds3 (`129,000원`) |
| **스피커** | *"20만원대 캠핑 야외에서 쓸 방수 블루투스 스피커"* | `require_water_resistance: true` | **#1** JBL Flip 7 35W (`129,120원`) |

---

## 5. 앞으로 남은 작업 (체크리스트 & 팀 인계 사항)

### 5.1 완료된 DB 구축 및 데이터 적재 (`ea3746d` 반영)
- [x] **게임 요구 사양 테이블([003-game-requirements.sql](../backend/db/migrations/postgres/003-game-requirements.sql)) 생성 & 데이터 적재**
  - `games` 25건, `game_platforms` 43건, `game_requirements` 65건 적재 완료 ([import-game-requirements.js](../backend/scripts/import-game-requirements.js))
- [x] **공통 카탈로그·스마트폰 실측 성능 테이블([004-catalog-performance-measurements.sql](../backend/db/migrations/postgres/004-catalog-performance-measurements.sql)) 생성 & 데이터 적재**
  - `catalog_performance_measurements` 231건([import-catalog-performance.js](../backend/scripts/import-catalog-performance.js)), `smartphone_performance_measurements` 167건([import-smartphone-performance.js](../backend/scripts/import-smartphone-performance.js)) 적재 완료

### 5.2 운영·배포 전 확인 항목
- [ ] **스마트폰 24시간 실시간 실구매가(`purchase_verified`) 갱신 (선택/운영)** ([DEVICE_DATA_MANAGEMENT.md](DEVICE_DATA_MANAGEMENT.md))
  - 현재도 `retained_observation: true` 정책으로 42종(95옵션) 추천이 정상 동작하나, 24시간 내 최신 `purchase_verified` 배지가 필요할 때는 격리 DB 쓰기 검증 후 [collect-live-danawa-prices.js](../backend/scripts/collect-live-danawa-prices.js) 실행
- [ ] **배포 전 격리 DB 실 통합 테스트(`RUN_ISOLATED_DB_TESTS=1`) & 로그인 E2E**
  - 격리 테스트 PostgreSQL 환경에서 DB 쓰기 포함 통합 테스트 3건(`recommendation.test.js`, `catalog-recommendation.test.js`, `catalog-upgrade.test.js`) 실행 및 로그인 후 브라우저 추천 저장 확인
- [ ] **[프론트 담당 인계 참고] `/compare` 다크모드 상세 표 글자 대비 점검**
  - 브라우저 점검 시 다크모드 `/compare`의 `상세 사양 비교` 표 좌측 항목명·그룹 헤더 대비 저하 확인 (`DESIGN_SYSTEM.md` 보존 원칙에 따라 백엔드 수정 범위에서 제외)

### 5.3 의도적으로 제외한 선택 항목 (진행 안 함)
- 스마트폰 `/compare`(`SpecComparison.vue`)의 별도 실측 성능 표 API 연결: 백엔드 `/api/catalog/smartphone/compare` 연동 및 화면 4분류 정형 사양 배지만 유지
