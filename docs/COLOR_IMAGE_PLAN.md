# 색상별 공식 기기 이미지 전환 기능 기획서

작성일: 2026-11-17  
대상 프로젝트: `E:\MJC_Final_project` (`backend` + `front`)

---

## 1. 목표 및 기대 효과

- **사용자 경험 목표**: 삼성/애플 공식 스토어처럼 제품 비교(`/compare`) 및 상세 탐색(`/products`)에서 **색상 옵션을 클릭하는 즉시 해당 색상의 공식 제품 이미지로 전환**되도록 구현한다.
- **범위**:
  - 1차 핵심 대상: **공개 스마트폰 44종** (`smartphones` + `smartphone_variants` 기준 **167개 모델×색상 조합**)
  - 2차 확장 대상: **기타 카탈로그 64종** 중 **다중 색상 보유 11개 모델**(Galaxy Buds3, MacBook Air 13 M5, Galaxy Watch7 40mm, JBL Flip 7, Galaxy Tab S10 Ultra/+, Tab S9 FE/Ultra, iPad Air 13 M2, iPad mini A17 Pro, iPad Pro 13 M4 — 총 **75개 모델×색상 조합**)
  - 전체 공개 카탈로그 108종 기준 총 **242개 모델×색상 조합** 중 1차로 스마트폰 전 종(167조합) + 다중색상 카탈로그 11종(22조합) 우선 적용.

---

## 2. 현재 구조 진단 (왜 색상을 눌러도 이미지가 그대로인가?)

현재 코드베이스 점검 결과, 색상 선택 UI와 이미지 매칭 사이에 아래 **4가지 단절**이 존재한다.

1. **백엔드 이미지 리졸버가 색상을 받지 않음**
   - `backend/services/product-image-resolver.js`의 `resolveProductImageUrl({ category, brand, model_number, model_name })`에 `color` 인자가 없다.
   - `backend/data/product-image-map.json` 역시 `byModelCode` / `byBrandModel` 기준 **모델당 단일 대표 이미지 1개**만 매핑하고 있다.
2. **프론트 `deviceImages.js`의 색상별 매니페스트 커버리지 부족**
   - `front/src/utils/deviceImages.js`는 Priority 1(`user-official-renders.json`) → Priority 2(`DEVICE_MODEL_IMAGE_MANIFEST`) → Priority 3(`MODEL_REFERENCE_IMAGE_MANIFEST` / `product.image_url`) 순서로 해석한다.
   - 실제로 `SpecComparison.vue`의 `onSelectColor()` + `productImageUrl()` + `imageTrackKey()`는 색상 변경 시 URL 변경을 이미 감지하도록 작성되어 있으나,
   - Priority 1(`front/src/data/user-official-renders.json`)의 `entries`가 비어 있고, Priority 2(`DEVICE_MODEL_IMAGE_MANIFEST`)에는 **삼성 4개 모델 7개 색상**만 등록되어 있어, 나머지 모델은 모두 **색상을 무시하는 Priority 3 대표 이미지**로 떨어진다.
3. **비교 페이지(기타 카테고리) `CatalogComparison.vue`가 색상별 SKU 이미지를 못 받음**
   - `CatalogComparison.vue:236-241`의 `imageUrl(slot, index)`는 `selectedSku(slot)?.image_url || modelFor(slot)?.image_url`를 읽는다.
   - 그러나 `backend/routes/catalog.js`의 `skuDto()`(`62-70행`)에는 `image_url` 필드가 포함되어 있지 않아 항상 `modelFor(slot).image_url`(단일 대표 이미지)만 표시된다.
4. **이미지 전처리 스크립트의 환경 의존성**
   - `front/scripts/process-official-renders.mjs`는 `backend/data/normalized-smartphones.json`(정적 JSON)만 참조하며, 배경 제거를 위해 Python `PIL(Pillow)`을 호출하나 현재 실행 환경에는 `PIL`이 설치되어 있지 않다.
   - 반면 Samsung 공식 스토어 CDN(`images.samsung.com/kdp/goods/...png`)은 **투명 배경 PNG**를, Apple 공식 스토어 CDN(`store.storeimages.cdn-apple.com/...&fmt=png-alpha` 및 `finish-select`)은 **고해상도 공식 색상별 스튜디오 이미지**를 직접 제공한다.

---

## 3. 목표 아키텍처

### 3.1 자산 저장 및 네이밍 규격
- **저장 경로**: `front/public/images/variants/<category>/<model_slug>/<color_slug>.(png|jpg)`  
  예:
  - `/images/variants/smartphone/sm-s942n/black.png` (블랙)
  - `/images/variants/smartphone/sm-s942n/cobalt-violet.png` (코발트 바이올렛)
  - `/images/variants/smartphone/a3714/burgundy.png` (버건디)
  - `/images/variants/speaker/flip-7/blue.png` (블루)
- **대표 이미지 폴백 유지**: 색상별 파일이 아직 없는 색상을 선택할 때는 기존 `front/public/images/products/<model>.png` 대표 이미지로 안전하게 폴백하고, 정확히 매칭된 경우에만 `"대표 이미지 · 선택한 색상과 다를 수 있음"` 안내 배지(`isModelReferenceImage`)를 숨긴다.

### 3.2 단일 진실 공급원(Registry) 통합: `product-image-map.json` 확장 또는 `product-color-image-map.json` 도입
백엔드와 프론트가 같은 매핑 데이터를 사용하도록 JSON 구조를 확장한다.

```json
{
  "byModelColor": {
    "smartphone::SM-S942N::블랙": {
      "url": "/images/variants/smartphone/sm-s942n/black.png",
      "transparent": true,
      "scope": "official_render_variant",
      "sourceUrl": "https://www.samsung.com/sec/smartphones/galaxy-s26/buy/"
    },
    "smartphone::A3714::버건디": {
      "url": "/images/variants/smartphone/a3714/burgundy.png",
      "transparent": false,
      "scope": "official_render_variant",
      "sourceUrl": "https://www.apple.com/kr/shop/buy-iphone/iphone-18-pro"
    }
  },
  "colorAliases": {
    "코스믹오렌지": ["cosmic orange", "오렌지"],
    "코발트바이올렛": ["cobalt violet", "바이올렛"],
    "스카이불루": ["skyblue", "sky blue"]
  }
}
```

- **백엔드 API 응답 (`routes/smartphones.js`, `routes/catalog.js`)**:
  - `resolveProductImageUrl({ category, brand, model_number, model_name, color })`에 `color` 파라미터 추가.
  - 우선순위: `1) byModelColor(cat::model_number::normColor)` → `2) byModelCode(cat::model_number)` → `3) byBrandModel(cat::brand::normModel)`.
  - `routes/smartphones.js`의 `formatVariantRow()`가 `variant_image_url`(정확 색상 매칭일 때만 세팅)과 `image_url`(대표 이미지 폴백 포함)을 모두 반환.
  - `routes/catalog.js`의 `skuDto()`에 `image_url: resolveProductImageUrl({ category, brand, model_number, model_name, color: row.color })` 및 `image_is_color_exact` 추가.

### 3.3 프론트엔드 해석 및 UI 동작 개선

1. **`front/src/utils/deviceImages.js` 정리**:
   - `resolveDeviceImage(product)`가 `variant_image_url`(정확한 색상 매칭)을 최우선으로 보고, 그다음 `user-official-renders.json` / `product-color-image-map.json` / `DEVICE_MODEL_IMAGE_MANIFEST`로 색상별 매칭을 수행한다.
   - `isModelReferenceImage(product)`는 색상별 정확 매칭(`official_render_variant`)일 때 반드시 `false`를 반환하여 `"대표 이미지 · 선택한 색상과 다를 수 있음"` 배지가 자동으로 사라지도록 한다.
2. **`SpecComparison.vue` (스마트폰 비교)**:
   - 기존 `onSelectColor` → `emit('select-variant', slotIndex, match)` 흐름 유지.
   - **UX 보완**:
     - 색상 전환 시 `heroSlotKey`는 모델 단위로 유지하여 텍스트/테이블 전체가 깜빡이지 않고 **이미지 영역만 부드러운 크로스페이드**되도록 유지.
     - 해당 모델의 다른 색상 이미지를 **백그라운드 사전 로드(`new Image().src = ...`)**해 클릭 즉시 0ms에 가깝게 전환.
     - 색상 버튼 옆에 **작은 원형 컬러 스와치(CSS 컬러 토큰 매핑)** 표시(선택 사항, 모노크롬 테마를 해치지 않는 12px 테두리 원형).
3. **`CatalogComparison.vue` (태블릿/노트북/워치/이어버드/스피커 비교)**:
   - `selectedSku(slot)?.image_url || resolveDeviceImage(...)`로 전환하여, 예: `JBL Flip 7`에서 `블랙` ↔ `블루` 또는 `Galaxy Watch7`에서 `그린` ↔ `크림` 클릭 시 이미지가 즉시 바뀌도록 연결.
4. **`CatalogView.vue` / `ProductCard.vue` (`/products` 목록)**:
   - 카드 하단/상단에 보유 색상 도트 요약(예: `블랙 · 화이트 외 +2`) 표시(1차는 표시 위주, 추후 카드 내 미니 스와치 클릭 전환까지 확장 가능).

---

## 4. 공식 색상별 이미지 수집 전략 (데이터 파이프라인)

DB에 저장된 `smartphone_variants.color` 및 `catalog_skus.color` 기준으로 자동 매칭 스크립트를 작성한다.

1. **삼성 스마트폰 & 워치/태블릿/버즈 (`images.samsung.com/kdp/goods/`)**:
   - `samsung.com/sec/.../buy/` 및 `samsung.com/sec/support/model/<SKU>/` 페이지에는 SKU 코드 끝자리 컬러 코드별 공식 투명 PNG가 모두 존재한다.
   - 각 모델의 구매 페이지 JSON/HTML에서 SKU ↔ 컬러명 ↔ PNG URL을 추출해 `byModelColor`에 일괄 등록.
   - 투명 PNG가 기본 제공되므로 `PIL` 없이도 즉시 고품질 투명 이미지 확보 가능.
2. **애플 아이폰 / 맥북 / 아이패드 (`store.storeimages.cdn-apple.com`)**:
   - `/kr/shop/buy-iphone/<model>` HTML 내 `finish-select-<color>` 또는 `witb-<color>` 이미지 URL을 컬러별로 파싱하여 로컬 다운로드(서명된 전체 URL 그대로 저장).
   - 주의: `_AV2` 접미사는 카메라 확대샷인 경우가 있으므로 기본 정면/후면 전체샷(`witb-<color>` 또는 `_AV1` 미부착 이미지)을 1순위 선택하고, 자동 다운로드 후 시각 검수로 확인한다.
3. **DB와 연동한 검증 스크립트**:
   - `backend/data/product-color-image-map.json` vs live DB `smartphone_variants` + `catalog_skus` 비교 리포트 스크립트 실행 → 모델별 색상 커버리지(%) 및 HTTP 200·파일 무결성 자동 검증.

---

## 5. 단계별 실행 로드맵

- **Phase 1 (인프라 & 백엔드 연결 — 약 0.5일)**
  - `product-image-resolver.js`에 `color` 인자·별칭 정규화·`byModelColor` 지원 추가.
  - `routes/smartphones.js` (`variant_image_url`), `routes/catalog.js` (`skuDto.image_url`) 반영.
  - 백엔드 단위 테스트 추가 (`resolveProductImageUrl` 색상 우선순위 + 폴백).
- **Phase 2 (핵심 인기 스마트폰 색상 이미지 1차 수집 — 약 1일)**
  - 최신/인기 모델 우선 적용: Galaxy S26 / S26+ / S26 Ultra / Z Fold8 / Z Flip8 / S25 시리즈 + iPhone 18 Pro / 18 Pro Max / Duo / 17e / 17 / Air / 16 시리즈 (약 15~20종, ~70개 색상).
  - `/compare`에서 색상 클릭 시 실시간 전환 및 `"대표 이미지"` 배지 해제 확인.
- **Phase 3 (나머지 스마트폰 + 다중색상 카탈로그 11종 완료 — 약 1일)**
  - Galaxy A 시리즈, 과거 세대 S24/S23/Z6, iPhone 15, 및 Watch7 40mm · Buds3 · JBL Flip 7 · Tab S9/S10 · iPad 시리즈 색상별 자산 추가.
- **Phase 4 (UX 폴리싱 & 회귀 테스트 — 약 0.5일)**
  - 비교 슬롯 이미지 프리로딩, 스와치 도트 UI, Playwright/브라우저 기반 색상 클릭 전환 E2E 검증 완료.
