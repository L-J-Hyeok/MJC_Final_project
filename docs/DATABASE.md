# 기기로움 데이터베이스 가이드 (`docs/DATABASE.md`)

> **DBMS**: 팀 공용 **Supabase PostgreSQL 17** (`public` 스키마, 총 **36개** 운영 테이블)  
> **기준 마이그레이션**: `backend/db/migrations/postgres/001` ~ `011`  
> **기준 시점**: `2026-12-03` 실측 조회 기준 *(접속 비밀번호·토큰·개인정보는 문서에 기록하지 않습니다)*  
> **관련 문서**: [프로젝트 소개 (`README.md`)](../README.md) · [프론트엔드 가이드 (`docs/FRONTEND.md`)](FRONTEND.md) · [백엔드 가이드 (`docs/BACKEND.md`)](BACKEND.md)

---

## 1. 데이터베이스 전체 개요 및 적재 현황

기기로움은 **Vue 3 → Express API → Supabase PostgreSQL** 직접 연결 구조를 사용하며, 총 **36개 테이블**로 회원·6대 IT 기기·검증 성능·조립 PC(`PC-FIT`)·게임 공식 사양·가격 관측·커뮤니티·뉴스·관리자 운영 데이터를 통합 관리합니다.

### 1-1. 공개 소비자 기기(6대 제품군) 및 검증 성능 커버리지

| 제품군 (`category_code`) | 공개 모델 수 | 세부 옵션(SKU/Variant) | 검증 성능 보유 모델 | 성능 커버리지 | 검증 성능 행 수 | 비고 |
|---|---:|---:|---:|---:|---:|---|
| **스마트폰 (`smartphone`)** | 51 *(자급제 탐색 44 · 통신사 7 / +pending 4)* | 329 *(전체 354)* | 50 / 51 | **98.0%** | 206 | 자급제 `44/44 (100%)` 완료 *(KT 전용 Jump5 제외)* |
| **태블릿 (`tablet`)** | 31 | 48 | 31 / 31 | **100.0%** | 124 | 전 모델 `device_measured` (CPU·GPU·배터리 완비) |
| **노트북 (`laptop`)** | 49 | 52 | 49 / 49 | **100.0%** | 222 | CPU 싱글/멀티·GPU 49/49, 배터리 32/49 (`device_measured` 36) |
| **스마트워치 (`smartwatch`)** | 15 | 16 | 15 / 15 | **100.0%** | 15 | 전 모델 케이스 크기 정확 일치 `device_measured` |
| **무선이어폰 (`earbuds`)** | 30 | 31 | 29 / 30 | **96.7%** | 29 | `device_measured` *(1종 독립 실측 미발표)* |
| **스피커 (`speaker`)** | 14 | 16 | 14 / 14 | **100.0%** | 14 | 전 모델 `device_measured` |
| **소비자 기기 합계** | **190** | **492** | **188 / 190** | **98.9%** | **610** | *(이력 보존용 `rejected` 5건 별도)* |

### 1-2. 조립 PC (`PC-FIT`) 및 게임 공식 사양 데이터

| 구분 | 테이블 | 적재 건수 | 설명 |
|---|---|---:|---|
| **PC 부품 마스터** | `pc_parts` | **358** | 8대 부품군 (`cpu`, `gpu`, `motherboard`, `ram`, `storage`, `psu`, `cooler`, `case`) |
| **PC 부품 실측 벤치마크** | `pc_part_benchmarks` | **293** | `protocol_key` 격리 기반 CPU·GPU 실측 벤치마크 |
| **PC 부품 가격 관측** | `pc_part_price_observations` | **231** | 다나와 참고가 관측 이력 (유효가 보존 정책) |
| **게임 공식 사양** | `games` / `game_platforms` / `game_requirements` | **25 / 43 / 65** | 국내 인기 게임 25종의 플랫폼·티어(최소/권장/고사양)별 요구 사양 |

---

## 2. 마이그레이션 체계 (`backend/db/migrations/postgres/`)

| 순서 | 마이그레이션 파일 | 생성 테이블 |
|---|---|---|
| `001` | `001-supabase-schema.sql` | 핵심 15개 테이블 (`users`, `sessions`, `profiles`, `owned_devices`, `recommendations`, `smartphones`, `smartphone_variants`, `price_observations`, `smartphone_performance_measurements`, `catalog_categories`, `catalog_models`, `catalog_price_groups`, `catalog_skus`, `catalog_price_observations`, `catalog_admin_events`) + `set_updated_at()` 트리거 |
| `002` | `002-admin-announcements.sql` | `admin_announcements` |
| `003` | `003-game-requirements.sql` | `games`, `game_platforms`, `game_requirements` |
| `004` | `004-catalog-performance-measurements.sql` | `catalog_performance_measurements` |
| `005` | `005-editorial-community.sql` | `editorial_posts`, `editorial_comments` |
| `006a` | `006-admin-storage.sql` | `admin_storage_documents`, `admin_candidate_review_history` |
| `006b` | `006-pc-catalog.sql` | `pc_parts`, `pc_part_benchmarks`, `pc_part_price_observations`, `pc_builds` |
| `007` | `007-community-details.sql` | `editorial_post_devices`, `editorial_post_metrics`, `editorial_post_views`, `editorial_post_recommendations` |
| `008` | `008-comment-aliases.sql` | `editorial_comment_aliases` |
| `009` | `009-news-metadata.sql` | `editorial_news_metadata` |
| `010` | `010-community-photos.sql` | `community_photos` |
| `011` | `011-news-photos.sql` | `editorial_news_photos` |

---

## 3. 36개 운영 테이블 도메인별 명세

### 3-1. 사용자 · 인증 · 개인화 (5개)

| 테이블 | 행 수 | 주요 컬럼 및 제약 | 역할 |
|---|---:|---|---|
| `users` | 18 | `id` (BIGINT PK), `email` (UNIQUE), `password_hash` (`scrypt`) | 회원 계정 마스터 |
| `sessions` | 4 *(실시간 변동)* | `sid_hash` (`BYTEA` 32B PK), `user_id` (FK, NULL 허용), `data` (`JSONB`), `expires_at` | DB 기반 익명 CSRF 및 로그인 세션 (`bin/www` 15분 주기 만료 정리) |
| `profiles` | 18 | `user_id` (PK/FK), `common_json`, `smartphone_json`, `version` (낙관적 잠금), `confirmed_at` | 사용자 구매 성향·예산·우선순위 프로필 |
| `owned_devices` | 8 | `id`, `user_id`, `variant_id` (스마트폰 연결), `category`, `manual_*`, `manual_specs_json` | 보유 기기 관리 (`ck_owned_mode`로 카탈로그 연결 vs 수동 입력 배타 제약) |
| `recommendations` | 36 *(실시간 변동)* | `id`, `user_id`, `status`, `input_snapshot`, `candidates_snapshot`, `result_json`, `prompt_version` | 추천 요청·후보·AI 검증 결과의 불변 스냅샷 (90일 이력 조회) |

`profiles`의 제품군별 선호는 기존 JSON 컬럼으로 확장합니다. 스마트폰은 `smartphone_json`, 다른 기기는 `common_json.device_preferences` 아래에 제품군 코드별 객체로 보관합니다. 기존 `common_json.usages`와 내부 스마트폰 상태는 유지합니다. 신규 테이블·컬럼·마이그레이션 없이 적용하며 누락된 카테고리 또는 빈 객체는 미설정입니다. 필드·단위·범위는 `shared/device-preferences.json`과 서버 검증 계약을 따릅니다.

### 3-2. 스마트폰 전용 도메인 (4개)

| 테이블 | 행 수 | 주요 컬럼 및 제약 | 역할 |
|---|---:|---|---|
| `smartphones` | 55 | `brand`, `model_name`, `domestic_model_number`, `released_on_kr`, `os`, `chipset`, `details_json`, `verified`, `is_test`, `review_status` | 국내 출시 스마트폰 마스터 (`uq_smartphones_model`) |
| `smartphone_variants` | 354 | `smartphone_id`, `storage_gb`, `ram_gb` (미공개 시 `NULL`), `ram_identity_gb` (생성 컬럼), `color`, `launch_price_krw` | 용량·RAM·색상 세부 옵션 및 출고가 |
| `price_observations` | 94 | `variant_id`, `source_name`, `seller_name`, `amount_krw`, `shipping_krw`, `observed_at`, `expires_at`, `unconditional`, `in_stock`, `is_new`, `is_unlocked` | 스마트폰 판매처별 가격 관측 이력 |
| `smartphone_performance_measurements` | 206 | `smartphone_id`, `variant_id`, `metric`, `method_name`, `measured_value`, `unit`, `protocol_key` (SHA-256), `observation_key` (UNIQUE), `verification_status` | 동일 프로토콜 기반 스마트폰 실측 벤치마크 |

### 3-3. 공통 5대 제품군 카탈로그 도메인 (7개)

| 테이블 | 행 수 | 주요 컬럼 및 제약 | 역할 |
|---|---:|---|---|
| `catalog_categories` | 6 | `code` (PK: `smartphone`~`speaker`), `label`, `sort_order` | 공식 6대 제품군 마스터 |
| `catalog_models` | 139 | `category_code` (`<> 'smartphone'`), `brand`, `model_name`, `model_number`, `specs_json`, `publication_status`, `verification_status`, `sale_status`, `is_test` | 태블릿·노트북·스마트워치·이어폰·스피커 모델 마스터 |
| `catalog_skus` | 163 | `model_id`, `category_code`, `sku_code`, `storage_gb`, `ram_gb`, `color`, `connectivity`, `options_json` | 비스마트폰 세부 판매 SKU 옵션 |
| `catalog_price_groups` | 0 | `model_id`, `configuration_json`, `configuration_key` | 동일 사양 가격 공유 확장 테이블 |
| `catalog_price_observations` | 136 | `model_id`, `sku_id`, `price_group_id`, `seller_name`, `amount_minor`, `currency`, `observed_at`, `checked_at`, `target_key` (생성 컬럼) | 공통 5대 기기 가격 관측 이력 |
| `catalog_performance_measurements` | 409 | `model_id`, `sku_id`, `category_code`, `metric`, `evidence_kind` (`device_measured` / `chipset_reference`), `measured_value`, `protocol_key`, `observation_key`, `verification_status` | 공통 5대 기기 검증 성능 실측치 (`verified` 404 + `rejected` 5) |
| `catalog_admin_events` | 86 | `actor_user_id`, `model_id`, `sku_id`, `action`, `changes_json` | 카탈로그 관리자 변경·적재 감사 로그 |

### 3-4. 조립 PC (`PC-FIT`) · 게임 요구사양 도메인 (7개)

| 테이블 | 행 수 | 주요 컬럼 및 역할 |
|---|---:|---|
| `pc_parts` | 358 | `category` (8대 부품), `canonical_key`, `danawa_pcode`, `specs_json` (12대 호환성 스펙) |
| `pc_part_benchmarks` | 293 | `part_id`, `category`, `metric`, `evidence_kind`, `protocol_key`, `measured_value` — CPU·GPU 실측 벤치마크 |
| `pc_part_price_observations` | 231 | `part_id`, `amount_krw`, `observed_at`, `expires_at`, `seller_name`, `price_source` — 다나와 참고가 |
| `pc_builds` | 1 | `user_id`, `status`, `input_snapshot`, `parts_snapshot`, `compatibility_report`, `total_reference_krw`, `result_json` — 서버 재검증 저장 견적 |
| `games` / `game_platforms` / `game_requirements` | 25 / 43 / 65 | 인기 게임 25종의 플랫폼별 최소/권장/고사양 공식 요구 스펙 |

### 3-5. 커뮤니티 · IT 뉴스 · 관리자 운영 도메인 (13개)

| 도메인 | 테이블 (행 수) | 역할 |
|---|---|---|
| **커뮤니티 / 뉴스** | `editorial_posts` (51), `editorial_comments` (57), `editorial_comment_aliases` (53), `editorial_post_devices` (27), `editorial_post_metrics` (11), `editorial_post_views` (13), `editorial_post_recommendations` (2), `community_photos` (12) | 게시글, 익명 댓글 번호(`익명 1..N`/`작성자`), 기기 태그, 30분 조회수 중복 방지, 추천 중복 방지, 첨부 사진 메타데이터 |
| **IT 뉴스 메타/사진** | `editorial_news_metadata` (20), `editorial_news_photos` (21) | 뉴스 원문 발행일·매체·관련 기기 및 저작권 검증 사진 연결 |
| **관리자 운영** | `admin_announcements` (8), `admin_storage_documents` (1), `admin_candidate_review_history` (0) | 서비스 공지사항, 네비게이션·후보 리포트 JSONB 문서, 후보 검수 상태 전이 이력 |

---

## 4. 핵심 테이블 관계 (ER 다이어그램)

```mermaid
erDiagram
    users ||--o{ sessions : "sid_hash"
    users ||--o| profiles : "user_id"
    users ||--o{ owned_devices : "user_id"
    users ||--o{ recommendations : "user_id"
    users ||--o{ pc_builds : "user_id"

    smartphones ||--o{ smartphone_variants : "smartphone_id"
    smartphones ||--o{ smartphone_performance_measurements : "smartphone_id"
    smartphone_variants ||--o{ price_observations : "variant_id"
    smartphone_variants ||--o{ owned_devices : "variant_id"

    catalog_categories ||--o{ catalog_models : "category_code"
    catalog_models ||--o{ catalog_skus : "category_code, model_id"
    catalog_models ||--o{ catalog_price_observations : "model_id"
    catalog_models ||--o{ catalog_performance_measurements : "model_id"
    catalog_skus ||--o{ catalog_price_observations : "sku_id"

    pc_parts ||--o{ pc_part_benchmarks : "part_id"
    pc_parts ||--o{ pc_part_price_observations : "part_id"
    games ||--o{ game_platforms : "game_id"
    game_platforms ||--o{ game_requirements : "game_platform_id"
```

---

## 5. 제품군별 핵심 사양 필드 및 성능·가격 규격

### 5-1. 공통 5대 제품군 `specs_json` 핵심 필드 요약
- **태블릿 (`tablet`)**: `os`, `chipset`, `display`, `screen_inches`, `refresh_hz`, `battery_mah`, `battery_wh`, `ports`, `pen_supported`, `keyboard_supported`, `release_month`
- **노트북 (`laptop`)**: `os`, `cpu`, `gpu`, `display`, `screen_inches`, `refresh_hz`, `battery_wh`, `ports`, `release_month`
- **스마트워치 (`smartwatch`)**: `compatible_os`, `display`, `screen_inches`, `battery_hours`, `battery_mah`, `battery_condition`, `gps`, `sensors`, `water_resistance`, `release_month`
- **무선이어폰 (`earbuds`)**: `anc`, `transparency_mode`, `driver`, `codecs`, `bluetooth_version`, `battery_hours`, `case_battery_hours`, `battery_condition`, `wireless_charging`, `multipoint`, `water_resistance`, `release_month`
- **스피커 (`speaker`)**: `power_w`, `power_supply`, `audio_formats`, `battery_hours`, `battery_condition`, `bluetooth_version`, `multipairing`, `dimensions_mm`, `water_resistance`, `release_month`

### 5-2. 적재된 성능 지표 (`metric`) · 단위 (`unit`) 규격
- **스마트폰 (`smartphone_performance_measurements`)**: `cpu` (`score`), `gpu` (`score`), `camera_photo` (`score`), `camera_video` (`score`), `battery_runtime` (`minutes`)
- **공통 5대 기기 (`catalog_performance_measurements`)**: `cpu_single` (`score`), `cpu_multi` (`score`), `gpu` (`score`), `battery_runtime` (`minutes`)
- **측정 근거 구분 (`evidence_kind`)**: 실기기 직접 측정(`device_measured`)과 동일 칩셋 참고치(`chipset_reference`)를 분리 기록해 추천·비교 근거의 투명성을 유지합니다.

---

## 6. 데이터 거버넌스 · 정합성 · 보안 정책

1. **엄격한 공개 게이트**:
   - 스마트폰: `verified IS TRUE AND is_test IS FALSE` (+ 판매 채널·검수 조건)
   - 공통 5대 기기: `publication_status = 'public' AND verification_status = 'verified' AND is_test IS FALSE`
   - 조건 미충족 데이터(`pending`, `rejected`, `is_test = true`)는 공개 목록·비교·추천에서 자동 배제됩니다.
2. **성능 측정 프로토콜 격리 (`protocol_key`)**:
   - 서로 다른 벤치마크 버전·측정 환경의 점수를 혼합 비교하지 않기 위해 `protocol_key`(SHA-256)가 동일한 `verification_status = 'verified'` 데이터끼리만 비교·정규화합니다.
   - `device_measured`(실기기 측정)와 `chipset_reference`(동일 칩셋 참고치)를 `evidence_kind`로 명확히 구분합니다.
3. **가격 신선도 (`24시간 TTL`) 및 이력 보존 정책**:
   - 관측 시각(`observed_at`)과 유효기간(`expires_at`)을 기록하며, 24시간 이내 정상 관측가(`purchase_verified`)와 24시간 경과 후 유지되는 마지막 정상 관측가(`retained_observation`), 그리고 `price_source`(실측 관측가 / 다나와 참고가 / 공식 출고가)를 구분 표시합니다.
   - 최신 수집 실패 시 기존 유효 가격을 임의 삭제하지 않고 보존하며, 미확인 사양(예: Apple 공식 미공개 RAM)은 추정치를 채우지 않고 `NULL`로 유지합니다.
4. **TLS 암호화 및 RLS 보안**:
   - `backend/config/database.js`가 Supabase 접속 시 `backend/certs/prod-ca-2021.crt` 공개 CA 인증서의 SHA-256 지문과 유효기간을 자동 검증해 `ssl: { rejectUnauthorized: true, ca }`로 연결합니다.
   - Supabase 클라이언트 Data API는 비활성화되어 있으며, `public` 스키마 **36개 테이블 전체에 `ENABLE ROW LEVEL SECURITY` 적용** 및 `anon`/`authenticated` 직접 권한 회수 상태를 유지합니다.
5. **공용 DB 운영 주의사항**:
   - 공용 Supabase DB에는 이미 모든 스키마와 검증 데이터가 적재되어 있으므로, 로컬 실행 시 `npm run db:migrate -- --apply`를 재실행하거나 공용 DB 대상 쓰기 테스트를 실행하지 않습니다.
   - 자동 테스트(`npm test`)는 격리된 Mock DB를 사용하여 공용 DB를 변경하지 않습니다.
