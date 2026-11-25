# CATALOG_FIELD_MAP — 6개 제품군 PostgreSQL 필드 및 엔진 매핑

> 기준 스키마: `backend/db/migrations/postgres/001-supabase-schema.sql`  
> 기준 코드: `catalog-validation.js`, `catalog-import.js`, `product-publication.js`, `catalog-recommendation-engine.js`, `catalog-comparison.js`, `catalog-upgrade-advisor.js`, `smartphone-catalog.js`, `smartphone-performance.js`, `recommendation-ranker.js`, `upgrade-advisor.js`  
> 연관 문서: `docs/DB_SCHEMA.md`, `docs/DATA_COLLECTION_GUIDE.md`

---

## 1. 공통 규칙 (검증 · 자료형 · NULL 처리)

- **문자열(`text`)**: 앞뒤 공백 없음(`trim`), 길이 `1~120` (제조사는 `1~80`, SKU 코드는 `1~100`), 제어문자 금지.
- **URL(`https`)**: `https://` 프로토콜 필수, 길이 `<= 2048`, 계정정보(`user:pass`)·제어문자 금지.
- **배열(`strings`)**: 1~32개, 중복 없는 `text` 배열.
- **PostgreSQL 자료형 기준**: `BIGINT` ID(JS 문자열 비교), `INTEGER`, `SMALLINT`, `DECIMAL`, `BOOLEAN` (`true`/`false`), `DATE`, `TIMESTAMPTZ(3)`, `JSONB` (객체형 `jsonb_typeof = 'object'`).
- **결측치(`NULL`) 처리 원칙**:
  - `catalog-recommendation-engine.js` / `recommendation-ranker.js`: 미확인 사양(`null`)은 **0점이나 추정치로 대체하지 않고 해당 메트릭을 가중치 계산에서 제외**하며 `missing_metrics`와 `insufficient_info_notes`에 사유를 기록합니다.
  - **가격(`price`) 누락/만료 시**:
    - 비스마트폰 5종: `checkHardEligibility()`에서 `MISSING_PRICE`로 **추천 후보에서 즉시 제외** (`budget_unlimited` 포함).
    - 스마트폰: `budget_max_krw` 또는 `budget_unlimited` 조건 시 구매 적격 가격이 없으면 제외하며, `retained_observation` / 참고 가격 정책은 주의 문구와 함께 구분 표시합니다.

---

## 2. 스마트폰 (`smartphone`) — 전용 테이블

대상 테이블: `smartphones` (모델), `smartphone_variants` (옵션/SKU), `price_observations` (가격), `smartphone_performance_measurements` (실측 성능)

| 구분 | DB 컬럼 / JSONB | PostgreSQL 자료형 / 단위 | 필수 여부 | 허용값 / 검증 규칙 | 사용 엔진 (추천 · 비교 · 업그레이드) | 누락 시 처리 |
|---|---|---|---|---|---|---|
| 모델 | `brand` | `VARCHAR(80)` | **필수** | 소문자/정규화 제조사명 | 추천 필터, 선호 브랜드, 비교 | 등록 불가 |
| 모델 | `model_name` | `VARCHAR(120)` | **필수** | `text` | 화면 표시, 비교, 보유 기기 매칭 | 등록 불가 |
| 모델 | `domestic_model_number` | `VARCHAR(80)` | **공개 필수** | `(brand, domestic_model_number)` UNIQUE | 중복 판별, 다나와 매칭 | `verified=TRUE` 불가 |
| 모델 | `released_on_kr` | `DATE` | **공개 필수** | `YYYY-MM-DD` | `isWithinReleaseWindow`, 업그레이드 3년 경과 판정 | `verified=TRUE` 불가 |
| 모델 | `os` | `VARCHAR(16)` | **공개 필수** | `'android' \| 'ios' \| 'other'` | OS 필터, 생태계 비교 | `verified=TRUE` 불가 |
| 모델 | `chipset` | `VARCHAR(120)` | 선택 | `text` | 비교표 표시 | 표시 생략 |
| 모델 | `screen_inches` | `DECIMAL(4,2)` / in | 선택(권장) | `> 0` | `portability`, `display` 점수, 업그레이드 비교 | 점수 제외 |
| 모델 | `refresh_hz` | `SMALLINT` / Hz | 선택(권장) | `> 0` | `min_refresh_hz` 필터, `display` 점수, 비교 | 필터 탈락 / 점수 제외 |
| 모델 | `battery_mah` | `INTEGER` / mAh | 선택(권장) | `> 0` | `battery` 점수, 업그레이드 비교 | 배터리 점수 제외 |
| 모델 | `weight_g` | `DECIMAL(6,2)` / g | 선택(권장) | `> 0` | `max_weight_g` 필터, `portability` 점수, 비교 | 필터 탈락 / 점수 제외 |
| 모델 | `supports_5g` | `BOOLEAN` | 선택 | `true \| false \| NULL` | `require_5g` 필터, 비교 | 필터 시 탈락 |
| 모델 | `wireless_charging` | `BOOLEAN` | 선택 | `true \| false \| NULL` | `require_wireless_charging` 필터, 비교 | 필터 시 탈락 |
| 모델 | `official_product_url`, `details_json`, `review_status`, `review_metadata_json` | `VARCHAR` / `JSONB` | 선택 / 검수 | `review_status`: `'legacy'\|'pending'\|'approved'\|'held'\|'rejected'` | `product-publication.js` 공개 게이트 | `'approved'`/`'legacy'`만 공개 |
| 옵션 | `storage_gb` | `INTEGER` / GB | **필수** | `> 0` | `min_storage_gb` 필터, `storage` 점수, 비교 | 등록 불가 |
| 옵션 | `ram_gb` *(식별용 `ram_identity_gb`)* | `INTEGER` / GB | 선택 | `> 0` 또는 `NULL` (Apple 비공개 허용) | `memory_spec` 점수, 비교, 유니크 키 | `memory_spec` 제외 |
| 옵션 | `color` | `VARCHAR(40)` | **필수** | 기본 `'unspecified'` | UI 색상 선택지(`attachColorOptions`), 비교 | 기본값 처리 |
| 옵션 | `launch_price_krw`, `launch_price_metadata_json` | `INTEGER` / `JSONB` | 선택 | 출고가 시 근거 JSON 객체 필수 | 비교 참고 및 개발 폴백(제한적) | 표시 생략 |
| 가격 | `amount_krw`, `shipping_krw` | `INTEGER` / 원 | 추천 시 필수 | `amount_krw > 0`, `shipping_krw >= 0` | 예산 필터, `budget_fit`, 비교 최저가 | 예산 필터 제외 |
| 가격 | `observed_at`, `expires_at`, `unconditional`, `in_stock`, `is_new`, `is_unlocked` | `TIMESTAMPTZ(3)` / `BOOLEAN` | 가격 시 필수 | `expires_at > observed_at` | `evaluateObservation()` 구매 적격 판정 | 참고가/제외 처리 |
| 성능 | `metric`, `measured_value`, `unit`, `protocol_key`, `verification_status` | `VARCHAR` / `DECIMAL` | 선택 | `verification_status = 'verified'`만 사용 | `smartphone-performance.js` 동일 프로토콜 비교 | 비교 근거 생략 |

---

## 3. 공통 카탈로그 5개 제품군 공통 컬럼 (`catalog_*`)

대상 테이블: `catalog_models` (모델), `catalog_skus` (SKU), `catalog_price_observations` (가격)

| 구분 | DB 컬럼 | PostgreSQL 자료형 / 단위 | 필수 여부 | 허용값 / 검증 규칙 | 사용 위치 |
|---|---|---|---|---|---|
| 모델 | `category_code` | `VARCHAR(16)` | **필수** | `'tablet' \| 'laptop' \| 'smartwatch' \| 'earbuds' \| 'speaker'` | 전체 엔진 분기 키 |
| 모델 | `brand`, `model_name`, `model_number` | `VARCHAR(80/120/80)` | **필수** | `(category_code, brand, model_number)` UNIQUE | 후보 식별, 브랜드 필터, 비교 |
| 모델 | `released_on` | `DATE` | 선택 | `YYYY-MM-DD` (`specs_json.release_month` 보조) | 출시일 표시, 업그레이드 비교 |
| 모델 | `weight_g` | `DECIMAL(9,2)` / g | 선택(권장) | `> 0` (태블릿은 SKU `options_json.weight_g` 우선) | `max_weight_g` 필터, 휴대성/업그레이드 |
| 모델 | `specs_json` | `JSONB` | **필수** | `jsonb_typeof = 'object'`, 제품군별 허용 키만 유효 | 추천·비교·업그레이드 핵심 사양 |
| 모델/SKU | `source_name`, `source_url`, `publication_status`, `verification_status`, `verified_at`, `sale_status`, `is_test` | `VARCHAR` / `TIMESTAMPTZ(3)` / `BOOLEAN` | 등록/공개 필수 | `public` 전환 시 `verified` + `verified_at` 필수, `is_test=FALSE` | 공개·추천 게이트 |
| SKU | `sku_code`, `manufacturer_part_number` | `VARCHAR(100)` | `sku_code` **필수** | `(model_id, sku_code)` UNIQUE | SKU 식별, 비교 |
| SKU | `storage_gb`, `ram_gb`, `color`, `connectivity`, `options_json` | `INTEGER` / `VARCHAR` / `JSONB` | 제품군별 상이 | `smartwatch`/`earbuds`/`speaker`는 `storage_gb`/`ram_gb` **금지(`NULL`)** | 옵션 필터, 비교 SKU 전환 |
| 가격 | `amount_minor`, `currency`, `seller_name`, `product_url`, `observed_at`, `checked_at`, `status` | `BIGINT` / `CHAR(3)` / `TIMESTAMPTZ(3)` | 추천 시 필수 | `amount_minor > 0`, `currency='KRW'`, `status='normal'`, `checked_at >= observed_at` | 최신가 조회, 추천, 비교(`price_status`) |

---

## 4. 제품군별 세부 사양 (`specs_json`, `options_json`, SKU 컬럼)

### 4-1. 태블릿 (`tablet`)
- **SKU 공개 필수** (`catalog-validation.js`): `storage_gb` (`INTEGER > 0`), `connectivity` (`'wifi' | 'cellular'`)
- **SKU 선택**: `ram_gb` (`INTEGER > 0` 또는 `NULL`), `color`, `options_json.weight_g` (`0 < x <= 10000`)
- **`specs_json` 허용 키**:

| JSONB 키 | 타입 / 단위 | 검증 상한 | 추천 · 비교 · 업그레이드 사용 위치 | 누락 시 처리 |
|---|---|---|---|---|
| `chipset` | string | `text` | 비교표 및 업그레이드 비교 표시 | 표시 생략 |
| `screen_inches` | number / in | `0 < x <= 40` | `display` 점수, 비교, 업그레이드 | `missing_metrics` 기록 |
| `refresh_hz` | number / Hz | `0 < x <= 1000` | `min_refresh_hz` 필터, 게임 `target_fps` 비교, `evidence`, 업그레이드 | 필터 탈락 / 비교 생략 |
| `display` | string | `text` | 비교표 사양 표시 | 표시 생략 |
| `os` | string | `text` | `required_os` (`ios`/`android`)·게임 플랫폼 추론 보조 | 제조사 기반 추론 |
| `ports` | string[] | `strings` | 확장 포트 및 펜 표기 보조 확인 | 생략 |
| `pen_supported` | boolean | `true \| false` | `require_pen` 필터, `pen_productivity` 점수, 업그레이드 | 필터 탈락 / 점수 제외 |
| `keyboard_supported` | boolean | `true \| false` | `require_keyboard` 필터, `pen_productivity` 가점, 업그레이드 | 필터 탈락 |
| `battery_mah` / `battery_wh` | int / number | `mAh<=1048576`, `Wh<=1000` | `battery_portability` 점수, 업그레이드(동일 단위 비교) | `missing_metrics` 기록 |
| `release_month` | string | `YYYY-MM` | `released_on` 없을 때 보완 | 생략 |

### 4-2. 노트북 (`laptop`)
- **SKU 공개 필수**: `storage_gb`, `ram_gb`, `options_json.cpu` (`text`)
- **SKU 선택**: `connectivity` (`'wifi' | 'cellular'`), `color`, `options_json.gpu`, `options_json.display`, `options_json.storage_type`
- **`specs_json` 허용 키**:

| JSONB 키 | 타입 / 단위 | 검증 상한 | 추천 · 비교 · 업그레이드 사용 위치 | 누락 시 처리 |
|---|---|---|---|---|
| `cpu` | string | `text` | 비교표 및 업그레이드 비교 | SKU `options_json.cpu` 사용 |
| `gpu` | string | `text` | `require_discrete_gpu` 필터, `cpu_gpu` 점수, 업그레이드 | 내장/미확인 기본점(0.60) |
| `screen_inches` | number / in | `0 < x <= 40` | `display` 점수, 비교, 업그레이드 | 기본점 0.5 |
| `refresh_hz` | number / Hz | `0 < x <= 1000` | `min_refresh_hz` 필터, `display` 점수, 업그레이드 | 필터 탈락 / 기본 0.4 |
| `battery_wh` | number / Wh | `0 < x <= 1000` | `battery_portability` 점수, 업그레이드 | 무게로만 평가 |
| `display` | string | `text` | 비교표 표시 | 생략 |
| `os` | string | `text` | `required_os` (`macos`/`windows`) 추론 | OS 필터 시 탈락 |
| `ports` | string[] | `strings` | 비교표 및 업그레이드 포트 비교 | 생략 |
| `release_month` | string | `YYYY-MM` | 출시월 보완 | 생략 |

### 4-3. 스마트워치 (`smartwatch`)
- **SKU 공개 필수**: `options_json.case_size_mm` (`0 < x <= 150`), `connectivity` (`'gps' | 'cellular' | 'bluetooth'`)
- **SKU 금지**: `storage_gb`, `ram_gb` 반드시 `NULL`
- **SKU 선택**: `color`, `options_json.band`, `options_json.case_material`
- **`specs_json` 허용 키**: `compatible_os` (`strings`, OS 호환 필터/점수), `gps` (`boolean`, 필터/업그레이드), `sensors` (`strings`), `water_resistance` (`text`, 필터/업그레이드), `battery_mah` (`integer`, 점수/업그레이드), `battery_hours` (`0 < x <= 1000`, `evidence`/업그레이드 동일 조건 비교), `battery_condition` (`text`, `battery_hours` 측정 조건 비교용), `screen_inches` (`<=10`), `display` (`text`), `release_month` (`YYYY-MM`)

### 4-4. 무선이어폰 (`earbuds`)
- **SKU 공개 필수**: 별도 필수 옵션 없음 (`connectivity`: `'bluetooth' | 'wired' | 'wireless_dongle'`, `color` 선택)
- **SKU 금지**: `storage_gb`, `ram_gb` 반드시 `NULL`
- **`specs_json` 허용 키**: `anc` (`boolean`, 필터/점수/업그레이드), `bluetooth_version` (`text`), `codecs` (`strings`), `battery_hours` (`<=1000`, 점수/업그레이드), `case_battery_hours` (`<=1000`, 케이스 포함 총 재생 시간, 업그레이드 비교), `battery_condition` (`text`), `driver` (`text`), `water_resistance` (`text`, 필터/업그레이드), `wireless_charging` (`boolean`), `multipoint` (`boolean`, 멀티포인트 동시 연결, 업그레이드 비교), `transparency_mode` (`boolean`, 주변 소리 듣기 지원 여부), `latency_ms` (`<=10000`), `release_month` (`YYYY-MM`)

### 4-5. 스피커 (`speaker`)
- **SKU 공개 필수**: 별도 필수 옵션 없음 (`connectivity`: `'wired' | 'bluetooth' | 'wifi' | 'multi'`, `color`, `options_json.audio_configuration` 선택)
- **SKU 금지**: `storage_gb`, `ram_gb` 반드시 `NULL`
- **`specs_json` 허용 키**: `power_w` (`<=100000`, `power_output` 점수/업그레이드), `battery_hours` (`<=1000`), `battery_condition` (`text`), `water_resistance` (`text`), `bluetooth_version` (`text`), `power_supply` (`text`), `multipairing` (`boolean | text`, 멀티페어링·스테레오 연결 지원 여부 또는 방식명, 업그레이드 비교), `dimensions_mm` (`number[3]`), `audio_formats` (`strings`), `release_month` (`YYYY-MM`)

---

## 5. 추천 · 비교 · 업그레이드 엔진 및 CSV 매핑

### 5-1. 엔진별 실제 참조 필드 연계
- **비교 화면 (`catalog-comparison.js` / `routes/smartphones.js`)**: `model` 메타데이터, `sku`/`variant` 옵션(`storage_gb`, `ram_gb`, `color`, `connectivity`, `options_json`), `specifications`(`specs_json` 또는 스마트폰 컬럼), `price` + `price_status` (`catalog-price-availability.js`)를 전달합니다.
- **추천 엔진 (`catalog-recommendation-engine.js`, `recommendation-ranker.js`)**: 위 2~4절에 명시된 필터·점수 필드를 사용하며, 미확인 `null` 필드는 0점으로 채우지 않고 제외합니다.
- **업그레이드 엔진 (`upgrade-advisor.js`, `catalog-upgrade-advisor.js`)**: 출시일(`released_on_kr` / `released_on`), 무게(`weight_g`), 화면(`screen_inches`, `refresh_hz`), 배터리(`battery_mah`, `battery_wh`, `battery_hours`, `case_battery_hours`, `battery_condition`), 핵심 기능(`pen_supported`, `keyboard_supported`, `gpu`, `ports`, `gps`, `anc`, `multipoint`, `power_w`, `multipairing`, `water_resistance`)을 비교해 `KEEP`/`REPLACE`/`DEFER`/`CLARIFY`를 판정합니다.

### 5-2. 가격 관측치 및 공개·추천 가능 조건
- **공개 가능**: 스마트폰은 `verified IS TRUE AND is_test IS FALSE AND review_status IN ('legacy','approved')`, 공통 카탈로그는 모델·SKU 모두 `publication_status = 'public' AND verification_status = 'verified' AND verified_at IS NOT NULL AND is_test IS FALSE`.
- **추천 가능**: 공개 가능 조건 + 유효한 KRW 신품·무약정·자급제 가격 관측치 존재.

### 5-3. CSV 템플릿 (`docs/templates/*.csv`) ↔ DB 필드 매핑
| CSV 파일 | CSV 주요 컬럼 | 저장되는 DB 대상 필드 |
|---|---|---|
| `product_models.csv` | `category`, `brand`, `model_name`, `domestic_model_number`, `released_on_kr`, `official_product_url`, `chipset`/`screen_inches`/`refresh_hz`/`battery_mah`/`weight_g`, `category_specs_json`, `source_url`, `verification_status` | 스마트폰: `smartphones.*` / 공통: `catalog_models.category_code`, `brand`, `model_name`, `model_number`, `released_on`, `weight_g`, `official_product_url`, `specs_json`, `source_url`, `verification_status` |
| `product_variants.csv` | `official_sku`, `storage_gb`, `ram_gb`, `color`, `connectivity`, `official_launch_price_krw`, `option_source_url`, `sku_source_url` | 스마트폰: `smartphone_variants.*` / 공통: `catalog_skus.sku_code`, `manufacturer_part_number`, `storage_gb`, `ram_gb`, `color`, `connectivity`, `options_json`, `source_url` |
| `product_prices.csv` | `amount_krw`, `seller_name`, `seller_product_url`/`source_url`, `observed_at`, `expires_at`, `is_new`, `is_unlocked`, `in_stock`, `unconditional` | 스마트폰: `price_observations.*` / 공통: `catalog_price_observations.amount_minor`, `seller_name`, `product_url`, `observed_at`, `checked_at`, `status` |

---

## 6. 레거시 MySQL 분리 안내

- 과거 MySQL 스키마(`INT UNSIGNED`, `BIGINT UNSIGNED`, `DATETIME`, `TINYINT(1)`) 표기는 **레거시 MySQL 환경에만 해당**하며, 현재 팀 공식 Supabase PostgreSQL에서는 1절~5절의 PostgreSQL 자료형(`INTEGER`, `BIGINT`, `TIMESTAMPTZ(3)`, `BOOLEAN`, `JSONB`)을 기준으로 사용합니다.
