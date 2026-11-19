# DB 및 홈페이지 이미지·가격 누락 제품 전수 조사 보고서 (검증 완료)

> **조사·검증 기준일**: 2026-11-19  
> **조사 대상**: 팀 공용 Supabase PostgreSQL 운영 DB (읽기 전용 조회) + `front/public/images` 전체 314개 파일 + 백엔드 리졸버(`backend/services/product-image-resolver.js`, `backend/routes/smartphones.js`, `backend/routes/catalog.js`) + 프론트엔드 표시 로직(`front/src/utils/deviceImages.js`, `front/src/api/unifiedCatalog.js`, `front/src/components/product/ProductCard.vue`)

---

## 1. 한눈에 보는 요약 (공개 모델 183종 / 473개 SKU·변형 기준)

DB 전체 등록 모델은 **194종**(스마트폰 55종 + 공통 카탈로그 5개 제품군 139종)이며, 이 중 홈페이지·카탈로그에 실제 공개되는 모델은 **183종 (473개 SKU·변형)**입니다.

| 제품군 | 공개 모델 | 공개 SKU/변형 | 이미지 누락 (모델) | **DB 가격 진짜 0건** | **DB엔 있으나 홈페이지·비교 미노출** | 일부 옵션 가격 누락 | 이미지+DB가격 이중 누락 |
|---|---:|---:|---:|---:|---:|---:|---:|
| **스마트폰** (`smartphone`) | 44 | 310 | **0** (0.0%) | **4** | **7** *(`[scope:exact_color]` 필터링)* | **11** *(48개 변형)* | 0 |
| **태블릿** (`tablet`) | 31 | 48 | **12** (38.7%) | **3** | **28** *(목록 API 가격 필드 없음)* | **1** *(1개 SKU)* | 1 |
| **노트북** (`laptop`) | 49 | 52 | **28** (57.1%) | **23** | **26** *(목록 API 가격 필드 없음)* | **1** *(1개 SKU)* | 11 |
| **스마트워치** (`smartwatch`) | 15 | 16 | **4** (26.7%) | **4** | **11** *(목록 API 가격 필드 없음)* | 0 | 0 |
| **무선이어폰** (`earbuds`) | 30 | 31 | **18** (60.0%) | **1** | **29** *(목록 API 가격 필드 없음)* | 0 | 0 |
| **스피커** (`speaker`) | 14 | 16 | **13** (92.9%) | **4** | **10** *(목록 API 가격 필드 없음)* | 0 | 4 |
| **합계** | **183** | **473** | **75** (41.0%) | **39** (21.3%) | **111** *(스마트폰 7 + 카탈로그 104)* | **13** | **16** |

> **교차 검증 결과 요약**
> 1. **이미지 누락 75종 (100% 검증 완료)**: `front/public/images` 전체 314개 파일(0바이트 파일 0건) 및 `user-official-renders.json`·`product-color-image-map.json`·`product-image-map.json`을 전수 대조한 결과, 75종 모두 실제 파일·매핑이 전혀 없는 순수 누락이며, 나머지 108종(스마트폰 44종 + 카탈로그 64종)은 깨진 파일 없이 정상입니다.
> 2. **DB 가격 진짜 0건은 39종**: 스마트폰 **4종** + 공통 카탈로그 5개 제품군 **35종**(비정상 상태·타 통화 포함 원시 관측치 0건 확인).
> 3. **DB에는 가격이 있는데 홈페이지/비교에서 안 보이는 모델이 111종**:
>    - **스마트폰 7종**: `price_observations`에 다나와 최저가가 저장되어 있으나, `conditions_text`가 `[scope:exact_color]`로 태깅되어 있어 `comparison=true` 조회(홈페이지·비교 화면 공통)에서 전부 필터링됩니다.
>    - **비스마트폰 5개 제품군 104종**: `catalog_price_observations`에 정상 가격이 있으나, `GET /api/catalog/:category/models` 응답에 가격 필드가 없어 홈페이지/카탈로그 카드(`ProductCard.vue`)에서는 139종 전부 `"가격 정보 확인 중"`으로 표시됩니다. (비교 화면 `/compare`에서는 SKU API를 타므로 104종 가격 정상 표시)

---

## 2. 홈페이지·API 구조적 가격 미노출 원인 (코드·데이터 3건)

1. **카탈로그 목록 API 가격 필드 부재 (104종 영향)**
   - 프론트엔드 [unifiedCatalog.js](file:///c:/Users/GONG-814-135/Desktop/MJC_Final_project-main/front/src/api/unifiedCatalog.js#L185-L193)는 `GET /api/catalog/:category/models` 응답에서 `reference_price.amount_minor` 또는 `representative_price_krw`를 읽지만, 백엔드 [catalog.js](file:///c:/Users/GONG-814-135/Desktop/MJC_Final_project-main/backend/routes/catalog.js#L57-L65)의 `modelDto`에는 가격 필드가 없습니다.
2. **스마트폰 `[scope:exact_color]` 태그로 인한 비교·홈페이지 필터링 (7종 + S25/S25+ 일부 변형 영향)**
   - [smartphones.js](file:///c:/Users/GONG-814-135/Desktop/MJC_Final_project-main/backend/routes/smartphones.js#L147-L150)는 `comparison=true` 요청 시 `color_scope !== 'capacity_common'`인 관측치를 제외합니다.
   - `Galaxy S26`, `S26+`, `S26 Ultra`, `S26 FE`, `Z Fold8`, `iPhone 17`, `iPhone 17e` 7종의 다나와 관측치가 모두 `[scope:exact_color]`로 저장되어 있어 홈페이지와 `/compare` 모두에서 가격이 누락됩니다.
   - *(추가 점검 사항)* `iPhone 17`과 `iPhone 17e`의 관측치에 동일한 다나와 `pcode`(`106746263`, `106746269`)가 중복 들어가 있어 별도 확인이 필요합니다.
3. **스마트폰 `ram_gb = NULL` 불일치로 인한 동일 용량 가격 공유 실패 (`iPhone 15/16` 시리즈 8종 영향)**
   - [smartphones.js](file:///c:/Users/GONG-814-135/Desktop/MJC_Final_project-main/backend/routes/smartphones.js#L168)의 피어 가격 공유 쿼리가 `peer_v.ram_gb = target_v.ram_gb` 조건을 사용합니다.
   - `iPhone 15/16` 시리즈의 기존 대표 색상 변형은 `ram_gb`가 `NULL`인 반면, 추가된 색상 변형은 `ram_gb`가 `6` 또는 `8`로 입력되어 있어 SQL에서 `NULL = 8`이 거짓이 되며 같은 용량의 다른 색상들이 가격을 공유받지 못합니다.

---

## 3. 카테고리별 상세 누락 목록

### 3-1. 스마트폰 (`smartphone`) — 공개 44종 / 310개 변형

- **이미지 누락**: **0종** (44종, 310개 변형 모두 대표·색상별 이미지 완비)

#### (A) DB 가격 관측치 진짜 0건 — **4종**

| 모델 ID | 브랜드 | 모델명 | 국내 모델번호 | 출시일 | 공개 변형 수 | 출고가(`launch_price_krw`) |
|---|---|---|---|---|---:|---|
| `90000116` | samsung | Galaxy A35 5G | SM-A356N | 2024-06-21 | 3 | 없음 |
| `90000121` | samsung | Galaxy A25 5G | SM-A256N | 2024-01-05 | 3 | 없음 |
| `90000132` | samsung | Galaxy A36 5G | SM-A366N | 2025-06-12 | 3 | 없음 |
| `90000138` | samsung | Galaxy A37 5G | SM-A376N | 2026-06-19 | 3 | 없음 |

#### (B) DB에 다나와 가격은 있으나 `[scope:exact_color]`로 홈페이지·비교 미노출 — **7종**

| 모델 ID | 브랜드 | 모델명 | 국내 모델번호 | DB 관측치 수 | 비고 |
|---|---|---|---|---:|---|
| `90000134` | samsung | Galaxy S26 | SM-S942N | 2 | `[scope:exact_color]` |
| `90000135` | samsung | Galaxy S26+ | SM-S947N | 2 | `[scope:exact_color]` (출고가 일부 존재) |
| `90000136` | samsung | Galaxy S26 Ultra | SM-S948N | 3 | `[scope:exact_color]` |
| `90000137` | samsung | Galaxy S26 FE | SM-S741N | 1 | `[scope:exact_color]` |
| `90000140` | samsung | Galaxy Z Fold8 | SM-F971N | 3 | `[scope:exact_color]` |
| `90000146` | apple | iPhone 17 | A3520 | 2 | `[scope:exact_color]` |
| `90000150` | apple | iPhone 17e | A3634 | 2 | `[scope:exact_color]` (`iPhone 17`과 `pcode` 중복 확인 필요) |

#### (C) 일부 변형(용량/색상) 가격 미노출 — **11종 (48개 변형)**

| 모델 ID | 브랜드 | 모델명 | 미노출 변형 / 전체 공개 변형 | 주요 원인 |
|---|---|---|---:|---|
| `90000105` | apple | iPhone 16 Pro Max | 6 / 10 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000106` | apple | iPhone 16 Pro | 6 / 11 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000107` | apple | iPhone 16 Plus | 6 / 10 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000108` | apple | iPhone 16 | 6 / 9 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000109` | apple | iPhone 15 Plus | 4 / 7 | `ram_gb` `NULL` vs `6` 불일치로 공유 실패 |
| `90000110` | apple | iPhone 15 Pro Max | 4 / 7 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000111` | apple | iPhone 15 Pro | 6 / 9 | `ram_gb` `NULL` vs `8` 불일치로 공유 실패 |
| `90000112` | apple | iPhone 15 | 5 / 7 | `ram_gb` `NULL` vs `6` 불일치로 공유 실패 |
| `90000124` | samsung | Galaxy S25 | 2 / 6 | 일부 용량 `[scope:exact_color]` 태깅 |
| `90000125` | samsung | Galaxy S25+ | 2 / 6 | 일부 용량 `[scope:exact_color]` 태깅 |
| `90000126` | samsung | Galaxy S25 Ultra | 1 / 5 | 1024GB `ram_gb` 16GB(관측치 있음) vs 12GB(관측치 없음) 분리 |

---

### 3-2. 태블릿 (`tablet`) — 공개 31종 / 48개 SKU

- **이미지 누락**: **12종** / **DB 가격 전체 누락**: **3종** / **일부 SKU 누락**: **1종** (`Galaxy Tab A9+` 1/2)

| 모델 ID | 브랜드 | 모델명 | 모델번호 | 이미지 | DB 가격 | 비고 |
|---|---|---|---|---|---|---|
| `32` | Lenovo | Lenovo Tab P11 Pro (2nd Gen) | TB-132FU | 있음 | **없음** | 가격만 누락 |
| `33` | Lenovo | Lenovo Tab M11 | TB-330FU | 있음 | **없음** | 가격만 누락 |
| `77` | Samsung | Galaxy Tab S11 | SM-X730 | **없음** | 있음 | 이미지만 누락 |
| `78` | Samsung | Galaxy Tab S11 Ultra | SM-X930 | **없음** | 있음 | 이미지만 누락 |
| `79` | Samsung | Galaxy Tab S10 FE | SM-X520 | **없음** | 있음 | 이미지만 누락 |
| `80` | Lenovo | Lenovo Idea Tab Pro 12.7 | TB373FU | **없음** | 있음 | 이미지만 누락 |
| `101` | Apple | iPad Air 11 (M4) | A3459 | **없음** | 있음 | 이미지만 누락 |
| `102` | Apple | iPad Air 13 (M4) | A3461 | **없음** | 있음 | 이미지만 누락 |
| `103` | Apple | iPad Pro 11 (M5) | A3357 | **없음** | 있음 | 이미지만 누락 |
| `104` | Apple | iPad Pro 13 (M5) | A3360 | **없음** | 있음 | 이미지만 누락 |
| `108` | Samsung | Galaxy Tab A9+ | SM-X210 | **없음** | **일부 없음 (1/2)** | 이미지 누락 + SKU 일부 가격 누락 |
| `120` | Samsung | Galaxy Tab S10 FE+ | SM-X620 | **없음** | 있음 | 이미지만 누락 |
| `125` | Samsung | Galaxy Tab S10 Lite | SM-X400 | **없음** | 있음 | 이미지만 누락 |
| `133` | Lenovo | Lenovo Tab Plus | TB351FU | **없음** | **없음** | **이중 누락** |

---

### 3-3. 노트북 (`laptop`) — 공개 49종 / 52개 SKU

- **이미지 누락**: **28종** / **DB 가격 전체 누락**: **23종** / **일부 SKU 누락**: **1종** (`MacBook Air 13 (M5)` 1/2) / **이중 누락**: **11종**

| 모델 ID | 브랜드 | 모델명 | 모델번호 | 이미지 | DB 가격 | 비고 |
|---|---|---|---|---|---|---|
| `2` | Apple | MacBook Air 13 (M5) | A3449 | 있음 | **일부 없음 (1/2)** | SKU 일부 가격 누락 |
| `34` | Apple | MacBook Pro 16 (M3 Max) | A2991 | 있음 | **없음** | 가격만 누락 |
| `35` | Apple | MacBook Pro 14 (M3 Pro) | A2992 | 있음 | **없음** | 가격만 누락 |
| `39` | Samsung | Galaxy Book4 Ultra | NT960XGL-X94A | 있음 | **없음** | 가격만 누락 |
| `41` | Samsung | Galaxy Book4 Pro 14 | NT940XGK-K51A | 있음 | **없음** | 가격만 누락 |
| `42` | Samsung | Galaxy Book4 360 | NT750QGK-K71A | 있음 | **없음** | 가격만 누락 |
| `47` | LG | LG UltraGear 17 게이밍 | 17G90Q-BA76K | 있음 | **없음** | 가격만 누락 |
| `48` | Lenovo | ThinkPad X1 Carbon Gen 12 | 21KC002LKR | 있음 | **없음** | 가격만 누락 |
| `49` | Lenovo | Legion Pro 7i Gen 9 | 16IRX9H-83DE | 있음 | **없음** | 가격만 누락 |
| `50` | Lenovo | Yoga Slim 7i Aura Edition | 15ILL9-83HM | 있음 | **없음** | 가격만 누락 |
| `51` | ASUS | ROG Zephyrus G16 (2024) | GU605MZ-QR064W | 있음 | **없음** | 가격만 누락 |
| `52` | ASUS | Zenbook 14 OLED (2024) | UX3405MA-QD346W | 있음 | **없음** | 가격만 누락 |
| `53` | ASUS | TUF Gaming A15 (2023) | FA507NV-LP013 | 있음 | **없음** | 가격만 누락 |
| `65` | Apple | MacBook Air 13 (M4) | A3240 | **없음** | **없음** | **이중 누락** |
| `66` | Apple | MacBook Air 15 (M4) | A3241 | **없음** | 있음 | 이미지만 누락 |
| `67` | Apple | MacBook Pro 14 (M4) | A3112 | **없음** | **없음** | **이중 누락** |
| `68` | Apple | MacBook Pro 14 (M4 Pro) | A3401 | **없음** | **없음** | **이중 누락** |
| `69` | Apple | MacBook Pro 14 (M4 Max) | A3185 | **없음** | **없음** | **이중 누락** |
| `70` | Apple | MacBook Pro 16 (M4 Pro) | A3403 | **없음** | 있음 | 이미지만 누락 |
| `71` | Apple | MacBook Pro 16 (M4 Max) | A3186 | **없음** | 있음 | 이미지만 누락 |
| `72` | Samsung | Galaxy Book5 Pro 16 | NT960XHA-KC71G | **없음** | 있음 | 이미지만 누락 |
| `73` | Samsung | Galaxy Book5 Pro 360 | NT960QHA-KC71S | **없음** | 있음 | 이미지만 누락 |
| `74` | LG | LG gram Pro AI 16 (2026) | 16Z95U-GS5WK | **없음** | 있음 | 이미지만 누락 |
| `75` | LG | LG 울트라PC 15 | 15U50T-GA5HK | **없음** | **없음** | **이중 누락** |
| `76` | ASUS | ASUS ROG Zephyrus G14 | GA403GM-SY136W | **없음** | 있음 | 이미지만 누락 |
| `93` | Apple | MacBook Pro 14 (M5) | A3434 | **없음** | 있음 | 이미지만 누락 |
| `94` | Samsung | Galaxy Book5 Pro 14 | NT940XHA-KC51G | **없음** | 있음 | 이미지만 누락 |
| `95` | Samsung | Galaxy Book6 Pro 16 | NT960XJG-KC51G | **없음** | 있음 | 이미지만 누락 |
| `96` | ASUS | ASUS Zenbook S 14 | UX5406SA-PV153W | **없음** | 있음 | 이미지만 누락 |
| `97` | ASUS | ASUS TUF Gaming A14 | FA401UV-RG025 | **없음** | 있음 | 이미지만 누락 |
| `105` | Apple | MacBook Air 15 (M5) | A3448 | **없음** | 있음 | 이미지만 누락 |
| `113` | Acer | Acer Swift Go 14 | SFG14-73-52V6 | **없음** | **없음** | **이중 누락** |
| `118` | Dell | Dell XPS 13 (9340) | XPS-9340 | **없음** | **없음** | **이중 누락** |
| `119` | MSI | MSI Prestige 16 AI+ (C3M) | C3MG-004XKR | **없음** | **없음** | **이중 누락** |
| `128` | LG | LG gram Pro 16 (2025) | 16Z90TP-KA5WK | **없음** | 있음 | 이미지만 누락 |
| `129` | LG | LG gram 17 (2025) | 17Z90T | **없음** | **없음** | **이중 누락** |
| `130` | LG | LG gram 15 (2025) | 15Z90T | **없음** | 있음 | 이미지만 누락 |
| `131` | LG | LG gram 14 (2025) | 14Z90T | **없음** | **없음** | **이중 누락** |
| `132` | HP | HP Victus 16 | 16-r0094TX | **없음** | 있음 | 이미지만 누락 |
| `136` | HP | HP OMEN 16 | 16-am0261TX | **없음** | 있음 | 이미지만 누락 |
| `139` | Lenovo | Lenovo Legion 5i Gen 11 | 83RW004NKR | **없음** | **없음** | **이중 누락** |

---

### 3-4. 스마트워치 (`smartwatch`) — 공개 15종 / 16개 SKU

- **이미지 누락**: **4종** / **DB 가격 전체 누락**: **4종** (5개 SKU) / **이중 누락**: **0종**

| 모델 ID | 브랜드 | 모델명 | 모델번호 | 이미지 | DB 가격 | 비고 |
|---|---|---|---|---|---|---|
| `3` | Samsung | Galaxy Watch7 Bluetooth 40 mm | SM-L300 | 있음 | **없음** | 가격만 누락 (2개 SKU) |
| `23` | Apple | Apple Watch Ultra 2 49mm | A2986 | 있음 | **없음** | 가격만 누락 |
| `26` | Samsung | Galaxy Watch7 44mm | SM-L310 | 있음 | **없음** | 가격만 누락 |
| `28` | Samsung | Galaxy Watch FE 40mm | SM-R861 | 있음 | **없음** | 가격만 누락 |
| `81` | Samsung | Galaxy Watch8 40mm | SM-L320 | **없음** | 있음 | 이미지만 누락 |
| `82` | Samsung | Galaxy Watch8 Classic 46mm | SM-L500 | **없음** | 있음 | 이미지만 누락 |
| `109` | Samsung | Galaxy Watch9 40mm | SM-L340 | **없음** | 있음 | 이미지만 누락 |
| `110` | Samsung | Galaxy Watch9 44mm | SM-L350 | **없음** | 있음 | 이미지만 누락 |

---

### 3-5. 무선이어폰 (`earbuds`) — 공개 30종 / 31개 SKU

- **이미지 누락**: **18종** / **DB 가격 전체 누락**: **1종** / **이중 누락**: **0종**

| 모델 ID | 브랜드 | 모델명 | 모델번호 | 이미지 | DB 가격 | 비고 |
|---|---|---|---|---|---|---|
| `58` | Samsung | Galaxy Buds FE (가성비 ANC) | SM-R400 | 있음 | **없음** | 가격만 누락 |
| `83` | Samsung | Galaxy Buds4 Pro | SM-R640 | **없음** | 있음 | 이미지만 누락 |
| `84` | Sennheiser | Sennheiser Accentum True Wireless | ACCENTUM-TW | **없음** | 있음 | 이미지만 누락 |
| `98` | Apple | AirPods Pro 3 | A3063 | **없음** | 있음 | 이미지만 누락 |
| `107` | Samsung | Galaxy Buds4 | SM-R540 | **없음** | 있음 | 이미지만 누락 |
| `111` | JBL | JBL Tour Pro 3 | JBLTOURPRO3 | **없음** | 있음 | 이미지만 누락 |
| `114` | JBL | JBL Live Beam 3 | JBLLIVEBEAM3 | **없음** | 있음 | 이미지만 누락 |
| `115` | JBL | JBL Tune Buds 2 | JBLTUNEBUDS2 | **없음** | 있음 | 이미지만 누락 |
| `116` | JBL | JBL Tune Beam 2 | JBLTUNEBEAM2 | **없음** | 있음 | 이미지만 누락 |
| `117` | Sennheiser | Sennheiser Momentum Sport | MOMENTUM-SPORT | **없음** | 있음 | 이미지만 누락 |
| `121` | Samsung | Galaxy Buds3 FE | SM-R420 | **없음** | 있음 | 이미지만 누락 |
| `122` | Sony | Sony WF-1000XM6 | WF-1000XM6 | **없음** | 있음 | 이미지만 누락 |
| `123` | Sony | Sony LinkBuds Fit | WF-LS910N | **없음** | 있음 | 이미지만 누락 |
| `124` | Sony | Sony LinkBuds Open | WF-L910 | **없음** | 있음 | 이미지만 누락 |
| `126` | Sony | Sony WF-C710N | WF-C710N | **없음** | 있음 | 이미지만 누락 |
| `127` | Sony | Sony WF-C510 | WF-C510 | **없음** | 있음 | 이미지만 누락 |
| `134` | Bose | Bose Ultra Open Earbuds | BOSE-ULTRA-OPEN-EB | **없음** | 있음 | 이미지만 누락 |
| `137` | Bose | Bose QuietComfort Ultra Earbuds (2nd Gen) | 441408 | **없음** | 있음 | 이미지만 누락 |
| `138` | LG | LG xboom Buds | xboom Buds | **없음** | 있음 | 이미지만 누락 |

---

### 3-6. 스피커 (`speaker`) — 공개 14종 / 16개 SKU

- **이미지 누락**: **13종** (14종 중 1종만 이미지 존재) / **DB 가격 전체 누락**: **4종** / **이중 누락**: **4종**

| 모델 ID | 브랜드 | 모델명 | 모델번호 | 이미지 | DB 가격 | 비고 |
|---|---|---|---|---|---|---|
| `85` | JBL | JBL Charge 6 | CHARGE6 | **없음** | 있음 | 이미지만 누락 |
| `86` | JBL | JBL Xtreme 4 | JBLXTREME4BLKAS | **없음** | **없음** | **이중 누락** |
| `87` | JBL | JBL Clip 5 | JBLCLIP5 | **없음** | 있음 | 이미지만 누락 |
| `88` | JBL | JBL Pulse 5 | JBLPULSE5 | **없음** | **없음** | **이중 누락** |
| `89` | JBL | JBL Boombox 3 | JBLBOOMBOX3 | **없음** | **없음** | **이중 누락** |
| `90` | JBL | JBL Authentics 300 | JBLAUTH300 | **없음** | 있음 | 이미지만 누락 |
| `91` | LG | LG xboom Bounce | BOUNCE | **없음** | 있음 | 이미지만 누락 |
| `92` | LG | LG xboom Grab | GRAB.AKORBK | **없음** | 있음 | 이미지만 누락 |
| `99` | Harman Kardon | Harman Kardon Onyx Studio 9 | HK-ONYX-STUDIO-9 | **없음** | 있음 | 이미지만 누락 |
| `100` | Harman Kardon | Harman Kardon Go + Play 3 | HK-GO-PLAY-3 | **없음** | 있음 | 이미지만 누락 |
| `106` | Sony | Sony ULT FIELD 7 | SRS-ULT70 | **없음** | **없음** | **이중 누락** |
| `112` | JBL | JBL Go 4 | JBLGO4 | **없음** | 있음 | 이미지만 누락 |
| `135` | LG | LG xboom Stage 301 | STAGE301 | **없음** | 있음 | 이미지만 누락 |

---

## 4. 참고: DB 비공개 스마트폰 (11종)

`smartphones` 테이블에는 등록되어 있으나 공개 조건(`publication.sql`)을 충족하지 않아 홈페이지·API에 노출되지 않는 모델 11종입니다. (모두 `price_observations` 0건)

- **Samsung (9종)**: `Galaxy Buddy3`, `Galaxy Quantum5`, `Galaxy Quantum6`, `Galaxy Buddy5`, `Galaxy Jump5`, `Galaxy Wide9`, `Galaxy Quantum7` *(모델·변형은 `verified: true`이나 공개 상태 비공개)*, `Galaxy Z Fold Special Edition`, `Galaxy Z TriFold` *(`verified: false`)*
- **Apple (2종)**: `iPhone 17 Pro`, `iPhone 17 Pro Max` *(`verified: false`)*

---

## 5. 우선 보완 권장 순서

1. **[최우선 / 코드 수정 1건]** `GET /api/catalog/:category/models` 응답에 대표 최저가(`representative_price_krw` 또는 `reference_price`) 포함 → **즉시 104개 비스마트폰 모델의 홈페이지/카탈로그 카드 가격이 정상 노출됨**
2. **[스마트폰 가격 공유/스코프 정리]**
   - `Galaxy S26` 시리즈·`Z Fold8`·`iPhone 17/17e` **7종** 및 `Galaxy S25/S25+`의 `[scope:exact_color]` 관측치를 `[scope:capacity_common]` 정책에 맞게 정리 (`iPhone 17`/`17e` 중복 `pcode`도 점검)
   - `iPhone 15/16` 시리즈 **8종**의 `ram_gb IS NULL` 불일치 정리 또는 피어 공유 쿼리 보완(`ram_gb IS NOT DISTINCT FROM` 또는 데이터 정규화)
3. **[이미지 보완]** `backend/data/product-image-map.json` 및 `front/public/images/products/`에 누락된 **75종** 이미지 추가 (스피커 13 → 이어버드 18 → 노트북 28 → 태블릿 12 → 스마트워치 4)
4. **[DB 가격 신규 수집]** 원시 관측치가 진짜 0건인 **39종** (노트북 23종, 스마트폰 4종, 스마트워치 4종, 스피커 4종, 태블릿 3종, 이어버드 1종) + 일부 SKU 누락 2종(`Galaxy Tab A9+`, `MacBook Air 13 (M5)`) 가격 보완
