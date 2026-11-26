# `/compare` 개인화 맞춤 비교 (ON/OFF) 기능 기획서

> **기준 베이스**: `origin/main` 최신 커밋(`ad90257`) 반영 상태  
> **목표**: 기존 `/compare` 제품 스펙 비교 엔진·디자인·성능을 100% 보존하면서, 사용자가 원할 때만 버튼을 눌러 **로그인 성향(`user_profiles`) + 대표 기기(`owned_devices`) 기준 맞춤 추천 배지 및 AI 리포트**로 ON/OFF 전환하는 기능 설계

---

## 1. 핵심 설계 원칙 (안정성 · 경량화)

1. **기본 진입(OFF) 부하 0%**
   - 페이지 진입 및 기기 선택 시에는 기존과 완전히 동일한 API(`phoneApi.listAll`, `GET /api/catalog/:category/compare`)만 호출합니다.
   - 추가 DB 조회, 추천 알고리즘 실행, AI 호출이 전혀 발생하지 않습니다.
2. **기존 비교 엔진 무수정 · 독립 레이어**
   - 기존 `GET /api/catalog/:category/compare` 응답 스키마와 `SpecComparison.vue` / `CatalogComparison.vue`의 객관 비교(`우세` / `동률` / `값 다름`) 계산 로직은 수정하지 않습니다.
   - 개인화 기능은 **신규 API + 프론트엔드 optional prop**으로 분리하여, 개인화 API에 오류가 나더라도 기본 스펙 비교 화면은 정상 동작합니다.
3. **초경량 계산 (2~3개 비교 기기 한정) + 결과 캐시**
   - 전체 카탈로그(수백 건)를 다시 탐색하지 않고, **현재 비교표에 선택된 2~3개 기기**만 대상으로 내 프로필 1건 + 대표 기기 1건을 대입해 계산합니다.
   - 프론트엔드 메모리에 `(카테고리 + 선택된 기기 ID 조합)` 기준으로 결과를 캐시해, 같은 기기에서 `ON ↔ OFF`를 다시 누를 때는 추가 API 호출 없이 **즉시 전환**됩니다.
4. **정책 준수 (`AGENTS.md`)**
   - 추천 순위와 1순위 기기 확정은 서버 알고리즘이 결정적으로 수행합니다.
   - 내부 점수(예: `0.842`) 및 가중치 원값은 API 응답·UI에 노출하지 않습니다.
   - AI(Gemini)는 서버가 확정한 결과를 바탕으로 **자연어 추천 리포트 설명**만 작성하며, AI 실패/미지원 시 서버 템플릿 폴백으로 동작합니다.

---

## 2. 사용자 흐름 (UX · ON/OFF 전환)

### 2.1 OFF 상태 (기본 화면)
- 로그인 여부와 관계없이 지금과 동일한 **객관 스펙 비교표**(`우세` / `동률` / `값 다름` / `비교 불가`)가 표시됩니다.
- 비교 툴바 및 비교표 하단에 **`내 성향·보유 기기 맞춤 추천 보기 (OFF)`** 버튼이 배치됩니다.

### 2.2 ON 상태 (버튼 클릭 시)
- **비로그인 상태일 때**:
  - 로그인 안내 메시지 및 `/login?next=/compare` 이동 링크를 표시합니다. (기존 비교표는 유지)
- **로그인 상태일 때**:
  1. **상단 맞춤 기준 바 표시**
     - 적용 중인 성향 요약과 등록된 대표 기기(예: `내 성향: 카메라·배터리 중심 · 가성비` | `대표 기기: Galaxy S25+`)를 표시합니다.
     - 성향 또는 대표 기기가 미등록된 경우에도 기본 성향으로 동작하되 `/profile` 설정 안내 링크를 함께 노출합니다.
  2. **비교표 배지 ON/OFF 전환 (중복 배지 방지)**
     - 기존 객관 `우세` 배지를 잠시 숨기고, 대신 **내 성향 기준 배지**로 전환합니다.
     - 사용자 성향과 직결된 스펙 행(예: 카메라, 배터리, 무게, 가격 등) 라벨 옆에 **`내 성향 핵심`** 칩 표시.
     - 해당 항목에서 사용자에게 더 유리한 기기 셀에 **`맞춤 추천`** 배지 및 은은한 강조 테두리 표시.
  3. **하단 맞춤 추천 리포트 카드 출력**
     - 현재 비교 중인 2~3개 기기 중 최종 추천 1개 모델을 강조하고 아래 내용을 정리해 보여줍니다:
       - **최종 추천 기기**: OOO님의 성향과 보유 기기를 기준으로 더 적합한 모델
       - **성향 매칭 이유**: 설정한 사용 목적·예산·소비 성향과 연결된 핵심 스펙 근거
       - **현재 대표 기기 대비 변화**: 등록된 대표 기기 대비 체감 개선 포인트(또는 현재 기기 유지 권장 여부)
       - **트레이드오프 / 유의사항**: 비교 대상 중 다른 기기가 더 앞서는 영역 안내
- **다시 클릭 시 (OFF 복귀)**:
  - 캐시된 상태만 전환하여 즉시 원래 객관 비교(`우세` / `동률`) 화면으로 돌아갑니다.

---

## 3. 백엔드 아키텍처

기존 추천 엔진(`ad90257`에서 리팩터링된 `scoring-utils.js` 포함)을 재사용하는 **얇은 어댑터 서비스 1개 + 라우트 2개**로 구성합니다.

### 3.1 신설 서비스: `backend/services/compare-personalization.js`
- **입력**: `uid`, `category`, 선택된 기기 목록
  - `smartphone`: `variant_id` 배열 기준
  - `tablet | laptop | smartwatch | earbuds | speaker`: `{ model_id, sku_id }` 배열 기준
- **조회 데이터 (읽기 전용)**:
  - `user_profiles`: 사용자 성향(`spending_style`, 사용 목적, 중요 요소, 예산 등)
  - `owned_devices`: 해당 카테고리의 현재 대표 기기 1건
  - 비교 대상 기기 2~3건의 스펙·가격·실측 성능 데이터
- **재사용 로직**:
  - 스마트폰: `recommendation-ranker.js`의 성향 가중치 및 후보 평가 + `upgrade-advisor.js`
  - 5개 제품군: `catalog-recommendation-engine.js`의 가중치/스코어링 + `catalog-upgrade-advisor.js` + `scoring-utils.js`

### 3.2 신설 API 엔드포인트
1. **`POST /api/compare/personalized-insights`** (로그인 필수, 401 체크)
   - **목적**: 표 안의 `내 성향 핵심` / `맞춤 추천` 배지를 즉시 렌더링하기 위한 경량 계산
   - **응답(요약)**:
     - `profile_summary`: `{ has_profile, has_owned_device, summary_labels, owned_device_name }`
     - `preferred_item_id`: 비교 대상 중 성향 1순위 식별자 (`variant_id` 또는 `sku_id`)
     - `important_fields`: 사용자 성향상 중요한 스펙 키 배열
     - `field_recommendations`: `{ [fieldKey]: { winner_ids: [...], reason_label: '...' } }`
2. **`POST /api/compare/personalized-report`** (로그인 필수, 401 체크)
   - **목적**: 비교 중인 기기들을 대상으로 한 맞춤형 추천 리포트 생성 (버튼 클릭 시 1회 호출)
   - **처리**: `personalized-insights` 결과 + 대표 기기 대비 스펙 차이를 서버에서 확정한 뒤 `ai-adapter.js`로 리포트 생성 (실패 시 서버 템플릿 폴백)
   - **응답(요약)**:
     - `recommended_item_id`, `recommended_model_name`
     - `headline`, `profile_reasons[]`, `owned_device_comparison`, `tradeoffs[]`, `source` (`ai` | `fallback`)

---

## 4. 프론트엔드 아키텍처

### 4.1 API 클라이언트
- `front/src/api/comparePersonalization.js` (신설) 또는 `catalog.js` / `smartphones.js`와 분리된 전용 모듈:
  - `fetchPersonalizedInsights({ category, items })`
  - `fetchPersonalizedReport({ category, items })`

### 4.2 컴포넌트 연동
- **`CompareView.vue` (스마트폰 비교)** & **`CatalogComparison.vue` (5개 제품군 비교)**
  - 상태: `personalizedMode` (`false` 기본값), `personalizedInsights`, `personalizedReport`, `personalizedLoading`, `personalizedCache`
  - 기기 선택 슬롯이나 옵션(용량/SKU)이 변경되면 `personalizedMode`를 `false`로 초기화하거나 캐시 키를 갱신해 어긋난 배지가 남지 않도록 처리
  - ON/OFF 토글 버튼 및 하단 추천 리포트 카드 렌더링
- **`SpecComparison.vue`** & **`CatalogComparison.vue`**
  - optional prop 추가:
    - `personalizedActive: Boolean` (기본 `false`)
    - `personalizedInsights: Object | null` (기본 `null`)
  - 렌더링 규칙:
    - `personalizedActive === false`: 기존 `fieldVerdict` / `verdict-badge` 그대로 출력 (100% 기존 동작)
    - `personalizedActive === true`: 객관 배지 대신 `내 성향 핵심` / `맞춤 추천` 배지 출력

---

## 5. 예외 처리 및 안전장치

| 상황 | 처리 방식 |
|---|---|
| 비로그인 상태에서 버튼 클릭 | 401 에러 화면으로 덮지 않고, 로그인 유도 배너만 표시 |
| 프로필 또는 대표 기기 미등록 | 등록된 정보만으로 계산하거나 기본 성향 안내 + `/profile` 이동 링크 제공 |
| 개인화 API / AI 호출 실패 | 독립 `try/catch`로 처리하여 기본 스펙 비교표는 절대 깨지지 않게 유지 (리포트는 서버 템플릿 폴백) |
| 기기 2~3개 변경 중 ON 상태 | 선택 기기가 바뀌면 자동으로 OFF 전환 또는 새 조합으로 재계산 |

---

## 6. 구현 및 검증 순서

1. **1단계 (백엔드)**: `compare-personalization.js` 및 `/api/compare/personalized-insights`, `/api/compare/personalized-report` 라우트 구현 + 단위 테스트(`AI_PROVIDER=mock`)
2. **2단계 (프론트엔드)**: `SpecComparison.vue`, `CatalogComparison.vue`, `CompareView.vue`에 ON/OFF 토글, 배지 전환, 하단 리포트 카드 추가
3. **3단계 (회귀 검증)**:
   - 기존 `front/test/compare-ui.test.cjs` 전체 통과 확인 (OFF 상태 무변경 검증)
   - 신규 개인화 비교 테스트 및 실제 로컬 서버(`127.0.0.1:8080` / `:3000`) 동작 확인
