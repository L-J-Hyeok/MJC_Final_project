# DATA_COLLECTION_GUIDE — 기기로움 제품 데이터 수집 및 등록 가이드

> 기준 코드: `backend/services/catalog-validation.js`, `catalog-import.js`, `product-publication.js`, `backend/scripts/import-common-catalog.js`  
> 기준 스키마: `docs/DB_SCHEMA.md`, `docs/CATALOG_FIELD_MAP.md`  
> **원칙**: 출처가 불명확한 사양·가격은 절대 추정하지 말고 `null`(또는 CSV 빈칸)로 유지합니다.

---

## 1. 6개 제품군별 데이터 수집 기준

기기로움은 **6개 공식 제품군**을 지원하며, 저장 구조에 따라 **스마트폰 전용**과 **공통 카탈로그 5개 제품군**으로 나뉩니다.

| 제품군 (`category`) | 저장 테이블 | 모델(`specs_json`) 핵심 수집 항목 | SKU(`options_json`) 및 옵션 수집 항목 |
|---|---|---|---|
| **스마트폰** (`smartphone`) | `smartphones`, `smartphone_variants`, `price_observations` | `brand`, `model_name`, `domestic_model_number`, `released_on_kr`, `os`, `chipset`, `screen_inches`, `refresh_hz`, `battery_mah`, `weight_g`, `supports_5g`, `wireless_charging` | `storage_gb`(필수), `ram_gb`(Apple 등 미공개 시 `null`), `color`, `launch_price_krw`(+근거 JSON), 신품·무약정·자급제 가격 |
| **태블릿** (`tablet`) | `catalog_models`, `catalog_skus`, `catalog_price_observations` | `chipset`, `screen_inches`, `display`, `pen_supported`, `keyboard_supported`, `battery_mah` / `battery_wh`, `weight_g` | `sku_code`, `storage_gb`(공개 시 필수), `connectivity`(`wifi`/`cellular`, 공개 시 필수), `ram_gb`, `color`, `options_json.weight_g` |
| **노트북** (`laptop`) | 공통 카탈로그 | `cpu`, `gpu`, `screen_inches`, `display`, `refresh_hz`, `battery_wh`, `os`, `ports`, `weight_g` | `sku_code`, `storage_gb`, `ram_gb`, `connectivity`(`wifi`/`cellular`), `options_json` (`cpu`, `gpu`, `display`, `storage_type`) — 공개 시 `storage_gb`, `ram_gb`, `cpu` 필수 |
| **스마트워치** (`smartwatch`) | 공통 카탈로그 | `compatible_os`(배열), `gps`, `battery_mah`, `water_resistance`, `sensors`, `screen_inches`, `display`, `weight_g` | `sku_code`, `connectivity`(`gps`/`cellular`/`bluetooth`), `color`, `options_json` (`case_size_mm`, `case_material`, `band`) — **주의: `storage_gb`/`ram_gb`는 반드시 `null`** |
| **무선이어폰** (`earbuds`) | 공통 카탈로그 | `anc`, `codecs`(배열), `latency_ms`, `battery_hours`, `battery_condition`, `driver`, `wireless_charging`, `water_resistance`, `bluetooth_version` | `sku_code`, `connectivity`(`bluetooth`/`wired`/`wireless_dongle`), `color`, `options_json` (`{}`) — **`storage_gb`/`ram_gb`는 반드시 `null`** |
| **스피커** (`speaker`) | 공통 카탈로그 | `power_w`, `audio_formats`(배열), `power_supply`, `bluetooth_version`, `battery_hours`, `battery_condition`, `water_resistance`, `dimensions_mm`(`[가로,세로,높이]`) | `sku_code`, `connectivity`(`wired`/`bluetooth`/`wifi`/`multi`), `color`, `options_json` (`audio_configuration`) — **`storage_gb`/`ram_gb`는 반드시 `null`** |

*(상세 필드 타입·허용 범위·추천 엔진 매핑은 [`docs/CATALOG_FIELD_MAP.md`](CATALOG_FIELD_MAP.md)를 기준으로 확인합니다.)*

---

## 2. 수집 기준 (출처 · 채널 · 가격 · 약관 준수)

1. **제조사 공식 자료 우선**: 한국 제조사 공식 제품/스펙 페이지 → 제조사 국내 공식 보도자료 → 공식 인증 판매처 순으로 확인합니다.
2. **국내 출시 모델 및 모델번호 확인**: 한국 정식 출시 모델번호(`SM-S931N`, `A3354`, `NT960XHA-K71A` 등)만 기록하며 해외판·통신사 전용 모델을 임의로 자급제로 표기하지 않습니다.
3. **모델과 옵션/SKU 구분**:
   - **모델**: 국내 대표 기종 1개 (`brand + domestic_model_number` 또는 `category_code + brand + model_number`).
   - **SKU**: 실제 판매되는 단일 옵션 조합 1개 (`sku_code` 또는 `storage_gb + ram_identity_gb + color`). 색상 × 용량 카테시안 곱으로 미출시 조합을 생성하지 않습니다.
4. **자급제 · 통신사 전용 구분**: 국내 정식 **신품 · 무약정 · 자급제(언락)** 단품만 공개·수집 대상으로 삼으며, 통신사 전용 모델은 별도 구분하고 자급제로 혼합하지 않습니다.
5. **가격의 관측 시점과 판매 조건 기록**: `observed_at`, `checked_at` (`checked_at >= observed_at`), `seller_name`, `product_url`(`https://`)을 반드시 함께 기록합니다.
6. **제외 대상 (혼합 금지)**: 중고, 리퍼/리뉴, 전시상품, 통신사 약정/번호이동/기기변경 조건부 할인가, 해외직구(해외판), 액세서리/부품 단품 가격은 제외합니다.
7. **출처 URL과 검증일 기록**: 모든 모델·SKU·가격에는 `https://` 출처 URL과 검증/확인 시각을 남깁니다.
8. **이용약관 및 접근 정책 준수**: 수집 대상 사이트의 이용약관, `robots` 정책 및 허용된 수집 범위를 준수하며 무단 대량 크롤링을 금지합니다.

---

## 3. 데이터 등록 단계 (`등록 가능` · `공개 가능` · `추천 가능`)

백엔드(`catalog-import.js`의 `assessCatalogEntries()` 및 `product-publication.js`)는 데이터를 3단계로 판정합니다.

| 단계 | 판정 기준 | 부족 시 처리 방법 |
|---|---|---|
| **1. 등록 가능 (`registrable`)** | 스키마·자료형·단위·URL(`https://`)·중복(모델/SKU코드/품번/옵션 조합) 검증 통과 | `INVALID_INPUT` 또는 `CATALOG_IMPORT_CONFLICT` 오류 수정 후 재검증 |
| **2. 공개 가능 (`publishable`)** | - **공통 카탈로그**: 모델·SKU 모두 `publication_status = 'public'`, `verification_status = 'verified'`, `verified_at` 존재 + 제품군별 공개 필수 옵션 충족<br>- **스마트폰**: `verified = TRUE`, `is_test = FALSE`, `review_status IN ('legacy','approved')` 및 자급제 채널 충족 | 출처·검증일·필수 옵션이 없으면 `'private'` / `'pending'` 상태로 보류 (목록·추천에 노출되지 않음) |
| **3. 추천 가능 (`recommendable`)** | **공개 가능** 충족 + 유효한 `KRW` 신품·무약정·자급제 **가격 관측치** 존재 | 가격이 없으면 `MISSING_PRICE`로 분류되어 모델/비교에는 남아도 예산·추천 후보에서는 자동 제외 (`0원`·임의 추정가 생성 금지) |

---

## 4. CSV 작성 안내 (`docs/templates/*.csv`)

조사 단계에서는 아래 3개 CSV 템플릿을 유지하며, 실제 템플릿 헤더를 변경하지 않습니다. *(참고: CSV를 DB에 직접 적재하는 자동 CLI는 없으며, CSV 작성 후 JSON 변환·검수 절차를 거쳐 반영합니다.)*

### 4-1. `docs/templates/product_models.csv` (모델 1종 = 1행)
- **실제 헤더 (22개)**:
  `model_key, category, brand, model_name, domestic_model_number, released_on_kr, sales_channel, channel_source_url, official_product_url, official_specs_url, chipset, screen_inches, refresh_hz, battery_mah, weight_g, main_camera_mp, category_specs_json, source_url, checked_at, verification_status, missing_fields, notes`
- **핵심 규칙**: `model_key`는 조사자 연결용 식별자(예: `samsung-tab-s10-plus-kr`), `released_on_kr`은 `YYYY-MM-DD`, 숫자 사양은 단위 문자 없이 숫자만 기록, 비스마트폰 전용 사양은 `category_specs_json`에 유효한 JSON 객체 문자열로 기록.

### 4-2. `docs/templates/product_variants.csv` (실제 판매 옵션 1조합 = 1행)
- **실제 헤더 (18개)**:
  `variant_key, model_key, official_sku, storage_gb, ram_gb, color, connectivity, region, sales_channel, option_source_url, sku_source_url, official_launch_price_krw, launch_price_source_url, checked_at, option_verification_status, sku_verification_status, missing_fields, notes`
- **핵심 규칙**: `model_key`로 `product_models.csv`와 연결, `storage_gb`/`ram_gb`/`official_launch_price_krw`는 양의 정수(모르면 빈칸), `connectivity`는 제품군 허용 소문자 값(`wifi`, `cellular`, `gps`, `bluetooth`, `wired`, `wireless_dongle`, `multi`)만 사용.

### 4-3. `docs/templates/product_prices.csv` (특정 옵션의 특정 시점 가격 = 1행)
- **실제 헤더 (17개)**:
  `variant_key, price_type, amount_krw, shipping_krw, shipping_status, seller_name, source_url, danawa_product_url, seller_product_url, observed_at, expires_at, is_new, is_unlocked, in_stock, unconditional, verification_status, notes`
- **핵심 규칙**: `variant_key`로 `product_variants.csv`와 연결, `amount_krw`·`shipping_krw`는 쉼표 없는 원(KRW) 정수, `observed_at`·`expires_at`은 ISO 8601 시각, 불리언 플래그(`is_new`, `is_unlocked`, `in_stock`, `unconditional`)는 사실 확인된 경우만 `true`.

---

## 5. Import 절차 (7단계)

현재 구현된 공통 카탈로그 Import CLI(`backend/scripts/import-common-catalog.js`)는 **비스마트폰 5개 제품군 JSON**(`[{ "model": {...}, "skus": [{ "sku": {...}, "prices": [...] }] }]`)을 대상으로 동작합니다. *(스마트폰은 관리자 후보 검수·등록 절차 `/admin`를 통해 반영)*

1. **수집**: `docs/templates/*.csv` 규격에 맞춰 공식 출처 기반으로 데이터 수집
2. **정규화**: JSON 규격(`common-catalog-teammate-8-2-5.json` 구조)으로 변환 및 단위·소문자·날짜 정규화
3. **중복·누락 검증**: 기존 DB 모델번호·SKU코드·옵션 조합 중복 및 `missing_fields` 확인
4. **Dry-run (로컬 무변경 검증)**:
   ```bash
   cd backend
   node scripts/import-common-catalog.js <수집파일.json>
   ```
   - 지원 옵션: `<input.json>`(Dry-run 전용) 또는 `<input.json> --apply <database-name>`
   - Dry-run 실행 시 DB 변경 없이 `registrable` / `publishable` / `recommendable` / `insufficient_info_fields` 요약 출력
5. **승인**: 팀원/관리자 검수(`publication_status`, `verification_status`, `verified_at` 확정)
6. **격리 DB 검증**: 개인·팀 격리 테스트 PostgreSQL 환경에서 실제 적재 및 추천/비교 조회 확인
7. **팀 DB 적용 *(별도 승인 단계)***:
   - 일반 조원 작업에서는 팀 공용 Supabase에 직접 쓰기 명령을 실행하지 않습니다.
   - 최종 승인된 데이터만 담당자가 대상 DB 확인 후 `--apply <database-name>`으로 반영합니다.

---

## 6. 대표적인 오류 (금지 사례)

| 잘못된 사례 | 발생 문제 | 올바른 처리 |
|---|---|---|
| 모델과 SKU 혼동 | 모델 1개 행에 옵션별 SKU를 덮어쓰거나 SKU마다 모델을 중복 생성 | 모델 1행(`model_number`) 아래 옵션별 SKU 행(`sku_code`) 분리 |
| 가격 없는 제품에 임의 가격 부여 | `0`원, 출고가 복사, 다른 색상/용량 가격 복사로 추천 왜곡 | 가격 행 미생성 (`null` 유지 → 추천 후보에서만 제외) |
| 용량·색상별 옵션 잘못 매칭 | 256GB 가격을 512GB에 연결하거나 색상 불일치 매칭 | `sku_match`에서 모델번호·용량·RAM·색상·연결방식 완전 일치 시만 연결 |
| 모델번호가 다른 제품 혼합 | 글로벌판/해외판/통신사 전용 모델번호를 국내 모델과 병합 | 국내 정식 출시 모델번호(`SM-...N` 등)만 사용 |
| 판매 조건이 다른 가격 비교 | 약정 할인·중고·리퍼 가격을 신품 자급제와 동일 선상에 비교 | 신품·무약정·자급제(`is_new`, `is_unlocked`, `unconditional`)만 허용 |
| 출처 없는 사양 | 블로그·추측 스펙을 `specs_json`에 기입 | 제조사 공식 URL(`https://`) 확인된 수치만 기록, 미확인은 `null` |
| 오래된 가격을 최신 가격으로 표시 | 과거 관측 시각을 현재 시각으로 위조 | 실제 관측한 `observed_at`과 `checked_at` 그대로 기록 |
