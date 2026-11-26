# 기기로움 (Kikirowum) — 기기 가격 정책 및 성능 DB 통합 관리 문서 (`docs/DEVICE_DATA_MANAGEMENT.md`)

> **문서 성격**: 기존 가격 정책(`PRICE_POLICY.md`)과 성능 DB 구축·검증 현황(`PERFORMANCE_DB_STATUS_2026_11_19.md`)을 하나로 통합한 **기기로움 6개 제품군 DB·가격 관리 단일 기준 문서**  
> **최초 통합 및 기존 문서 정리일**: 2026-11-23 (Asia/Seoul)  
> **기준 저장소**: `L-J-Hyeok/MJC_Final_project` (공용 Supabase PostgreSQL 운영 DB)  
> **운영 원칙**: 기존 `PRICE_POLICY.md`와 `PERFORMANCE_DB_STATUS_2026_11_19.md`는 본 문서로 완전 통합 후 정리되었으며, 앞으로의 기기 DB·가격·성능 관리 작업 이력은 본 문서에 누적 기록합니다. 본 문서에는 확인되지 않은 진행 중 분석 결과를 임의로 포함하지 않습니다.

---

## 1. 문서 목적 및 관리 범위

이 문서는 기기로움 프로젝트에서 **기기 DB 및 가격 정보 관리 담당자**가 앞으로의 가격 수집·검증·갱신 및 실측 성능 DB 관리 작업을 일관된 기준으로 수행하고 이력을 누적하기 위한 단일 기준 문서입니다.

### 관리 대상 범위 (6개 공식 제품군)
| 구분 | 제품군 (`category_code`) | 모델 / 옵션 테이블 | 가격 관측 테이블 | 실측 성능 테이블 |
|---|---|---|---|---|
| **스마트폰 전용** | `smartphone` | `smartphones`, `smartphone_variants` | `price_observations` | `smartphone_performance_measurements` |
| **공통 카탈로그 5종** | `tablet`, `laptop`, `smartwatch`, `earbuds`, `speaker` | `catalog_models`, `catalog_skus` | `catalog_price_observations` | `catalog_performance_measurements` |

### 핵심 관리 업무
1. **기존 모델·SKU 데이터 보완**: 공용 Supabase에 이미 등록된 6개 제품군 모델·SKU의 누락 가격, 실측 성능, 정합성 보완
2. **가격 수집·검증·갱신**: 국내 정식 판매 자급제·신품 기준 다나와 참고가 및 검증 실판매가 수집·검증·이력 누적
3. **성능 실측 데이터 관리**: 동일 측정 프로토콜(`protocol_key`) 기반의 검증된 실측 벤치마크·배터리·카메라 데이터 적재 및 무결성 유지
4. **신규 모델·SKU 임의 추가 금지**: 별도 합의·승인 절차 없이 기존 카탈로그에 신규 모델이나 SKU를 임의로 생성하지 않습니다. (신규 모델 추가가 필요할 때는 [`DATA_COLLECTION_GUIDE.md`](DATA_COLLECTION_GUIDE.md) 및 관리자 검수 절차를 따릅니다.)

*(참고: 조립 PC 전용 테이블 `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations`, `pc_builds` 및 커뮤니티·관리자 테이블은 별도 담당 영역이며 [`PC_FIT_IMPLEMENTATION_SUMMARY.md`](PC_FIT_IMPLEMENTATION_SUMMARY.md), [`CONTENT_STORAGE.md`](CONTENT_STORAGE.md)를 참조합니다.)*

---

## 2. 작업 및 수정 권한

[`AGENTS.md`](../AGENTS.md) 및 팀 협업 원칙에 따라 기기 DB·가격 관리 작업 시 아래 권한 경계를 엄격히 준수합니다.

| 항목 | 허용 여부 | 세부 기준 |
|---|---|---|
| **기존 프론트엔드·백엔드 운영 코드 수정** | **금지** | `front/src/**`, `backend/routes/**`, `backend/services/**`, `backend/db/models*.js` 등 운영 코드 임의 수정 금지 |
| **기존 추천·비교·업그레이드 알고리즘 수정** | **금지** | `recommendation-ranker.js`, `catalog-recommendation-engine.js`, `catalog-comparison.js`, `upgrade-advisor.js`, `catalog-upgrade-advisor.js` 등 임의 변경 금지 |
| **불가피한 코드 변경 필요 시** | **사전 승인 필수** | 최소 변경안을 사용자에게 먼저 설명하고 명시적 승인을 받은 뒤에만 수정 |
| **독립 데이터 수집·등록용 JS 및 JSON 작성** | **허용** | `backend/data/*.json`, `backend/scripts/import-*.js` 등 독립 데이터셋·임포트 스크립트 활용 가능 |
| **Supabase DB `SELECT` (읽기 전용 조회)** | **허용** | 현황 점검, 정합성 검증, Dry-run 대조 목적의 읽기 조회 허용 |
| **Supabase DB `INSERT` (신규 검증 데이터 적재)** | **검증 후 허용** | Dry-run·중복·무결성 통과 및 작업 범위 합의된 신규 데이터 적재만 허용 |
| **Supabase DB `UPDATE` / `DELETE` / DDL 변경** | **승인 전 금지** | 기존 행 수정·삭제, 테이블 스키마 변경, 마이그레이션·시드 재실행은 사용자 명시적 승인 전 금지 |
| **Git `commit` / `push` / `reset`** | **사용자 직접 담당** | AI가 임의로 커밋·푸시하지 않으며 사용자가 직접 수행 |
| **비밀정보(`.env`) 접근** | **전면 금지** | `.env` 열람·출력·복사·커밋 금지, 문서·로그에 접속정보·API 키 기록 금지 |

---

## 3. 가격 정책

기기로움 6개 제품군의 가격 수집·저장·만료 판정·표시·추천·추이·관리자 수동 가격 정책(구 `PRICE_POLICY.md` 기준)을 그대로 유지합니다. **기존 정책의 수치나 조건을 임의로 변경하지 않습니다.**

> 기준 코드: `backend/services/smartphone-catalog.js`, `smartphone-price-preview.js`, `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js`, `danawa-seller-prices.js`, `price-history.js`, `admin-dashboard.js`, `backend/routes/smartphones.js`, `backend/routes/catalog.js`

### 3.1 마지막 관측 가격 유지 정책
> **새로운 가격 관측 데이터가 들어오기 전까지 마지막으로 확인된 가격을 계속 표시합니다.**

- **24시간 경과 시 삭제 금지**: 24시간이 지나도 기존 관측 행을 DB에서 삭제하지 않습니다.
- **임의 `null` 전환 금지**: 새로운 가격이 아직 수집되지 않았다는 이유로 기존 가격을 `가격 정보 없음`(`null`)으로 지우지 않습니다.
- **과거 참고가격 유지**: 마지막 정상 관측 가격은 `retained_observation: true`로 유지되며 과거 참고가격으로 계속 표시합니다.
- **신규 가격 우선 선택**: 새로운 정상 관측 데이터가 들어오면 신선한 가격(`is_expired: false`)과 최신 관측 시각(`observed_at DESC, id DESC`)을 우선 선택합니다(`smartphone-catalog.js` `selectBestPrice()`, `smartphone-price-preview.js` `buildCandidatePriceObject()`).
- **이력 보존**: 기존 관측 행은 덮어쓰지 않고 시계열 가격 이력으로 누적 보존합니다.
- **가격 정보 없음 기준**: 관측 이력이 **전혀 없는** 제품/SKU에만 가격 정보 없음 상태를 표시합니다.
- **무효·오염 관측값 격리**: `status = 'invalid'`(또는 `voided`/`cancelled`/`revoked`/`rejected`), `valid === false`, 비정상 URL, 미래 `observed_at` 등의 무효 관측값은 정상 마지막 관측값을 덮어쓰거나 대체하지 못합니다(`evaluateObservation()`).

### 3.2 24시간 가격 신선도 정책 (`purchase_verified` vs `retained_observation`)
**24시간은 가격 표시 여부를 결정하는 기준이 아니라, 가격 정보의 신선도(Freshness)를 판정하는 기준입니다.**

| 구분 | 기준 (`evaluateObservation`, `TWENTY_FOUR_HOURS_MS`) | 화면 표시 | 현재 검증 실구매가 취급 여부 |
|---|---|---|---|
| **신선한 관측 가격** | `observed_at <= now < expires_at` 이고 `now - observed_at < 24h` (`expires_at - observed_at <= 24h`) | 표시 | 조건 충족 시 가능 (`purchase_verified: true`) |
| **24시간 초과 가격** | `expires_at <= now` 또는 `now - observed_at >= 24h` | **마지막 관측 참고가격으로 계속 표시** | **불가** (`is_expired: true`, `purchase_verified: false`) |

#### 실제 API 가격 필드 의미 (코드 기준)
존재하지 않는 임의 필드를 추가하지 않으며, 실제 백엔드 응답에 존재하는 필드만 기준으로 사용합니다.

| 필드 | 실제 의미 | 생성·사용 코드 위치 |
|---|---|---|
| `is_expired` | 관측 시각·만료 시각 기준 24시간 신선도 만료 여부 (`true` / `false`) | `smartphone-catalog.js` `evaluateObservation()`, `smartphone-price-preview.js` `buildCandidatePriceObject()`, `danawa-seller-prices.js` `summarizeSellerPrices()`, `front/src/components/SpecComparison.vue` |
| `purchase_verified` | 24시간 이내이면서 배송비·재고·신품·자급제·무조건 구매 조건이 모두 확인된 현재 실구매가 여부 (`eligible && !is_expired && ttlWithin24h`) | `smartphone-catalog.js` `evaluateObservation()`, `smartphone-price-preview.js` `selectPrice()` / `buildCandidatePriceObject()`, `routes/smartphones.js`, `recommendation-validator.js` |
| `price_source` | 가격 출처 및 성격 구분 (`verified_sale`, `danawa_reference`, `reference_sale`, `official_launch`; 카탈로그는 `danawa_reference` / `seller_reference`) | `smartphone-catalog.js`, `smartphone-price-preview.js`, `routes/catalog.js` |
| `retained_observation` | 마지막 정상 관측 가격 유지 대상 여부 (`eligible \|\| referenceUsable`). 만료 후에도 `true` 유지 | `smartphone-catalog.js`, `smartphone-price-preview.js`, `recommendation-ranker.js`, `routes/smartphones.js`, `routes/recommendations.js` |
| `observed_at` | 실제 가격을 확인·관측한 시각 (ISO-8601) | `price_observations.observed_at`, `catalog_price_observations.observed_at` |
| `expires_at` | 스마트폰 가격 관측의 신선도 만료 기준 시각 (최대 `observed_at + 24h`, **스마트폰 전용**) | `price_observations.expires_at` *(스마트폰 전용; `catalog_price_observations`에는 없음)* |
| `warning` | 참고가격·배송비 미확인·24시간 경과 등 사용자 안내 문구 | `smartphone-catalog.js`, `smartphone-price-preview.js`, `danawa-price-sync.js`, `recommendation-validator.js` |

### 3.3 가격 유형 구분 규칙 (`price_source`)
| `price_source` | 의미 | 주요 조건 및 처리 |
|---|---|---|
| `verified_sale` | 현재 구매 가능 조건이 검증된 실판매가 | 24시간 이내(`!is_expired && ttlWithin24h`), `unconditional/in_stock/is_new/is_unlocked = true`, 배송비 확인(`shipping_krw !== null`), `purchase_verified: true`. 만료 시 `reference_sale` + `purchase_verified: false`로 하향 표시 |
| `danawa_reference` | 다나와 검색 기준 참고 최저가 | `seller_name = '다나와 기준 최저가'` (`price_observations`) 또는 `prod.danawa.com` URL (`catalog_price_observations`). 배송비·재고·결제조건 미검증(`shipping_krw = null`, `purchase_verified: false`) |
| `reference_sale` | 조건 미확인 참고 판매가 / 관리자 수동 참고가 / 만료된 기존 판매가 / 개발 참고 스냅샷 | `source_name = 'admin_snapshot'` 또는 만료된 `verified_sale` 등. `purchase_verified: false` |
| `official_launch` | 국내 공식 출고가 (개발 폴백 전용) | `NODE_ENV=development` 및 `ALLOW_DEVELOPMENT_PRICES=true` 동시 활성화 시에만 제한적 사용(`development_only: true`). 운영 환경 차단 |

### 3.4 가격 수집 출처·국내 정식 판매·자급제 매칭·필터링 규칙
- **국내 정식 판매 제품 기준**: 국내 정식 출시 모델번호(`SM-...`, `A####` 등)의 신품·무약정·자급제 단품만 수집 대상으로 삼습니다.
- **엄격한 옵션·SKU 일치 검증 (`danawa-price-matcher.js`, `catalog-danawa-price-sync.js`)**:
  - **스마트폰 (`capacity_common` 색상 무관 정책)**: 색상은 가격 매칭에서 제외하고 국내 모델번호·저장 용량(`storage_gb`)·RAM(`ram_gb`, 복수 RAM 모델은 `require_explicit_ram` 강제)·자급제 여부를 검증합니다. 동일 구성의 특정 색상(및 동일 베이스 국내 삼성 SKU)을 공통 참고가로 허용하되 원본 색상(`[color_origin:...]`)과 다나와 상품 링크(`source_url`)를 함께 기록하며, 유사 기종(`Plus`/`Ultra`/`Pro`/`FE`/`e`) 및 중고·리퍼·약정·해외판은 차단합니다.
  - **노트북 (CPU·GPU·RAM·SSD·MPN 교차 검증)**: `extractLaptopCpuTokens()`·`extractLaptopGpuTokens()`·`verifyLaptopCpuAndGpu()`로 세부 CPU(`226V` vs `228V`, `256V` vs `258V`, `125H` vs `155H`, Core i/Ryzen AI)·GPU(`Arc 130V` vs `Arc 140V`, `RTX 4060` vs `4070`/`5060`, 외장 vs 내장)·Apple M-시리즈 CPU/GPU 코어 수(`8코어` vs `10코어`)·RAM·SSD를 엄격히 대조하며, 구성이 불분명하거나 다중 표기(`226V/228V`, `Arc 130V/140V`)인 매물은 자동 저장하지 않습니다.
  - **태블릿·스마트워치·무선이어폰·스피커**: 기존 모델번호·MPN·용량·연결 방식·케이스 크기 매칭 규칙을 유지합니다.
- **제외 대상 필터링**:
  - 중고, 리퍼/리뉴, 전시상품
  - 통신사 약정 / 번호이동 / 기기변경 / 통신사 전용 상품 (`smartphone-sales-channel.js`)
  - 해외직구 / 해외판
  - 액세서리 / 부품 단품 (`ACCESSORY_KEYWORDS`)
- **정상 가격과 비정상 프리미엄 판단**:
  - 비정상 저가 제외: `MIN_VALID_PHONE_PRICE_KRW = 50,000원`, 출고가 대비 **25% 미만** 등
  - 비정상 할증가(희소 프리미엄) 제외: 출고가 대비 **150% 초과**(`DECISIONS.md 8-2.5` 기준; 예: 노트북 다나와 품절·희소 프리미엄 155~284% 매물 거절)
- **배송비 및 총액 처리**: 확인되지 않은 `shipping_krw`는 `null`로 보존하며 `0`으로 추정하지 않습니다. `verified_sale` 총액은 `amount_krw + shipping_krw` 기준입니다.
- **수집 실패 시 기존 가격 보존**: 검색 결과가 없거나 매칭에 실패해도 기존 DB의 마지막 관측 가격을 삭제하거나 덮어쓰지 않습니다.
- **출처 URL·관측 시각 필수**: 모든 관측 행은 유효한 `https://` 출처 URL(`source_url` / `product_url`)과 실제 `observed_at`을 함께 저장합니다.
- **중복 방지**:
  - 스마트폰: `persistDanawaReferenceObservations()`에서 동일 `(variant_id, source_name, seller_name, scope)`의 동일 금액·URL 활성 행 스킵
  - 비스마트폰: `uq_catalog_price_observation (model_id, target_key, seller_name, currency, observed_at)` 유니크 제약으로 중복 차단
- **약관 및 접근 정책 준수 (`DECISIONS.md D-028/D-029`)**: `danawa-price-adapter.js`는 기본 `mock` 모드이며 명시적 승인 플래그(`apply`, `allowDbWrite`, `permissionRef`) 없이 DB 쓰기·실조회를 실행하지 않습니다. `prod.danawa.com/info/ajax/` 등 금지 경로 호출 및 무단 대량 스크래핑을 금지합니다.

#### 다나와 수집 구현 상태 구분 (`2026-11-24` 기준)
| 항목 | 현재 상태 | 비고 |
|---|---|---|
| 다나와 검색 정규화·엄격 SKU/CPU/GPU 매칭·스마트폰 색상 무관 `capacity_common`·24h TTL 매핑·이력 누적 저장 로직 | **구현 및 검증 완료** | `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js`, `catalog-danawa-price-sync.js` (단위 테스트 38/38 통과) |
| 통합 가격 갱신 스크립트 및 승인된 1회 실저장·이력 검증 | **구현 및 대표 6개 제품군 실저장 검증 완료** | `refresh-danawa-prices.js` — 대표 6건 누적 `INSERT` + 기존 이력 보존 + DB→API→Chrome 브라우저 검증 완료 |
| GitHub Actions 일일 순환 자동화 워크플로 (`.github/workflows/refresh-danawa-prices.yml`) | **구현 완료 · 기본 OFF 운영** | 매일 09:17 KST (`17 0 * * *`), 단일 변수 `PRICE_AUTO_REFRESH_ENABLED`로 ON/OFF 제어 (현재 `false`/미설정 = **OFF**) |
| 254개 전체 그룹 정기 자동 재수집 활성화 | **비활성화 유지 (OFF)** | 다나와 이용 조건·허용 경로 확정 및 GitHub Billing `$0` 상한 확인 전까지 OFF 유지 |
| 지정 판매처(쿠팡·G마켓·11번가·공식몰) 공식 API/피드 계약 및 저장 | **미구현 / 선택 확장 보류** | 공급처 계약·권한 미확보 + `005-seller-prices` 스키마 미적용 |

### 3.5 스마트폰 vs 비스마트폰 5개 제품군 가격 테이블 구조 차이
> **주의**: 비스마트폰 테이블(`catalog_price_observations`)에는 `expires_at` 컬럼이 없습니다.

| 비교 항목 | 스마트폰 (`price_observations`) | 비스마트폰 5종 (`catalog_price_observations`) |
|---|---|---|
| **연결 대상** | `variant_id` (필수 FK → `smartphone_variants.id`) | `model_id` (필수) + `sku_id` 또는 `price_group_id` (상호배타 `ck_catalog_prices_target_xor`) |
| **대상 식별 키** | `variant_id` 직접 참조 | `target_key` (**PostgreSQL `GENERATED ALWAYS AS (...) STORED`** — **INSERT 시 직접 지정 금지**) |
| **가격 컬럼** | `amount_krw` (`INTEGER`), `shipping_krw` (`INTEGER NULL`) | `amount_minor` (`BIGINT`), `currency` (`CHAR(3)`, 기본 `'KRW'`) |
| **만료·시각 컬럼** | `observed_at` + **`expires_at` (`NOT NULL`, `expires_at > observed_at`)** | `observed_at` + `checked_at` (`checked_at >= observed_at`) — **`expires_at` 없음** |
| **상태·조건 컬럼** | `unconditional`, `in_stock`, `is_new`, `is_unlocked` (`BOOLEAN NOT NULL`), `conditions_text` | `status` (`'normal' \| 'invalid'`) |
| **출처 URL** | `source_name`, `source_url` (`NOT NULL`) | `seller_name`, `product_url` (`NOT NULL`, `prod.danawa.com`이면 `danawa_reference`, 그 외 `seller_reference`) |
| **만료 판정** | `evaluateObservation()`으로 `is_expired` 계산 (만료 후에도 `retained_observation` 유지) | 별도 `expires_at` 차단 없이 `status = 'normal'` 최신 수집 참고가격(`'수집 당시 참고 가격'`) 표시 |

### 3.6 가격 추이(`price-history.js`), 추천·비교, 관리자 수동 가격, 선택 확장 정책
- **가격 추이 (`PriceTrendChart.vue`)**:
  - 과거 관측 행을 삭제/덮어쓰지 않고 실제 DB 관측값만 KST 일자별 최저가로 집계하며, 기록이 전혀 없는 경우만 `points: []` 반환(가짜 포인트 생성 금지).
  - 스마트폰 `capacity_common` 피어 공유: 직접 관측 행이 없을 때만 동일 `(smartphone_id, storage_gb, ram_gb)` + 공개 게이트 + `seller_name = '다나와 기준 최저가'` + `[scope:capacity_common]` 포함 / `[scope:exact_color]` 제외 조건으로 공유. **`[scope:exact_color]`는 타 색상에 절대 혼합 금지.**
  - 단일 관측일은 시계열 축적 중 상태로 구분 표시. 비스마트폰은 `category_code`·`model_id`·`sku_id` 소속 검증 후 `status = 'normal'`, `currency = 'KRW'`만 조회.
- **추천·비교에서의 가격 사용**:
  - 스마트폰 추천 예산 판단(`effectiveBudgetPriceKrw()`): `retained_observation: true`인 마지막 관측 가격을 예산 비교에 사용하되 `purchase_verified: false`·`warning`을 함께 전달.
  - 비스마트폰 5종 추천(`catalog-recommendation-engine.js`): `catalog_price_observations` 정상 참고가가 없는 SKU는 `MISSING_PRICE`로 자동 제외(출고가·추정가 대체 금지).
  - 개발 전용 폴백(`ALLOW_DEVELOPMENT_PRICES`, `ALLOW_DANAWA_REFERENCE_PRICES`)은 `NODE_ENV=production`에서 차단.
  - 과거 참고가격(`is_expired: true` 또는 `purchase_verified: false`)은 실제 현재 판매가·재고·배송비를 보증하지 않음.
- **관리자 수동 가격 (`POST /api/admin/price-snapshot`, `admin-dashboard.js`)**:
  - 인증정보 없는 실제 `https:` URL(최대 2048자) 필수, 임의 다나와 URL 생성 금지.
  - 스마트폰 수동 가격은 `expires_at = observed_at + 24시간`, `shipping_krw = NULL`, 4개 조건 플래그 모두 `FALSE`, `source_name = 'admin_snapshot'` → `price_source = 'reference_sale'`, `purchase_verified = false`로 저장.
  - 비스마트폰 저장 시 `target_key` INSERT 지정 금지, `sku_id` 소속 검증 필수.
- **지정 판매처 가격 선택 확장 (`danawa-seller-prices.js`)**:
  - 쿠팡·G마켓·11번가·삼성닷컴·Apple 공식몰 허가 피드용 선택 모듈. 현재 운영 `price_observations`에는 `price_metadata_json`/`observation_key`가 없어 `SELLER_PRICE_MIGRATION_REQUIRED`로 의도적 차단됨. 일반 다나와 수집과 독립적이며 팀 합의 없이 `005-seller-prices.draft.sql`을 임의 적용하지 않음.

### 3.7 다나와 가격 24시간 자동 갱신 시스템 및 과거 이력 누적 보존 정책 (`2026-11-23` 구현)

#### 1) 자동 갱신 구조 및 수동 갱신과의 차이
- **아키텍처**: `GitHub Actions (Ubuntu / Node 22)` → `backend/scripts/refresh-danawa-prices.js` → 기존 `danawa-cli` 3.0.0 검색 연동 → 상품·SKU·판매 조건·교차 모델 `pcode` 검증 → Supabase `price_observations` / `catalog_price_observations` 누적 `INSERT`
- **지원 제품군**: 6개 전 제품군 (`smartphone`, `tablet`, `laptop`, `smartwatch`, `earbuds`, `speaker`)
- **수동 vs 자동 차이**:
  - 기존 수동 수집기(`collect-live-danawa-prices.js`, `collect-catalog-danawa-prices.js`)도 **기본 실행 `--plan`(무변경)**, 외부 검색 `--live`, DB 쓰기 `--apply` + `--permission-ref` 필수, 미지원 옵션 거절(`UNKNOWN_CLI_OPTION`), `require.main === module` 실행 경계로 통일해 기존 수동 기능을 안전하게 유지함.
  - 자동 갱신 진입점(`refresh-danawa-prices.js`)은 6개 제품군을 단일 실행으로 통합 관리하며, 외부 요청량/시간 상한, `403`/`429` 차단 시 즉시 중단, 교차 모델 `pcode` 충돌 차단, PostgreSQL 전용 연결 advisory lock, 대상별 짧은 트랜잭션을 적용함.

#### 2) 실행 모드 및 명령 (`backend/` 기준)
| 모드 | 실행 명령 | 외부 검색 | DB 쓰기 | 용도 |
|---|---|---:|---:|---|
| **Plan (기본)** | `node scripts/refresh-danawa-prices.js --plan` *(또는 옵션 없음)* | 없음 | 없음 | 대상 그룹/SKU·예상 요청 상한 확인 (`SELECT` 전용) |
| **Live Dry-run** | `node scripts/refresh-danawa-prices.js --live --dry-run --terms-confirmed-ref=<확인참조>` | 있음 | 없음 | 실제 검색·매칭·충돌 검증 결과만 확인 |
| **Apply** | `node scripts/refresh-danawa-prices.js --live --apply --target-db=<DB명> --terms-confirmed-ref=<확인참조> --permission-ref=<승인참조>` | 있음 | 누적 `INSERT` | 이용 조건·권한 확인 후 실제 신규 관측치 적재 |

#### 3) 과거 가격 관측치 누적 보존 및 중복 방지 정책
- **누적 `INSERT` 원칙**: 기존 `price_observations`, `catalog_price_observations` 스키마를 그대로 사용하며 정상 과거 관측치를 덮어쓰거나 삭제하지 않습니다.
- **최신 가격과 과거 참고가격 구분**: 24시간 신선도(`is_expired`, `purchase_verified`)와 가격 이력 보존(`retained_observation`)을 별도로 관리합니다. 수집 실패 시 기존 관측치의 시각을 변경하지 않으며, 과거 참고가격을 `purchase_verified`로 승격하지 않습니다.
- **동일 가격 재관측 처리 기준 (`--dedupe-window-minutes`, 기본 `120`분)**:
  - **같은 실행 내 중복**: 메모리 키로 즉시 차단.
  - **실패 후 단시간 재시작 (`< 120분`)**: 동일 `(대상, 판매처, 금액, URL)`이면 중복 `INSERT` 스킵.
  - **새로운 주기의 실제 재조회 (`>= 120분`, 예: 다음 날 09:17 또는 21:17)**: 가격이 동일하더라도 실제 검색 응답 시각(`observed_at`)을 기록해 **신규 관측치로 누적 `INSERT`**합니다.
  - *(기존 스키마 한계)* 별도 `run_id` 컬럼을 추가하지 않았으므로 재실행 멱등성은 시간 창(`dedupeWindowMinutes`) + 동일 `(대상, 판매처, 금액, URL)` 조합으로 보장합니다.
- **잘못된 관측치 정정 정책**: 모델·SKU 오매칭(예: `iPhone 17`의 `865`·`866`)은 정상 과거 이력과 구분해 근거 보존 후 별도 정정하며, 매칭 단계에서 `e_suffix` 공백 정규화 및 `1 pcode = 1 model` 교차 모델 차단으로 재발을 방지합니다.
- **보관 기간 및 추이 활용**: 이번 단계에서는 정상 가격 관측치 자동 삭제/정리를 추가하지 않습니다. 실제 데이터 증가량·비용 확인 후 장기 보관·아카이빙 정책을 별도 결정하며, 누적된 시계열은 향후 가격 추이 분석(`/price-history`, `PriceTrendChart.vue`)에 활용합니다.

#### 4) GitHub Actions 설정, 기본 OFF 제어 및 순환 갱신 구조 (`2026-11-24` 최신화)
- **워크플로 파일**: [`.github/workflows/refresh-danawa-prices.yml`](../.github/workflows/refresh-danawa-prices.yml) (`ubuntu-latest`, Node.js `22`, `timeout-minutes: 25`, `concurrency: refresh-danawa-prices-shared-db`, `cancel-in-progress: false`, 자동 `git commit`/`push` 없음)
- **예약 일정 및 단일 변수 ON/OFF 제어**:
  - 예약 스케줄: 매일 **09:17 KST (`cron: '17 0 * * *'`)**
  - 제어 변수: GitHub Repository Variable **`PRICE_AUTO_REFRESH_ENABLED`** (기본값 `false`, 미설정 시도 `false` 취급)
  - **현재 운영 상태: OFF** — `PRICE_AUTO_REFRESH_ENABLED`가 `'true'`가 아니면 워크플로 잡 조건(`if: github.event_name == 'workflow_dispatch' || vars.PRICE_AUTO_REFRESH_ENABLED == 'true'`)과 스크립트 내부 [`evaluateAutoRefreshGate()`](../backend/scripts/refresh-danawa-prices.js)가 이중으로 차단하여 외부 검색 0건·DB 쓰기 0건으로 즉시 종료합니다.
  - **향후 활성화 방식**: YAML이나 다른 설정을 수정하지 않고 **`PRICE_AUTO_REFRESH_ENABLED` 변수 하나만 `true`로 변경**하면 예약 순환 갱신이 활성화됩니다.
- **수동 실행 (`workflow_dispatch`) 경로 분리**:
  - 자동 갱신이 OFF여도 수동 실행 가능하며 기본 모드는 읽기 전용 **`plan`**(외부 요청 0건, DB 쓰기 0건)입니다.
  - **`live-dry-run`**: 구조화된 비-플레이스홀더 `terms_confirmed_ref` 필수, DB 쓰기 0건.
  - **`apply`**: 명시적 `mode=apply` 선택 + `terms_confirmed_ref` + `permission_ref` + `--target-db` 일치 + PostgreSQL Advisory Lock 모두 필수.
- **외부 요청 안전 제어**:
  - 동시 HTTP 요청 **최대 1개**(단일 실행 체인 직렬화), 기본 요청 간격 **15초 (`--sleep-ms=15000`)**, 실행당 요청 상한 **기본 40회 (`--max-requests=40`)**, 그룹당 최대 검색어 `2`, 실제 HTTP 시도 횟수(`httpAttempts`) 집계, 동일 실행 내 쿼리 캐시로 중복 검색 방지
  - `DANAWA_RETRY_ENABLED=false`, `DANAWA_DEBUG=false`, `DANAWA_ROTATE_UA=false` 고정, HTTP **403/429** 발생 시 후속 검색 즉시 중단, 접근 제한 우회 기능 금지
- **254개 그룹 순환 갱신 (신규 DB 스키마 없음)**:
  - 현재 대상 **254개 그룹**(스마트폰 98 + 태블릿 46 + 노트북 51 + 스마트워치 15 + 무선이어폰 30 + 스피커 14)을 매일 전수 강제 갱신하지 않고, 요청 상한(40회)·실행 시간 내에서 일부 그룹을 6개 제품군 라운드로빈으로 처리합니다.
  - GitHub Actions 공식 캐시(`actions/cache/restore@v4`, `actions/cache/save@v4`)로 `backend/.cache/danawa-refresh-state.json`을 유지해 다음 실행에서 **미처리 그룹 → 중단(`interrupted`) 그룹 → 실패/보류(`failed`/`held`/`unmatched`) 그룹** 순으로 우선 처리하며, DB `MAX(observed_at)` 기준과 병행합니다.
- **필요 GitHub Secrets**: `DB_DIALECT`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` *(기존 `backend/certs/prod-ca-2021.crt` TLS 검증 유지; `GEMINI_API_KEY`·`SESSION_SECRET` 미전달)*
- **향후 자동화 활성화 전 필수 확인 조건**:
  1. 가격 공급 경로의 정기 자동 수집 이용 허용 조건 확정 (`prod.danawa.com/robots.txt`의 `Disallow: /api/` 등 접근 정책 검토 포함 — 비허용 시 공식 제휴 API 전환 또는 수동 스냅샷 운영 유지)
  2. GitHub `Settings → Billing and plans → Budgets & alerts / Spending limit`에서 Actions 초과 지출 상한 `$0` 설정 확인
  3. 필요 시 `PRICE_AUTO_REFRESH_ENABLED` Repository Variable을 `true`로 전환
- **실제 웹페이지 표시 및 24시간 만료 구분 검증 (`2026-11-24` 실브라우저 확인)**:
  - **스마트폰**: 24시간 이내 신규 관측값(`iPhone Duo` `id=902`)은 `is_expired: false`로 판매처 상세에 금액·시각이 표시되며, 24시간 초과 관측값(`iPhone 16 Pro Max` `id=809` 및 `t+25h` 시간 주입 검증)은 가격 삭제 없이 `retained_observation: true`, `is_expired: true`로 유지되어 `모델·용량 기준 수집 당시 참고 가격 (2026년 11월 수집)` 및 판매처 상세 **`가격 만료`**로 구분 표시됨.
  - **공통 카탈로그 5종**: `CatalogComparison.vue`에서 `다나와 수집 당시 참고 가격 (2026년 11월 수집)`과 KST 수집 시각(`YYYY. MM. DD. 오전/오후 HH:MM`), 2포인트 이상 누적 시 `PriceTrendChart.vue` SVG 시계열 차트가 정상 표시됨. *(단, 카탈로그 API는 `expires_at`/`is_expired` 컬럼·필드가 없어 24시간 경과 전용 배지는 미표시 — 기존 스키마·UI 구조로 유지)*

---

## 4. 성능 DB 관리

[`PERFORMANCE_DATA_SPEC.md`](PERFORMANCE_DATA_SPEC.md) 및 `2026-11-19` 성능 DB 구축 실적(구 `PERFORMANCE_DB_STATUS_2026_11_19.md`) 기준의 전 제품군 실측 성능 관리 원칙입니다.

### 4.1 성능 측정 테이블 구조
| 대상 | 테이블명 | 모델·SKU 식별 키 | 마이그레이션 |
|---|---|---|---|
| **스마트폰 (`smartphone`)** | `public.smartphone_performance_measurements` | `smartphone_id` (+ 선택 `variant_id`) | `001-supabase-schema.sql` |
| **공통 카탈로그 5종 (`tablet`, `laptop`, `smartwatch`, `earbuds`, `speaker`)** | `public.catalog_performance_measurements` | `(category_code, model_id)` (+ 선택 `sku_id`) | `004-catalog-performance-measurements.sql` |

### 4.2 측정 지표(`metric`) · 단위(`unit`) · 허용 범위
| `metric` | 허용 `unit` | 허용 범위 | 주요 대상 제품군 | 비고 |
|---|---|---|---|---|
| `cpu` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet, laptop | 종합 CPU 벤치마크 |
| `cpu_single` | `score` | `0 < v <= 1,000,000,000` | tablet, laptop | CPU 싱글코어 (Geekbench, Cinebench 등) |
| `cpu_multi` | `score` | `0 < v <= 1,000,000,000` | tablet, laptop | CPU 멀티코어 |
| `gpu` | `score`, `fps` | score `<= 1e9` / fps `<= 10,000` | smartphone, tablet, laptop | `graphics_api` 명시 권장 (`metal`, `vulkan`, `opencl`, `dx12`, `cuda`) |
| `sustained` | `score`, `fps` | score `<= 1e9` / fps `<= 10,000` | smartphone, tablet, laptop | 지속 성능 스트레스 테스트 (`device_measured` 전용; `%` 안정성 임의 변환 금지) |
| `battery_runtime` | `minutes` | `0 < v <= 43,200` (스마트폰 `<= 10,080`) | 전 제품군 | 분(minutes) 단위 통일, 동일 시험 조건 필수 |
| `anc_attenuation` | `db` | `0 < v <= 100` | earbuds | 평균 소음 감쇄량(dB), 주파수 대역 불일치·페이월 데이터 혼합 금지 |
| `camera_photo` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet | 검증된 실측 사진 점수 (`device_measured` 전용, 예: DXOMARK) |
| `camera_video` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet | 검증된 실측 동영상 점수 (`device_measured` 전용, 예: DXOMARK) |

### 4.3 검증 · 매칭 · `protocol_key` · `verified/reviewed` 규칙
1. **출처(`source_url`) 및 날짜 검증**:
   - 자격정보(`user:pass`) 없는 `https://` URL만 허용
   - `measured_value > 0`, `checked_on >= measured_on`, 미래 날짜 금지
2. **모델·SKU 엄격 매칭**:
   - DB 모델번호(`domestic_model_number` / `model_number`)와 정확히 일치해야 함
   - 노트북·태블릿 등은 **CPU 코어 수·RAM·GPU 등 하위 구성이 DB SKU와 다르면 등록 제외** (예: `iPad Pro 11 M5 10코어/16GB` vs DB `12GB`, `MBP 14 M3 Pro 11코어` vs DB `12코어` 등)
3. **`protocol_key` 및 `observation_key` 격리**:
   - `protocol_key`(SHA-256 64자): `[category_code, metric, unit, evidence_kind, graphics_api, method_name, method_version, test_conditions, device_settings, source_name]` 조합으로 자동 생성
   - 벤치마크 버전(예: `Geekbench 5.5` vs `6.7`, `DXOMARK Camera v5` vs `v6`), 그래픽 API(`metal` vs `vulkan`), 시험 조건(`ANC On` vs `ANC Off`)이 다르면 **절대 혼합 비교 불가**
   - `evidence_kind`: `'device_measured'` vs `'chipset_reference'` 분리 (`sustained`, `battery_runtime`, `camera_*`, `anc_attenuation`은 `device_measured`만 허용)
   - `observation_key`: UNIQUE 제약으로 동일 관측치 중복 적재 차단
4. **`verified` / `reviewed` 공개 게이트**:
   - 기본값은 `'pending'`이며 검토 완료(`reviewed: true`, `verification_status = 'verified'`) 행만 추천·비교·업그레이드 엔진에 반영됩니다.

### 4.3.1 완제품 실측 벤치마크 조건부 오차 허용 및 지표별 SKU 매칭 기준 (`2026-11-25` 보완)
기존 4.3절의 엄격 매칭 원칙(출처 URL·원본 실측 보존·`protocol_key` 격리·칩셋 참고값 `chipset_reference`의 완제품 실측 전용 금지)을 유지하되, **동일 완제품 또는 핵심 하드웨어 구성이 동등한 국내·해외 SKU**에서 측정된 완제품 실측 자료는 아래 지표별 기준을 충족할 때 조건부로 활용할 수 있습니다.
- **CPU (`cpu`, `cpu_single`, `cpu_multi`)**: CPU 모델·코어 구성·전력/냉각 설계·측정 프로토콜 일치 확인. 동일 섀시·동일 P-코어 클럭에서 코어 수만 다른 파생형(예: M3 Pro 11C vs 12C, M4 Max 14C vs 16C)은 **`cpu_single`에 한해** 조건부 허용하며 `cpu_multi`는 제외.
- **GPU (`gpu`)**: GPU 모델·코어 수·TGP·전력 설정·동일 냉각 섀시·측정 프로토콜 일치 필수. GPU 코어 수나 등급이 다르면(예: M3 8C vs 10C GPU, RTX 4080 vs 4090, M4 Max 32C vs 40C) **절대 공유 금지**. 반대로 동일 섀시에서 GPU·TGP가 완전 일치하는 경우(`MSI Prestige 16` Arc B390 12 Xe3 @ 2500MHz, `HP OMEN 16` RTX 5060 115W, `TUF A15` RTX 4060 140W, `HP Victus 16` RTX 4060 120W)는 GPU 지표(`3DMark Time Spy Graphics`)에 한해 조건부 허용.
- **배터리 (`battery_runtime`)**: 배터리 용량(Wh/mAh)·디스플레이 크기/패널/주사율·동일 아키텍처·측정 프로토콜 일치 필수. 배터리 용량이 크게 다르거나(`Acer Swift Go 14` 53Wh vs 65Wh, `HP Victus 16` 70Wh vs 83Wh), 아키텍처 세대가 다르거나(Lunar Lake-V vs Arrow Lake-H, Arrow Lake-HX vs Panther Lake-H), 동일 세대라도 iGPU 타일·제조 공정 차이가 큰 경우(`Galaxy Book6 Pro 16` `Core Ultra X7 338H` 10-Xe3/TSMC N3E vs 리뷰 `356H` 4-Xe3/Intel 3)는 제외.
- **RAM · SSD 옵션 차이**: 동일 완제품·동등 국내/해외 SKU(`Galaxy Tab A9+` 4GB/64GB vs 8GB/128GB, `Galaxy Buddy3/5` 6GB vs 4GB, `Galaxy Wide9` `SM-M176S` ≡ `Galaxy A17 5G`)에서 측정 지표 영향이 작은 RAM·SSD 차이는 조건부 허용하되, **원본 실측 점수와 출처는 임의 보정·평균·추정 없이 그대로 보존**합니다.
- **기존 엔진 및 타 문서와의 정합성 주의**:
  - `battery_condition`은 제조사별 시험 조건 원문을 보존하며, 서로 다른 브랜드의 시험 조건을 동일 문구로 덮어쓰지 않습니다(`DECISIONS.md` §8-2, `ALGORITHM_MODIFY.md`, `catalog-comparison.js:231-249`).
  - `released_on`은 국내 일반 소비자 정식 판매 시작일만 입력하며 글로벌 출시일로 대체하지 않습니다(`DECISIONS.md` D-030).
  - `docs/BACKEND.md`, `docs/DB_SCHEMA.md`, `docs/CATALOG_FIELD_MAP.md` 등 기존 설계 문서는 과거 기준(15테이블·433건)을 포함하고 있으므로, 완제품 DB 최신 기준선 및 보강 정책은 본 문서를 우선 기준으로 삼고 타 문서는 임의 수정하지 않습니다.

### 4.4 AI 추천 · 기기 비교 · 업그레이드 엔진 활용 방식
- **AI 추천 랭킹** (`recommendation-ranker.js`, `catalog-recommendation-engine.js`): 후보 전체가 동일 `protocol_key` 보유 시 정규화 점수 블렌딩, 일부만 보유 시 `±0.025` 제한 보정(미측정 기기 임의 점수 생성 금지; 실측 0건 시 기존 랭킹 100% 불변). 공식 배터리 스펙이 `null`인 모델도 검증된 `battery_runtime` 실측 점수를 반영(`6e3576f` 보정).
- **기기 비교 API** (`catalog-comparison.js`, `GET /api/catalog/:category/compare`): 개인화 없이 동일 `protocol_key` 기반 `performance_comparisons` 반환 및 서로 다른 프로토콜 간 `not_comparable` 차단.
- **업그레이드 판단** (`upgrade-advisor.js`, `catalog-upgrade-advisor.js`): 보유 기기와 후보가 동일 `protocol_key`의 `device_measured` 실측을 보유하고 회귀 없이 `+10%` 이상 향상 시 `REPLACE` 객관 근거로 인정(`chipset_reference` 단독은 참고 주의 문구로 분리).

---

## 5. 데이터 수집 및 등록 방법

> [!WARNING]
> **공용 Supabase 재실행 경고**: 팀 공용 Supabase DB에는 기존 모델·SKU·가격·성능·게임 사양 데이터가 이미 적재되어 있습니다. **`db:migrate -- --apply`, `migrate-*-postgres.js`, 또는 이미 적재 완료된 `import-*.js`를 불필요하게 재실행하지 마세요.** 모든 작업은 반드시 **Dry-run(읽기 전용 검증)**을 먼저 수행하고, 신규 보강 데이터에 한해 사전 검토 후 적용합니다.

### 5.1 실제 운영·수집 관련 파일 목록 (저장소 검증 기준)
| 구분 | 스크립트 (`backend/scripts/`) | 주요 데이터 파일 (`backend/data/`) |
|---|---|---|
| **스마트폰 실측 성능** | `import-smartphone-performance.js` | `smartphone-performance-2026-11-19.json`, `smartphone-performance-supplement-2026-11-19.json`, `smartphone-performance-supplement2-2026-11-19.json` |
| **카탈로그 5종 실측 성능** | `import-catalog-performance.js` | `catalog-performance-staged-2026-11-19.json`, `catalog-performance-supplement-2026-11-19.json`, `catalog-performance-supplement2-2026-11-19.json`, `catalog-performance-supplement3-2026-11-19.json`, `catalog-performance-windows-2026-11-19.json`, `catalog-performance-supplement4-2026-11-19.json` |
| **스마트폰 가격 보강** | `import-smartphone-prices-supplement.js`, `collect-live-danawa-prices.js`, `supplement-missing-prices.js`, `danawa-price-dry-run.js` | `smartphone-prices-supplement-2026-11-19.json`, `live-danawa-collection-report.json`, `live-danawa-supplement-report.json` |
| **카탈로그 가격·공통 적재** | `collect-catalog-danawa-prices.js`, `import-common-catalog.js`, `prepare-price-collection-targets.js` | `common-catalog-teammate-8-2-5.json`, `common-catalog-verified-8-2.json` |
| **게임 요구사양 (참고)** | `import-game-requirements.js` | `game-requirements-2026-11-19.json`, `game-requirements-2026-11-19.csv` |

### 5.2 표준 데이터 등록 8단계 절차
1. **데이터 수집**: 공식 출처(제조사 공식 페이지, Notebookcheck, DXOMARK, SoundGuys, 다나와 국내 정식 자급제 등)에서 신규 보강 대상 데이터 수집
2. **원본 출처 검증**: `https://` 출처 URL, `measured_on`/`checked_on` 또는 `observed_at` 날짜, 단위·허용 범위, 프로토콜 동일성 확인 (추정치·광고 스펙·해외직구·중고·리퍼·약정 제외)
3. **모델·SKU 정합성 확인**: Supabase `SELECT`로 기존 `smartphones`/`smartphone_variants` 또는 `catalog_models`/`catalog_skus`의 ID·모델번호·CPU/RAM/용량 사양 일치 여부 대조 (신규 모델·SKU 임의 생성 금지)
4. **중복 검사**: `observation_key`(성능) 또는 `(variant_id, source_name, seller_name, scope)` / `uq_catalog_price_observation`(가격) 기준 중복 여부 점검
5. **Dry-run (무변경 검증)**:
   ```bash
   cd backend
   # 스마트폰 성능 Dry-run (기본 무변경)
   node scripts/import-smartphone-performance.js --file=data/<신규파일.json>
   # 카탈로그 성능 Dry-run (기본 무변경)
   node scripts/import-catalog-performance.js --file=data/<신규파일.json>
   # 스마트폰 가격 보강 Dry-run
   node scripts/import-smartphone-prices-supplement.js --file=data/<신규파일.json>
   ```
   - `validation_errors: 0`, `ready_to_insert`, `skipped_duplicates` 수치를 확인
6. **신규 데이터 `INSERT` 적용**: Dry-run 결과가 0 오류로 검증된 신규 데이터에 한해 적용 플래그로 `INSERT` 실행 (기존 행 `UPDATE`/`DELETE` 금지)
7. **Supabase 재조회 및 무결성 확인**: 읽기 전용 `SELECT`로 총 행 수, `observation_key` 중복 0건, 외래키 고아 행 0건, `measured_value <= 0` 0건, `checked_on < measured_on` 0건, `verification_status != 'verified'` 0건 확인
8. **추천·비교 엔진 반영 확인**: 관련 백엔드 단위 테스트 및 읽기 전용 HTTP API(`GET /api/catalog/categories`, `GET /api/catalog/:category/compare`, `rankCatalogCandidates` 등) 정상 동작 확인 후 본 문서 **8절(날짜별 작업 이력)**에 기록

---

## 6. 현재 DB 상태

### 6.0.1 `2026-11-25` 최신 확정 DB 기준선 (1차 보강 + 2차 Track A + 3차 노트북 실측 18건 반영 완료)

공용 Supabase 읽기 전용 실조회 기준 확정 현황입니다.

| 항목 | 확정 실적 (`2026-11-25`) | 비고 |
|---|---:|---|
| **공개 완제품 모델** | **190모델** | 스마트폰 51 + 공통 카탈로그 139 (전체 194모델 중 비공개/pending 4 제외) |
| **실측 벤치마크 보유 모델** | **142모델 (74.7%)** | 기존 113모델(58.2%) → 1차 127모델(66.8%) → 2차 Track A 133모델(70.0%) → 3차 노트북 18건 후 **142모델(74.7%)** |
| **verified 완제품 실측 벤치마크** | **484건** | 스마트폰 **197건** + 공통 카탈로그 **287건** (전건 `loadVerified()` 통과, 칩셋 참고값 미등록) |
| **가격 관측치 총합** | **230건** | `price_observations` 94건 + `catalog_price_observations` 136건 (`2026-11-24` 기준 100% 보존) |
| **보호 테이블 MD5 무결성** | **13 / 13 PASS** | PC-FIT 7테이블 · 가격 2테이블 · 사용자 4테이블 및 기존 verified 466행 MD5 전후 100% 일치 |

#### 제품군별 실측 커버리지 (`2026-11-25` 확정 기준선)
| 제품군 (`category_code`) | 공개 모델 | 실측 보유 모델 | 커버리지 | verified 실측 행 수 | 주요 보강 완료 내역 |
|---|---:|---:|---:|---:|---|
| **스마트폰** (`smartphone`) | 51 | **47** | **92.2%** | 197 | 크기(`dimensions`) **51/51 (100%)**, 망원 광학 줌 배열 5종 정규화, 통신사 6모델(+18행) 실측 보강 |
| **노트북** (`laptop`) | 49 | **33** | **67.3%** | 145 | `MacBook Air 13 (M5)` 스코프 해소, 국내 출시일·월 7종 보강, **3차 완제품 실측 +18건 반영** (신규 9모델 확보 + 부분 3모델 보강; `Galaxy Book6 Pro 16` 제외 유지) |
| **태블릿** (`tablet`) | 31 | **30** | **96.8%** | 110 | `iPad Air 11 (M4)` SKU 122 · `Galaxy Tab A9+` SKU 132 벤치마크 스코프 연결 개선 |
| **스마트워치** (`smartwatch`) | 15 | **3** | **20.0%** | 3 | 서술형 추정치·LTE/BT 규격 불일치 후보 2건 보류 유지 |
| **무선이어폰** (`earbuds`) | 30 | **25** | **83.3%** | 25 | 국내 정식 출시일 3종 보강, 기존 `battery_condition` 원문 100% 보존 |
| **스피커** (`speaker`) | 14 | **4** | **28.6%** | 4 | `audio_formats` **14/14 (100%)**, `JBL Charge 6` 비부스트 24h 정정, `Onyx Studio 9` 국내 출시일 보강 |
| **전체 합계** | **190** | **142** | **74.7%** | **484** | 기존 추천·비교·업그레이드 엔진 코드 수정 **0건**으로 전건 활용 검증 완료 |

### 6.0 `2026-11-24 02:18 KST` 실조회 검증 기준 Supabase 가격·성능 요약 (이전 스냅샷)

| 항목 | 테이블 | 검증 건수 (`2026-11-24`) | 비고 |
|---|---|---:|---|
| **스마트폰 가격 관측치** | `price_observations` | **94건** | 기존 93건 + `iPhone Duo` 256GB 신규 1건(`id=902`, 24h 이내 신선 1건 / 과거 참고 93건) |
| **공통 카탈로그 가격 관측치** | `catalog_price_observations` | **136건** (`normal` 135 / `invalid` 1) | 기존 131건 + 대표 5개 제품군 신규 5건(`id=132~136`) + `id=126` 오매핑 `status='invalid'` 정정 |
| **가격 관측치 총합** | 2개 가격 테이블 합계 | **230건** (정상 활성/이력 229 + 무효 1) | 기존 이력 삭제 0건, 254개 순환 대상(스마트폰 98 + 카탈로그 156) |
| **스마트폰 실측 성능** | `smartphone_performance_measurements` | **176건** | `loadVerified()` 전건 통과 |
| **공통 카탈로그 실측 성능** | `catalog_performance_measurements` | **257건** | `loadVerified()` 전건 통과 |
| **실측 벤치마크 총합** | 2개 성능 테이블 합계 | **433건** | 변경 없음 (100% 보존) |

> [!NOTE]
> 아래 6.1·6.2절의 상세 표는 `2026-11-19 21:00 KST` 당시 통합 문서 기준의 이력 기록을 보존한 것이며, `2026-11-24` 최신 누적 건수는 위 6.0절을 기준으로 합니다.

### 6.1 `2026-11-19 21:00 KST` 검증 기준 전 제품군 DB 실적 (`is_test = false`)
| 제품군 (`category_code`) | 총 모델 수 | 공개/승인 모델 | SKU / 옵션 수 | 가격 보유 모델 *(비고)* | 실측 성능 보유 모델 | 실측 커버리지 | 가격+실측 동시 보유 | 실측 DB 행 수 | 고유 프로토콜 수 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **smartphone** | 55 | 51 *(pending 4)* | 354 *(승인 329)* | 42 *(활성 TTL>NOW: 2)* | **37** | **67.3%** | 37 *(저장 기준)* | **167** | 8 |
| **tablet** | 31 | 31 | 48 | 28 *(44 target)* | **25** | **80.6%** | **24** (77.4%) | **94** | 5 |
| **laptop** | 49 | 49 | 52 | 28 *(31 target)* | **20** | **40.8%** | **14** (28.6%) | **106** | 16 |
| **earbuds** | 30 | 30 | 31 | 29 *(30 target)* | **25** | **83.3%** | **24** (80.0%) | **25** | 2 |
| **smartwatch** | 15 | 15 | 16 | 13 *(14 target)* | **3** | **20.0%** | **3** (20.0%) | **3** | 2 |
| **speaker** | 14 | 14 | 16 | 10 *(12 target)* | **3** | **21.4%** | **3** (21.4%) | **3** | 1 |
| **전체 합계** | **194** | **190** | **517** | **150** *(유효 TTL 유의)* | **113** | **58.2%** | **105** *(저장 기준)* | **398** | **34** |

- **무결성 검증 실적 (`2026-11-19` 기준)**:
  - `observation_key` 고유성: 스마트폰 `167/167`, 카탈로그 `231/231` (중복 0)
  - 외래키 고아 행 `0`, 카탈로그 `sku_id` 불일치 `0`, `measured_value <= 0` `0`, `checked_on < measured_on` `0`, `verification_status != 'verified'` `0`
- **게임 요구사양 DB 적재 실적 (`2026-11-19` `ea3746d` 기준)**: `games` 25건, `game_platforms` 43건, `game_requirements` 65건(`is_current = TRUE` 65건, `verified` 55건)

### 6.2 제품군별 실측 성능 확보 내역 (`2026-11-19` 기준)
- **스마트폰 (`167`행, `37/55`종)**:
  - 5지표(`cpu`, `gpu`, `battery_runtime`, `camera_photo`, `camera_video`) 완비 **28종** / 3지표(DXOMARK 미등재) **9종** / 미측정 **18종**(국내 전용 파생형 `Quantum5/6/7`, `Buddy3/5`, `Jump5`, `Wide9`, 미출시·차세대, 리뷰 부재, `pending` 4종)
  - 프로토콜: Geekbench 6 Multi-Core(`v6.7` 36 / `v6.0` 1), 3DMark Wild Life Extreme Offscreen 2160p(37), Notebookcheck WiFi Websurfing v1.3(37), DXOMARK Camera Photo/Video(`v5` 19 / `v6` 9)
  - 공개 모델(`GET /api/catalog/categories`): 44종 (`publication.sql` 기준)
- **태블릿 (`94`행, `25/31`종)**:
  - 4지표(`cpu_single`, `cpu_multi`, `gpu`, `battery_runtime`) 완비 **22종**(Apple `metal` 8 / Android `vulkan` 14), 2지표 **3종**(`Tab S9`, `Tab S9+`, `Tab P12 Pro` — GB 5.5 미혼합), 미측정 **6종**
- **노트북 (`106`행, `20/49`종)**:
  - 4지표 **16종**, 3지표 **3종**, 2지표 **1종**, 미측정 **29종** (`16`개 `protocol_key`: Cinebench R24, Geekbench 6, 3DMark Time Spy `dx12` / Wild Life Extreme `metal`, Geekbench 6 GPU `metal`, Notebookcheck WiFi Websurfing v1.3, UL Procyon Office + BatteryMon 2026)
- **무선이어폰 (`25`행, `25/30`종)**:
  - SoundGuys `75dB SPL` 배터리 실측 — `ANC On` **20종**, `ANC Off / Open-fit` **5종**, 미측정 **5종** (`anc_attenuation` 미등록)
- **스마트워치 (`3`행, `3/15`종)**:
  - `Apple Watch Ultra 2 49mm`(3600분), `Galaxy Watch Ultra 47mm`(2880분), `Galaxy Watch8 Classic 46mm`(1980분) / 미측정 **12종**
- **스피커 (`3`행, `3/14`종)**:
  - SoundGuys `80dB SPL @ 1m` 실측 — `JBL Flip 7`(376분), `JBL Charge 6`(795분), `LG xboom Grab`(577분) / 미측정 **11종**

---

## 7. 미해결 문제 및 정책 확인 사항

기존 가격 정책, `2026-11-19` 성능 DB 구축 기록, 과거 누락 전수 조사, [`ALGORITHM_MODIFY.md`](ALGORITHM_MODIFY.md)에서 확인된 항목을 **해결 완료**와 **미해결 / 확인 필요**로 구분해 정리합니다.

### 7.1 해결 완료된 항목 (이후 커밋으로 해소됨)
- [x] **게임 요구사양 DB 조회 `g.platforms_supported` 컬럼 불일치 (`42703`)** → `6e3576f`에서 `game_platforms.is_supported` 조인 집계로 수정 완료
- [x] **무선이어폰 AI 근거 검증 오류(`INVALID_EVIDENCE_ENTRY`) 및 코덱 오분류** → `6e3576f`에서 스키마·검증기 일치화 완료
- [x] **무선이어폰 방수 등급(`IP54` vs `IP57`) 비교 오류** → `6e3576f`에서 `parseWaterResistanceRank()` 물/먼지 분리 계산으로 수정 완료
- [x] **공식 배터리 스펙 `null` 모델의 실측 `battery_runtime` 미반영** → `6e3576f`에서 `catalog-recommendation-engine.js` 폴백 보정 완료
- [x] **카탈로그 대표가격 목록 노출 및 누락 이미지 75종 보완** → `221a419` 커밋으로 반영 *(단, 세부 잔여 누락 여부는 최신 DB/화면 기준 재확인 필요)*
- [x] **`iPhone 17` 가격 오매칭(`price_observations.id = 865, 866`) 제거 및 매처 재발 방지 (`2026-11-23`)** → `danawa-price-matcher.js` `e_suffix` 공백 표기(`\s*`) 보완 및 오매칭 2건 삭제 완료 (`iPhone 17e` 867·868 보존)
- [x] **`MacBook Air 13 (M5)` 10코어 GPU 오매핑(`catalog_price_observations.id = 126`) 정정 및 재발 방지 (`2026-11-24`)** → `catalog-danawa-price-sync.js` Apple CPU/GPU 코어 수 검증 보강(`GPU_CORE_MISMATCH:expected=10,got=8` 차단) 및 기존 오매핑 행 `id = 126`을 삭제 없이 `status = 'invalid'`로 정정 (`sku_id = 3` 8코어 GPU 대조군 `id = 3` 100% 보존)

### 7.2 미해결 문제 (데이터 · 가격 · 성능 관리 영역)
1. **가격 만료 및 24시간 주기 최신화 (미해결 / 운영 과제)**
   - `2026-11-19 21:00 KST` 기준 스마트폰 가격 보유 42종 중 `expires_at > NOW()` 활성 가격은 2종(`Galaxy A36 5G`, `Galaxy A37 5G`)뿐이며 나머지 40종은 만료 상태(`retained_observation: true`로 추천은 정상 유지되나 `purchase_verified: false`).
   - 24시간 주기 자동 가격 재수집 스케줄러/배치는 미구현 상태이며, 수동 CLI(`collect-live-danawa-prices.js`, `supplement-missing-prices.js`)의 격리 PostgreSQL 실쓰기 검증이 필요함.
2. **가격 누락 모델 (2026-11-19 기준 — 최신 DB 재확인 필요)**
   - 스마트폰: `Galaxy A35 5G`, `Galaxy A25 5G` 등 가격 0건 모델 및 비공개 스마트폰 11종(`Quantum5/6/7`, `Buddy3/5`, `Jump5`, `Wide9`, `pending` 4종)
   - 공통 카탈로그 (`2026-11-19` 검증 기준): 태블릿 3종(`Tab P11 Pro 2세대`, `Tab M11`, `Tab Plus`), 노트북 21종(품절·155~284% 희소 프리미엄 거절 포함), 스마트워치 2종, 무선이어폰 1종(`Galaxy Buds FE` 리퍼/해외구매만 검색), 스피커 4종
   - 일부 SKU 누락 (`2026-11-19` 전수 조사 기준): `Galaxy Tab A9+`(1/2), `MacBook Air 13 (M5)`(1/2)
3. **모델·SKU 정합성 및 스마트폰 가격 스코프 이슈 (재확인·후속 작업 필요)**
   - `iPhone 17` (`A3520`, 공개 변형 7개 `90001493~90001499`): 오매칭 관측치 `865`·`866` 제거 완료로 현재 `price: null` 상태 → 향후 실제 다나와 `iPhone 17` 가격 확인 후 신규 `INSERT` 필요
   - `Galaxy S26`, `S26+`, `S26 Ultra`, `S26 FE`, `Z Fold8`, `iPhone 17e` 및 `Galaxy S25`/`S25+` 일부 변형의 `[scope:exact_color]` / `[scope:capacity_common]` 정합성 확인 필요
   - `iPhone 15/16` 시리즈 8종(15개 용량 그룹, 원본 `ram_gb = NULL` 15개 → 공유 대상 `ram_gb = 6/8` 43개 SKU): 현재 전 그룹 단일 RAM 구성으로 실제 오공유는 없으나, `price-history.js:128`(`peer_v.ram_gb = target_v.ram_gb`)로 인해 43개 SKU의 가격 추이 그래프가 누락되고 `routes/smartphones.js:168`(`OR ... IS NULL`)는 향후 복수 RAM 모델에서 교차 공유 위험이 있음 *(운영 SQL 최소 수정 승인 대기)*
4. **Track B 조건부 보강 90건 보류 (`catalog-validation.js` 허용 키 불일치 — 엔진 담당 조원 전달 완료)**
   - 수집 완료된 90개 모델의 엔진 참조 필드가 [`backend/data/engine-enrichment-v2-conditional-2026-11-25.json`](../backend/data/engine-enrichment-v2-conditional-2026-11-25.json)에 별도 보존되어 있습니다.
   - | 제품군 | 엔진 참조 필드 | 보류 모델 수 |
     |---|---|---:|
     | 태블릿 (`tablet`) | `refresh_hz` | 31 |
     | 스마트워치 (`smartwatch`) | `battery_hours`, `battery_condition` | 15 |
     | 무선이어폰 (`earbuds`) | `case_battery_hours`, `multipoint` | 30 |
     | 스피커 (`speaker`) | `multipairing` | 14 |
   - 기존 추천·업그레이드 엔진(`catalog-recommendation-engine.js`, `catalog-upgrade-advisor.js`)은 위 6개 키를 읽지만, `backend/services/catalog-validation.js` 및 `CATALOG_FIELD_MAP.md`의 허용 키 목록에 빠져 있어 Sequelize `beforeValidate`·임포터·단위 테스트에서 **90/90 `INVALID_INPUT`**이 발생합니다.
   - **조치 상태**: 엔진 담당 조원에게 전달 완료된 상태이며, 별도 코드 합의 전까지 DB에 임의 입력하거나 `catalog-validation.js`·엔진·관련 MD를 수정하지 않습니다.
5. **향후 DB 데이터 보강 작업 현황 (`2026-11-25` 노트북 실측 18건 반영 완료 및 잔여 미측정 대상)**
   - 노트북 완제품 실측 집중 보강 **18 INSERT / 0 UPDATE**(`backend/data/laptop-benchmark-enrichment-2026-11-25.json`, `USER-APPROVAL-2026-11-25-LAPTOP-18I`)가 공용 Supabase에 단일 트랜잭션 반영 완료되어, 노트북 실측 커버리지가 **24/49(49.0%) → 33/49(67.3%, 145행)**(+9모델 신규 확보, +3부분 모델 보강), 전체 6개 제품군 커버리지가 **133/190(70.0%) → 142/190(74.7%)**, verified 벤치마크 총건수가 **466건 → 484건**으로 상승했습니다.
   - `Galaxy Book6 Pro 16`(`id=95`, WiFi 978분 후보)은 최종 정밀 검증에서 DB 등록 SKU(`Core Ultra X7 338H`, 10-Xe3, TSMC N3E)와 리뷰 SKU(`356H`, 4-Xe3, Intel 3) 간 iGPU 타일 및 제조 공정 차이로 인해 **제외·보류(`held_models_audit`)** 상태를 유지합니다.
   - 잔여 노트북 미측정 **16개 모델**(LG gram 9종, `Galaxy Book6 Pro 16`, `Galaxy Book4 360`, `Galaxy Book5 Pro 16`, `MacBook Pro 14 (M4 Max)`, `ASUS TUF Gaming A14`, `Acer Swift Go 14`, `Lenovo Legion 5i Gen 11`)은 정확 일치 완제품 리뷰 확보 시 후속 보강 대상입니다.
   - `smartphones` `pending` 4종(`iPhone 17 Pro`, `iPhone 17 Pro Max`, `Galaxy Z Fold Special Edition`, `Galaxy Z TriFold`)의 승인/공개 여부 판단 보류
4. **필수 사양 누락 및 비공개 사양 처리**
   - Apple 기기의 `ram_gb`, `battery_mah` 공식 미공개 `null` 유지 원칙 준수 중(추정 입력 금지).
   - 국내 전용·신규 모델의 일부 공식 사양·출시일 누락 시 `verified = TRUE` / 공개 전환 보류 상태 유지.
5. **실측 성능 부족 모델**
   - 전체 커버리지 `58.2%`(113/194종, `2026-11-19` 기준): 특히 **스마트워치(20.0%, 12종 미측정)**, **스피커(21.4%, 11종 미측정)**, **노트북(40.8%, 29종 미측정)**의 실측 부족이 큼.
   - 스마트폰 `sustained`(Notebookcheck가 `%` 안정성만 공표) 및 이어폰 `anc_attenuation`(주파수 대역 불일치·RTINGS 유료 페이월)은 프로토콜 오염 방지를 위해 미등록 상태.
6. **프로토콜별 비교 제한**
   - 태블릿 GPU `metal`(Apple) vs `vulkan`(Android), 노트북 GPU `dx12` vs `metal`, 스마트폰 `DXOMARK Camera v5` vs `v6`, 이어폰 `ANC On` vs `ANC Off`, `Geekbench 5.5` vs `6.7`은 서로 다른 `protocol_key`로 교차 비교가 차단(`not_comparable`)됨.

### 7.3 정책 충돌 및 추가 확인 사항 (임의 수정 금지)
| 항목 | 확인된 내용 | 후속 확인 필요 사항 |
|---|---|---|
| **만료 가격의 추천 포함 여부 표현 차이** | 본 문서 3절(구 `PRICE_POLICY.md`)은 `retained_observation: true`로 만료 가격도 추천 예산 비교에 계속 사용(단 `purchase_verified: false`·`warning` 표시)하는 것이 현행 구현·확정 정책이나, 과거 설계 문서([`TEST_PLAN.md`](TEST_PLAN.md) T08/T15 등)에는 24시간 만료 제외로 기재된 흔적이 남아 있음 | 현행 구현 기준은 3절 정책 유지. 추후 24시간 자동 재수집 도입 시 정책 변경 여부 팀 합의 필요 |
| **추천 이력 `is_expired_now` 고정 반환** | `routes/recommendations.js` `formatHistoricalRecommendation()`이 `is_expired_now: false`와 `'추천 당시 사용한 참고 가격'`을 고정 반환하고 추천 결과 `price`에 `is_expired`가 별도 복사되지 않음 | 운영 코드 담당 조원에게 전달·협의 대상 |
| **지정 판매처 확장 스키마 미적용** | `danawa-seller-prices.js`는 `005-seller-prices.draft.sql` 미적용으로 `SELLER_PRICE_MIGRATION_REQUIRED` 차단 유지 중 | 공식 판매처 피드 계약 확보 전까지 보류 유지 |
| **PostgreSQL 마이그레이션 `006` 번호 중복** | `backend/db/migrations/postgres/`에 `006-admin-storage.sql`과 `006-pc-catalog.sql`이 동일 번호(`006`) 사용 중 | DB/운영 코드 담당 조원 확인 참고 (이미 개별 스크립트로 적용 완료) |

### 7.4 운영 코드 담당 조원에게 전달할 사항
1. `routes/recommendations.js` `formatHistoricalRecommendation()`의 `is_expired_now: false` 고정 반환 및 추천 결과 `price.is_expired` 전달 보완 검토 (3.6절 참고)
2. `routes/smartphones.js` 피어 가격 공유 쿼리(`ram_gb` `NULL` 비교) 보완 여부 검토 (`iPhone 15/16` 8종 영향)
3. `/compare` 다크모드 상세 사양 비교 표 좌측 항목명·그룹 헤더 글자 대비 점검 ([`ALGORITHM_MODIFY.md`](ALGORITHM_MODIFY.md) 5.2절)
4. 배포 전 격리 PostgreSQL(`RUN_ISOLATED_DB_TESTS=1`) 환경에서 쓰기 통합 테스트 3건 및 가격 수집 CLI 실쓰기 검증

---

## 8. 날짜별 작업 이력

> 앞으로 기기 DB·가격·성능 관련 작업을 수행할 때마다 이 절의 맨 아래(또는 최신순)에 동일한 항목 형식으로 누적 기록합니다.

### [2026-11-19] 전 제품군 실측 성능 DB 적재, 스마트폰 가격 보강 및 게임 요구사양 DB 구축 (`ea3746d`)
- **작업 목적**: 공용 Supabase DB에 6개 제품군 실측 성능 데이터, 스마트폰 누락 가격 일부, 게임 요구사양 데이터를 신규 모델/SKU 생성 없이 비파괴 `INSERT`로 구축하고 검증
- **변경한 데이터**:
  - `smartphone_performance_measurements`: 총 **167행** (`37`개 모델, 8개 프로토콜 — Notebookcheck Geekbench 6/3DMark/WiFi Websurfing + DXOMARK Camera Photo/Video v5·v6 20행 보강 포함)
  - `catalog_performance_measurements`: 총 **231행** (`76`개 모델, 26개 프로토콜 — 태블릿 94행, 노트북 106행, 이어폰 25행, 스마트워치 3행, 스피커 3행; 23행 추가 보강 포함)
  - `price_observations`: `Galaxy A36 5G`, `Galaxy A37 5G` 2종 다나와 참고가 보강
  - `games` / `game_platforms` / `game_requirements`: 25종 / 43행 / 65행(`verified` 55행) 적재
- **관련 JSON · JS · SQL**:
  - JSON: `smartphone-performance-2026-11-19.json`, `smartphone-performance-supplement-2026-11-19.json`, `smartphone-performance-supplement2-2026-11-19.json`, `smartphone-prices-supplement-2026-11-19.json`, `catalog-performance-staged-2026-11-19.json`, `catalog-performance-supplement-2026-11-19.json`, `catalog-performance-supplement2-2026-11-19.json`, `catalog-performance-supplement3-2026-11-19.json`, `catalog-performance-windows-2026-11-19.json`, `catalog-performance-supplement4-2026-11-19.json`, `game-requirements-2026-11-19.json`, `game-requirements-2026-11-19.csv`
  - JS: `import-smartphone-performance.js`, `import-catalog-performance.js`, `import-smartphone-prices-supplement.js`, `import-game-requirements.js`
  - SQL: `003-game-requirements.sql` (게임 사양)
- **등록 결과**:
  - 실측 성능 합계 **398행 (113/194개 모델, 커버리지 58.2%)**, 중복 0건, 검증 오류 0건
  - 멱등성 재검증: `import-smartphone-performance.js` (`ready_to_insert: 0, skipped_duplicates: 20`), `import-catalog-performance.js` (`ready_to_insert: 0, skipped_duplicates: 23`)
- **검증 결과**:
  - DB 무결성: `observation_key` 중복 0, 고아 FK 0, `measured_value <= 0` 0, `checked_on < measured_on` 0, `verification_status != 'verified'` 0
  - 백엔드 테스트: 6개 파일 `29 pass, 0 fail, 3 skip` (이후 게임 사양 포함 6개 파일 `19 pass, 0 fail, 3 skip`)
  - 실서버 HTTP API: `GET /api/catalog/categories` 및 6개 전 제품군 `GET /api/catalog/:category/compare` `200 OK`, 동일 프로토콜 비교 및 이기종 프로토콜 차단(`not_comparable`) 확인, 추천·업그레이드 엔진 점수 산출(`comparableScores` Camera v6 7종 `0.7397 ~ 0.9973`, `iPhone 15 Pro → 16 Pro`, `Z Fold6 → Z Fold7`, `Tab M11 → Tab S11 Ultra`) 확인
- **코드 변경 여부**: 기존 운영 백엔드·프론트엔드 코드 무수정 (독립 데이터 JSON·임포트 JS·문서 20개만 신규 추가)
- **남은 문제**:
  - 스마트폰 가격 40종 24시간 TTL 만료(`retained_observation` 유지 중) 및 미수집 가격 모델 잔존
  - 스마트워치(20.0%)·스피커(21.4%)·노트북(40.8%) 실측 커버리지 부족
  - 당시 발견된 `game-requirements.js`의 `g.platforms_supported` 조회 버그 → `2026-11-20` 팀원 커밋 `6e3576f`로 해결 완료

### [2026-11-23] 가격 정책 및 성능 DB 현황 MD 최종 통합 및 기존 중복 문서 정리
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **작업 목적**: 기존 가격 정책 문서(`PRICE_POLICY.md`)와 성능 DB 현황 문서(`PERFORMANCE_DB_STATUS_2026_11_19.md`)를 단일 기준 문서(`docs/DEVICE_DATA_MANAGEMENT.md`)로 통합하고 중복된 기존 2개 MD를 삭제·링크 정리
- **변경 전후 데이터 현황**: DB 데이터 변동 없음 (`2026-11-19` 기준 실적 보존)
- **Supabase 변경사항**: 없음 (INSERT/UPDATE/DELETE/DDL 미실행)
- **관련 JSON · JS**: 없음 (기존 운영 코드·JS·JSON 무수정)
- **검증 및 테스트 결과**: 원본 2개 문서 전수 대조(누락 0건), 관련 MD(`README.md`, `AGENTS.md`, `ADMIN_CONTENT_INTEGRATION.md`, `ALGORITHM_MODIFY.md`, `PC_FIT_IMPLEMENTATION_SUMMARY.md`) 링크 갱신 및 삭제 문서 깨진 링크 0건 확인
- **미해결 문제**: 최신 시점 Supabase DB 수치·가격 누락 현황은 추후 읽기 전용 DB 점검 완료 후 6절·7절에 반영 예정
- **코드 변경 여부**: 없음 (MD 문서만 생성·링크 갱신·중복 삭제)

### [2026-11-23] `iPhone 17` 가격 오매칭(`865`·`866`) 정정 및 다나와 매처 `e_suffix` 재발 방지
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **작업 목적**: `iPhone 17`에 잘못 연결된 `iPhone 17e` 가격 관측치(`865`·`866`) 제거 및 동일 오매칭 재발 방지를 위한 `danawa-price-matcher.js` 최소 수정
- **오류 원인**: `backend/services/danawa-price-matcher.js` 147행의 `e_suffix` 정규식 `/\b(?:16|17|18)e\b/i`가 `"아이폰17e"`는 감지하나 공백이 들어간 `"APPLE 아이폰 17 e 256GB/512GB"`를 감지하지 못해 `iPhone 17`에 `iPhone 17e` 상품(`pcode: 106746263`, `106746269`)이 매칭됨
- **정정한 관측치 ID (삭제 전 보존 기록)**:
  - `price_observations.id = 865`: `variant_id = 90001493` (`iPhone 17` `A3520` 256GB 블랙), `1,258,990원`, `observed_at = 2026-11-13T09:06:11.166Z`, `https://prod.danawa.com/info/?pcode=106746263` (`[scope:capacity_common]`)
  - `price_observations.id = 866`: `variant_id = 90001498` (`iPhone 17` `A3520` 512GB 블랙), `1,377,500원`, `observed_at = 2026-11-13T09:06:12.650Z`, `https://prod.danawa.com/info/?pcode=106746269` (`[scope:capacity_common]`)
- **수정한 가격 관련 JS**:
  - `backend/services/danawa-price-matcher.js` (147행): `e_suffix` 정규식을 `/\b(?:16|17|18)\s*e\b/i`로 1줄 수정
  - `backend/test/danawa-price.test.js`: `iPhone 16/17/18` vs `16e/17e/18e`(공백·비공백 표기) 구분 단위 테스트 추가
- **변경 전후 데이터 현황 / Supabase 변경사항**:
  - `public.price_observations` 총 행 수: **95건 → 93건** (`id IN (865, 866) AND variant_id IN (90001493, 90001498)` 트랜잭션 `DELETE` 2건, 외래키 참조 0건 확인)
  - 정상 `iPhone 17e` 관측치 `867`(`90001518`, `1,258,990원`, `pcode=106746263`)·`868`(`90001521`, `1,377,500원`, `pcode=106746269`) 100% 보존 확인
  - `iPhone 17` 공개 SKU 7개(`90001493~90001499`): 정정 후 모두 `price: null`, 가격 추이 `points: []` 확인 (임의 가격 `INSERT` 없음)
- **검증 및 테스트 결과**:
  - `node --test test/danawa-price.test.js test/catalog-danawa-price-sync.test.js`: **16/16 pass (0 fail)**
  - Supabase `SELECT` 재검증 + 실서버 `/api/smartphones/:variantId` 및 `getSmartphonePriceHistory` 검증 완료
- **미해결 문제**:
  - `iPhone 17` (`A3520`) 실제 다나와 가격 신규 수집 및 적재 대기
  - Apple 8종 43개 SKU의 `price-history.js:128` 추이 누락 및 `routes/smartphones.js:168` 복수 RAM 교차 공유 방지 SQL 최소 수정은 사용자 승인 후 진행 예정
- **향후 자동 갱신 구축 시 주의할 점**:
  - 수집 매칭 전 공백 정규화(`e_suffix` 등)뿐 아니라 **동일 `pcode`가 복수 `smartphone_id`에 중복 적재되지 않도록 `1 pcode = 1 model` 교차 검증**을 독립 자동 수집 파이프라인에 필수 포함할 것
- **코드 변경 여부**: 가격 매칭 유틸(`danawa-price-matcher.js`) 1줄 + 관련 단위 테스트 추가만 수행. AI 추천 알고리즘·가중치·프롬프트·개인화 추천 엔진·PC-FIT·스키마 변경 **0건**

### [2026-11-23] 다나와 가격 24시간 자동 갱신 시스템 및 GitHub Actions 수동 워크플로 구현
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **작업 목적**: 기존 `danawa-cli` 3.0.0 연동을 재사용해 6개 전 제품군 가격을 안전하게 누적 `INSERT` 갱신하는 진입점과 GitHub Actions 워크플로 구현 (예약 `schedule` 비활성 유지)
- **변경 전후 데이터 현황**: Supabase 공용 DB 쓰기 **0건** (실 Supabase 대상 `--plan` 읽기 전용 조회: 스마트폰 98그룹 + 공통 카탈로그 5종 163 SKU / 156 하드웨어 그룹 확인)
- **Supabase 변경사항**: 없음 (스키마·마이그레이션·운영 데이터 변경 0건)
- **관련 JSON · JS · YAML**:
  - 신규: `backend/scripts/refresh-danawa-prices.js`, `.github/workflows/refresh-danawa-prices.yml`, `backend/test/refresh-danawa-prices.test.js`
  - 수정: `backend/scripts/collect-live-danawa-prices.js`, `backend/scripts/collect-catalog-danawa-prices.js`, `backend/services/danawa-price-sync.js`, `backend/services/catalog-danawa-price-sync.js`
- **검증 및 테스트 결과**:
  - `node --test test/refresh-danawa-prices.test.js test/danawa-price.test.js test/catalog-danawa-price-sync.test.js`: **23/23 pass (0 fail)**
  - `node scripts/refresh-danawa-prices.js --plan`: 실 Supabase `SELECT` 전용 성공 (`executedLiveRequest: false`, `dbWritesAttempted: 0`)
- **미해결 문제**: 다나와 정기 자동 수집 이용 조건 미확인으로 `schedule` 비활성 유지, GitHub Secrets 등록 및 수동 `plan`/`live-dry-run` 검증 후 활성화 필요
- **코드 변경 여부**: 가격 수집·동기화 스크립트/서비스 및 자동화 테스트만 수정/추가. AI 추천 알고리즘·가중치·개인화 추천 엔진·PC-FIT·프론트엔드 변경 **0건**

### [2026-11-23] 다나와 자동 가격 갱신 Codex 검증 P1 7건·P2 수정 및 폴백·UI 확인
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **작업 목적**: Codex 읽기 전용 검증에서 지적된 P1 7건·P2 6건 수정, 수집 실패 시 `retained_observation` 폴백 검증 및 기존 프론트엔드 가격 표시 읽기 전용 점검
- **수정 내용 (P1 7건 + P2)**:
  - `P1-1`: `refresh-danawa-prices.js` `acquirePostgresAdvisoryLock` → 존재하지 않던 `getDbConfig`/`getPostgresSslOptions` 제거, 기존 `dbConfig.readConfig()` 및 `dialectOptions.ssl` 재사용 (`buildPgLockClientConfig`)
  - `P1-2`: `extractUpstreamHttpStatus`/`isExternalBlockError`가 `err.upstreamResult.httpStatus` 403/429를 인식해 즉시 중단하고 `TIMEOUT`/`PARSE_ERROR`와 구분하도록 수정
  - `P1-3`: 스마트폰 자동 갱신에서 `capacity_common`만 허용(`exact_color` 제외·보류, 승격 금지)
  - `P1-4`: 공통 5종 `KNOWN_OFFICIAL_LAUNCH_PRICES_KRW`(`manufacturer_part_number` 정규화 매핑) 1.5x 초과 프리미엄 보류(`hold_abnormal_premium`) 복구 + 스마트폰 `launch_price_krw` 조회·전달 보완
  - `P1-5`: 6개 제품군 라운드 로빈 + 오래된/미관측 대상 우선(`round_robin_stale_first`) 순환 스케줄링 도입, 요청 상한 도달 시 `status: 'incomplete'` 및 미처리 대상 수 집계
  - `P1-6`: advisory lock `assertAlive()`가 `pg_locks` 실보유 여부를 조회하고 `beforeEachWrite` + `beforeCommit` 이중 검사 + `lock_timeout=5s`/`statement_timeout=15s` 적용 *(구조적 한계: Sequelize 풀 연결과 별도 잠금 연결 사이 COMMIT 직전 극미세 구간은 단일 연결 쓰기가 아닌 한 이론상 0으로 줄일 수 없음)*
  - `P1-7`: `checkExistingDbPcodeCollisions()`로 저장 예정 `pcode`만 기존 Supabase `price_observations`/`catalog_price_observations`와 대조해 교차 모델 충돌 차단
  - `P2`: RAM 포함 Fresh 그룹 키(`collect-live-danawa-prices.js`), COMMIT 성공 후 건수·`seenRunKeys` 갱신, 오류 코드 중심 안전 로그, 저장 단계까지 `maxRuntimeSec` 적용, 수동 CLI 동시 실행 주의 및 120분 중복 창 한계 명시
- **변경 전후 데이터 현황 / Supabase 변경사항**: 공용 Supabase 쓰기 **0건** (스키마·데이터 변경 없음, 정상 과거 가격 이력 보존)
- **검증 및 테스트 결과**:
  - `node --test test/refresh-danawa-prices.test.js test/danawa-price.test.js test/catalog-danawa-price-sync.test.js`: **30/30 pass (0 fail)**
  - `node scripts/refresh-danawa-prices.js --plan`: 실 Supabase 읽기 전용 실행 성공 (`scheduling: round_robin_stale_first`, `executedLiveRequest: false`, `dbWritesAttempted: 0`)
- **미해결 문제**:
  - 다나와 정기 수집 이용 조건 미확인 및 GitHub Billing `$0` 상한 설정 전까지 `schedule` 비활성화 유지
  - 프론트엔드 24시간 경과 참고가격 전용 구분 문구 및 `CatalogComparison`/`ProductCard` 확인 일자 보완은 별도 승인 후 검토
- **코드 변경 여부**: 가격 수집·동기화 JS 및 자동화 테스트만 수정. 프론트엔드·AI 추천 알고리즘·개인화 엔진·PC-FIT·DB 스키마 변경 **0건**

### [2026-11-23] Codex 2차 재검증 P1 3건·P2 3건 최종 수정 및 테스트 보완
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **작업 목적**: Codex 2차 재검증에서 발견된 P1 3건(정상 공통가격 제외, 실패 대상 기아, 중도 중단 성공 오판) 및 P2 3건(부분 커밋 집계 유실, 검색·저장 시간 분리, 기준가 미확보/Fresh 스코프) + 잠금 `beforeInsert` 보강 수정
- **수정 내용**:
  - `P1-①`: `refresh-danawa-prices.js` `processSmartphoneTarget()`에서 `m.colorScope` → `m.matchDetails?.colorScope === 'capacity_common'`으로 수정해 정상 공통가격 채택 복구 (`exact_color` 승격 금지 유지)
  - `P1-②`: 카테고리별 큐에 실행 시드 기반 결정적 순환(`rotateArray`, CLI `--rotation-seed` / Actions `GITHUB_RUN_NUMBER`)을 적용해 실패 대상이 다음 실행에서 뒤쪽 대상을 영구 기아시키지 않도록 보완 *(DB 신규 테이블 없이 무상태 순환 적용; 영구 체크포인트 파일/테이블은 미생성)*
  - `P1-③`: 대상별 상태(`completed` / `interrupted` / `held` / `unmatched`)를 분리해 마지막 대상 검색 중 상한 도달 시 `interruptedTargets > 0` → `status: 'incomplete'` 반환, 1차 검색 정상 매칭 완료 시 `status: 'success'` 반환
  - `P2-①`: `danawa-price-sync.js`·`catalog-danawa-price-sync.js`에서 `ADVISORY_LOCK_LOST`·`MAX_RUNTIME_REACHED` 발생 시 `err.partialResult`에 실제 커밋된 `insertedCount`/`skippedDuplicatesCount`/`failures`를 담아 상위 보고에 정확히 보존
  - `P2-②`: `resolvePersistReserveSec()`로 전체 실행 시간(`maxRuntimeSec`, 기본 900s)에서 저장 예약 시간(`persistReserveSec`, 기본 120s)을 분리해 검색(`780s`)이 저장 시간을 소진하지 않도록 보호
  - `P2-③`: 기준가격 없는 공통 카탈로그 SKU를 `reference_unverified_launch_ceiling`으로 명시 구분, 스마트폰 Fresh 판정(`collect-live-danawa-prices.js`)에 `[scope:capacity_common]` 관측치만 포함(`exact_color` 제외)
  - **잠금 보강**: 대상별 트랜잭션에 `beforeEachWrite` + `beforeInsert` + `beforeCommit` 3단계 `pg_locks` 검사 적용 *(잔여 한계: Sequelize 풀 연결과 별도 잠금 연결 분리 구조상 `beforeCommit` 직후 `COMMIT` 실행 간 극미세 구간의 이론적 경합은 잔존)*
- **검증 및 테스트 결과**:
  - `node --test test/refresh-danawa-prices.test.js test/danawa-price.test.js test/catalog-danawa-price-sync.test.js`: **33/33 pass (0 fail)**
  - `node scripts/refresh-danawa-prices.js --plan`: 실 Supabase 읽기 전용 성공 (`searchRuntimeSec: 780`, `persistReserveSec: 120`, `executedLiveRequest: false`, `dbWritesAttempted: 0`)
- **DB 변경·이력 보존·예약 상태**: 공용 Supabase 쓰기 **0건**, 과거 가격 이력·`retained_observation` 보존, GitHub Actions `schedule` 비활성화 유지
- **코드 변경 여부**: 가격 수집·동기화 JS, 자동화 테스트, Actions YAML(`--rotation-seed`)만 수정. AI 추천 엔진·프론트엔드·PC-FIT·DB 스키마 변경 **0건**

### [2026-11-23] 로컬 격리 PostgreSQL 16.16 실제 저장 안전성 검증 완료
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **사용한 격리 PostgreSQL 환경**: 로컬 macOS Homebrew `PostgreSQL 16.16` (`127.0.0.1:5432`, 전용 DB `kiki_test_refresh`, 비특권 역할 `kiki_test_runner` — `backend/db/test-db-policy.js` `testConfig()`/`verifyTarget()` 통과, `001-supabase-schema.sql` 적용, 검증 완료 후 `brew services stop postgresql@16`으로 서비스 중지)
- **실제 PostgreSQL 트랜잭션 검증 결과 (`backend/test/refresh-danawa-prices.postgres.test.js`)**: **1/1 pass (0 fail)** (`144.29ms`, 테스트 종료 후 합성 데이터 0건 정리 확인)
  - **A. 정상 INSERT·COMMIT**: `price_observations`·`catalog_price_observations`(`GENERATED ALWAYS` `target_key` 포함) 정상 INSERT·COMMIT 및 `observed_at` 저장 확인
  - **B. 중복 방지·이력 누적**: 120분 중복 창 내 재실행 스킵(`insertedCount: 0, skippedDuplicatesCount: 1`), 13시간 후 새 주기 동일 가격 재관측 시 신규 행 누적 `INSERT`(기존·신규 2건 모두 보존) 확인
  - **C·D. ROLLBACK·부분 완료**: 1번 SKU COMMIT 성공 후 2번 미존재 SKU(`CATALOG_SKU_NOT_FOUND`) 실패 시 1번 행 유지 + 정확한 집계(`insertedCount: 1, failures: 1`) 확인
  - **E. 실제 PostgreSQL advisory lock**: `pg_try_advisory_lock` 획득, `pg_locks` 실보유 검증(`assertAlive`), 동시 잠금 요청 차단(`ADVISORY_LOCK_BUSY`), `pg_advisory_unlock` 해제 및 재획득 확인
  - **F·G. DB `pcode` 충돌·과거 이력 보존**: `checkExistingDbPcodeCollisions()`가 기존 DB의 타 모델 `pcode` 교차 연결을 차단(`DB_CROSS_MODEL_PCODE_COLLISION`)하고, 관측 이력이 없는 변형은 `NULL` 유지 확인
- **실서비스 Supabase 변경 여부**: **0건** (`.env`·공용 DB 무접근, 다나와 Live 요청 0건, 추가 과금 0원)
- **아직 미검증/남은 조건**: 다나와 정기 수집 이용 조건 확인(`--terms-confirmed-ref`), GitHub Billing `$0` 지출 한도 확인, 제한된 대상 `Live Dry-run` → `Apply` 단계적 검증 (GitHub Actions `schedule` 비활성화 유지)
- **코드 변경 여부**: 기존 운영 코드·프론트엔드·AI 추천·PC-FIT·스키마 변경 **0건** (전용 격리 테스트 하네스 `refresh-danawa-prices.postgres.test.js`만 작성·실행)

### [2026-11-23] 다나와 `Live Dry-run` 사전 이용 조건·접근 제한 확인 및 실행 차단
- **작업 날짜**: 2026-11-23 (Asia/Seoul)
- **사전 확인 결과**:
  - `backend/node_modules/danawa-cli/src/danawa/planner.mjs:19` 확인 결과 `searchDanawa()`가 호출하는 실제 엔드포인트는 `https://prod.danawa.com/api/vssearch/searchProducts.php`임
  - `https://prod.danawa.com/robots.txt`에서 `User-agent: *`에 대해 **`Disallow: /api/`**가 명시되어 있어 해당 경로가 크롤링 비허용 범위에 포함됨 (`search.danawa.com/robots.txt`에도 `Crawl-delay: 10` 명시)
- **실행 결과**: `--terms-confirmed-ref` 임의 입력 금지 원칙에 따라 **실제 외부 다나와 검색 요청 0건, Supabase 쓰기 0건으로 `Live Dry-run` 실행을 사전 차단·중단함**
- **가격 이력·코드 변경 여부**: 기존 정상 가격 이력 및 `retained_observation` 100% 보존, 코드·DB·Actions 변경 0건, `schedule` 비활성화 유지
- **향후 결정 필요**: (1) 다나와 공식 제휴·API 허가 확보, (2) 공식 공개/제휴 가격 API(네이버 쇼핑 검색 API 등)로 수집 어댑터 전환 검토, 또는 (3) 관리자 수동 스냅샷 + 기존 `retained_observation` 유지 운영

### [2026-11-24] 다나와 가격 자동화 완성(기본 OFF), 대표 6개 제품군 1회 실저장 및 MacBook Air 13 M5(`id=126`) 오매핑 정정 검증
- **작업 날짜**: 2026-11-24 (Asia/Seoul)
- **작업 목적**: 기존 `danawa-cli` 기반 가격 자동화를 단일 변수 `PRICE_AUTO_REFRESH_ENABLED` 기본 OFF 구조로 완성하고, 사용자 승인 하에 대표 6개 제품군 각 1건 누적 `INSERT` 및 `catalog_price_observations.id=126` 오매핑 정정을 수행한 뒤 DB→API→실제 Chrome 브라우저까지 일괄 검증
- **구현·개선 요약**:
  - **단일 변수 기본 OFF 제어**: `.github/workflows/refresh-danawa-prices.yml`에 매일 09:17 KST(`17 0 * * *`) 예약 등록, 잡 조건 및 `refresh-danawa-prices.js` `evaluateAutoRefreshGate()`로 `PRICE_AUTO_REFRESH_ENABLED=true`일 때만 예약 실행(미설정/`false` 시 외부 요청 0건·DB 쓰기 0건). 수동 `workflow_dispatch`는 기본 `plan`, `live-dry-run`/`apply` 승인 파라미터 분리.
  - **매칭 정확도 보완**: 스마트폰 색상 무관 `capacity_common` 매칭(`danawa-price-matcher.js`, `danawa-price-sync.js`, 원본 색상 `[color_origin:...]` 및 상품 링크 보존), 노트북 CPU/GPU 엄격 검증(`catalog-danawa-price-sync.js`: `226V` vs `228V`, `Arc 130V` vs `Arc 140V`, RTX/내장 GPU 구분, Apple M-시리즈 GPU 코어 수 구분).
  - **요청 제어 및 254개 그룹 순환**: 기본 15초 간격(`DEFAULT_SLEEP_MS=15000`), 동시 HTTP 요청 1개 직렬화, 실행당 40회 요청 상한, 실제 HTTP 시도(`httpAttempts`) 집계, `403`/`429` 즉시 중단, 신규 DB 스키마 없이 `actions/cache@v4` 기반 `backend/.cache/danawa-refresh-state.json` 영속 순환 상태(`--state-file`).
- **실제 Supabase 저장 결과 (사용자 승인 6건 누적 `INSERT` + 오매핑 1건 `status='invalid'` 정정)**:
  - `price_observations` (**93건 → 94건**, +1):
    - `id=902` | `iPhone Duo` 256GB (`model_id=90000153`, `variant_id=90001534`) | `3,290,000원` (`observed_at=2026-11-23T17:07:56.558Z`, `expires_at=2026-11-24T17:07:56.558Z`, `pcode=124154491`, `[color_origin:스타 화이트]`, `[scope:capacity_common]`) — 기존 `id=891`(`3,289,980원`, `2026-11-13`) 이력 보존
  - `catalog_price_observations` (**131건 → 136건**, +5 `normal` / 1 `invalid`):
    - `id=132` | `Galaxy Tab S9 FE` 128GB (`model_id=20`, `sku_id=32`) | `774,990원` (`2026-11-23T16:59:43.678Z`, `pcode=30312767`) — 기존 `id=29` 보존
    - `id=133` | `Galaxy Book5 Pro 14` (`model_id=94`, `sku_id=114`) | `2,320,000원` (`2026-11-23T17:03:08.000Z`, `pcode=72474794`) — 기존 `id=85` 보존
    - `id=134` | `Galaxy Watch6 Classic 47mm` (`model_id=27`, `sku_id=40`) | `436,240원` (`2026-11-23T17:00:13.988Z`, `pcode=23563166`) — 기존 `id=35` 보존
    - `id=135` | `Sony WF-C710N` (`model_id=126`, `sku_id=150`) | `105,140원` (`2026-11-23T17:00:29.139Z`, `pcode=83297033`) — 기존 `id=70` 보존
    - `id=136` | `JBL Charge 6` (`model_id=85`, `sku_id=103`) | `189,110원` (`2026-11-23T17:00:44.301Z`, `pcode=91189040`) — 기존 `id=98`(`187,720원`) 보존
  - **오매핑 정정**: `catalog_price_observations.id=126` (`MacBook Air 13 (M5)`, `model_id=2`, `sku_id=4` 10코어 GPU에 잘못 연결된 8코어 GPU `pcode=106754228`)을 삭제·중복 이동 없이 `status='invalid'`로 정정 → API `sku_id=4` `reference_price: null` / `price_status: 'option_mismatch'`, `sku_id=3`(8코어 GPU 대조군 `id=3`, `1,976,250원`) 무영향 확인.
- **검증 및 테스트 결과**:
  - 단위·모의 테스트: `node --test test/refresh-danawa-prices.test.js test/danawa-price.test.js test/catalog-danawa-price-sync.test.js test/danawa-price-integration.test.js` **38/38 pass (0 fail, 레거시 MySQL 1 skip)**, `services/smartphone-price-preview.test.js` **11/11 pass**.
  - **핵심 검증 A (갱신 6종 이력 보존)**: 6종 모두 DB 2행(기존+신규), API 최신가·시각 일치, `/price-history` 2포인트 반환, 실제 Chrome에서 `PriceTrendChart` SVG 시계열 차트(`svgChartRendered: true`) 정상 렌더링 확인.
  - **핵심 검증 B (미갱신 대조군 6종 불변)**: `iPhone 16 Pro Max`(`id=809`), `iPad (A16)`(`id=1`), `MacBook Air 13 (M5)` 8코어(`id=3`), `Galaxy Watch8 44mm`(`id=8`), `Galaxy Buds3`(`id=4`), `JBL Flip 7`(`id=6`)의 가격·시각·링크·이력 수(1건) 100% 불변 확인.
  - **핵심 검증 C (24시간 경과 시뮬레이션)**: 신규 `id=902` 대상 `t+1h`(`is_expired: false`) vs `t+25h`(`is_expired: true`, `retained_observation: true`, 가격·링크·이력 2건 유지) 시간 주입 검증 통과.
  - **실제 Chrome 브라우저 검증**: 6종 갱신 비교 화면, `/products` 목록(`JBL Charge 6` `₩189,110`), `iPhone Duo`(신선) vs `iPhone 16 Pro Max`(판매처 상세 `가격 만료`), `MacBook Air 13 (M5)` 8코어(`1,976,250원`) → 10코어 전환(`일치하는 구성의 가격 없음`) 모두 JS 콘솔 오류 0건·런타임 예외 0건 확인. *(로그인 전용 `/recommend`·`/upgrade` 브라우저 화면은 미검증)*
  - **보호 데이터 확인**: 벤치마크 **433건**(176+257), 사양·출시일, 기존 정상 이력 100% 보존, 자동 갱신 `PRICE_AUTO_REFRESH_ENABLED=false` (OFF) 유지.
- **미해결 문제**:
  - 254개 전체 그룹 대상 가격 최신화 및 정기 자동 실행 활성화는 가격 공급 경로 이용 조건 확정·GitHub Billing `$0` 확인 후 별도 진행 예정
  - 카탈로그 5종은 `expires_at`/`is_expired` 컬럼·필드가 없어 24시간 경과 전용 배지 미표시(수집 연·월과 KST 시각으로 참고가 구분)
  - 로그인 전용 `/recommend`·`/upgrade` 화면의 실제 브라우저 가격 표시는 별도 로그인 세션 검증 필요
- **코드 변경 여부**: 가격 수집·매칭·동기화·자동화 워크플로·테스트 및 문서(`DEVICE_DATA_MANAGEMENT.md`, `README.md`)만 수정. 추천·비교·업그레이드 엔진, 프론트엔드, PC-FIT, DB 스키마, `.env` 변경 **0건**.

### [2026-11-25] 완제품 6개 제품군 DB 1차 보강(`182U+18I`), 2차 Track A(`69U+18I`) 및 3차 노트북 실측 집중 보강(`18I`) 반영 완료
- **작업 날짜**: 2026-11-25 (Asia/Seoul)
- **작업 목적**: 기존 추천·비교·업그레이드 엔진 코드를 수정하지 않고 6개 완제품 DB의 사양 오류 정정·누락 보완 및 완제품 실측 벤치마크(특히 노트북 커버리지) 집중 확충
- **변경 전후 데이터 현황**:
  - **1차 보강 (`USER-APPROVAL-2026-11-25-REC-182U-18I`)**: 사양·정합성 **182 UPDATE** + 완제품 실측 벤치마크 **18 INSERT** 반영 → verified 벤치마크 `433건 → 448건`, 실측 보유 모델 `127/190 (66.8%)`. (칩셋 참고값 Grade C 144건 및 Grade B2 7건 미반영)
  - **2차 Track A (`USER-APPROVAL-2026-11-25-TRACK-A-69U-18I`)**: **69 UPDATE + 18 INSERT** 단일 트랜잭션 반영 → verified 벤치마크 `448건 → 466건`, 실측 보유 모델 `133/190 (70.0%)`:
    - 스마트폰 `details_json` **32 UPDATE**: 공개 51종 크기(`dimensions`) 51/51(100%) 완성, `Galaxy S26/S26+/S26 Ultra`·`iPhone 18 Pro/18 Pro Max` 망원 광학 줌 정규 배열 정정
    - `catalog_models` **24 UPDATE**: 국내 공식 판매 시작일(`DECISIONS.md` D-030) 10종 보강, 스피커 `audio_formats` 14/14(100%) 보강, `JBL Charge 6` 비부스트 기본 24h 정정(Boost 28h 조건 명시, 타 모델 `battery_condition` 원문 100% 보존)
    - `catalog_performance_measurements` SKU 스코프 **13 UPDATE**: `iPad Air 11 (M4)` 4건(`sku 121→NULL`), `MacBook Air 13 (M5)` CPU·배터리 5건(`sku 3→NULL`, GPU 2건 `id=159,160`은 `sku 3` 고정 유지), `Galaxy Tab A9+` 4건(`sku 131→NULL`)
    - `smartphone_performance_measurements` **18 INSERT**: 국내 통신사 6모델(`Galaxy Buddy3/5`, `Quantum5/6/7`, `Wide9`) × 3지표(CPU·GPU·배터리)
  - **3차 노트북 실측 집중 보강 (`USER-APPROVAL-2026-11-25-LAPTOP-18I`)**: **18 INSERT / 0 UPDATE** 단일 트랜잭션 반영 → verified 벤치마크 **`466건 → 484건`**(스마트폰 197 + 카탈로그 287), 노트북 실측 **`24/49(49.0%) → 33/49(67.3%, 145행)`**, 전체 6개 제품군 커버리지 **`133/190(70.0%) → 142/190(74.7%)`**:
    - 신규 실측 확보 **9모델 (14 INSERT)**: `MacBook Pro 14 (M3 Pro)` 3건(GB6 Single `3113`, CB24 Single `144`, WiFi `979분`), `MacBook Pro 16 (M4 Max)` 3건(GB6 Single `3880`, CB24 Single `178`, WiFi `1078분`), `Galaxy Book4 Ultra` WiFi `656분`, `Galaxy Book4 Pro 14` WiFi `458분`, `Galaxy Book3 Pro 16` WiFi `613분`, `Galaxy Book5 Pro 360` WiFi `646분`, `Dell XPS 13 (9340)` WiFi `769분`, `MSI Prestige 16 AI+ (C3M)` 2건(Time Spy Graphics `6178`, WiFi `753분`), `HP OMEN 16` Time Spy Graphics `11655`
    - 부분 모델 보강 **3모델 (4 INSERT)**: `ROG Zephyrus G16 (2024)` WiFi `391분`, `TUF Gaming A15 (2023)` 2건(WiFi `701분`, Time Spy Graphics `10189`), `HP Victus 16` Time Spy Graphics `9937`
    - **최종 제외 유지 (1건)**: `Galaxy Book6 Pro 16`(`id=95`, WiFi `978분` 후보)은 DB SKU(`338H`, 10-Xe3, TSMC N3E)와 리뷰 SKU(`356H`, 4-Xe3, Intel 3)의 iGPU 타일·공정 불일치로 `held_models_audit` 보류 유지
- **관련 JSON · JS**:
  - 1차 보강: `backend/data/spec-benchmark-enrichment-2026-11-25.json`, `backend/scripts/apply-spec-benchmark-enrichment.js`
  - 2차 Track A / Track B(보류): `backend/data/engine-enrichment-v2-compat-2026-11-25.json`, `backend/data/engine-enrichment-v2-conditional-2026-11-25.json`, `backend/scripts/apply-engine-enrichment-v2.js`
  - 3차 노트북 집중 보강(반영 완료): `backend/data/laptop-benchmark-enrichment-2026-11-25.json`, `backend/scripts/apply-laptop-benchmark-enrichment.js`
- **검증 및 테스트 결과**:
  - 2차 Track A 및 3차 노트북 18건 사후 멱등성 Dry-run 모두 `planned_inserts: 0`, `validation_errors: 0` 확인 (3차 기준 `already_exists_duplicates: 18`, `existing_laptop_rows_preserved: 145`)
  - `catalogPerformance.loadVerified(seq, 'laptop', ...)` 전건 해시 통과 확인(신규 18행 중 18/18 정상 로드, 전체 공개 노트북 145행 정상 로드)
  - 운영 백엔드 실시간 HTTP 200 및 엔진 서비스 검증 완료:
    - `/api/catalog/laptop/compare`: `MBP 14 M3 Pro vs MBP 16 M4 Max` 3지표(`979 vs 1078분`, `144 vs 178`, `3113 vs 3880`), `MSI Prestige 16 vs HP OMEN 16 vs TUF A15` 4지표(Time Spy Graphics `6178 vs 11655 vs 10189`, WiFi `753 vs null vs 701`), `Book4 Pro 14 vs Book5 Pro 360` WiFi `458 vs 646분`, `HP Victus 16 vs TUF A15` Time Spy `9937 vs 10189`
    - `catalog-recommendation-engine.js` (`rankCatalogCandidates` + `comparableScores`): 실시간 DB 145행 로드 후 `performance` 우선순위 랭킹에서 신규 확보 `HP OMEN 16` 2위, `TUF Gaming A15 (2023)` 4위, `HP Victus 16` 5위 반영 확인 (`comparableScores` 4/4 SKU 산출)
    - `catalog-upgrade-advisor.js` (`compareCatalogOwnedAndCandidate`): `Galaxy Book4 Pro 14 → Galaxy Book5 Pro 360` 실측 개선 근거(`458 → 646 minutes, +41.05%`) 정상 산출 확인
  - 보호 데이터 무결성 검증: 기존 verified 벤치마크 466행(스마트폰 197 + 기존 카탈로그 269) MD5 100% 일치 + PC-FIT 7테이블·가격 2테이블·사용자 4테이블 전후 행 수 및 MD5 해시 **13/13 완전 일치(PASS)**
- **미해결 문제**:
  - Track B 90건(`catalog-validation.js` 허용 키 불일치)은 엔진 담당 조원에게 전달 완료 후 별도 분리 보관 중
  - 노트북 잔여 미측정 16개 모델(LG gram 9종, `Galaxy Book6 Pro 16`, `Book4 360`, `Book5 Pro 16`, `MBP 14 M4 Max`, `TUF A14`, `Swift Go 14`, `Legion 5i Gen 11`)은 정확 일치 완제품 리뷰 확보 시 후속 보강 필요
- **코드 변경 여부**: DB 데이터 조사·검증·등록 전용 JS/JSON 및 본 문서(`DEVICE_DATA_MANAGEMENT.md`)·`README.md` 안내 링크만 수정. 추천·비교·업그레이드 엔진, `catalog-validation.js`, 운영 API, 프론트엔드, PC-FIT, DB 스키마, 타 MD, `.env` 변경 **0건**.

### [2026-11-26] 스마트폰·태블릿·노트북 공개 카탈로그 핵심 사양 보강

- 소스 기준은 팀 `main` `724c4f6`이다. 공개 범위에 현행 카탈로그의 공개·검증·테스트 제외 조건과 스마트폰 판매 채널 필터를 적용했다. 기존 Track B 데이터는 재적용하지 않았다.
- 공용 Supabase에 모델 행 **68 UPDATE / 0 INSERT**를 한 트랜잭션으로 반영했다. 변경 값 105개 중 104개는 누락 보완이며, 1개는 Lenovo Idea Tab Pro 12.7의 출시 연월 정정(`2024-08 → 2025-01`)이다.

| 제품군 | 공개 모델 / SKU | 핵심 사양 완성 모델 전 → 후 | SKU 필수 필드 충족 | 국내 출시일 일자 보유 전 → 후 |
|---|---:|---:|---:|---:|
| 스마트폰 | 44 / 310 | 11 → 44 (100%) | 915 / 930 (98.39%) | 44 → 44 |
| 태블릿 | 31 / 48 | 0 → 31 (100%) | 232 / 240 (96.67%) | 30 → 30 |
| 노트북 | 49 / 52 | 49 → 49 (100%) | 410 / 416 (98.56%) | 36 → 40 |

- 완성 모델은 식별 정보·무게·출시 정보와 제품군별 핵심 항목을 모두 갖춘 모델이다. 스마트폰은 OS·칩셋·화면 크기·주사율·패널·해상도·배터리·5G·무선충전·메인/전면 카메라·OIS, 태블릿은 칩셋·OS·디스플레이·주사율·배터리·펜·키보드, 노트북은 CPU·GPU·디스플레이·주사율·배터리 Wh·OS·포트를 검사했다. 공통 카탈로그는 추천 엔진이 소비하는 `release_month`를 월 단위로 인정하고 일자는 별도로 집계했다.
- SKU는 스마트폰 저장 용량·RAM·색상, 태블릿 저장 용량·RAM·색상·연결 방식·제조사 품번, 노트북 RAM·저장 용량·연결 방식·제조사 품번·SKU의 CPU/GPU/디스플레이/저장장치 유형을 검사했다. NULL·미확인 표기·잘못된 타입은 충족률에서 제외했다.
- 스마트폰 해상도 24건·패널 27건·방수방진 6건, 태블릿 OS 31건·포트 12건, LG 2025년형 그램 국내 라인업 출시일 4건을 보완했다. 모델번호·확인일·원본 URL은 [보강 데이터셋](../backend/data/core-hardware-specs-2026-11-26.json)에 기록했다.
- [DB 전용 스크립트](../backend/scripts/apply-core-hardware-specs.js)는 PostgreSQL `psql` 및 기존 팀 DB TLS 설정을 사용한다. `node backend/scripts/apply-core-hardware-specs.js --dry-run`은 읽기만 수행하며, 명시적 `--apply=<dry-run 토큰>`에서만 갱신한다. 변경 계획 또는 대상 행이 달라지면 적용을 중단한다.
- 최종 Dry-run 검증 오류 0건, 반영 뒤 재실행 대상 0건. 세 제품군 공개 상세·SKU·비교 API 9회 HTTP 200. 실제 DB의 스마트폰 대표 2개, 태블릿 48개, 노트북 52개 SKU로 로컬 추천·업그레이드 비교를 읽기 전용으로 확인했다. 기존 잠금 파일에서 별도 설치한 의존성으로 관련 테스트 13건 통과, 3건 건너뜀.
- 반영 트랜잭션과 반영 직전·직후에 SKU·가격·벤치마크·사용자·PC-FIT 등 보호 테이블 16개의 건수와 행 지문이 일치했다. 최초 실사와 사후 조회 사이 일반 서비스 데이터에는 변화가 관측됐다. 배치의 DML 대상은 스마트폰과 공통 카탈로그 모델 행으로 제한됐다.
- 보류 항목은 스마트폰 RAM 15 SKU, 태블릿 RAM 4 SKU·품번 4 SKU·정확한 국내 출시일 1모델, 노트북 품번 6 SKU·정확한 국내 출시일 9모델이다. 태블릿 충전·카메라와 노트북 TGP·VRAM·메모리 확장성은 현 스키마에서 별도 구조화가 어렵거나 해당 SKU의 근거가 부족해 보류했다. 보조 사양과 실측 커버리지는 모델 완성도에 포함하지 않았다.

### [2026-11-26] 공개 카탈로그 누락 스펙·성능 후속 보강

- 공개 모델 183개를 기준으로 검증 가능한 제조사 사양, 분해 리뷰, 기기별 실측, 동일 CPU 참고값을 보강했다. 공용 Supabase에 모델 68개와 SKU 19개를 갱신했다. 세 트랜잭션의 합계는 **92 UPDATE / 32 INSERT**이며, 키 180개를 보완했다.
- 스마트폰 Wi-Fi·Bluetooth 미기재는 각각 27·31개에서 0개로, 태블릿 포트 미기재는 19개에서 0개로 줄었다. 스마트폰 15 SKU와 태블릿 4 SKU의 Apple RAM을 보완했다. 태블릿 및 노트북 품번 미확인은 각각 4·6 SKU가 남았다. Apple Watch 4모델의 배터리 용량과 2모델의 화면 크기, AirPods Pro 3의 드라이버 유형을 보완했다.
- 성능 추가는 기기 실측 8건과 CPU 참고값 24건이다. Geekbench·리뷰는 원본에서 확인 가능한 공개일을 기록하고, CPU 집계 참고값은 해당 집계를 확인한 날짜를 기록했다. 날짜의 의미와 기기 설정은 [데이터셋](../backend/data/device-spec-performance-2026-11-26.json)에 명시했다.
- 공개 183모델 중 검증된 기기 실측 미확보는 42모델이다. 이 중 노트북 12모델은 CPU 참고값만 있으며, 전체 30모델에는 검증된 실측과 해당 분류의 CPU 참고값이 모두 없다. 실측 미확보 모델과 품번·출시일 보류 항목은 데이터셋 `unresolved`에 기록했다. 더미 값은 `syntheticFixtures`에 명시했고 적재기가 읽는 운영 입력 목록에서 제외했다.
- [DB 적재 스크립트](../backend/scripts/apply-device-spec-performance.js)는 Dry-run 계획 토큰, 전체 행 기반 카탈로그 validator, 기존 성능 정규화 및 행 단위 충돌 검사를 사용한다. 초기 실행은 Sequelize 일괄 갱신 훅이 부분 행을 검증하면서 롤백됐다. 전용 적재 경로가 전체 행 검증을 마친 뒤 검증된 필드만 바인딩하는 방식으로 변경하고 정상 적용했다.
- 각 트랜잭션 안에서 보호 테이블 12개의 행 지문이 동일했고, RAM을 바꾼 모델의 공개 SKU 70개에서 추천·비교용 가격 관측치·금액·링크가 유지됐다. 관련 테스트 12개 통과. 사후 읽기 전용 HTTP 3개 응답과 기존 성능 로더에서 실측·CPU 참고값 구분을 확인했다.

### [2026-11-26] Codex 인계 후속 검증 및 스마트폰·노트북 잔여 스펙 보강 (`25 UPDATE`)
- **작업 날짜**: 2026-11-26 (Asia/Seoul)
- **작업 목적**: Codex 중단 시점 이후 공용 Supabase 실상태 대조 검증(중복 적재 0건 확인) 및 스마트폰 NFC·방수방진·유/무선 충전 출력, 노트북 검증 품번(`manufacturer_part_number`) 등 잔여 누락 스펙 보강으로 스마트폰·태블릿·노트북 핵심 스펙 완성도 95% 이상 확정
- **Codex 기존 작업 실DB 대조 결과**:
  - `core-hardware-specs-2026-11-26.json` 68/68 일치(`--dry-run` `plannedUpdates: 0`), `device-spec-performance-2026-11-26.json` 스펙 68/68 · SKU 19/19 · 성능 32건(실측 8 + CPU 참고값 24) 전량 반영 확인
  - 스마트폰 공개 모델 수 차이(51 → 44): `smartphone-sales-channel.js`가 통신사 전용 7모델(`SM-A156L`, `SM-A176L`, `SM-A276K`, `SM-M176S`, `SM-A556S`, `SM-A566S`, `SM-A576S`)을 일반 공개 채널에서 제외함에 따른 정상 차이 확인
- **후속 보강 Supabase 변경사항 (단일 `REPEATABLE READ` 트랜잭션, `25 UPDATE / 0 INSERT`, 32개 필드)**:
  - `smartphones.details_json` **24 UPDATE** (31필드):
    - `nfc` **3건** (`Galaxy A36 5G`, `Galaxy Z Fold8 Ultra`, `Galaxy Z Fold8` → **44/44, 100%**)
    - `ip_rating` **1건** (`Galaxy A17 LTE` `IP54` → **42/44, 95.5%**; 미지원 N/A 2건 `Galaxy A25 5G`·`Galaxy A15 LTE` 제외 시 100%)
    - `wired_charging_w` **5건** (`Galaxy S25 Edge` 25W, `Galaxy A17 LTE` 25W, `Galaxy Z Fold8 Ultra` 45W, `Galaxy Z Fold8` 45W, `Galaxy Z Flip8` 25W → 삼성 **29/29, 100%**; Apple 15모델은 최대 입력 W 비공표로 보류)
    - `wireless_charging_w` **22건** (`Galaxy S23 Ultra`·`S24/S25` 계열·`Z Fold6/7`·`Z Flip6/7/7 FE/8`·`S26`·`S26 FE` 15W, `S26+`·`Z Fold8/Fold8 Ultra` 20W, `S26 Ultra` 25W → 무선충전 지원 모델 **37/37, 100%**; 미지원 7모델 N/A)
  - `catalog_skus` **1 UPDATE** (1필드): `Galaxy Book4 Pro 14` (`sku_id=54`, `NT940XGK-K51A`) 공식 `manufacturer_part_number = 'NT940XGK-K51A'` 보강 → 노트북 SKU 충족률 **411/416 (98.80%)**, MPN **47/52 (90.4%)**
- **관련 JSON · JS**:
  - [spec-completeness-continuation-2026-11-26.json](../backend/data/spec-completeness-continuation-2026-11-26.json)
  - [apply-spec-completeness-continuation.js](../backend/scripts/apply-spec-completeness-continuation.js)
- **검증 결과**:
  - 사후 멱등성 `--dry-run`: `plannedUpdates: 0`, `validationErrors: 0`
  - 보호 테이블 **18/18 MD5 완전 일치** (`users`, `profiles`, `sessions`, `owned_devices`, `recommendations`, 가격 3테이블, `smartphone_variants`, 성능 2테이블, PC-FIT 7테이블)
  - 기존 운영 코드 무수정 상태로 `catalog-validation.js` 전체 공개 모델 80개·SKU 100개 오류 0건, 비교·추천·업그레이드 엔진 정상 호환 확인
- **보류 항목**: Apple 15모델 `wired_charging_w`(비공표), 태블릿 MPN 4 SKU(레노버 한국 10자리 MTM 미확정), 노트북 MPN 5 SKU(`A3449` 10GPU CTO, `NT960XGL-X94A`/`17G90Q` 구성 불일치, `NT750QGK-K71A`·`83HM` 미확정), 정확한 국내 출시일 일자(태블릿 1·노트북 9, 공식 `release_month` 유지).
- **코드 변경 여부**: DB 전용 JSON/JS 2개 및 본 문서(`DEVICE_DATA_MANAGEMENT.md`)만 변경. 추천·비교·업그레이드 엔진, `catalog-validation.js`, 운영 API, 프론트엔드, PC-FIT, DB 스키마, `README.md`, `.env` 변경 **0건**.

### [2026-11-26] 기기 비교(`/compare`) 상세 스펙 전체 6개 제품군 실사 및 공식 사양 보강
- **작업 날짜**: 2026-11-26 (Asia/Seoul)
- **작업 목적**: 웹사이트 `/compare`(기기 비교) 페이지의 상세 스펙 화면(`SpecComparison.vue`, `CatalogComparison.vue`)에 실제 표시되는 6개 제품군 전체 항목을 소스 코드·API·Supabase DB 기준으로 역추적하고, 제조사 공식 사양으로 검증 가능한 누락 필드를 기존 정상값 무변경 원칙으로 보강.
- **실제 UI → API → DB 구조 추적 결과 (운영 코드 무수정, 조원 전달용 매핑 이슈 별도 정리)**:
  - 스마트폰(일반 유통 공개 44모델 / 310 SKU): `CompareView.vue` → `SpecComparison.vue` → `GET /api/smartphones?only_recommendable=false&comparison=true` (하드웨어·기본정보 33행 + 가격 7행)
  - 기타 5개 제품군(태블릿 31/48, 노트북 49/52, 스마트워치 15/16, 무선이어폰 30/31, 스피커 14/16): `CompareView.vue` → `CatalogComparison.vue` → `GET /api/catalog/:category/compare` (`fieldsByCategory[category]` + `weight_g`/`reference_price` + 조건부 `extraFields` + `performance_comparisons`)
  - **DB에는 이미 존재하지만 `/compare`에 미노출되는 항목(운영 코드 수정 보류, 조원 매핑 개선 후보)**:
    - 스마트폰 검증 성능(`smartphone_performance_measurements`, 44/44모델): `CompareView.vue:31`이 스마트폰을 `SpecComparison.vue`로 분기하여 `/api/catalog/smartphone/compare`의 `performance_comparisons`를 호출·표시하지 않음
    - 스마트폰 `details_json.wireless_charging_w`(37/37) · `ois`(44/44): `SpecComparison.vue:1052-1068` 상세 표 행 누락
    - 태블릿 `refresh_hz`·`os`·`ports`(각 31/31), 스마트워치 `battery_hours`·`battery_condition`(각 15/15), 무선이어폰 `case_battery_hours`·`multipoint`(각 30/30), 스피커 `multipairing`(14/14): `backend/services/catalog-comparison.js:13-22` `fieldsByCategory` 및 `CatalogComparison.vue:417-430` 라벨 맵 누락
- **Supabase 변경사항 (단일 `REPEATABLE READ` 트랜잭션, `46 UPDATE / 0 INSERT / 0 DELETE`, 총 `201`개 검증 필드 보강)**:
  - `smartphones` **44 UPDATE** (199필드, `details_json` 누락값만 보강):
    - `os_at_launch` **+29건** → 일반 공개 **44/44 (100%)** (`iOS 17/18/26/27`, `Android 13/14/15/16/17`)
    - `brightness_nits` · `brightness_mode` **각 +41건** → **44/44 (100%)** (`outdoor peak`, `HDR peak`, `peak`, `HBM`)
    - `reverse_wireless` **+25건** → **44/44 (100%)** (삼성 플래그십/폴더블/FE `true`, 삼성 A시리즈·Apple `false`)
    - `os_update_generations` **+26건** · `security_update_years` **+25건** → 삼성 **29/29 (100%)** (Apple 15모델은 공식 고정 연수 비공표로 `null` 유지)
    - 폴더블 전용: `cover_refresh_hz` **+8건** (`9/9, 100%`), `cover_resolution_px` **+2건** (`Z Fold7` `[2520,1080]`, `Z Flip8` `[1048,948]` → `9/9, 100%`), `inner_front_camera_mp` **+2건** (`Z Fold7` `10`, `iPhone Duo` `12` → 북형 폴더블 `5/5, 100%`)
  - `catalog_models` **2 UPDATE** (2필드, `specs_json` 누락값만 보강):
    - 스마트워치 `screen_inches` **+2건** (`Apple Watch Series 10 46mm` `1.96`, `42mm` `1.77` → 스마트워치 **15/15, 100%**)
- **6개 제품군 `/compare` 상세 스펙 셀 단위 완성도 (하드웨어·제품정보 행 기준, 가격 도메인 별도)**:
  - **스마트폰** (44모델 × 33행 = 1,452셀): 검증값 1,361 · N/A 61 · 비공표 30 · **미해결 0** (**100.00%**)
  - **태블릿** (48 SKU × 15행 = 720셀): 검증값 675 · N/A 0 · 비공표 40(Apple mAh 19·Android Wh 21) · 미해결 5(`released_on` 1·레노버 MPN 4) (**99.31%**)
  - **노트북** (52 SKU × 16행 = 832셀): 검증값 818 · N/A 0 · 비공표 0 · 미해결 14(`released_on` 9·MPN 5; `release_month` 100%) (**98.32%**)
  - **스마트워치** (16 SKU × 15행 = 240셀): 검증값 234 · N/A 0 · 비공표 1(Series 11 46mm mAh) · 미해결 5(Apple Watch 밴드 종속 MPN 5) (**97.92%**)
  - **무선이어폰** (31 SKU × 15행 = 465셀): 검증값 429 · N/A 0 · 비공표 33(`latency_ms` 31·Bose `driver` 2) · 미해결 3(`released_on` 3; `release_month` 100%) (**99.35%**)
  - **스피커** (16 SKU × 15행 = 240셀): 검증값 224 · N/A 3(실내용 홈스피커 3종 방수 N/A) · 비공표 0 · 미해결 13(`released_on` 13 SKU/11모델; `release_month` 100%, 핵심 하드웨어 11행은 176/176 = **100%**) (**94.58%**)
  - **전체 합계** (3,949셀): 검증값 **3,741** · N/A **64** · 비공표 **104** · 미해결 **40** (`released_on` 26·MPN 14, 핵심 하드웨어 스펙 미해결 **0셀**) → **98.99%**
- **관련 JSON · JS**:
  - [compare-detail-specs-2026-11-26.json](../backend/data/compare-detail-specs-2026-11-26.json)
  - [apply-compare-detail-specs.js](../backend/scripts/apply-compare-detail-specs.js)
- **검증 결과**:
  - 사후 멱등성 `--dry-run`: `plannedUpdates: 0`, `plannedFieldsTotal: 0` (기존 `apply-spec-completeness-continuation.js --dry-run`도 `plannedUpdates: 0`)
  - 보호 테이블 **19/19 MD5 완전 일치** (`users`, `profiles`, `sessions`, `owned_devices`, `recommendations`, 가격 3테이블, `smartphone_variants`, `catalog_skus`, 성능 2테이블, PC-FIT 7테이블)
  - `catalog-validation.js` 전체 공개 모델 **139/139** · SKU **163/163** PASS, `catalog-comparison.js` 5개 제품군 비교 판정 스모크 PASS
- **코드 변경 여부**: DB 전용 JSON/JS 2개 및 본 문서(`DEVICE_DATA_MANAGEMENT.md`)만 변경. 프론트엔드, 추천·비교·업그레이드 엔진, `catalog-validation.js`, 운영 API, PC-FIT, 가격·사용자 데이터, DB 스키마, `README.md`, `.env` 변경 **0건**.

### [2026-11-26] 최종 감사 데이터 정합성 오류 정정 및 고위험 항목 보류 기록
- **작업 날짜**: 2026-11-26 (Asia/Seoul)
- **작업 목적**: 최종 읽기 전용 감사에서 확인된 모델번호·포트·성능 프로토콜 정합성 문제를 공식 출처로 재검증하고, 저위험·무충돌 항목만 공용 Supabase에 반영하며 모델 정체성·성능 격리 등 고위험 정정은 영향 분석과 함께 사용자 승인 대기로 분리.
- **Supabase 변경사항 (단일 `REPEATABLE READ` 트랜잭션, `3 UPDATE / 0 INSERT / 0 DELETE`, 3필드 정정)**:
  - `catalog_models.id=10` (`Apple Watch Series 11 46mm`): `model_number` `'A3331'`(42mm GPS) → `'A3333'`(46mm GPS, Apple 공식 모델 식별 문서 근거). 가격(`model_id=10`/`sku_id=15`), 성능(0건), 이미지(`byBrandModel`/`byModelColor` 동일 `/images/products/apple-watch-series-11-46.jpg`) 회귀 없음 확인.
  - `catalog_models.id=42` (`Galaxy Book4 360`): `specs_json.ports`에서 비포트 마케팅 문구 `'S펜 기본 제공'` 제거 (`['Thunderbolt 4', 'USB Type-C', 'HDMI']`; S펜 지원 정보는 `specs_json.display`에 보존).
  - `catalog_models.id=47` (`LG UltraGear 17 게이밍`): `specs_json.ports`에서 비포트 냉각 문구 `'베이퍼챔버 쿨링'` 제거 (`['Thunderbolt 4', 'HDMI 2.1', 'RJ45 유선랜']`).
- **고위험 정정 보류 (사용자 승인 대기)**:
  - `LG UltraGear 17 게이밍` (`id=47`, `sku=60`): 등록 모델번호 `17G90Q-BA76K`(실제 `17G90Q`는 2022년형 i7-11800H + RTX 3080 Max-Q + FHD 300Hz) ↔ DB 스펙(i7-13700H + RTX 4060 + WQXGA) ↔ 공식 URL(`17u70q-pa76k`) 3중 불일치 및 연결된 `chipset_reference` 2행(`id=314, 315`: i7-13700H 기준) 격리/정정 방안 승인 대기.
  - `Galaxy Book4 Ultra` (`id=39`, `sku=52`): 등록 모델번호 `NT960XGL-X94A`(공식 64GB/2TB) ↔ DB SKU(`32GB/1TB`) ↔ 공식 URL(`nt960xgl-xd92g`) 불일치(옵션 A: 모델번호를 `NT960XGL-X92A`/`XD92G`로 정정 / 옵션 B: SKU를 64GB/2TB로 정정) 승인 대기.
  - `Galaxy Book4 360` (`id=42`, `sku=55`): `NT750QGK-K71A` 비표준 품번(공식 Core 7 150U는 `NT750QGK-K72AG` 32GB/256GB, Core 5 120U 16GB/512GB는 `NT750QGK-K51A`) 정체성 확정 승인 대기.
- **성능 데이터 프로토콜 검증 결과 (변경 0건)**:
  - `iPad Pro 13 (M5)` (`perf_id=292, 293`): `method_version='6.7.0'`뿐만 아니라 `source_name`(`Geekbench Browser` vs `Notebookcheck`), `test_conditions`(비통제 단일 제출 vs 리뷰 통제 환경), `device_settings`가 모두 상이하여 **프로토콜 임의 병합 금지(원본 보존)** 확정.
  - `LG UltraGear 17` (`perf_id=314, 315`): `chipset_reference` 2행 원본 보존(모델 정체성 결정 후 일괄 격리/정정 예정).
- **잔여 40셀 보강 조사 결과**:
  - `manufacturer_part_number` 14 SKU(레노버 태블릿 4 · 노트북 5 · Apple Watch 5): CTO·밴드 종속·모델 충돌·한국 10자리 MTM 미확정으로 임의 생성 금지 유지.
  - `released_on` 26 SKU셀(24모델): 전 모델 `release_month` 100% 확보 상태이며, 국내 일반 소비자 정식 판매 시작일(`YYYY-MM-DD`)과 구별되는 사전예약일·공개일·글로벌 출시일·월 단위 공지만 확인되어 `DECISIONS.md` D-030 원칙에 따라 `NULL` 유지.
- **관련 JSON · JS**:
  - [integrity-fixes-2026-11-26.json](../backend/data/integrity-fixes-2026-11-26.json)
  - [apply-integrity-fixes.js](../backend/scripts/apply-integrity-fixes.js)
- **검증 결과**:
  - 사후 멱등성 `--dry-run`: `apply-integrity-fixes.js` · `apply-compare-detail-specs.js` 모두 `plannedUpdates: 0`
  - 보호 테이블 **20/20 MD5 완전 일치** (`smartphones`, `smartphone_variants`, `catalog_skus`, 사용자 5, 가격 3, 성능 2, PC-FIT 7)
  - `catalog-validation.js` 공개 모델 `139/139` · SKU `163/163` PASS, 비교·추천·업그레이드 엔진 스모크 PASS
- **코드 변경 여부**: DB 전용 JSON/JS 2개 및 본 문서(`DEVICE_DATA_MANAGEMENT.md`)만 변경. 운영 코드·엔진·`catalog-validation.js`·스키마·PC-FIT·가격·사용자·`README.md`·`.env` 변경 **0건**.

### [2026-11-26] 외부 전문 자료 기반 비공표 스펙 및 완제품 실측 성능 보강
- **작업 날짜**: 2026-11-26 (Asia/Seoul)
- **작업 목적**: 제조사 공식 홈페이지에 미공표(`NOT_DISCLOSED`) 또는 미측정(`NOT_TESTED`)으로 분류됐던 항목을 iFixit·GSMArena·정품 배터리 부품 라벨·PCMag·What Hi-Fi·RTINGS 등 외부 전문 자료로 교차 검증하여 기존 스키마 의미에 부합하는 검증 데이터만 공용 Supabase에 보강.
- **Supabase 변경사항 (단일 `REPEATABLE READ` 트랜잭션, `29 UPDATE / 2 INSERT / 0 DELETE`)**:
  - `catalog_models` **29 UPDATE** (`specs_json` 누락값만 보강, 기존 정상값 미변경):
    - **태블릿 Apple `battery_mah` +11모델** (`iPad A16` 7606, `Air 11 M3/M4` 7606, `Air 13 M2/M3/M4` 9705, `Pro 11 M4/M5` 8160, `Pro 13 M4/M5` 10290, `mini A17 Pro` 5078) → **31/31 (100%, 48/48 SKU)**
    - **태블릿 Android `battery_wh` +16모델** (삼성 정품 배터리 `EB-BX716ABY`/`818ABY`/`526ABE`/`828ABE`/`736ABE`/`936ABE`/`WT-S-W11` 9모델 + 레노버 정품 배터리 `L21D2P32`/`L24D1P31`/`L21D2P31`/`L22D2P31`/`L23D2P31`/`L24D2P32` 7모델) → **31/31 (100%, 48/48 SKU)** — 태블릿 Apple↔Android 비교 시 `battery_mah`·`battery_wh` 모두 비교 가능(`has_unknown: false`) 달성
    - **무선이어폰 Bose `driver` +2모델** (`Bose Ultra Open Earbuds` `12mm 다이내믹 드라이버`, `Bose QuietComfort Ultra Earbuds (2nd Gen)` `9.3mm 다이내믹 드라이버`, PCMag·What Hi-Fi 교차 확인) → **30/30 (100%, 31/31 SKU)**
  - `catalog_performance_measurements` **2 INSERT** (`device_measured`, `verification_status='verified'`, `RTINGS Continuous Speaker Battery Life Test`, 동일 `protocol_key` `84bb025a87aa...`):
    - `JBL Xtreme 4` (`model_id=86`): `battery_runtime = 1620`분 (27.0시간, `2024-08-01`, RTINGS)
    - `Harman Kardon Go + Play 3` (`model_id=100`): `battery_runtime = 420`분 (7.0시간, `2023-12-05`, RTINGS)
    - **스피커 완제품 실측 커버리지**: `4/14 (28.6%)` → **`6/14 (42.9%)`**, 전체 공개 183모델 완제품 실측 **`141 → 143/183 (78.1%)`**, 카탈로그 verified 실측 **`315 → 317건`** (전 제품군 총 **`518건`**)
- **외부 참고자료 별도 보관 (DB 직접 적재 제외 — 스키마·의미 혼용·측정일/페이월 사유)**:
  - Apple iPhone 15~18 Pro 외부 피크 유선 충전 W(ChargerLAB·CQC·Notebookcheck): 기존 `wired_charging_w`가 제조사 공식 정격 컬럼이므로 미혼합, `externalReferenceOnly` 보관
  - Apple Watch Series 11 46mm 규제 에너지(`1.403 Wh`): 단일 확정 셀 `mAh` 미확인으로 `battery_mah` NULL 유지
  - RTINGS 무선이어폰 `latency_ms`(AirPods Pro 2 `160ms` / Pro 3 `183ms` SBC): 코덱·OS 조건 컬럼 부재 및 타 28모델 페이월 격리로 `externalReferenceOnly` 보관
  - RTINGS 스피커 `JBL Boombox 3`(29.7h)·`JBL Go 4`(6.9h): 정확한 `YYYY-MM-DD` 측정일 미확인으로 `externalReferenceOnly` 보관
  - Apple iPhone 미래 OS·보안 업데이트 연수: 공식 미발표 미래 기간 추정 금지 원칙 준수
- **관련 JSON · JS**:
  - [external-verified-specs-2026-11-26.json](../backend/data/external-verified-specs-2026-11-26.json)
  - [apply-external-verified-specs.js](../backend/scripts/apply-external-verified-specs.js)
- **검증 결과**:
  - 사후 멱등성 `--dry-run`: `plannedSpecUpdates: 0`, `plannedPerfInserts: 0`
  - 보호 테이블 **19/19 MD5 완전 일치** (`smartphones`, `smartphone_variants`, `catalog_skus`, `smartphone_performance_measurements`, 사용자 5, 가격 3, PC-FIT·게임 7)
  - `catalog-validation.js` 공개 모델 `139/139` · SKU `163/163` PASS, 비교·추천·업그레이드 엔진 호환성 확인 PASS
- **코드 변경 여부**: DB 전용 JSON/JS 2개 및 본 문서(`DEVICE_DATA_MANAGEMENT.md`)만 변경. 운영 코드·엔진·`catalog-validation.js`·스키마·PC-FIT·가격·사용자·`README.md`·`.env` 변경 **0건**.

#### (향후 작업 이력 추가 템플릿)
```markdown
### [YYYY-MM-DD] 작업 제목
- **작업 날짜**: YYYY-MM-DD (Asia/Seoul)
- **작업 목적**:
- **변경 전후 데이터 현황**:
- **Supabase 변경사항**:
- **관련 JSON · JS**:
- **검증 및 테스트 결과**:
- **미해결 문제**:
- **코드 변경 여부**:
```

---

## 9. 관련 기술 문서

상세 스키마·수집 규격·알고리즘·타 영역 문서는 중복 복제하지 않고 아래 원본 문서를 링크로 참조합니다.

| 문서 | 역할 |
|---|---|
| [`AGENTS.md`](../AGENTS.md) | AI 에이전트 공통 작업 규칙, 경로 보호, 비밀정보 격리, 공용 DB 안전 규칙 |
| [`docs/DB_SCHEMA.md`](DB_SCHEMA.md) | Supabase PostgreSQL 테이블 구조, 제약조건, 보안·복구 가이드 |
| [`docs/PERFORMANCE_DATA_SPEC.md`](PERFORMANCE_DATA_SPEC.md) | 전 제품군 실측 성능 지표·단위·`protocol_key`·JSON 입력 규격서 |
| [`docs/DATA_COLLECTION_GUIDE.md`](DATA_COLLECTION_GUIDE.md) | 6개 제품군 데이터 수집 기준, CSV 템플릿, 7단계 Import 절차 |
| [`docs/CATALOG_FIELD_MAP.md`](CATALOG_FIELD_MAP.md) | 6개 제품군 DB 컬럼·`JSONB`·추천/비교/업그레이드 엔진 필드 매핑 |
| [`docs/ALGORITHM_MODIFY.md`](ALGORITHM_MODIFY.md) | 추천·성능·비교·게임 사양 알고리즘 현황 및 `6e3576f` 수정 내역 |
| [`docs/GAME_REQUIREMENTS_GUIDE.md`](GAME_REQUIREMENTS_GUIDE.md) | 게임 최소·권장·상급 요구사양 DB 구축 및 운영 가이드 |
| [`docs/PC_FIT_IMPLEMENTATION_SUMMARY.md`](PC_FIT_IMPLEMENTATION_SUMMARY.md) | 조립 PC(`/pc`) 전용 DB·알고리즘·AI 구현 요약 *(별도 관리 영역)* |
| [`docs/CONTENT_STORAGE.md`](CONTENT_STORAGE.md) | 커뮤니티·관리자 Supabase 저장소 운영 문서 *(별도 관리 영역)* |
