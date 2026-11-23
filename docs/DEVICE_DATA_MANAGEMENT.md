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
- **엄격한 옵션·SKU 일치 검증 (`danawa-price-matcher.js`)**: 국내 모델번호, 저장 용량(`storage_gb`), RAM(`ram_gb`, 동일 용량에 복수 RAM 존재 시 `require_explicit_ram` 강제), 색상 별칭(`COLOR_ALIAS_DEFINITIONS`), 공식 SKU(`official_sku`)를 대조합니다.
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

#### 다나와 수집 구현 상태 구분
| 항목 | 현재 상태 | 비고 |
|---|---|---|
| 다나와 검색 정규화·엄격 옵션 매칭·24h TTL 매핑·이력 누적 저장 로직 | **구현 완료** | `danawa-price-adapter.js`, `danawa-price-matcher.js`, `danawa-price-sync.js` |
| 수동 CLI 수집 스크립트 PostgreSQL 호환성 (`JSONB` / `BOOLEAN`) | **구현 완료 (쓰기 실실행 미검증)** | `collect-live-danawa-prices.js`, `supplement-missing-prices.js` (격리 PostgreSQL 실쓰기 검증 필요) |
| 24시간 주기 자동 가격 재수집 스케줄러/배치 운영 | **미구현 (정책상 요구사항)** | 현재 수동 CLI 기반; 공용 Supabase 관측 데이터 상당수가 24시간 경과 상태 |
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

#### 4) GitHub Actions 설정 및 이용 조건 확인 상태
- **워크플로 파일**: `.github/workflows/refresh-danawa-prices.yml` (`ubuntu-latest`, Node.js `22`, `timeout-minutes: 25`, `concurrency: refresh-danawa-prices-shared-db`, `cancel-in-progress: false`, 자동 `git commit`/`push` 없음)
- **필요 GitHub Secrets**: `DB_DIALECT`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` *(기존 `backend/certs/prod-ca-2021.crt` TLS 검증 유지; `GEMINI_API_KEY`·`SESSION_SECRET` 미전달)*
- **외부 요청 안전 설정**: `DANAWA_RETRY_ENABLED=false`, `DANAWA_DEBUG=false`, `DANAWA_ROTATE_UA=false`, 동시성 `1`, 그룹당 최대 검색어 `2`, 요청 상한(`--max-requests`), `403`/`429` 차단 시 즉시 중단
- **GitHub Actions 무료 운영 보호 조건**:
  - Private 저장소 무료 사용량 보호를 위해 표준 `ubuntu-latest` 실행기만 사용(유료 Larger Runner 금지), `timeout-minutes: 25`, 무한 재시도·자기 호출 금지, 불필요한 Artifact/대용량 캐시 미사용, `concurrency`(`cancel-in-progress: false`)로 동시 실행 차단, `schedule` 예약 비활성화 유지.
  - 코드에서 GitHub 계정의 실제 무료 잔여량·Billing 한도를 확인할 수 없으므로, **사용자가 GitHub `Settings → Billing and plans → Budgets & alerts / Spending limit`에서 Actions 초과 지출 상한을 `$0`으로 직접 설정**한 뒤 예약을 활성화해야 함.
- **자동 갱신 실패 시 폴백 및 프론트엔드 표시 확인 (`2026-11-23` 검증)**:
  - **백엔드 폴백**: 기존 `retained_observation` 정책(`smartphone-catalog.js`, `catalog.js`)이 그대로 유지되어 수집 실패·`403`/`429`·요청 상한·비정상 가격·미실행 시에도 기존 최신 정상 참고가격을 그대로 표시하며, 기존 `observed_at` 조작·덮어쓰기·삭제가 발생하지 않음.
  - **프론트엔드 표시 (읽기 전용 코드 확인, 브라우저 미검증, UI 수정 0건)**:
    - 참고가격 문구(`priceDisplay.js`, `SpecComparison.vue`, `CatalogComparison.vue`, `RecommendationResult.vue`) 및 가격 없음 처리(`가격 정보 없음` / `현재 판매가 정보 없음` / `가격 정보 확인 중`)는 코드상 구현 확인.
    - 마지막 확인 시각: `RecommendationResult.vue`(`YYYY.MM.DD HH:MM` KST)와 `SpecComparison.vue` 판매처 상세에는 구현되어 있으나, `CatalogComparison.vue`·`priceDisplay.js`는 연·월(`YYYY년 M월 수집`)만 표시하고 `ProductCard.vue`는 확인 날짜 미표시.
    - 24시간 경과 구분: `priceDisplay.js`·`RecommendationResult.vue`에서 `retained_observation: true` 시 `isPriceExpired`를 `false`로 처리해 가격 유지는 정상이나, 24시간 초과 참고가격 전용 경과 배지/문구는 별도 미구현(향후 사용자 승인 시 최소 보완 검토 대상).
- **다나와 정기 수집 이용 조건 및 예약 활성화 상태**: **현재 미확인 / `schedule` 비활성화 유지**. 수동 실행(`workflow_dispatch`, 기본 `plan`)만 활성 상태이며, 이용 조건 확인 및 안전성 검증 완료 후 목표 주기(매일 `09:17 Asia/Seoul`, `cron: '17 0 * * *'`)를 별도 단계에서 활성화합니다.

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

> [!IMPORTANT]
> **과거 기록과 현재 상태의 엄격한 구분**  
> 아래 표의 수치는 **`2026-11-19 21:00 KST` 기준**으로 기존 성능 DB 현황 문서(구 `PERFORMANCE_DB_STATUS_2026_11_19.md`)에서 검증·기록된 실적입니다.  
> **2026-11-23 현재 시점의 실시간 Supabase DB 재조회는 본 문서 통합 작업 범위에서 수행하지 않았습니다.** 따라서 아래 수치를 2026-11-23 현재 값으로 단정하지 않으며, 최신 수치는 추후 검증 완료 후 갱신합니다.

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

기존 가격 정책, `2026-11-19` 성능 DB 구축 기록, [`MISSING_IMAGE_PRICE_AUDIT.md`](MISSING_IMAGE_PRICE_AUDIT.md), [`ALGORITHM_MODIFY.md`](ALGORITHM_MODIFY.md)에서 확인된 항목을 **해결 완료**와 **미해결 / 확인 필요**로 구분해 정리합니다.

### 7.1 해결 완료된 항목 (이후 커밋으로 해소됨)
- [x] **게임 요구사양 DB 조회 `g.platforms_supported` 컬럼 불일치 (`42703`)** → `6e3576f`에서 `game_platforms.is_supported` 조인 집계로 수정 완료
- [x] **무선이어폰 AI 근거 검증 오류(`INVALID_EVIDENCE_ENTRY`) 및 코덱 오분류** → `6e3576f`에서 스키마·검증기 일치화 완료
- [x] **무선이어폰 방수 등급(`IP54` vs `IP57`) 비교 오류** → `6e3576f`에서 `parseWaterResistanceRank()` 물/먼지 분리 계산으로 수정 완료
- [x] **공식 배터리 스펙 `null` 모델의 실측 `battery_runtime` 미반영** → `6e3576f`에서 `catalog-recommendation-engine.js` 폴백 보정 완료
- [x] **카탈로그 대표가격 목록 노출 및 누락 이미지 75종 보완** → `221a419` 커밋으로 반영 *(단, 세부 잔여 누락 여부는 최신 DB/화면 기준 재확인 필요)*
- [x] **`iPhone 17` 가격 오매칭(`price_observations.id = 865, 866`) 제거 및 매처 재발 방지 (`2026-11-23`)** → `danawa-price-matcher.js` `e_suffix` 공백 표기(`\s*`) 보완 및 오매칭 2건 삭제 완료 (`iPhone 17e` 867·868 보존)

### 7.2 미해결 문제 (데이터 · 가격 · 성능 관리 영역)
1. **가격 만료 및 24시간 주기 최신화 (미해결 / 운영 과제)**
   - `2026-11-19 21:00 KST` 기준 스마트폰 가격 보유 42종 중 `expires_at > NOW()` 활성 가격은 2종(`Galaxy A36 5G`, `Galaxy A37 5G`)뿐이며 나머지 40종은 만료 상태(`retained_observation: true`로 추천은 정상 유지되나 `purchase_verified: false`).
   - 24시간 주기 자동 가격 재수집 스케줄러/배치는 미구현 상태이며, 수동 CLI(`collect-live-danawa-prices.js`, `supplement-missing-prices.js`)의 격리 PostgreSQL 실쓰기 검증이 필요함.
2. **가격 누락 모델 (2026-11-19 기준 — 최신 DB 재확인 필요)**
   - 스마트폰: `Galaxy A35 5G`, `Galaxy A25 5G` 등 가격 0건 모델 및 비공개 스마트폰 11종(`Quantum5/6/7`, `Buddy3/5`, `Jump5`, `Wide9`, `pending` 4종)
   - 공통 카탈로그 (`2026-11-19` 검증 기준): 태블릿 3종(`Tab P11 Pro 2세대`, `Tab M11`, `Tab Plus`), 노트북 21종(품절·155~284% 희소 프리미엄 거절 포함), 스마트워치 2종, 무선이어폰 1종(`Galaxy Buds FE` 리퍼/해외구매만 검색), 스피커 4종
   - 일부 SKU 누락 (`MISSING_IMAGE_PRICE_AUDIT.md` 2026-11-19 기준): `Galaxy Tab A9+`(1/2), `MacBook Air 13 (M5)`(1/2)
3. **모델·SKU 정합성 및 스마트폰 가격 스코프 이슈 (재확인·후속 작업 필요)**
   - `iPhone 17` (`A3520`, 공개 변형 7개 `90001493~90001499`): 오매칭 관측치 `865`·`866` 제거 완료로 현재 `price: null` 상태 → 향후 실제 다나와 `iPhone 17` 가격 확인 후 신규 `INSERT` 필요
   - `Galaxy S26`, `S26+`, `S26 Ultra`, `S26 FE`, `Z Fold8`, `iPhone 17e` 및 `Galaxy S25`/`S25+` 일부 변형의 `[scope:exact_color]` / `[scope:capacity_common]` 정합성 확인 필요
   - `iPhone 15/16` 시리즈 8종(15개 용량 그룹, 원본 `ram_gb = NULL` 15개 → 공유 대상 `ram_gb = 6/8` 43개 SKU): 현재 전 그룹 단일 RAM 구성으로 실제 오공유는 없으나, `price-history.js:128`(`peer_v.ram_gb = target_v.ram_gb`)로 인해 43개 SKU의 가격 추이 그래프가 누락되고 `routes/smartphones.js:168`(`OR ... IS NULL`)는 향후 복수 RAM 모델에서 교차 공유 위험이 있음 *(운영 SQL 최소 수정 승인 대기)*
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
- **검증 및 테스트 결과**: 원본 2개 문서 전수 대조(누락 0건), 관련 MD(`README.md`, `AGENTS.md`, `ADMIN_CONTENT_INTEGRATION.md`, `ALGORITHM_MODIFY.md`, `PC_FIT_PHASE3_PLAN.md`) 링크 갱신 및 삭제 문서 깨진 링크 0건 확인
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
| [`docs/MISSING_IMAGE_PRICE_AUDIT.md`](MISSING_IMAGE_PRICE_AUDIT.md) | `2026-11-19` 기준 DB·홈페이지 이미지 및 가격 누락 전수 조사 보고서 |
| [`docs/GAME_REQUIREMENTS_GUIDE.md`](GAME_REQUIREMENTS_GUIDE.md) | 게임 최소·권장·상급 요구사양 DB 구축 및 운영 가이드 |
| [`docs/PC_FIT_IMPLEMENTATION_SUMMARY.md`](PC_FIT_IMPLEMENTATION_SUMMARY.md) | 조립 PC(`/pc`) 전용 DB·알고리즘·AI 구현 요약 *(별도 관리 영역)* |
| [`docs/CONTENT_STORAGE.md`](CONTENT_STORAGE.md) | 커뮤니티·관리자 Supabase 저장소 운영 문서 *(별도 관리 영역)* |
