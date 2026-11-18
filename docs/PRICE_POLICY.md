# 기기로움 가격 · 다나와 수집 정책 (`docs/PRICE_POLICY.md`)

> 이 문서는 기기로움 팀원 및 AI 에이전트가 6개 제품군의 가격 수집·저장·만료 판정·표시·추천·최저가 추이 원칙을 동일하게 이해하고 유지하기 위한 공용 기준 문서입니다.  
> 기준 코드: `backend/services/smartphone-catalog.js`, `smartphone-price-preview.js`, `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js`, `danawa-seller-prices.js`, `price-history.js`, `admin-dashboard.js`, `backend/routes/smartphones.js`, `backend/routes/catalog.js`

---

## A. 마지막 관측 가격 유지 정책

기기로움의 확정 정책은 다음과 같습니다.

> **새로운 가격 관측 데이터가 들어오기 전까지 마지막으로 확인된 가격을 계속 표시합니다.**

- **24시간 경과 시 삭제 금지**: 24시간이 지나도 기존 관측 행을 DB에서 삭제하지 않습니다.
- **임의 `null` 전환 금지**: 새로운 가격이 아직 수집되지 않았다는 이유로 기존 가격을 `가격 정보 없음`(`null`)으로 지우지 않습니다.
- **과거 참고가격 유지**: 마지막 정상 관측 가격은 `retained_observation: true`로 유지되며, 과거 참고가격으로 계속 표시합니다.
- **신규 가격 우선 선택**: 새로운 정상 관측 데이터가 들어오면 신선한 가격(`is_expired: false`)과 최신 관측 시각(`observed_at DESC, id DESC`)을 우선 선택합니다(`smartphone-catalog.js` `selectBestPrice()`, `smartphone-price-preview.js` `buildCandidatePriceObject()`).
- **이력 보존**: 기존 관측 행은 덮어쓰지 않고 시계열 가격 이력으로 누적 보존합니다.
- **가격 정보 없음 기준**: 관측 이력이 **전혀 없는** 제품/SKU에만 가격 정보 없음 상태를 표시합니다.
- **무효·오염 관측값 격리**: `status = 'invalid'`(또는 `voided`/`cancelled`/`revoked`/`rejected`), `valid === false`, 비정상 URL, 미래 `observed_at` 등의 무효 관측값은 정상 마지막 관측값을 덮어쓰거나 대체하지 못합니다(`smartphone-catalog.js` `evaluateObservation()`).

---

## B. 24시간 가격 신선도 정책

**24시간은 가격 표시 여부를 결정하는 기준이 아니라, 가격 정보의 신선도(Freshness)를 판정하는 기준입니다.**

| 구분 | 기준 (`evaluateObservation`, `TWENTY_FOUR_HOURS_MS`) | 화면 표시 | 현재 검증 실구매가 취급 여부 |
|---|---|---|---|
| **신선한 관측 가격** | `observed_at <= now < expires_at` 이고 `now - observed_at < 24h` (`expires_at - observed_at <= 24h`) | 표시 | 조건 충족 시 가능 (`purchase_verified: true`) |
| **24시간 초과 가격** | `expires_at <= now` 또는 `now - observed_at >= 24h` | **마지막 관측 참고가격으로 계속 표시** | **불가** (`is_expired: true`, `purchase_verified: false`) |

### 실제 API 가격 필드 의미 (코드 기준)

존재하지 않는 임의 필드를 추가하지 않으며, 실제 백엔드 응답에 존재하는 필드만 기준으로 사용합니다.

| 필드 | 실제 의미 | 생성·사용 코드 위치 |
|---|---|---|
| `is_expired` | 관측 시각·만료 시각 기준 24시간 신선도 만료 여부 (`true` / `false`) | `smartphone-catalog.js` `evaluateObservation()`, `smartphone-price-preview.js` `buildCandidatePriceObject()`, `danawa-seller-prices.js` `summarizeSellerPrices()`, `front/src/components/SpecComparison.vue` |
| `purchase_verified` | 24시간 이내이면서 배송비·재고·신품·자급제·무조건 구매 조건이 모두 확인된 현재 실구매가 여부 (`eligible && !is_expired && ttlWithin24h`) | `smartphone-catalog.js` `evaluateObservation()`, `smartphone-price-preview.js` `selectPrice()` / `buildCandidatePriceObject()`, `routes/smartphones.js`, `recommendation-validator.js` |
| `price_source` | 가격 출처 및 성격 구분 (`verified_sale`, `danawa_reference`, `reference_sale`, `official_launch`) | `smartphone-catalog.js`, `smartphone-price-preview.js`, `routes/catalog.js` (`danawa_reference` / `seller_reference`) |
| `retained_observation` | 마지막 정상 관측 가격 유지 대상 여부 (`eligible \|\| referenceUsable`). 만료 후에도 `true`를 유지해 가격이 사라지지 않도록 보장 | `smartphone-catalog.js`, `smartphone-price-preview.js`, `recommendation-ranker.js`, `routes/smartphones.js`, `routes/recommendations.js` |
| `observed_at` | 실제 가격을 확인·관측한 시각 (ISO-8601) | `price_observations.observed_at`, `catalog_price_observations.observed_at` |
| `expires_at` | 스마트폰 가격 관측의 신선도 만료 기준 시각 (최대 `observed_at + 24h`) | `price_observations.expires_at` *(스마트폰 전용; `catalog_price_observations`에는 없음)* |
| `warning` | 참고가격·배송비 미확인·24시간 경과 등 사용자 안내 문구 | `smartphone-catalog.js`, `smartphone-price-preview.js`, `danawa-price-sync.js`, `recommendation-validator.js` |

---

## C. 다나와 가격 수집 정책

### 1) 가격 유형 구분 규칙 (구현 완료)

| `price_source` | 의미 | 주요 조건 및 처리 |
|---|---|---|
| `verified_sale` | 현재 구매 가능 조건이 검증된 실판매가 | 24시간 이내(`!is_expired && ttlWithin24h`), `unconditional/in_stock/is_new/is_unlocked = true`, 배송비 확인(`shipping_krw !== null`), `purchase_verified: true`. 만료 시 `buildCandidatePriceObject()`에서 `reference_sale` + `purchase_verified: false`로 하향 표시 |
| `danawa_reference` | 다나와 검색 기준 참고 최저가 | `seller_name = '다나와 기준 최저가'` (`price_observations`) 또는 `prod.danawa.com` URL(`catalog_price_observations`). 배송비·재고·결제조건 미검증(`shipping_krw = null`, `purchase_verified: false`) |
| `reference_sale` | 조건 미확인 참고 판매가 / 관리자 수동 참고가 / 만료된 기존 판매가 / 개발 참고 스냅샷 | `source_name = 'admin_snapshot'` 또는 만료된 `verified_sale` 등. `purchase_verified: false`로 검증 실구매가와 구분 |
| `official_launch` | 국내 공식 출고가 (개발 폴백 전용) | `NODE_ENV=development` 및 `ALLOW_DEVELOPMENT_PRICES=true` 동시 활성화 시에만 제한적 사용(`development_only: true`). 운영 환경 차단 |

### 2) 매칭·필터링·보존 규칙 (구현 완료)
- **엄격한 옵션 일치 검증 (`danawa-price-matcher.js`)**: 국내 모델번호(`SM-...`, `A####`), 저장 용량(`storage_gb`), RAM(`ram_gb`, 동일 용량에 복수 RAM이 존재하면 `require_explicit_ram` 강제), 색상 별칭(`COLOR_ALIAS_DEFINITIONS`), 공식 SKU(`official_sku`)를 대조합니다.
- **제외 대상 필터링**: 중고, 리퍼, 약정/번호이동/기기변경/통신사 전용(`smartphone-sales-channel.js`), 해외직구/해외판, 액세서리(`ACCESSORY_KEYWORDS`), 비정상 저가(`MIN_VALID_PHONE_PRICE_KRW = 50,000원`, 출고가 대비 25% 미만 등) 및 출고가 대비 150% 초과 비정상 할증가(`DECISIONS.md 8-2.5`)는 채택하지 않습니다.
- **판매 조건·배송비 처리**: 확인되지 않은 `shipping_krw`는 `null`로 보존하며 `0`으로 추정하지 않습니다. `verified_sale` 총액은 `amount_krw + shipping_krw` 기준입니다.
- **수집 실패 시 기존 가격 유지**: 검색 결과가 없거나 매칭에 실패해도 기존 DB의 마지막 관측 가격을 삭제하거나 덮어쓰지 않습니다.
- **출처 URL 및 관측 시각**: 모든 관측 행은 유효한 출처 URL(`source_url` / `product_url`)과 실제 `observed_at`을 함께 저장합니다.
- **중복 방지**: 스마트폰은 `persistDanawaReferenceObservations()`에서 동일 `(variant_id, source_name, seller_name, scope)`의 동일 금액·URL 활성 행을 스킵하며, 비스마트폰은 `uq_catalog_price_observation (model_id, target_key, seller_name, currency, observed_at)` 유니크 제약으로 중복을 차단합니다.
- **약관 및 접근 정책 준수 (`DECISIONS.md D-028/D-029`)**: `danawa-price-adapter.js`는 기본 `mock` 모드이며 명시적 승인 플래그(`apply`, `allowDbWrite`, `permissionRef`) 없이 DB 쓰기나 실조회를 실행하지 않습니다. `prod.danawa.com/info/ajax/` 등 금지 경로 호출 및 무단 대량 스크래핑을 금지합니다.

### 3) 구현 상태 구분

| 항목 | 현재 상태 | 비고 |
|---|---|---|
| 다나와 검색 정규화·엄격 옵션 매칭·24h TTL 매핑·이력 누적 저장 로직 | **구현 완료** | `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js` |
| 수동 CLI 수집 스크립트 PostgreSQL 호환성 (`JSONB` / `BOOLEAN`) | **구현 완료 (쓰기 실실행 미검증)** | `collect-live-danawa-prices.js`, `supplement-missing-prices.js` (격리 PostgreSQL 실쓰기 검증 필요) |
| 24시간 주기 자동 가격 재수집 스케줄러/배치 운영 | **미구현 (정책상 요구사항)** | 현재 수동 CLI 기반; 공용 Supabase 현재 관측 데이터는 24시간 경과 상태 |
| 지정 판매처(쿠팡·G마켓·11번가·공식몰) 공식 API/피드 계약 및 저장 | **미구현 / 선택 확장 보류** | 공급처 계약·권한 미확보 + `005-seller-prices` 스키마 미적용 |

---

## D. 스마트폰과 비스마트폰 가격 구조 차이

스마트폰과 비스마트폰 5개 제품군(`tablet`, `laptop`, `smartwatch`, `earbuds`, `speaker`)은 서로 다른 테이블과 만료 구조를 사용합니다. **비스마트폰 테이블에 `expires_at`이 있다고 가정해서는 안 됩니다.**

| 비교 항목 | 스마트폰 (`price_observations`) | 비스마트폰 5개 제품군 (`catalog_price_observations`) |
|---|---|---|
| **연결 대상** | `variant_id` (필수 FK → `smartphone_variants.id`) | `model_id` (필수) + `sku_id` 또는 `price_group_id` (선택, 상호배타 `ck_catalog_prices_target_xor`) |
| **대상 식별 키** | `variant_id` 직접 참조 | `target_key` (**PostgreSQL `GENERATED ALWAYS AS (...) STORED`**: `'s:<sku_id>'` / `'g:<price_group_id>'` / `'model'`) — **INSERT 시 직접 지정 금지** |
| **가격 컬럼** | `amount_krw` (`INTEGER`), `shipping_krw` (`INTEGER NULL`) | `amount_minor` (`BIGINT`), `currency` (`CHAR(3)`, 기본 `'KRW'`) |
| **만료·시각 컬럼** | `observed_at` + **`expires_at` (`NOT NULL`, `expires_at > observed_at`)** | `observed_at` + `checked_at` (`checked_at >= observed_at`) — **`expires_at` 컬럼 없음** |
| **상태·조건 컬럼** | `unconditional`, `in_stock`, `is_new`, `is_unlocked` (`BOOLEAN NOT NULL`), `conditions_text` | `status` (`'normal' \| 'invalid'`) |
| **출처 URL** | `source_name`, `source_url` (`NOT NULL`) | `seller_name`, `product_url` (`NOT NULL`, 호스트가 `prod.danawa.com`이면 `danawa_reference`, 그 외 `seller_reference`) |
| **조회 로직** | `routes/smartphones.js` + `smartphone-catalog.js` + `smartphone-price-preview.js` | `routes/catalog.js` `storedPrices()` (`target_key`별 최신 `normal` 행 선택, label: `'수집 당시 참고 가격'`) |
| **만료 판정** | `evaluateObservation()`에서 `expires_at <= now` 또는 `now - observed_at >= 24h`로 `is_expired` 계산 (만료 후에도 `retained_observation` 유지) | 별도 `expires_at` 만료 차단 없이 `status = 'normal'` 최신 수집 참고가격 표시 (`observed_at`/`checked_at` 함께 제공) |

---

## E. 가격 추이 정책 (`price-history.js` · `PriceTrendChart.vue`)

조원이 구현한 최저가 추이 기능과 기존 데이터 정합성 원칙을 그대로 보존합니다.

- **이력 누적 및 삭제 금지**: 과거 관측 행을 삭제하거나 새 가격으로 덮어쓰지 않고, 실제 DB에 존재하는 관측값만 KST 일자별 최저가로 집계해 그래프에 제공합니다(`price-history.js` `buildPriceHistoryPayload()`).
- **정상 빈 상태 기준**: 관측 기록이 전혀 없는 제품/SKU만 `points: []`("아직 수집된 가격 추이가 없습니다.")로 표시하며 가짜 추이 포인트를 생성하지 않습니다.
- **스마트폰 `capacity_common` 피어 공유 규칙**:
  - 스마트폰 `getSmartphonePriceHistory()`는 먼저 해당 `variant_id`의 직접 관측 행을 조회합니다.
  - 직접 행이 없을 때만, [`routes/smartphones.js:159-175`](../backend/routes/smartphones.js#L159-L175)와 동일한 조건(동일 `smartphone_id`, `storage_gb`, `ram_gb`, 공개 게이트, `seller_name = '다나와 기준 최저가'`, `[scope:capacity_common]` 포함, `[scope:exact_color]` 제외)으로 동일 구성의 피어 공통 가격 이력을 조회합니다.
  - `[scope:exact_color]`(특정 색상 전용 가격)는 절대 다른 색상의 공통 가격이나 추이에 혼합하지 않습니다.
- **단일 관측일 표시**: 관측일이 1일치뿐인 경우 시계열이 충분히 축적되지 않은 상태로 구분합니다(`PriceTrendChart.vue`: 출고가가 없으면 `"YY.MM.DD 수집 1건 (시계열 축적 중)"`, 출고가가 있으면 출시가 기준선 연결).
- **비스마트폰 모델/SKU 격리**: `getCatalogPriceHistory()`는 `category_code`, `model_id`와 선택 `sku_id` 소속을 검증한 뒤 `status = 'normal'`, `currency = 'KRW'` 행만 조회하여 다른 모델·SKU의 가격이 섞이지 않도록 유지합니다.

---

## F. 추천 및 비교에서의 가격 사용과 한계

- **현재 구현 동작**:
  - **비교 화면 (`/compare`)**: 스마트폰은 `price_source`, `is_expired`, `purchase_verified`, `observed_at`, `warning`과 판매처별 상세(`latest_prices_by_seller`)를 함께 제공합니다. 비스마트폰 5개 제품군은 `'수집 당시 참고 가격'`과 `observed_at`/`checked_at`을 제공합니다.
  - **스마트폰 AI 추천 예산 판단**: `effectiveBudgetPriceKrw()`(`smartphone-catalog.js:401-418`)는 `retained_observation: true`인 마지막 관측 가격(만료된 `danawa_reference` 또는 과거 관측가 포함)을 예산 비교에 계속 사용합니다. 이는 최신 재수집 전에도 기존 추천 기능이 중단되지 않도록 하기 위한 동작이며, 추천 결과 DTO(`routes/smartphones.js`, `recommendation-validator.js`)에 `price_source`, `purchase_verified: false`, `observed_at`, `expires_at`, `retained_observation: true`, `warning`을 함께 전달합니다.
  - **비스마트폰 5개 제품군 추천**: `catalog-recommendation-engine.js`는 `catalog_price_observations`의 정상 참고가격이 없는 SKU를 `MISSING_PRICE`로 제외하며 출고가나 추정가로 대체하지 않습니다.
  - **개발 전용 폴백 격리**: `ALLOW_DEVELOPMENT_PRICES` 및 `ALLOW_DANAWA_REFERENCE_PRICES`는 운영 환경(`NODE_ENV=production`)에서 차단됩니다.
- **명시된 한계 (주의 사항)**:
  - 과거 참고가격(`is_expired: true` 또는 `purchase_verified: false`)은 **실제 현재 판매가격·재고·배송비를 보증하지 않습니다**.
  - 현재 추천 이력 조회(`routes/recommendations.js` `formatHistoricalRecommendation()`)는 `is_expired_now: false`와 `price_status_note: '추천 당시 사용한 참고 가격'`을 고정 반환하며, 추천 결과 `price` 객체에는 `is_expired` 키가 별도 복사되지 않습니다(향후 팀 합의 후 보완 대상).

---

## G. 관리자 수동 가격 정책 (`POST /api/admin/price-snapshot`)

관리자 대시보드의 수동 가격 기록([`backend/services/admin-dashboard.js`](../backend/services/admin-dashboard.js) `recordAdminPriceSnapshot()`)은 기존 DB 스키마와 가격 정책에 맞춰 다음 규칙을 강제합니다.

1. **실제 HTTPS 출처 URL 필수**: `new URL()`로 파싱 가능하고 인증정보(`username`/`password`)가 없는 `https:` URL(최대 2048자)만 허용합니다. 누락·빈 값·비정상 URL은 `422 INVALID_INPUT`으로 거절합니다.
2. **임의 다나와 URL 생성 금지**: 출처가 비어 있을 때 `'https://prod.danawa.com/'` 같은 가짜 URL을 생성하지 않습니다.
3. **24시간 신선도 기준**: 스마트폰 수동 가격은 `expires_at = observed_at + 24시간`으로 저장합니다.
4. **미확인 조건 임의 확정 금지**: 관리자 폼에서 확인하지 않은 스마트폰 배송비는 `shipping_krw = NULL`, 4개 조건 플래그(`unconditional`, `in_stock`, `is_new`, `is_unlocked`)는 모두 `FALSE`로 저장합니다.
5. **참고가격 구분**: 스마트폰 수동 가격은 `source_name = 'admin_snapshot'`으로 기록되며, `evaluateObservation()`에서 `price_source = 'reference_sale'`, `eligible = false`, `purchase_verified = false`로 분류되어 검증된 실구매가(`verified_sale`)로 오인되지 않습니다.
6. **PostgreSQL 스키마 정합성**: 비스마트폰 5개 제품군 저장 시 `GENERATED ALWAYS` 컬럼인 `target_key`를 INSERT에 지정하지 않으며, `sku_id`가 전달되면 `catalog_skus`에서 `(id, model_id, category_code)` 일치 여부를 검증합니다(불일치 시 `404`).

---

## H. 지정 판매처 가격의 선택적 확장 (`danawa-seller-prices.js`)

[`backend/services/danawa-seller-prices.js`](../backend/services/danawa-seller-prices.js)의 `persistSellerObservations()`는 지정 판매처(쿠팡, G마켓, 11번가, 삼성닷컴, Apple 공식몰)의 허가된 피드 저장을 위한 선택적 확장 모듈이며, `SELLER_PRICE_MIGRATION_REQUIRED` 오류는 **의도적인 스키마 보호 장치**입니다.

- **현재 운영 DB vs 선택 확장 스키마 차이**:
  - 현재 운영 `price_observations`(`001-supabase-schema.sql`)에는 `price_metadata_json`, `observation_key` 컬럼이 없고, `unconditional`/`in_stock`/`is_new`/`is_unlocked`가 `NOT NULL`입니다.
  - 선택 확장 초안([`backend/db/migration-drafts/005-seller-prices.draft.sql`](../backend/db/migration-drafts/005-seller-prices.draft.sql), `models.js` `options.sellerPrices === true`)은 위 2개 컬럼 추가 및 4개 플래그 `NULL` 허용을 전제로 합니다.
- **활성화 조건**: 명시적 승인 인자(`apply: true`, `allowDbWrite: true`, `storageAuthorized: true`, `authorizationRef`)와 DB 스키마 컬럼 확인을 모두 통과해야만 쓰기가 실행됩니다.
- **일반 가격 수집과의 독립성**: 일반 다나와 참고가격 수집(`danawa-price-sync.js`), 관리자 수동 가격 기록(`admin-dashboard.js`), 현재 가격 조회·표시·추천 경로와 완전히 독립적이며 현재 운영 기능에 장애를 주지 않습니다.
- **마이그레이션 원칙**: `SELLER_PRICE_MIGRATION_REQUIRED` 차단을 우회하거나 팀 합의 없이 공용 Supabase에 `005-seller-prices` 스키마를 임의 적용하지 않습니다.
