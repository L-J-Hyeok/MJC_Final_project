# 메인 디자인 · 통합 네비바 · 전체 기기 카탈로그(`/products`) 및 다크·화이트 모드 기획서 (`MAIN_DESIGN_THEME_PLAN.md`)

> **문서 목적**: `E:\pc_bit\frontend`의 **메인 페이지(`HomeView`)**, **통합 상단 네비바(드롭다운 포함)**, **전체 기기 탐색 화면(`/products`, `CatalogView` + `ProductCard` + `CompareTray`)**, 그리고 **듀얼 테마(Spotlight Blue Dark / Spotlight White Light)**를 `E:\MJC_Final_project\front`에 **백엔드 무변경 · 기존 MJC 내부 페이지 무수정 · 오류 0건** 기준으로 이식하기 위한 실행 기획서입니다.  
> **선행 준수 문서**: [AGENTS.md](../AGENTS.md), [README.md](../README.md), [FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), [BACKEND.md](BACKEND.md)

---

## 1. 핵심 범위 및 격리 원칙 (Zero Regression Boundary)

### 1-1. 새로 적용·추가되는 영역 (`pc_bit` 디자인 + 다크/화이트 테마 적용)
1. **통합 상단 네비바 (`front/src/App.vue`)**:
   - `pc_bit`의 카테고리 탐색 네비바와 `MJC_Final_project`의 핵심 서비스/계정 메뉴(기존 홈 서브바 포함)를 하나로 통합합니다.
2. **메인 페이지 (`front/src/views/HomeView.vue` — 경로 `/`)**:
   - `pc_bit` 5-슬라이드 풀스크린 스냅/스크롤 + 3D WebGL(`AuraRibbonBg`, `HeroNeonGlobe`, `HeroTrophyStage`) + 6개 제품군 실 DB 연동.
3. **전체 기기 탐색 페이지 (`front/src/views/CatalogView.vue` — 신규 경로 `/products`)**:
   - 네비바에서 **`전체`**를 누르거나 마우스를 올려 **`스마트폰 · 태블릿 · 노트북 · 워치 · 오디오`**를 눌렀을 때(또는 홈에서 `둘러보기`, `카테고리 전체 →`, `빠른 검색` 실행 시), 기존 `TechCompare`(`http://localhost:5173/products`)와 동일한 **검색·필터 바 + 3열 제품 카드 그리드(`ProductCard.vue`) + 하단 비교함 트레이(`CompareTray.vue`)** 화면이 열립니다.
4. **다크 / 화이트 모드 (`Spotlight Blue` Dark ↔ `Spotlight White` Light)**:
   - **`/`(메인 페이지)**와 **`/products`(전체 기기 탐색 페이지)** 및 상단 네비바/비교함 트레이에 스코프 격리(`data-home-theme="dark" | "white"`)로 적용합니다.

### 1-2. 절대 건드리지 않는 영역 (기존 MJC 페이지 & 백엔드 100% 보존)
1. **백엔드 (`backend/`) & DB**: **단 1줄도 수정하지 않습니다.**
   - 기존 공개 GET API(`GET /api/catalog/categories`, `GET /api/catalog/:category/models`, `GET /api/smartphones`)만 읽기 전용으로 호출합니다.
2. **기존 MJC 내부 페이지 100% 무수정 보존**:
   - 스펙 비교([AGENTS.md §6.5](file:///E:/MJC_Final_project/AGENTS.md) 보존 대상): `CompareView.vue`, `SpecComparison.vue`, `CatalogComparison.vue`, `utils/catalogComparison.js`
   - 회원·추천·관리자·안내 화면: `RecommendView.vue`, `DevicesView.vue`, `ProfileView.vue`, `HistoryView.vue`, `RecommendationDetailView.vue`, `AdminCandidatesView.vue`, `AuthView.vue`, `PlaceholderView.vue`, `ErrorView.vue`
   - 전역 기본 스타일·Vuetify 설정: `styles/global.css`, `plugins/vuetify.js`, `design/tokens.js`
   - 위 파일들은 **단 1줄도 수정하지 않으며**, `/compare`, `/recommend`, `/devices` 등 기존 라우트에서는 원래의 라이트 디자인과 기능이 100% 그대로 유지됩니다.

---

## 2. 통합 상단 네비바(`App.vue`) 상세 기획 (`pc_bit` + `MJC` 완벽 결합)

기존 `MJC_Final_project`는 상단 헤더(`App.vue`)와 홈 서브바(`HomeView.vue` 상단)에 메뉴가 흩어져 있었고, `pc_bit`는 카테고리 중심 메뉴였습니다. 이를 아래와 같이 **단일 상단 네비바**로 자연스럽게 통합합니다.

### 2-1. 데스크톱 네비바 레이아웃 구조

```text
[ g. 기기로움 ]   [ 전체 ▾ ]  [ AI 제품 추천 ]  [ 제품 스펙 비교 ]  [ 보유 기기 ]  [ 업그레이드 ]  [ 조립 PC · 준비중 ]     │  [ DARK/WHITE 토글 ]  (게스트·비교가능 | 로그인 | 회원가입)  [ 추천 시작하기 ]
                   │
                   └── (마우스 오버 / 키보드 포커스 시 드롭다운 메뉴 오픈)
                        ├─ 전체 기기 보기 (/products)
                        ├─ 스마트폰 (/products?category=smartphone)
                        ├─ 태블릿 (/products?category=tablet)
                        ├─ 노트북 (/products?category=laptop)
                        ├─ 스마트워치 (/products?category=smartwatch)
                        └─ 오디오 · 이어폰/스피커 (/products?category=audio)
```

### 2-2. 메뉴별 세부 동작 및 통합 포인트
1. **`전체 ▾` 메뉴 (클릭 + Hover 드롭다운)**:
   - **`전체` 클릭 시**: `/products` (`CatalogView.vue`) 전체 모델 화면으로 즉시 이동합니다.
   - **`전체`에 마우스 올릴 때 (`.nav-dropdown` Hover & `focus-within`)**:
     - 글래스모피즘 드롭다운 패널이 열리며 **`전체 보기` · `스마트폰` · `태블릿` · `노트북` · `워치` · `오디오`**(각 아이콘 및 DB 모델 수 배지 표시) 항목이 나타납니다.
     - 항목 클릭 시 `/products?category=<slug>`로 이동해 즉시 해당 제품군 카드를 필터링해 보여줍니다.
2. **MJC 핵심 서비스 메뉴 (우측으로 나란히 배치)**:
   - `AI 제품 추천` (`/recommend`) — 기존 헤더 `AI 제품 추천` + 홈 서브바 `IT기기 AI 추천` 통합
   - `제품 스펙 비교` (`/compare`) — 기존 헤더 `제품 스펙 비교` + 홈 서브바 `IT기기 상세 비교` 통합
   - `보유 기기` (`/devices`)
   - `업그레이드` (`/upgrade`)
   - `조립 PC · PC-FIT` (`/pc`) — 옆에 `준비 중` 마이크로 배지 부착 (기존 홈 서브바에 있던 `조립 PC · PC-FIT 준비 중` 링크를 상단 네비바로 승격해 어느 화면에서나 접근 가능)
3. **우측 액션 & 계정 바 (`.nav__actions`)**:
   - **다크/화이트 토글**: `pc_bit`의 Uiverse 달/별 ↔ 해/구름 애니메이션 스위치(`DARK` / `WHITE`).
   - **비로그인(Guest) 상태**:
     - `게스트 · 스펙 비교 이용 가능` 배지(데스크톱 넓이 충분 시 표시) + **`로그인`**(`/login`) + **`회원가입`**(`/register`) + **`추천 시작하기`**(`/recommend`) CTA 버튼.
   - **로그인(Authenticated) 상태**:
     - **`{{ user.name || user.email }}님`** + **`내 프로필`**(`/profile`) + **`추천 이력`**(`/history`) + **`로그아웃`** 버튼 + **`추천 시작하기`**(`/recommend`) CTA 버튼.
4. **모바일 드로어 (`#mobile-menu`)**:
   - 좁은 화면에서는 햄버거 버튼(`메뉴 열기`/`메뉴 닫기`, `closeMenu()` 포커스 복귀 보존) 클릭 시:
     - `전체 기기` 및 하위 5개 카테고리(`스마트폰`, `태블릿`, `노트북`, `워치`, `오디오`)칩
     - `AI 제품 추천`, `제품 스펙 비교`, `보유 기기`, `업그레이드`, `조립 PC · PC-FIT (준비 중)`
     - 게스트(`로그인`, `회원가입`) / 로그인(`내 프로필`, `추천 이력`, `로그아웃`)
     - 하단 `SPOTLIGHT 테마 모드` (`Spotlight Blue` / `Spotlight White`) 선택 필 2개 표시.

---

## 3. `전체` 클릭 시 열리는 전체 모델 화면(`/products`, `CatalogView.vue`) 및 연계 지점 전수 설계

사용자가 네비바의 **`전체`**(또는 드롭다운의 `스마트폰 · 태블릿 · 노트북 · 워치 · 오디오`)를 눌렀을 때 기존 `TechCompare`(`http://localhost:5173/products`)처럼 보이도록 이식하면서, **다른 화면들과 연결되는 모든 지점(총 5곳)**이 끊기지 않도록 아래와 같이 설계합니다.

### 3-1. `/products` (`CatalogView.vue` + `ProductCard.vue`) 데이터 어댑터 (`front/src/api/unifiedCatalog.js`)
- **백엔드 무수정 연동**: `MJC_Final_project`의 공개 API 2종을 병렬 호출해 단일 표준 카드 포맷으로 변환합니다:
  1. **스마트폰(44개 공개 모델)**: `GET /api/smartphones?only_recommendable=false&comparison=true&limit=50` (커서 페이지네이션 포함) 결과를 `smartphone_id` 기준으로 그룹핑하여 모델당 대표 옵션(`defaultVariantId`), 최저 참고가/출고가, 출시일(`released_on_kr`), 국내 모델번호(`domestic_model_number`), `image_url` 추출.
  2. **기타 5개 제품군(64개 공개 모델)**: `tablet`(19), `laptop`(21), `smartwatch`(11), `earbuds`(12), `speaker`(1)에 대해 `GET /api/catalog/:category/models` 호출하여 `model_id`, `brand`, `model_name`, `model_number`, `released_on`, `image_url` 추출.
  3. **`오디오` 카테고리 통합 매핑**: 네비바 드롭다운이나 필터에서 `오디오`(`category=audio`)를 선택하면 `earbuds`(무선이어폰 12종) + `speaker`(스피커 1종, `JBL Flip 7`) 총 **13종**을 함께 보여주며, 필터 드롭다운에서는 `오디오 전체 (13)` 외에 `무선이어폰 (12)` / `스피커 (1)`도 선택 가능하게 지원합니다.
- **검색 및 필터 바 (`CatalogView.vue`)**:
  - 검색창(`q`): 제품명, 시리즈, 국내 모델번호(`SM-S938N`, `A3296` 등) 실시간 디바운스 필터링.
  - 필터 4종 + 정렬:
    - **브랜드**: `전체 브랜드`, `Apple`, `Samsung`, `LG`, `Sony`, `Lenovo`, `ASUS`, `Bose`, `Sennheiser`, `JBL` (실제 MJC DB에 존재하는 브랜드 기준)
    - **카테고리**: `전체 카테고리 (108종)`, `스마트폰 (44)`, `노트북 (21)`, `태블릿 (19)`, `오디오 · 이어폰/스피커 (13)`, `스마트워치 (11)`
    - **시리즈**: `iPhone`, `iPad`, `MacBook`, `Apple Watch`, `AirPods`, `Galaxy S`, `Galaxy Z Fold`, `Galaxy Z Flip`, `Galaxy A`, `Galaxy Tab`, `Galaxy Book`, `Galaxy Watch`, `Galaxy Buds`, `LG gram`
    - **출시 연도**: `2026`, `2025`, `2024`, `2023` (실제 MJC DB 출시 연도 기준)
    - **정렬**: `최신 출시순`, `오래된 출시순`, `이름순`, `가격 낮은순`, `가격 높은순`

### 3-2. `ProductCard.vue` & `CompareTray.vue` ↔ 기존 `/compare` 완벽 연동 (다른 연결 지점 점검 결과)

`pc_bit`의 `CatalogView.vue`와 `HomeView.vue`를 가져올 때 함께 연결되어야 하는 **5가지 상호작용 지점**을 전수 확인하여 끊김이 없도록 매핑했습니다.

| 연결 지점 | `pc_bit` 원본 동작 | `MJC_Final_project` 맞춤 연결 설계 (기존 `/compare` 무수정 연동) |
|---|---|---|
| **① 카드 내 `비교 담기` + 하단 `CompareTray.vue`** | 최대 4개 담아 `/compare?items=slug1,slug2`로 이동 | - `MJC`의 `/compare`는 2~3개 비교를 지원하므로 트레이 상한을 **`COMPARE_MAX = 3` (`2~3개 비교`)**으로 설정.<br>- 트레이에서 **`비교하기`** 클릭 시:<br>  · 스마트폰: `/compare?category=smartphone&variants=vid1,vid2(,vid3)`로 이동 → 기존 `CompareView.vue`가 쿼리를 읽어 슬롯 1·2·3에 자동 세팅!<br>  · 타 제품군: `/compare?category=<cat>&model_id=mid1&peer_model_id=mid2`로 이동 → 기존 `CatalogComparison.vue`가 슬롯 1·2에 자동 세팅! |
| **② 제품 카드 본문 클릭 (`pcard__link`)** | `/products/:slug` (`ProductDetailView`)로 이동 | - 카드 본문 클릭 시 해당 기기를 **1번 슬롯에 즉시 장착해 경쟁 기기와 1:1 비교하는 화면**으로 직결:<br>  · 스마트폰: `/compare?category=smartphone&variants=<defaultVariantId>`<br>  · 타 제품군: `/compare?category=<cat>&model_id=<modelId>`<br>  *(기존 `CompareView.vue`와 `CatalogComparison.vue`는 기기 1개만 쿼리로 넘어오면 자동으로 2번 슬롯에 비교 대상 기기를 채워 즉시 1:1 비교표를 띄워 줍니다!)* |
| **③ 카드 내 `실시간 가격조회` 쇼핑몰 칩 (`pcard__malls`)** | `shopping.ts`로 다나와·네이버·쿠팡 검색 링크 생성 | `front/src/utils/shopping.js`로 이식(`TechIcon.vue` 포함)하여 다나와·네이버·쿠팡 실시간 검색 링크 그대로 제공. |
| **④ 카드 내 `찜하기` 북마크 버튼 (`pcard__save-btn`) & 홈 `관심 기종 (N)`** | Pinia `savedStore` (`localStorage`)에 저장 후 `/mypage`에서 조회 | `front/src/composables/useCatalogStore.js` (`localStorage` `'gikiroum:saved'`)로 이식. `/products` 필터 바에 **`찜한 기기만 보기 (N)`** 토글 버튼을 추가하고, 홈(`HomeView.vue`)의 `관심 기종 (N)` 버튼 클릭 시 `/products?saved=1`로 이동해 내가 찜한 기기들을 한눈에 모아 볼 수 있게 연결! |
| **⑤ 홈(`HomeView.vue`) 내부의 모든 탐색·검색 버튼** | `둘러보기`, `카테고리 전체 →`, `빠른 검색`이 `/products`로 이동 | - Slide 0 `전체 모델 둘러보기` → `/products`<br>- Slide 1 카테고리 행 더블클릭 & `{{ 카테고리 }} 전체 →` → `/products?category=<slug>`<br>- Slide 2 AI 조건 프리뷰 `AI 추천 시작` → `/recommend`<br>- Slide 3 예산 탐색기 매치업 비교 → `/compare?category=<slug>`<br>- Slide 4 우측 `빠른 검색` 폼 → 검색어 입력 시 `/products?q=<검색어>`, 빈 값 시 `/compare` |

---

## 4. 기술 스택 변환 및 안전 수칙 요약

1. **JavaScript & 상대 경로 통일**: 모든 이식 파일(`CatalogView.vue`, `ProductCard.vue`, `CompareTray.vue`, `TechIcon.vue`, `EmptyState.vue`, `shopping.js`, `useCatalogStore.js`, `useHomeTheme.js`, `HomeView.vue`, 3D 컴포넌트 3종)은 `<script setup>` 순수 JS와 상대 경로(`../...`, `./...`)로 작성합니다.
2. **Pinia `isWhite` 자동 언래핑 함정 방지**: `useHomeTheme.js`는 `reactive({ current, isWhite, options, setTheme, toggleTheme })` 객체를 반환하고 3D 컴포넌트에서도 불리언으로 안전하게 읽어 다크/화이트 전환 오작동을 방지합니다.
3. **다크/화이트 스코프 격리 (`data-home-theme`)**:
   - `route.meta?.themedShell === true`인 두 경로(**`/` 홈**, **`/products` 전체 기기 카탈로그**)에서만 `.app-shell[data-home-theme='dark' | 'white']` 스코프 스타일(`home-theme.css`)이 활성화됩니다.
   - 홈(`/`)만 `route.meta?.fullBleed === true`로 5-슬라이드 풀스크린 스냅이 동작하며, `/products` 및 나머지 모든 경로로 이동할 때는 `App.vue` 라우트 워처와 `HomeView.vue` `onBeforeUnmount` 양쪽에서 `html.snap-lock`을 즉시 제거합니다.
   - `/compare`, `/recommend`, `/devices`, `/profile`, `/history`, `/admin`, `/login`, `/pc` 진입 시에는 기존 `global.css`와 Vuetify `platform` 라이트 테마가 100% 그대로 유지됩니다.
4. **외부 CDN 무삽입**: [AGENTS.md §6.7](file:///E:/MJC_Final_project/AGENTS.md)에 따라 외부 폰트 CDN `<link>`는 추가하지 않고 시스템/로컬 폰트 스택과 기설치된 `@mdi/font` / 인라인 SVG(`TechIcon.vue`)를 사용합니다.

---

## 5. 전체 변경 파일 목록

### 5-1. 신규 생성 파일 (12개)
| 구분 | 파일 경로 | 역할 |
|---|---|---|
| **테마 · 상태 · 스타일** | `front/src/composables/useHomeTheme.js` | 다크(`dark`)/화이트(`white`) 테마 상태 및 `localStorage` 영속화 |
| | `front/src/composables/useCatalogStore.js` | 비교함 트레이(2~3개, 카테고리 잠금, `/compare` 쿼리 변환) 및 관심 기종(`찜하기`) 상태 |
| | `front/src/styles/home-theme.css` | `[data-home-theme]` 스코프 전용 Spotlight Dark/White 토큰 및 카드/버튼/그리드 스타일 |
| **카탈로그 · 유틸** | `front/src/api/unifiedCatalog.js` | `/api/smartphones` + `/api/catalog/:category/models` 통합 조회·정규화 어댑터 |
| | `front/src/utils/shopping.js` | 다나와·네이버·쿠팡 검색 링크 생성 유틸 (`pc_bit/src/utils/shopping.ts` JS 변환) |
| | `front/src/views/CatalogView.vue` | `/products` 전체 기기 탐색 페이지 (검색, 브랜드/카테고리/시리즈/연도/찜 필터, 정렬, 3열 그리드) |
| | `front/src/components/product/ProductCard.vue` | 제품 카드 (브랜드 배지, 스튜디오 사진/CAD SVG 폴백, 쇼핑몰 칩, 비교 담기, 찜하기) |
| | `front/src/components/layout/CompareTray.vue` | 하단 고정 비교함 트레이 (`/compare` 슬롯 자동 연동) |
| | `front/src/components/common/TechIcon.vue` | 브랜드·쇼핑몰·스펙 인라인 벡터 아이콘 |
| | `front/src/components/common/EmptyState.vue` | 빈 검색 결과 안내 컴포넌트 |
| **홈 3D · 데이터** | `front/src/data/globePolys.js` | 3D 지구본 대륙 폴리곤 데이터 |
| | `front/src/components/home/AuraRibbonBg.vue`<br>`front/src/components/home/HeroNeonGlobe.vue`<br>`front/src/components/home/HeroTrophyStage.vue` | 홈 배경 WebGL 리본, 3D 네온 지구본, Three.js 3폰 스테이지 (`defineAsyncComponent` 지연 로드) |

### 5-2. 수정 파일 (4개 + `three` 의존성)
1. **`front/package.json` / `front/package-lock.json`**: `npm install three --legacy-peer-deps`
2. **`front/src/router/index.js`**:
   - `/` (`home`): `meta: { title: '나에게 맞는 IT기기', fullBleed: true, themedShell: true }`
   - `/products` (`catalog`): `component: () => import('../views/CatalogView.vue'), meta: { title: '전체 기기 탐색', themedShell: true }` 추가
3. **`front/src/App.vue`**:
   - 통합 네비바(`전체 ▾` 호버 드롭다운 + `AI 제품 추천` + `제품 스펙 비교` + `보유 기기` + `업그레이드` + `조립 PC · 준비 중` + `DARK/WHITE` Uiverse 토글 + 게스트/로그인 계정 링크 + `추천 시작하기` CTA) 및 하단 `<CompareTray />` 마운트.
4. **`front/src/views/HomeView.vue`** & **`front/test/home-ui.test.cjs`**:
   - 5-슬라이드 메인 페이지 개편 및 SSR 단위 테스트 갱신.

---

## 6. 단계별 실행 순서 ("합쳐" 지시 시 실행 절차)

1. **Step 0**: `cd E:\MJC_Final_project\front && npm install three --legacy-peer-deps`
2. **Step 1**: `useHomeTheme.js`, `useCatalogStore.js`, `home-theme.css`, `shopping.js`, `unifiedCatalog.js` 생성
3. **Step 2**: `TechIcon.vue`, `EmptyState.vue`, `ProductCard.vue`, `CompareTray.vue`, `CatalogView.vue` 생성
4. **Step 3**: `globePolys.js`, `AuraRibbonBg.vue`, `HeroNeonGlobe.vue`, `HeroTrophyStage.vue`, `HomeView.vue` 생성·개편
5. **Step 4**: `router/index.js`(`/products` 추가) 및 `App.vue`(통합 네비바 + `전체 ▾` 드롭다운 + `CompareTray`) 업데이트
6. **Step 5**: `front/test/home-ui.test.cjs` 갱신 및 전체 프론트 테스트(`node --test test/*.test.cjs`), 프로덕션 빌드(`npm run build`) 검증
7. **Step 6**: 실서버(`:3000` + `:8080`) 브라우저 검증:
   - 네비바 `전체 ▾` 호버 드롭다운(`스마트폰`, `태블릿`, `노트북`, `워치`, `오디오`) 및 클릭 시 `/products` 전체 모델 카드 그리드 렌더링 확인
   - `/products`에서 `비교 담기` → 하단 `CompareTray` → `비교하기` 클릭 시 `/compare` 슬롯 자동 장착 확인
   - `/` 및 `/products`에서 `DARK` ↔ `WHITE` 테마 전환 확인, `/compare`·`/recommend`·`/devices` 등 기존 MJC 페이지 무결성 확인
