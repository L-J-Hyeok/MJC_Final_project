# 기기로움 (Kikirowum) 최근 작업 종합 요약 (`docs/WORK_SUMMARY.md`)

> 연관 문서: [CURRENT_STATUS.md](CURRENT_STATUS.md), [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md), [ALGORITHM_MODIFY.md](ALGORITHM_MODIFY.md), [BACKEND.md](BACKEND.md), [TEST_PLAN.md](TEST_PLAN.md)
>
> 이 문서는 2026-11-26 ~ 2026-11-29 기간의 분산된 작업 요약·구현 계획 문서(`BACKEND_WORK_SUMMARY_2026_11_26.md`, `WORK_SUMMARY_2026-11-28.md`, `COMPARE_PERSONALIZATION_PLAN.md`, `USER_PRIORITY_RANKING_PLAN.md`)를 하나로 통합한 최신 변경 종합본입니다.

---

## 1. 2026-11-29 — 사용자 지정 우선순위·UI 고도화·105종 E2E·백엔드 4단계 리팩토링

### 1-1. 사용자 지정 우선순위 랭킹 (`priority_mode: 'auto' | 'ranked' | 'equal'`)

6개 기기 제품군(`/recommend`)과 조립 PC 견적(`/pc`) 양쪽에서 사용자가 중요 항목 순위를 직접 지정하거나 동일 비중으로 평가할 수 있도록 전 구간을 연동했습니다.

- **단일 진실 원천 (`resolvePriorityPolicy`)**: `backend/services/scoring-utils.js`에서 `priority_mode`와 `priority_order`를 정규화하고 가중치를 결정적으로 계산합니다.
  - `auto`: 기존 사용자 성향·질의 기반 자동 가중치 유지.
  - `ranked`: 사용자가 지정한 순서대로 `priority_weights`(선두 집중 지수/선형 블렌딩) 부여.
  - `equal`: 모든 항목에 동일 가중치 부여.
- **프론트엔드 UX & 시각 계층 재설계**:
  - `front/src/components/PriorityRankerBar.vue`: 모드 선택(`자동` / `우선순위 지정` / `모두 동일`)과 순위 지정 칩의 대비·크기·강조 배지를 재설계하여 1순위 핵심 축과 보조 축이 한눈에 구분되도록 개선.
  - `front/src/views/RecommendView.vue`, `front/src/views/PcBuilderView.vue`, `front/src/views/HistoryView.vue`, `front/src/views/RecommendationDetailView.vue`: 우선순위 설정 전송, 이력 재실행·상세 복원 동기화.
- **PC 견적 엔진 연동**: `backend/services/pc/engine.js` 및 `backend/routes/pc.js`에서 `priority_mode`, `priority_order`에 따른 6축(성능·가성비·소음/발열·확장성·전력효율·크기/외관) 가중치 반영 및 응답 메타 반환.

### 1-2. `/compare` 다크모드 대비 개선 및 오프라인 E2E 라우트 통합

- **다크모드 시인성 보정**: `front/src/styles/home-theme.css`, `front/src/components/CatalogComparison.vue`, `front/src/components/SpecComparison.vue`, `front/src/views/CompareView.vue`의 스펙 비교표 텍스트/배경/경계선 대비를 보정하고 `front/test/compare-ui.test.cjs`로 회귀 검증.
- **오프라인 Mock-DB E2E (`ROUTE-E2E-01`)**: `backend/test/`에 Mock DB 기반 라우트 통합 검증 추가 및 다나와 수집기 `--plan` 동작 검증.

### 1-3. 6개 제품군 + 조립 PC 105종 자연어 실 DB(읽기 전용) E2E 검증 및 6건 엣지 보정

- **검증 규모**: 6개 제품군(스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커) 각 15종 + 조립 PC 15종 = **총 105건** 자연어 질의 E2E 테스트 **105 / 105 통과** (내부 점수/가중치 유출 0건).
- **발견·수정된 6건의 엣지 케이스 (`nl-parser.js`, `pc/engine.js`)**:
  1. `"50만 원대"`, `"100만 원 전후"` 등 근사 예산 표현 파싱 정확도 보강.
  2. PC 자연어에서 CPU/GPU 브랜드·X3D·VRAM·RAM·SSD·파워 용량 복합 조건 누락 보정.
  3. 조립 PC 빔 서치 후보 부족 시 단계적 완화 폴백(`no_match` 진단 포함) 안정화.
  4. 단일 축 최상급 표현과 전체 프리미엄 성향(`spending_intent`) 분리 유지.
  5. 보유 기기/OS 호환 제약(`galaxy`/`apple` 연동)과 일반 브랜드 선호 구분 강화.
  6. 추천 결과 메타 및 설명 문구 일관성 검증.

### 1-4. 백엔드 추천·PC 엔진 4단계 구조 리팩토링

기존 동작과 API 계약을 100% 보존하면서 중복 제거·모듈 분리·성능 최적화를 완료했습니다.

| 단계 | 대상 파일 | 핵심 변경 |
|---|---|---|
| **1단계 (SSOT · 사전계산)** | `scoring-utils.js`, `smartphone-catalog.js`, `recommendation-ranker.js`, `catalog-recommendation-engine.js` | `resolvePriorityPolicy`, `summarizeExclusionDiagnostics`를 `scoring-utils.js`로 통합; `checkSmartphoneSpecHardConditions` 공통화; 후보 루프 밖에서 `extractCanonicalConstraints`/`isGiftQuery` 1회 사전 계산 |
| **2단계 (설명기 분리)** | `catalog-explainer.js` *(신규, 848줄)*, `catalog-recommendation-engine.js` *(2,534줄 → 1,724줄)* | 추천 이유·근거·트레이드오프·개인화 요약·`no_match` 완화 질문 생성 로직을 `catalog-explainer.js`로 분리 (기존 export 100% 유지) |
| **3단계 (PC 호환성 분리)** | `pc/compatibility.js` *(신규, 236줄)*, `pc/engine.js` *(1,709줄 → 1,490줄)* | 12대 호환성 규칙·스왑 진단·소켓/메모리 인덱싱을 `pc/compatibility.js`로 분리 및 Stage 2 메인보드 `socket:memory_type` 사전 인덱싱 적용 |
| **4단계 (라우트 중복 제거)** | `routes/recommendations.js` | `saveImmediateRecommendation`, `finalizeProcessingRecommendation`, `markProcessingFailed` 헬퍼 추출로 추천 저장/완료/실패 처리 일원화 |

---

## 2. 2026-11-28 — 25축 Hard-Filter 체 엔진 · `/compare` 개인화 ON/OFF · 보안·골든 평가셋

- **25축 복합 Hard-Filter 체(Sieve) & `no_match` 병목 진단기**:
  - 6개 제품군 18종 세부 조건(화면 크기, 배터리 mAh/Wh/시간, 고속충전 W, 스피커 출력 W, 방수 등급, 외장 GPU 등급, 워치 케이스 크기, 출시 연도, 코덱, 포트, 멀티포인트/주변소리/멀티페어링, 스마트폰 RAM) 및 양보 축(`conceded_axes`) 종단간 강제.
  - 조립 PC 8종 하드 필터(`require_x3d`, `gpu_brand`, `min_vram_gb`, `min_ram_gb`, `min_storage_gb`, `memory_type`, `cooler_type`, `min_psu_wattage_w`) 빔 서치 게이트 적용.
  - 조건 충족 실패 시 `no_match` 병목 원인을 집계해 원클릭 완화 칩(`buildRelaxationQuestions`, `buildCatalogRelaxationQuestions`) 제공.
  - 다턴 자연어 수정 시 `previous_draft` 증분 패치(`applyNaturalLanguageRefinement`) 지원.
- **`/compare` 개인화 맞춤 비교 (ON/OFF)**:
  - 기본 OFF 시 기존 객관 사양 비교(`/api/catalog/:category/compare`) 100% 보존.
  - ON 시 `backend/services/compare-personalization.js` 및 `routes/compare-personalization.js`(`POST /api/compare/personalized-insights`, `POST /api/compare/personalized-report`)로 성향 기반 추천 1순위·항목별 승자·6개 제품군 보유 기기 정량 사양 변화 제공.
- **프롬프트 인젝션 방어 & 골든 평가셋**:
  - `ai-adapter.js`에 `detectPromptInjection`, `sanitizeUntrustedTextForPrompt`, `<untrusted_user_input>` 경계 격리 추가.
  - `backend/test/recsys-pipeline-regression.test.js`, `api-contract-and-security.test.js`, `golden-eval-benchmark.test.js`(28건 골든 평가셋) 구축.

---

## 3. 2026-11-26 — 백엔드·프론트·DB 감사 및 초기 리팩토링

- **프론트-백엔드 API 계약 정렬**: `front/src/api/` 및 4개 뷰(`RecommendView.vue`, `CompareView.vue`, `OwnedDevices` 연동, `AdminView.vue`)의 엔드포인트·응답 필드 불일치 해소.
- **DB 및 보안/성능 기반 정비**: Supabase PostgreSQL 공개 게이트(`product-publication.js`) 일관화, N+1 쿼리 제거, AI 응답 캐시(`ai-response-cache.js`)·운영 지표(`ops-metrics.js`) 안정화.

---

## 4. 최신 누적 검증 수치 (코드 최종 편집 이후 기준)

| 검증 항목 | 실행 명령 / 방식 | 결과 |
|---|---|---|
| **백엔드 문법 검사** | `npm --prefix backend run check:syntax` | **138개 JS 파일, 0 오류** |
| **백엔드 단위·통합 테스트** | `AI_PROVIDER=mock NODE_ENV=test npm --prefix backend test` | **417 tests (2 suites): 403 pass / 0 fail / 14 skipped** *(격리 PG·실 Gemini·레거시 환경 의존 스킵)* |
| **프론트엔드 프로덕션 빌드** | `npm --prefix front run build` | **성공 (0 errors)** |
| **프론트엔드 UI 테스트** | `compare-ui`, `recommendation-ui`, `unified-catalog`, `admin-candidates-ui` | **56 tests: 55 pass / 0 fail / 1 skipped** *(Pillow 미설치 1건)* |
| **실 DB 읽기 전용 NL E2E** | 6개 제품군×15 + 조립 PC×15 = 105종 시나리오 | **105 / 105 pass (0 fail, 내부 점수 유출 0건)** |
