# 기기로움 (Kikirowum) — 전 제품군 DB 및 실측 성능 현황 정리 (`2026-11-19`)

> **기준 일시**: 2026-11-19 21:00 KST  
> **검증 대상**: 공용 Supabase PostgreSQL DB + 최신 백엔드 추천·비교·업그레이드 엔진  
> **원칙**: 신규 모델/SKU 생성 없음, 기존 운영 코드·스키마·기존 MD 무수정, 실측·정가 원칙 검증 데이터만 `INSERT`

---

## 1. 전 제품군 DB 현황 요약

> `is_test = false` 기준 실제 서비스 대상 모델만 집계하였으며, 테스트/더미 모델(`0`건) 및 미검증(`pending`) 실측 행(`0`건)은 제외/없는 상태를 확인했습니다.

| 제품군 (`category_code`) | 총 모델 수 | 공개/승인 모델 | SKU / 옵션 수 | 가격 보유 모델 *(비고)* | 실측 성능 보유 모델 | 실측 커버리지 | 가격+실측 동시 보유 | 실측 DB 행 수 | 고유 프로토콜 수 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **smartphone** | 55 | 51 *(pending 4)* | 354 *(승인 329)* | 42 *(활성 TTL>NOW: 2)* | **37** | **67.3%** | 37 *(저장 기준)* | **167** | 8 |
| **tablet** | 31 | 31 | 48 | 28 *(44 target)* | **25** | **80.6%** | **24** (77.4%) | **94** | 5 |
| **laptop** | 49 | 49 | 52 | 28 *(31 target)* | **20** | **40.8%** | **14** (28.6%) | **106** | 16 |
| **earbuds** | 30 | 30 | 31 | 29 *(30 target)* | **25** | **83.3%** | **24** (80.0%) | **25** | 2 |
| **smartwatch** | 15 | 15 | 16 | 13 *(14 target)* | **3** | **20.0%** | **3** (20.0%) | **3** | 2 |
| **speaker** | 14 | 14 | 16 | 10 *(12 target)* | **3** | **21.4%** | **3** (21.4%) | **3** | 1 |
| **전체 합계** | **194** | **190** | **517** | **150** *(유효 TTL 유의)* | **113** | **58.2%** | **105** *(저장 기준)* | **398** | **34** |

### DB 무결성 검증 결과 (Live PostgreSQL Query)
- **`observation_key` 고유성**: `smartphone_performance_measurements` **167 / 167** (`중복 0`), `catalog_performance_measurements` **231 / 231** (`중복 0`)
- **외래키 / 참조 무결성**: 스마트폰·카탈로그 모델 고아 행 `0`, 카탈로그 `sku_id` 불일치/고아 행 `0`
- **값/날짜 제약**: `measured_value <= 0` 행 `0`, `checked_on < measured_on` 행 `0`, `verification_status != 'verified'` 행 `0`

---

## 2. 제품군별 상세 현황

### 2.1 스마트폰 (`smartphone`)
- **카탈로그/가격 현황**:
  - `smartphones` 총 **55종** (`verified=true` **51종**, `verified=false / pending` **4종**: `iPhone 17 Pro`, `iPhone 17 Pro Max`, `Galaxy Z Fold Special Edition`, `Galaxy Z TriFold`)
  - `GET /api/catalog/categories` 노출 공개 모델: **44종** (`publication.sql` 기준)
  - **가격 관측 주의사항 (`price_observations`)**: 총 42종(95개 옵션)에 다나와 수집 이력이 존재하나, 24시간 TTL(`expires_at`) 구조로 인해 `2026-11-19 21:00 KST` 기준 `expires_at > NOW()` 활성 가격은 **2종**(`Galaxy A36 5G`, `Galaxy A37 5G`, `max_expires_at = 2026-11-20T10:16:46Z`)이며 나머지 40종은 `expires_at`이 만료(2026-11-13 ~ 2026-11-18 수집분)된 상태입니다.
- **실측 성능 현황 (`167`행, `37`종 보유)**:
  - **5대 지표 완비 (28종)**: `cpu`, `gpu`, `battery_runtime`, `camera_photo`, `camera_video`
  - **3지표 보유 (9종 — DXOMARK 미등재/미측정)**: `iPhone 16 Plus`, `Galaxy S25`, `Galaxy S25+`, `Galaxy A36 5G`, `Galaxy A17 LTE`, `Galaxy Z Fold8 Ultra`, `Galaxy Z Fold8`, `iPhone 16e`, `iPhone 17e`
  - **미측정 (18종)**: 국내 전용 파생형(`Quantum5/6/7`, `Buddy3/5`, `Jump5`, `Wide9`), 미출시/신규 차세대(`iPhone 18 Pro Max`, `iPhone Duo`, `Galaxy S26+`, `S26 FE`, `Z Flip7 FE`, `Z Flip8`), Notebookcheck 리뷰 부재 단말(`Galaxy A37 5G` 뉴스 프리뷰만 존재), 및 `pending` 4종(`iPhone 17 Pro / Pro Max` 등은 실측·가격 존재하나 DB `verified=false`로 보류)
- **등록 프로토콜 분포**:

| 지표 (`metric`) | 벤치마크 (`method_name`) | 버전 (`method_version`) | 출처 (`source_name`) | 행 수(모델 수) |
|---|---|---|---|---:|
| `cpu` | Geekbench 6 Multi-Core | `6.7` / `6.0` | Notebookcheck | 36 / 1 |
| `gpu` | 3DMark Wild Life Extreme | `Offscreen 2160p` | Notebookcheck | 37 |
| `battery_runtime` | Notebookcheck WiFi Websurfing | `v1.3` | Notebookcheck | 37 |
| `camera_photo` | DXOMARK Camera Photo Sub-score | `Camera v5` / `Camera v6` | DXOMARK | 19 / 9 |
| `camera_video` | DXOMARK Camera Video Sub-score | `Camera v5` / `Camera v6` | DXOMARK | 19 / 9 |

> `sustained` 항목은 Notebookcheck 스마트폰 리뷰가 `%` 안정성만 제공하고 `score`/`fps`를 공표하지 않아 [`smartphone-performance.js`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/services/smartphone-performance.js) 규격에 따라 임의 변환·등록하지 않았습니다.

---

### 2.2 태블릿 (`tablet`)
- **카탈로그/가격 현황**: `31`종 (`48`개 SKU), 가격 보유 `28`종 (미보유 `3`종: `Tab P11 Pro 2세대`, `Tab M11`, `Tab Plus TB351FU` — 다나와 매칭 시 `Tab Plus`는 `Yoga Tab Plus` 모델 오매칭으로 거절)
- **실측 성능 현황 (`94`행, `25`종 / `80.6%`)**:
  - **4지표 완비 (22종)**: `cpu_single`, `cpu_multi`, `gpu`, `battery_runtime` (Apple 계열 `metal` 8종, Android 계열 `vulkan` 14종)
  - **2지표 보유 (3종)**: `Galaxy Tab S9` · `Galaxy Tab S9+` (`gpu`, `battery_runtime` — GB 5.5만 존재해 GB 6.7과 미혼합), `Lenovo Tab P12 Pro` (`gpu=1232`, `battery_runtime=627분` — 동일 사유)
  - **미측정 (6종)**: `Tab P11 Pro (2nd Gen)` (TB-132FU), `Idea Tab Pro 12.7` (TB373FU), `iPad Air 13 (M4)` (A3461), `iPad Pro 11 (M5)` (A3357 — Notebookcheck 리뷰는 10코어/16GB/1TB 사양으로 DB 12GB/256GB와 코어/RAM 상이해 제외), `iPad Pro 13 (M5)` (A3360), `Tab Plus` (TB351FU)

---

### 2.3 노트북 (`laptop`)
- **카탈로그/가격 현황**: `49`종 (`52`개 SKU), 가격 보유 `28`종 (미보유 `21`종 — 다나와 품절·희소 프리미엄 155~284% 매물 거절)
- **실측 성능 현황 (`106`행, `20`종 / `40.8%`)**:
  - **지표 보유 분포**: 4지표(`cpu_single`, `cpu_multi`, `gpu`, `battery_runtime`) **16종**, 3지표 **3종**, 2지표 **1종**, 미측정 **29종**
  - **프로토콜 분리 현황 (`16`개 `protocol_key`)**:
    - CPU: `Cinebench R24 Single/Multi` (`Notebookcheck` 13~14종, `Profesional Review` 2종, `IT Inven` 1종), `Geekbench 6 Single/Multi` (`Notebookcheck v6.7` 16종, `IT Inven v6.3.0` 1종)
    - GPU: `3DMark Time Spy Graphics (dx12)` (`Notebookcheck` 7종, `IT Inven` 1종), `3DMark Wild Life Extreme (metal)` (`Notebookcheck` 4종), `Geekbench 6 GPU Metal (metal)` (`Notebookcheck v6.7` 10종)
    - 배터리: `Notebookcheck WiFi Websurfing v1.3` (`16`종), `UL Procyon Office + BatteryMon 2026` (`1`종)
  - **주요 미측정 사유**: `Galaxy Book5/Book6`, `LG gram/울트라PC` 국내 전용 모델(`NT960XHA`, `14Z90S`, `16Z90S` 등)의 동일 CPU/RAM 해외 벤치마크 리뷰 부재 및 `MBP 14 M3 Pro (11코어 vs DB 12코어)`, `MBP 16 M4 Max (48GB vs DB 36GB)`, `MBA 15 M5 (32GB vs DB 16GB)`, `MBA 13 M3 (16GB/10코어 vs DB 8GB/8코어)`, `Book5 Pro 360 (226V vs DB 256V)` 등 하위 구성 불일치 엄격 제외

---

### 2.4 무선이어폰 (`earbuds`)
- **카탈로그/가격 현황**: `30`종 (`31`개 SKU), 가격 보유 **29종** (미보유 `1`종: `Galaxy Buds FE` — 다나와 리퍼/해외구매만 검색됨)
- **실측 성능 현황 (`25`행, `25`종 / `83.3%`, SoundGuys `75dB SPL`)**:
  - `SoundGuys Standardized Battery Test (ANC On)` (**20종**): `Buds3`, `Buds3 Pro`, `Buds3 FE`, `Buds FE`, `Buds2 Pro`, `Buds4`, `Buds4 Pro`, `AirPods Pro 2`, `AirPods Pro 3`, `WF-1000XM5`, `WF-1000XM6`, `LinkBuds S`, `LinkBuds Fit`, `WF-C710N`, `Tour Pro 3`, `Live Beam 3`, `MTW4`, `Momentum Sport`, `QC Ultra Earbuds`, `QC Ultra Earbuds (2nd Gen)`
  - `SoundGuys Standardized Battery Test (ANC Off / Open-fit)` (**5종**): `AirPods 4 (일반)`, `AirPods 4 (ANC)` *(SoundGuys ANC Off 시험 조건 명시)*, `LinkBuds Open`, `WF-C510`, `Ultra Open Earbuds`
  - **미측정 (`5`종)**: `Bose QC Earbuds (2024)` (SoundGuys 시험 진행 중 표기), `Sennheiser Accentum TW` (시험 미완료), `JBL Tune Buds 2`, `JBL Tune Beam 2`, `LG xboom Buds`
  - `anc_attenuation`(dB): SoundGuys가 리뷰별로 서로 다른 주파수 대역(`200Hz`, `1kHz+` 등)을 표기하고 RTINGS 전체 감쇄(dB)는 유료 페이월이어서 프로토콜 오염 방지를 위해 미등록

---

### 2.5 스마트워치 (`smartwatch`) & 스피커 (`speaker`)
- **스마트워치 (`smartwatch`, 15종 / 가격 13종 / 실측 3종 = `20.0%`)**:
  - 실측 보유 3종: `Apple Watch Ultra 2 49mm` (`3600`분, LTE Paired), `Galaxy Watch Ultra 47mm` (`2880`분, LTE Paired), `Galaxy Watch8 Classic 46mm` (`1980`분, BT)
  - 미측정 12종: 제조사 공식 표기(18h/24h 등) 및 범위 표기(`40~50% 소모`)만 존재하고 Notebookcheck 실측 시·분 수치가 없는 모델 제외
- **스피커 (`speaker`, 14종 / 가격 10종 / 실측 3종 = `21.4%`)**:
  - 실측 보유 3종: `JBL Flip 7` (`376`분), `JBL Charge 6` (`795`분), `LG xboom Grab` (`577`분) — SoundGuys `80dB SPL @ 1m` 실측
  - 미측정 11종: `JBL Go 4`, `Clip 5`, `Xtreme 4`, `Boombox 3`, `Pulse 5`, `Sony ULT FIELD 7` 등은 SoundGuys 리뷰에 제조사 스펙(7h/12h/24h/30h)만 게재되어 실측 제외

---

## 3. 종합 기능 및 코드 검증 결과 (`2026-11-19` 최종 적재 이후 재실행)

### 3.1 백엔드 테스트 스위트 (`node --test`)
`smartphone-performance.test.js`, `catalog-performance-comparison.test.js`, `catalog-recommendation.test.js`, `catalog-upgrade.test.js`, `recommendation.test.js`, `upgrade.test.js` 6개 파일 실행 결과:
- **결과**: `32`개 중 **29 pass, 0 fail, 3 skip**
- *(참고: `skip` 3건은 `RUN_LIVE_DB_TESTS` 등 환경변수 가드에 의해 기본 단위테스트 실행 시 건너뛰는 케이스이며, 아래 3.2에서 실제 공용 Supabase DB를 대상으로 별도 검증을 완료했습니다.)*

### 3.2 실제 Supabase DB + HTTP API / 엔진 연동 검증 (Pass)
1. **데이터 적재 멱등성 (Idempotency)**:
   - [`import-smartphone-performance.js`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/scripts/import-smartphone-performance.js) (`--file=data/smartphone-performance-supplement2-2026-11-19.json`) → `ready_to_insert: 0`, `skipped_duplicates: 20`, `validation_errors: 0`
   - [`import-catalog-performance.js`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/scripts/import-catalog-performance.js) (`--file=data/catalog-performance-supplement4-2026-11-19.json`) → `ready_to_insert: 0`, `skipped_duplicates: 23`, `validation_errors: 0`
2. **Express HTTP 비교/카탈로그 API 실동작 (`200 OK`)**:
   - `GET /api/catalog/categories` → 6개 카테고리 카운트 정상 반환 (`smartphone: 44`, `tablet: 31`, `laptop: 49`, `smartwatch: 15`, `earbuds: 30`, `speaker: 14`)
   - `GET /api/catalog/smartphone/compare?items=90000106:90000477,90000118:90000516` → **`200 OK`**, `5`개 프로토콜 비교 (`cpu`, `gpu`, `battery_runtime`, `camera_photo v5`, `camera_video v5`)
   - `GET /api/catalog/tablet/compare?items=101:121,30:43` → **`200 OK`**, 동일 프로토콜 `3`종 비교 + `metal` vs `vulkan` 교차 비교 차단(`not_comparable`)
   - `GET /api/catalog/earbuds/compare?items=64:77,107:130` → **`200 OK`**, `ANC On` 동일 프로토콜 `1`종 비교 (`a_leads`)
   - `GET /api/catalog/earbuds/compare?items=55:68,107:130` → **`200 OK`**, `ANC Off` vs `ANC On` 교차 비교 차단 (`perfProtocols=0`, `not_comparable`)
   - `GET /api/catalog/laptop/compare?items=48:61,50:63` → **`200 OK`**, `4`개 프로토콜 비교
   - `GET /api/catalog/smartwatch/compare?items=23:36,25:38` → **`200 OK`**, `1`개 프로토콜 비교
   - `GET /api/catalog/speaker/compare?items=5:9,85:103` → **`200 OK`**, `1`개 프로토콜 비교
3. **추천·업그레이드 엔진 점수 계산 검증**:
   - [`rankCatalogCandidates`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/services/catalog-recommendation-engine.js): 5개 공통 카탈로그 전 제품군 `status = "recommend"` 정상 반환 (`tablet` 48후보/`94`성능행, `earbuds` 31후보/`25`성능행, `laptop` 52후보/`106`성능행, `smartwatch` 16후보/`3`성능행, `speaker` 16후보/`3`성능행)
   - [`comparableScores`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/services/smartphone-performance.js#L161-L181): `Camera v6` 7종(`Galaxy S25 Edge`, `Z Fold7`, `Z Flip7`, `S26`, `iPhone 17`, `iPhone Air`, `iPhone 18 Pro`) 대상 5지표 완비 비교 점수 정상 산출 (`0.7397 ~ 0.9973`)
   - [`compareMeasurements`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/services/smartphone-performance.js) & [`compareCatalogOwnedAndCandidate`](file:///Users/ijaehyeog/Desktop/final_project_team/backend/services/catalog-upgrade-advisor.js): `iPhone 15 Pro → 16 Pro` 5지표 향상률 정상 산출, `Z Fold6 → Z Fold7` `Camera v5/v6` 안전 분리 확인, `Tab M11 → Tab S11 Ultra` 업그레이드 판단 정상 동작 확인

---

## 4. 관련 산출물 파일 (Git 업로드 대상 참고)

- **신규 데이터셋 (`backend/data/`)**:
  - `smartphone-performance-2026-11-19.json`, `smartphone-performance-supplement-2026-11-19.json`, `smartphone-performance-supplement2-2026-11-19.json`, `smartphone-prices-supplement-2026-11-19.json`
  - `catalog-performance-staged-2026-11-19.json`, `catalog-performance-supplement-2026-11-19.json`, `catalog-performance-supplement2-2026-11-19.json`, `catalog-performance-supplement3-2026-11-19.json`, `catalog-performance-windows-2026-11-19.json`, `catalog-performance-supplement4-2026-11-19.json`
- **적재 스크립트 (`backend/scripts/`)**:
  - `import-smartphone-performance.js`, `import-catalog-performance.js`, `import-smartphone-prices-supplement.js`
- **현황 정리 문서 (`docs/`)**:
  - `PERFORMANCE_DB_STATUS_2026_11_19.md` *(본 문서)*
