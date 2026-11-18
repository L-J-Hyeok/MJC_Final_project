# 기기로움 (`MJC_Final_project` + `pc_bit`) 통합 · 기능 확장 · 버그 수정 총정리 (`2026-11-17 ~ 2026-11-18`)

> **문서 대상**: 협업 팀원 및 이후 작업을 이어받는 AI 에이전트  
> **기준 저장소**: `E:\MJC_Final_project` (화요일 `19413c8` 초기 통합 커밋 이후 ~ 수요일 최종 반영 기준)  
> **선행 관련 문서**: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), [MAIN_DESIGN_THEME_PLAN.md](MAIN_DESIGN_THEME_PLAN.md), [UI_UX_OPTIMIZATION_PLAN.md](UI_UX_OPTIMIZATION_PLAN.md), [COLOR_IMAGE_PLAN.md](COLOR_IMAGE_PLAN.md), [BACKEND.md](BACKEND.md), [DB_SCHEMA.md](DB_SCHEMA.md)

---

## 1. 한눈에 보는 전체 변화 요약

화요일(`2026-11-17`)부터 수요일(`2026-11-18`)까지 두 프로젝트(**`MJC_Final_project`의 백엔드/Postgres DB/회원·추천·업그레이드·스펙 비교 기능** + **`pc_bit` 프론트엔드의 3D 홈·통합 카탈로그·다크/화이트 듀얼 테마 UI**)를 하나로 합친 뒤, 실사용 품질·관리자 기능·색상별 공식 이미지·성능 최적화·코드 리뷰 지적 사항까지 모두 통합 정리했습니다.

### 핵심 달성 사항
1. **두 프론트엔드 통합 및 전 라우트 테마 일관화**: `pc_bit`의 5슬라이드 WebGL 홈(`HomeView.vue`), 드롭다운 통합 네비바(`App.vue`), 전체 기기 탐색(`/products`, `CatalogView.vue`), 하단 비교함 트레이(`CompareTray.vue`), 듀얼 테마(`Spotlight Blue` Dark ↔ `Spotlight White` Light)를 기존 MJC 전 화면(`/compare`, `/recommend`, `/upgrade`, `/profile`, `/history`, `/admin`, `/login`)과 100% 이질감 없이 통합했습니다.
2. **백엔드 기능 확장 (`backend/` 5개 수정 · 8개 + 마이그레이션 신규)**:
   - 관리자 대시보드 V2 백엔드 API (`/api/admin/overview`, `/price-targets`, `/price-snapshot`, `/users`, `/announcements`) 및 공개 공지 API (`/api/announcements`)
   - 관리자 계정 일반 아이디(`mjc` 등) 로그인 허용 (`/api/auth/login` 한정, `ADMIN_USER_IDS` 환경변수)
   - 6대 제품군 가격 추이 API (`GET /api/smartphones/variants/:variantId/price-history`, `GET /api/catalog/:category/models/:modelId/price-history`)
   - 모델·색상별 공식 이미지 리졸버 (`product-image-resolver.js`) 및 `GET /api/catalog/categories` 실시간 모델 수 집계(60초 TTL 캐시)
3. **전 카탈로그(6대 제품군 · 108모델 · 387 SKU) 색상별 공식 이미지 완성**:
   - 스마트폰 `44`모델(`310` SKU) + 태블릿 `19` · 노트북 `21` · 스마트워치 `11` · 무선이어폰 `12` · 스피커 `1` (`77` SKU) 모두 실제 DB 색상 선택 시 공식/검증 이미지가 즉시 전환되도록 백엔드·프론트 양쪽에 매핑했습니다 (`byModelColor` 484키, `colorAliases` 64종, `byModelCode`/`byBrandModel` 각 110종).
4. **주요 UI·검색·SQL·성능 버그 해결 및 `/ponytail-review` 코드 리뷰 반영 완료**:
   - 검색창 1글자 입력 시 포커스 이탈 버그(`App.vue`), 관리자 가격 타깃 없는 테이블 조인(`catalog_brands`), WebGL 리본 화질 저하 및 프레임 드랍(`AuraRibbonBg.vue`), 오매칭 제품 이미지(`TB-320FC`, `TB-321FU`, `LG gram` 2종 등), `+` 모델명 정규화 충돌(`Galaxy Tab S9+` vs `S9`), 중복 이미지 자산 제거, JSON 파싱/DDL 안전성 보완.

---

## 2. 실행 및 환경 구성 변화

| 항목 | 위치 | 변경 내용 |
|---|---|---|
| **통합 실행 배치** | `start.bat` | 백엔드(`3000`)와 프론트엔드(`8080`)를 한 번에 의존성 점검 및 기동하는 Windows 실행 스크립트 추가 |
| **환경변수 허용 키** | `backend/config/loadEnv.js` | 허용 화이트리스트에 `ADMIN_USER_IDS` 추가 (`backend/.env`에 관리자 User ID 지정용) |
| **프론트 번들링/의존성** | `front/package.json`, `front/babel.config.js`, `front/vue.config.js` | `three`(`^0.187.0`) 추가 및 `chunk-three` 코드 스플리팅, `prefetch` 제거, `@babel/plugin-transform-class-static-block` 추가 (`roboto-fontface`, `webfontloader` 제거) |

---

## 3. 프론트엔드(`front/`) 변경·추가 상세

### 3-1. 공통 셸 · 네비게이션 · 듀얼 테마 (`App.vue`, `router/index.js`, `useHomeTheme.js`, `home-theme.css`, `global.css`)
- **통합 상단 네비바 + 푸터 통일 (`front/src/App.vue`)**:
  - `전체 ▾`(마우스/키보드 드롭다운: 전체 / 스마트폰 / 태블릿 / 노트북 / 스마트워치 / 오디오), `AI 제품 추천`, `제품 스펙 비교`, `업그레이드`, `조립 PC · PC-FIT(준비중)`, 계정 메뉴(`시작하기 · 로그인` / 로그인 시 `<사용자>님` · 관리자 대시보드 `/admin` 링크), 우측 `DARK/WHITE` 테마 토글, 통일된 하단 푸터 구성.
- **듀얼 테마 전 라우트 적용 (`front/src/composables/useHomeTheme.js`, `front/src/styles/home-theme.css`)**:
  - `dark`(`Spotlight Blue`) / `white`(`Spotlight White`) 상태를 `localStorage('gikiroum:home-theme')`에 저장하고, `router/index.js` 모든 주요 라우트에 `meta.themedShell: true`를 부여해 라우트 이동 중 헤더·배경 색상이 튀는 현상을 제거했습니다.
- **라우트 이동 포커스 버그 & 비교함 가림 수정 (`front/src/App.vue:L524-L542`, `front/src/components/layout/CompareTray.vue:L11`)**:
  - 기존 `watch(() => route.fullPath, ...)`가 `/products` 검색 중 `route.query.q`만 바뀌어도 `#main-content?.focus()`를 실행해 입력 포커스를 뺏던 문제를 `watch(() => route.path, ...)` + `INPUT`/`TEXTAREA`/`SELECT` 활성 가드로 수정했습니다.
  - `CompareTray`가 `/compare` 외에 `/admin`, `/login`, `/register` 화면 하단 버튼(공지 제어·로그인 등)을 가리지 않도록 해당 경로에서는 자동 숨김 처리했습니다.
- **`/devices` → `/profile#my-devices` 통합 (`front/src/router/index.js`, `ProfileView.vue`, `MyDevicesSection.vue`, `SavedDevicesSection.vue`)**:
  - 상단 메뉴의 `보유 기기` 항목을 제거하고 마이페이지(`/profile`) 내부 탭/섹션(`MyDevicesSection.vue`, `SavedDevicesSection.vue`)으로 통합했으며 `/devices` 접근 시 `/profile#my-devices`로 리다이렉트합니다.

### 3-2. 메인 페이지 & 3D WebGL 리본 성능·화질 최적화 (`HomeView.vue`, `AuraRibbonBg.vue`, `HeroNeonGlobe.vue`, `HeroTrophyStage.vue`)
- **신규 홈 컴포넌트**: `AuraRibbonBg.vue`(배경 파란 플라즈마 리본), `HeroNeonGlobe.vue`(한국·글로벌 데이터 3D 지구본 + `src/data/globePolys.js`), `HeroTrophyStage.vue`(3D 트로피/스포트라이트 스테이지).
- **리본 WebGL 화질 및 렉 개선 (`front/src/components/home/AuraRibbonBg.vue`)**:
  - **프레임 스킵 지터 제거**: 60Hz VSync와 어긋나 미세 끊김을 유발하던 `22ms` 제한을 `const minInterval = ecoTier ? 32 : 0`으로 변경.
  - **해상도/셰이더 균형**: 일반 모드 `dpr <= 1.15`, `sc = 0.92`, `maxW = 1440`으로 필레이트를 줄이면서도 얇고 선명한 8-스트랜드(`qx15`, `qx32`, `qx13`, `waveAmp` 루프 호이스팅)와 `Ia*=.78; Ib*=.78; Ic*=.82;` 휘도로 HD 선명도를 유지.
  - **탭 전환·테마 전환 안정화**: `accumSec` / `introDone` 상태를 유지해 브라우저 탭을 나갔다 돌아와도 1.8초 인트로 와이프가 처음부터 다시 재생되지 않고, 테마 색상 보간(`themeLerp`) 시 `.map()` 신규 배열 생성을 제자리 수정으로 대체.

### 3-3. 전체 기기 탐색(`/products`), 검색 및 비교함 트레이
- **신규 화면/모듈**:
  - `front/src/views/CatalogView.vue`, `front/src/components/product/ProductCard.vue`, `front/src/components/layout/CompareTray.vue`, `front/src/components/common/EmptyState.vue`
  - `front/src/api/unifiedCatalog.js`: 스마트폰(`44`) + 5대 공용 카탈로그(`64`) 총 **108개 공개 모델**을 한 번에 통합 로드·캐싱(`CATALOG_CACHE_TTL_MS`)
  - `front/src/utils/catalogSearch.js`: 한/영 양방향 동의어(`아이폰`↔`iPhone`, `갤럭시`↔`Galaxy`, `그램`↔`gram`), 초성(`ㅇㅇㅍ`), 공백 무시 접두 매칭 및 태블릿→탭 오탐 방지 적용
  - `front/src/composables/useCatalogStore.js`: 비교함(최대 3개 기기)과 관심 기종(찜) 로컬 상태 관리 및 `/compare` 쿼리 라우트 생성

### 3-4. 제품 스펙 비교(`/compare`), 가격 추이 그래프, 쇼핑몰 조회 & 추천 화면 정합성
- **카테고리 버튼 우측 정렬 (`front/src/views/CompareView.vue:L652-L680`)**:
  - `.section-heading`을 좌우 `justify-content: space-between` 플렉스로 구성하고 `.category-tabs`에 `margin-left: auto`와 `justify-content: flex-end`를 적용해 `스마트폰 (44)` ~ `스피커 (1)` 버튼들이 제목 우측에 깔끔하게 배치되도록 수정했습니다(`<=800px`에서는 좌측 수직 스택).
- **가격 추이 차트 (`front/src/components/common/PriceTrendChart.vue`)**:
  - SVG 기반 기간별(`1m`, `3m`, `6m`, `1y`, `24m`) 최저가 추이 및 출시가 대비 변동률 표시. 다중 기기 비교 시 SVG gradient ID 충돌 방지 처리 포함.
- **판매처 3버튼 연동 (`front/src/components/common/MallLookupBar.vue`, `front/src/utils/shopping.js`)**:
  - `SpecComparison.vue`, `CatalogComparison.vue` 하단에 다나와·네이버·쿠팡 3버튼 바로가기 제공 및 안내 문구 경량화.
- **기존 추천·상세·이력·인증 뷰 테마 연동**:
  - `RecommendView.vue`, `RecommendationResult.vue`, `RecommendationDetailView.vue`, `HistoryView.vue`, `AuthView.vue`, `PlaceholderView.vue`, `AdminCandidatesView.vue`에 다크/화이트 CSS 변수 토큰 적용.

### 3-5. 통합 관리자 대시보드 V2 (`front/src/views/AdminCandidatesView.vue`, `front/src/api/admin.js`)
- 4개 필 탭(`개요(Overview)`, `분석(Analytics)`, `후보 검수(Moderation)`, `제어(Control)`)으로 전면 개편:
  - **개요/분석**: 회원 수(신규/프로필 완료/보유기기), 6대 카탈로그(모델/SKU), AI 추천 통계(상태별·모델별·평균 예산·상위 용도 TOP 6·7일 일별 추이), 인기 보유 기기 TOP 5, 최저가 수집 커버리지.
  - **후보 검수(Moderation)**: 기존 후보 발견/검증/승인/DB 등록 워크플로 유지.
  - **제어(Control)**: 공지사항 등록/활성 토글/삭제, 6대 제품군 수동 최저가 스냅샷 기록(`가격 타깃 빠른 선택`), 회원 검색 및 비관리자 계정 삭제(관리자/본인 계정 보호).

---

## 4. 백엔드(`backend/`) 및 DB 변경·추가 상세

### 4-1. 수정된 기존 파일 (5개)
1. **`backend/app.js`**: 공개 공지 라우터(`/api/announcements`)와 관리자 대시보드 라우터(`/api/admin/...`) 마운트 추가.
2. **`backend/config/loadEnv.js`**: 허용 환경변수 목록에 `ADMIN_USER_IDS` 추가.
3. **`backend/routes/auth.js`**: `POST /api/auth/login`에서만 `allowAccountId: true` 옵션을 켜 관리자 아이디(`mjc` 등 영문/숫자 2~64자) 로그인을 허용 (`POST /api/auth/register`는 계속 이메일 형식 강제).
4. **`backend/routes/catalog.js`**:
   - `GET /api/catalog/categories`: DB에서 6개 카테고리 공개 모델 수를 집계해 `model_count`로 반환하며 60초 메모리 캐시(`NODE_ENV !== 'test'`) 적용.
   - `modelDto`, `skuDto`: `resolveProductImages()` / `resolveProductImageUrl()`로 `image_url`, `variant_image_url` 반환.
   - `GET /api/catalog/:category/models/:modelId/price-history`: 모델/SKU별 가격 추이 조회 추가.
5. **`backend/routes/smartphones.js`**:
   - `formatVariantRow`: 스마트폰 색상별 `variant_image_url`, `image_url` 반환.
   - `GET /api/smartphones/variants/:variantId/price-history`: 스마트폰 변형 가격 추이 조회 추가.

### 4-2. 새로 추가된 파일 (8개 + DB 마이그레이션)
| 파일 | 역할 | 주요 상세 및 리뷰 반영 |
|---|---|---|
| `backend/routes/admin-dashboard.js` | 관리자·공지 HTTP 라우터 | `requireAdmin` 가드, `/overview` 후보 요약 예외 로깅 |
| `backend/services/admin-dashboard.js` | 관리자 비즈니스 로직 | `getDashboardOverview`, `listPriceTargets`, `listUsersWithStats`, `deleteNonAdminUser`, `recordAdminPriceSnapshot`, 공지 CRUD (`safeJson()` 파싱 방어, `toKstDateKey` 재사용, 공지 `level` 422 검증) |
| `backend/services/price-history.js` | 가격 추이 서비스 | KST 일별 최저가 집계, `getCatalogPriceHistory`에서 존재하지 않는/타 모델 `sku_id` 전달 시 `404 NOT_FOUND` 검증 |
| `backend/services/product-image-resolver.js` | 색상·모델 이미지 리졸버 | `mtimeMs` 기반 JSON 캐싱, 로컬 `/images/` 경로 존재 여부(`fs.statSync`) 및 경로 탈출(`..`) 검증, `resolveProductImages()`로 중복 검사 제거 |
| `backend/data/product-image-map.json` | 모델 대표 이미지 맵 | `byModelCode` 110개, `byBrandModel` 110개 (24개 비스마트폰 모델 이미지를 검증된 공식 렌더 경로로 업그레이드) |
| `backend/db/migrations/postgres/002-admin-announcements.sql`<br>(`001-supabase-schema.sql`에도 반영) | 공지 테이블 DDL 마이그레이션 | 요청 핸들러 내 `CREATE TABLE` DDL 제거 후 Postgres 마이그레이션으로 분리 및 실 DB 적용 완료 |
| `backend/test/admin-dashboard.test.js`<br>`backend/test/price-history.test.js`<br>`backend/test/color-image-resolver.test.js` | 백엔드 단위/통합 테스트 | `mjc` 로그인/권한, `>300` 추천 통계, 깨진 `input_snapshot` JSON 방어, `catalog_brands` 오타 거부, `sku_id` 404, 색상 별칭 매칭 검증 |

---

## 5. 6대 제품군 색상별 공식 이미지 완성 현황 (`108모델 · 387 SKU`)

1. **매핑 데이터**: `front/src/data/product-color-image-map.json` (`byModelColor` **484개**, `colorAliases` **64개**) + `backend/data/product-image-map.json` (**110개 모델**).
2. **프론트·백엔드 동일 규칙 동기화**:
   - 스마트폰 `310` 공개 SKU(44모델) 및 비스마트폰 5대 제품군 **`77` 공개 SKU(64모델: 태블릿 28 · 노트북 22 · 스마트워치 12 · 무선이어폰 13 · 스피커 2)** **100% 매칭** (`mismatches: []`).
   - `front/src/utils/deviceImages.js`: `lookupInColorMap`에 `+ → ' plus '` 정규화(`Galaxy Tab S9+`와 `Galaxy Tab S9` 충돌 방지) 및 `isVerifiedColorMapAssetUrl()` 분리로 `/images/products/` 내 검증된 색상 에셋을 중복 파일 복사 없이 직접 `official_render_variant`로 인식.
3. **실제 시각 검수 후 교체·최적화한 주요 에셋**:
   - **오매칭/빈 회색 이미지 교체**: `lg-gram-16-2024.jpg`(빈 회색) & `lg-gram-pro-16.jpg`(타 제품 책상 사진) → 실제 LG 공식 화이트/블랙 렌더로 교체; `TB-320FC`(Storm Grey에 흰색 Gen 4 사진) → Gen 2 Storm Grey 공식 사진; `TB-321FU`(Carbon Black에 실버 Gen 2 사진) → Gen 3 Carbon Black 공식 PNG; `TB-132FU`(Lenovo Tab P11 Pro 2nd Gen 포트 다이어그램 제외) → Oat 공식 히어로 PNG.
   - **공식 스토어/검증 이미지 신규 추가 및 경량화**: Bose QC Earbuds Chilled Lilac, Bose QC Ultra White Smoke, Galaxy Buds FE Graphite, Buds2 Pro Bora Purple, Sony LinkBuds S Earth Blue, Watch S10 Rose Gold/Jet Black, Watch S9 Midnight, Watch Ultra 2 Natural Titanium, Watch FE Black, Watch8 Silver, iPad A16 Silver, iPad mini A17 Pro Purple/Space Gray, Tab S9 FE+ Gray, Zenbook 14 OLED Ponder Blue, Book4 Pro 14 Moonstone Gray(`1.16MB PNG → 48KB JPG`), Book4 Pro 16 Platinum Silver, MacBook Pro 14 M3 Pro Silver, ROG Zephyrus G16 Eclipse Gray(`2.67MB PNG → 65KB JPG`).

---

## 6. 해결한 주요 버그 및 리뷰 수정 목록

| 분류 | 증상 / 문제 | 원인 | 해결 방법 |
|---|---|---|---|
| **카탈로그 검색** | `/products` 검색창에 1글자 입력 즉시 포커스 이탈 | `App.vue`가 `route.fullPath` 변경 시마다 `#main-content.focus()` 호출 | `watch(() => route.path)`로 변경 + 활성 `INPUT`/`TEXTAREA`/`SELECT` 가드 및 회귀 테스트 추가 |
| **관리자 가격 타깃** | `/admin` 제어 탭에서 태블릿 등 타깃 조회 시 SQL 오류 | `admin-dashboard.js` `listPriceTargets`가 없는 `catalog_brands` 테이블 조인 | `m.brand AS brand_name` 직접 조회로 수정 + 테스트 목업에서 `catalog_brands` 명시 차단 |
| **비교 화면 레이아웃** | `CompareView` 카테고리 탭 버튼들이 좌측으로 치우침 | `.section-heading` 및 `.category-tabs`에 우측 정렬 플렉스 미적용 | `justify-content: space-between` + `.category-tabs { margin-left: auto; justify-content: flex-end; }` 적용 |
| **홈 WebGL 리본** | 리본 화질 흐릿함 및 60Hz 미세 끊김 / 탭 전환 시 인트로 재실행 | `22ms` 프레임 스킵과 60Hz VSync 충돌, 고해상도 필레이트 과부하, `startLoop` 시간 초기화 | `minInterval = ecoTier ? 32 : 0`, `dpr<=1.15, sc=0.92, maxW=1440`, 8-스트랜드 호이스팅, `accumSec`/`introDone` 유지 |
| **이미지 `+` 충돌** | `Galaxy Tab S9+`가 모델명 기반 조회 시 `S9` 이미지와 충돌 | 프론트 `deviceImages.js`가 백엔드와 달리 `+`를 ` plus `로 치환하지 않음 | `lookupInColorMap`에 `.replace(/\+/g, ' plus ')` 추가 및 `compare-ui.test.cjs` 테스트 추가 |
| **관리자 개요 503** | 과거 손상된 `input_snapshot` JSON 1건 시 `/api/admin/overview` 실패 | `try/catch` 없는 생 `JSON.parse` 2회 호출 | `safeJson()` 헬퍼 + 행당 1회 파싱 및 테스트 케이스 추가 |
| **DB DDL 권한** | 공개 `/api/announcements`가 요청 경로에서 `CREATE TABLE` 실행 | `ensureAnnouncementsTable(db)` 런타임 DDL | `002-admin-announcements.sql` 마이그레이션 분리 적용 및 런타임 DDL 삭제 |
| **가격 추이 404 누락** | 존재하지 않거나 다른 모델의 `sku_id`를 넘겨도 HTTP 200 반환 | `getCatalogPriceHistory`가 `catalog_skus` 검증 생략 | `skuId != null`일 때 `catalog_skus`(`model_id`, 공개/검증) 확인 후 없으면 `404` 반환 |
| **중복 에셋 & 이중 I/O** | 동일 이미지가 `/products/`와 `/variants/` 양쪽에 중복, SKU당 `fs.statSync` 2회 실행 | `lookupInColorMap`이 `/images/official/`만 허용, `skuDto`에서 리졸버 2번 호출 | `isVerifiedColorMapAssetUrl()` 도입해 중복 58개 매핑 통합, `resolveProductImages()`로 1회 해석 통일 |

---

## 7. 최신 검증 현황 (`2026-11-18` 최종 반영 후 재실행 기준)

1. **백엔드 단위·통합(모킹) 테스트**: **30 / 30 통과** (0 실패)
   - 대상: `env.test.js`, `admin-authorization.test.js`, `admin-dashboard.test.js`, `price-history.test.js`, `color-image-resolver.test.js`, `auth.test.js`, `smartphone.test.js`, `recommendation.test.js`, `upgrade.test.js`
2. **프론트엔드 전체 테스트 (`node --test test\*.test.cjs`)**: **66개 중 65개 통과, 0 실패**
   - `remove_bg.py` 1건은 실행 환경에 Python `PIL(Pillow)` 미설치로 자동 `SKIP`
3. **실제 Postgres & 라이브 API 스모크 체크 (14개 요청)**:
   - `/api/health/db` (`200`), `/api/announcements` (`200`), `/api/catalog/categories` (`200` — 총 108모델: 스마트폰 44 · 태블릿 19 · 노트북 21 · 스마트워치 11 · 무선이어폰 12 · 스피커 1), 가격 추이(정상 `200` / 없는 `sku_id=99999999` → `404`), `mjc` 로그인(`200`) 및 `/api/admin/*` (`200`, 태블릿 가격 타깃 `19`건 · 회원 `5`명) 확인
   - 비스마트폰 `77 / 77` SKU 백엔드·프론트 이미지 일치 및 디스크 파일 누락 `0`건 확인 (`mapMissing: []`)
4. **프론트엔드 프로덕션 빌드 (`front`에서 `npm run build`)**: 성공 (`exit code 0`)
5. **실제 브라우저 E2E 점검 (`http://127.0.0.1:8080`, `1440x900`)**:
   - 홈(`/`, `WHITE ↔ DARK` 전환), 카탈로그(`/products` 검색 포커스 유지 및 상세 가격 추이), 스펙 비교(`/compare` 카테고리 전환·색상 칩 전환·차이만 보기·3개 비교), 추천·업그레이드(`/recommend`, `/upgrade`), 관리자 로그인(`mjc`) 및 대시보드 4탭·로그아웃 모두 콘솔/페이지 에러 `0`건으로 정상 동작 확인
