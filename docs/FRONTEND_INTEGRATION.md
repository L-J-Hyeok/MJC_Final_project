# 기기로움 프론트엔드 통합 설명서 (`docs/FRONTEND_INTEGRATION.md`)

## 기기 상세 옵션 선택·핵심 사양 UI 현황 (2026-11-28)

### 목록 카드의 상세·비교 링크 연결 보완 (2026-11-29)

`front/src/components/product/ProductCard.vue`의 이미지·제품명 영역은 `deviceInfoRoute()`로 해당 기기의 상세 주소를 생성한다. 스마트폰은 모델 ID와 `variant`, 나머지 기기군은 모델 ID와 등록된 `sku`를 전달한다. 별도의 `비교하기` 링크는 기존 `compareRoute`를 사용하며, 비교함·북마크 버튼은 각각의 동작을 유지한다. 상세 화면 파일만 반영하고 목록 카드 링크를 빠뜨리면 직접 주소로는 상세가 열려도 목록에서는 계속 비교 화면으로 이동하므로 두 경로를 함께 확인해야 한다.

회귀 검증: `front/test/unified-catalog.test.cjs`에서 여섯 기기군의 상세 링크와 기존 비교 링크, 명시된 SKU 전달, 비교함·북마크의 독립 동작을 검증한다.

2026-11-29 추가 커밋 전 확인: 프런트 전체 21개 테스트 파일에서 172개 중 171개 통과, Pillow 미설치로 이미지 처리 검사 1개 건너뜀, 실패 0개. 목록 카드·상세 화면 관련 50개 테스트는 모두 통과했다. 배포 빌드는 병렬 작업을 끈 임시 설정으로 성공했으며 CSS 순서·번들 크기 경고 8개가 남아 있다. 실행 중인 로컬 서버에서 여섯 기기군의 상품·SKU 조회 12건과 목록·상세 주소 응답을 확인했다. HTTP 응답과 렌더링 테스트 검증이며 실제 브라우저 클릭·화면 배치 확인은 수행하지 못했다. 임시 빌드 설정·산출물과 `backend/.env.example`의 기존 삭제 변경은 이번 커밋 대상에서 제외한다.

이 절은 아래의 과거 작업 기록보다 최신인 **현재 프런트엔드 구현**을 설명한다. 스마트폰·태블릿·노트북·스마트워치·이어폰·스피커의 공통 상세 주소는 `/products/:category/:modelId`이다. 화면의 선택값은 기존 API의 SKU/variant와 URL 쿼리(`sku` 또는 `variant`)로 관리하며, 구성 카드 자체는 DB·API 데이터나 가격을 수정하지 않는다.

- `front/src/views/DeviceDetailView.vue`: 제품명·출시일, 이미지, 옵션 선택, 가격·가격 추이, 핵심 사양, 상세 사양표, 비교 링크를 연결한다. 공통 제목 `기기 상세 정보` 아래의 중복 안내 문구는 제거했다. SKU를 바꾸면 URL을 갱신하고 기존 상세 API로 선택 구성을 다시 조회한다. `/products/laptop/2?preview=configuration` 주소는 이전 미리보기 호환용으로 유지한다.
- `front/src/utils/deviceDetailOptions.js`: **등록된 SKU 조합**을 기준으로 각 옵션 선택을 계획한다. 현재 구성에서 다른 값을 고를 때 나머지 옵션까지 함께 변경해야 하는 경우가 하나라도 있으면 `detailConfigurationCards()`가 구성 카드를 반환한다. 구성 개수나 상품 ID로 결정하지 않는다. 색상만 다르거나 칩으로 독립 선택 가능한 상품에는 카드를 만들지 않는다. 칩에서 같은 값으로 보이는 서로 다른 SKU 등 칩만으로 특정 구성을 고를 수 없는 경우에는 `detailExactConfigurationChoices()`의 정확한 구성 선택을 남긴다.
- `front/src/components/DeviceConfigurationCards.vue`: 함께 달라지는 옵션을 카드 안에 묶고, 모든 SKU에 동일한 옵션은 위에 한 번 표시한다. 공통 항목이 1~2개면 제목 옆에, 3개 이상이면 제목 아래에 항목명·값 묶음으로 배치한다. 선택 표시는 오른쪽에 있으며, 카드 모서리는 10px이다. 카드가 4개를 넘으면 선택한 카드를 포함한 일부만 먼저 보여주고 전체 펼치기를 제공한다. 공간에 따라 두 열 또는 한 열이 된다.
- `front/src/components/DeviceOptions.vue`: 구성 카드가 필요하지 않은 상품에서는 기존 칩을 유지한다. 여섯 기기군 옵션 칩의 모서리는 10px이고 긴 값은 칩 안에서 줄바꿈한다. 노트북은 넉넉한 두 열, 옵션 그룹마다 선택지가 하나뿐인 스마트워치는 간결한 배치를 사용한다. 옵션 선택 중 표시·비활성화와 구별이 필요한 SKU의 정확한 선택 UI를 유지한다.
- `optionText()`는 표시 문구만 변환한다. 연결 방식의 `Wi-Fi`·`GPS`·`Bluetooth`·`LTE`·`5G`, 메모리·용량의 `16GB`·`512GB`·`1TB`, `SSD`·`HDD`, `42mm`, 해상도의 `×`, GPU 코어 표기를 다듬는다. 인식하지 못한 값은 원문을 사용하고 이미 붙은 단위를 중복하지 않는다. 선택·비교에는 원본 값과 SKU ID를 사용한다.
- `front/src/utils/deviceDetail.js`와 `DeviceDetailView.vue`: 스마트워치 전체의 호환 운영체제는 핵심 조건과 추가 요건을 구분해 보여주고, 센서 배열은 실제 항목별 목록으로 표시한다. 여러 센서는 공간에 맞춰 열을 나누며 좁은 너비에서는 줄바꿈한다. 태블릿의 해당 칩셋 문구는 칩명과 CPU·GPU 세부 줄로 표시한다. 상세 사양표에는 원래의 사양값을 유지한다.
- 예시: `/products/tablet/103`은 두 색상 칩으로 선택하며 중복 구성 카드를 보이지 않는다. `/products/laptop/2`는 실버·8코어 GPU와 스타라이트·10코어 GPU를 구성 카드로 선택한다. 긴 공통 사양 예시는 `/products/laptop/93`, 스마트워치 핵심 사양 예시는 `/products/smartwatch/3`이다. 이 주소들은 로컬 서버와 해당 데이터가 실행 중일 때 확인할 수 있다.

관련 회귀 검증 파일은 `front/test/device-detail.test.cjs`다. 이 문서 항목은 코드 구조를 기록하며, 실제 브라우저의 모든 너비·테마에서 재검증했다는 뜻은 아니다. 이번 문서 최신화에는 백엔드·공용 DB·Storage 변경이나 Git 커밋·푸시가 포함되지 않는다.

### 기기 상세와 전체 기기 목록의 최근 본 기기

- `RecentDevices.vue`는 상세 `/products/:category/:modelId`와 목록 `/products`의 오른쪽 여백에 고정된다. 표시 기준은 상세 가로 1536px 이상, 목록 가로 1728px 이상이며 두 화면 모두 세로 540px 이상이다. 중앙 본문과 24px 간격을 두고, 헤더 아래에서 비교 트레이 위까지 사용한다. 긴 목록은 패널 안에서 스크롤할 수 있다.
- 행에는 30px 썸네일과 줄바꿈 가능한 15px 기기 전체 이름을 굵기 700으로 표시한다. 제목은 15px, 행 높이는 최소 44px이며 패널은 오른쪽 여백 안에서 최대 240px까지 사용한다. 링크의 툴팁에는 기기명만 표시한다. 행 오른쪽의 `×`는 해당 옵션 기록만 지우고, ‘전체 지우기’는 이 기능의 전체 기록을 비운다. 개별 삭제 뒤에는 인접한 삭제 버튼이나 패널 제목으로 키보드 포커스를 옮긴다.
- `useRecentDevices.js`는 두 화면의 상태를 공유하고, 상세 조회에서 실제 옵션이 확정된 경우만 브라우저 `localStorage`에 최대 5개까지 최신순으로 저장한다. 같은 모델·옵션은 맨 앞으로 이동하고 다른 옵션은 별도로 유지한다. 항목을 누르면 기존 경로로 이동해 스마트폰의 `?variant=` 또는 다른 기기군의 `?sku=`를 복원한다.
- 개별·전체 삭제는 저장소에도 반영한다. 삭제 전에 시작된 조회는 지운 항목을 다시 저장하지 않으며, 이후 새로 방문하면 다시 기록한다. 기존에 저장된 옵션 ID도 그대로 읽는다. 저장소에 접근할 수 없는 경우 같은 탭에서 화면을 이동해도 메모리의 기록을 사용한다.

### 기기 상세의 찜

- 기기명 옆의 34px 찜 버튼은 목록과 같은 15px `BookmarkIcon.vue`를 사용하며, 목록과 마이페이지가 쓰는 `useSavedStore`에 연결된다. 찜 상태는 카탈로그와 같은 모델 키로 판단하므로 색상·용량이나 SKU를 바꿔도 유지된다. 상세에서 스마트폰을 찜하면 선택 variant를 비교와 마이페이지 가격 추이에 사용한다. 선택값이 없으면 상세에서 조회한 옵션 중 카탈로그 매퍼가 고른 대표 variant를 사용한다. 다른 제품군은 기존 목록처럼 모델 ID를 사용한다.

## 단일 기기 상세 (2026-11-25)

- 공개 경로 `/products/:category/:modelId`, 스마트폰 옵션은 `?variant=`, 기타 제품군 SKU는 `?sku=`로 지정한다. URL 직접 진입과 새로고침에서도 같은 공개 API로 조회한다.
- `DeviceDetailView.vue`는 제품 소개·옵션·수집 당시 참고 가격, 제품군별 핵심/상세 사양, 비교하기·공식 출처를 표시한다. 기존 `/compare`의 레이아웃·주소·선택 로직은 변경하지 않는다.
- 상세 UI는 `SpecComparison.vue`의 제품 이미지 받침·타이포그래피·옵션 pill·가격·아이콘/수치/설명·상세 사양 펼치기 스타일을 상세 페이지의 scoped CSS로 재사용한다. 제품 영역 최대 600px를 중앙에 두고 핵심 사양은 단일 세로 열로 표시한다. 비교 컴포넌트 자체는 수정하지 않는다.
- `deviceDetailOptions.js`는 기존 `skuDimensions`·`skuValue`·`chooseSku`를 재사용한다. 선택 중인 SKU가 있으면 호환되는 옵션을 최대한 보존하고 다른 옵션이 함께 바뀌면 상태 안내를 제공한다. 모델만 지정되면 부분 선택을 유지하다 실제 구성이 유일해지거나 전체 구성 버튼을 누른 경우에만 선택한다. 불가능한 조합은 비활성화한다.
- 기존 `MallLookupBar`와 `PriceTrendChart`를 재사용하며 가격 추이는 선택한 실제 variant/SKU에 한해 제공한다. 768px/480px 반응형 규칙과 긴 옵션 줄바꿈을 적용했으나 390px·768px·1440px 실제 브라우저 화면 검사는 미수행이다.
- `api/catalog.js`의 `model()`은 기존 `GET /api/catalog/:category/models/:modelId`를 사용한다. SKU 목록은 기존 페이지네이션 helper를 재사용한다. 새 API·DB 쓰기·스키마 변경은 없다.
- `utils/deviceDetail.js`에서 ID/제품군/모델·SKU 일치를 검증한다. 여러 SKU는 자동 선택하지 않으며, 명시한 SKU가 없으면 오류를 표시한다. 다른 세대·용량이나 최저가 SKU로 대체하지 않는다.
- 제품군별 사양 허용 목록을 사용하고 내부 점수·불명확한 제품 정보는 노출하지 않는다. 모델 공통 사양과 SKU 옵션을 구분하며 가격은 해당 SKU의 서버 제공 관측값만 사용한다. 가격은 현재 최저가·재고 보장이 아닌 수집 당시 참고값으로 표시한다.
- `CommunityDeviceCard.vue`, 커뮤니티 해시태그, 뉴스의 공통 관련 기기 카드가 상세 경로를 사용한다. 일반 카탈로그 카드 및 기존 저장된 비교 주소는 유지한다.
- 삭제·비공개·없는 모델/옵션은 공개 API의 404 계약에 따라 함께 안내하며, 잘못된 주소 및 일시적인 조회 실패는 별도 상태로 처리한다.
- 조립 PC는 `/pc`의 별도 부품/견적 구조이며 이 상세 경로 대상이 아니다. 6개 제품군 ID와 혼용하지 않는다. PC 개별 부품 상세는 별도 라우팅·표시 계약 설계가 필요하다.
- `front/test/device-detail.test.cjs`는 6개 제품군 렌더링, ID/옵션 보존, 옵션 미선택, 오류·비공개 대응, 가격·링크 안전성 및 게시글 예시 동선을 Mock API로 검증한다. 실제 브라우저 반응형/터치 검사는 미수행이다.

> 기준 코드: `/Users/ijaehyeog/Desktop/final_project_team/front`  
> 이 문서는 Vue 3 프론트엔드의 실제 파일 구조, 화면별 API 연동, 디자인 유지 원칙(특히 **기기 비교 화면**), 팀원 수정 가이드를 정리한 공식 안내서입니다.

---

## 1. 프론트엔드 전체 구조 및 파일별 역할

### 1-1. 진입점 · 설정 · 상태 관리 · 라우터

| 파일 경로 | 담당 기능 | 연결 관계 | 수정 상황 / 주의사항 |
|---|---|---|---|
| `front/package.json` | 의존성 및 실행 스크립트 | `vue`, `vuetify`, `vue-router`, `vuex`, `scripts/process-official-renders.mjs` | 실행 스크립트(`serve`, `build`, `images:process`) 확인 및 패키지 추가 시 |
| `front/vue.config.js` | 개발 서버 및 API 프록시 | `host: 127.0.0.1`, `port: 8080`, `/api` → `http://127.0.0.1:3000` | 백엔드 포트 변경, 웹팩 폴링(`EMFILE` 방지) 조정 시 |
| `front/src/main.js` | Vue 앱 마운트 | `App.vue`, `router`, `store`, `plugins/vuetify.js`, `styles/global.css` | 전역 플러그인 등록 시 |
| `front/src/App.vue` | 전역 셸, 내비게이션, 로그인/로그아웃 상태 | `store`, `router`, `AppButton.vue`, `StatusPanel.vue` | 상단 헤더 메뉴, 전역 오류 배너 수정 시 |
| `front/src/router/index.js` | 페이지 라우팅 및 인증 가드(`requiresAuth`) | 모든 `views/*.vue`, `store.dispatch('restore')` | 새 화면 추가, 비로그인 접근 제한 설정 시 |
| `front/src/store/index.js` | Vuex 전역 인증 상태 (`user`, `authError`) | `api/client.js` (`/api/auth/me`, `/login`, `/logout`) | 인증 상태 동기화 변경 시 (`restore` 가드 유지 필수) |

### 1-2. API 통신 및 컴포저블 (`front/src/api/`, `front/src/composables/`)

| 파일 경로 | 담당 기능 | 주요 함수 / 처리 | 연결 파일 |
|---|---|---|---|
| `front/src/api/client.js` | 공통 `fetch` 래퍼, `ApiError`, CSRF 자동 발급 | `request()`, `clearCsrf()` — `/api/*` 동일 출처만 허용, 상태 변경 시 `/api/auth/csrf` 선행 호출 및 `X-CSRF-Token` 주입 | `store`, 모든 `api/*.js`, `useMemberApi.js` |
| `front/src/api/messages.js` | 인증 오류 코드 → 한국어 메시지 매핑 | `authMessage()` | `App.vue`, `AuthView.vue` |
| `front/src/api/smartphones.js` | 스마트폰 목록(페이지네이션)·상세·보유 기기 검색 | `createSmartphoneApi()` (`list`, `listAll`, `get`, `search`) | `CompareView.vue` |
| `front/src/api/catalog.js` | 6개 제품군 카테고리·모델·SKU·비교 API 클라이언트 | `createCatalogApi()` (`categories`, `models`, `skus`, `compare`) | `CompareView.vue` |
| `front/src/api/recommendations.js` | 성향 분석, 추천, 대화형 질문/답변, 이력 CRUD | `createRecommendationApi()`, `recommendationMessage()` | `RecommendView.vue`, `HistoryView.vue`, `RecommendationDetailView.vue` |
| `front/src/api/admin.js` | 관리자 세션, 후보 목록·상세, 검수·등록 요청 | `fetchAdminSession`, `fetchAdminCandidates`, `submitCandidateReview`, `registerAdminCandidate` | `AdminCandidatesView.vue` |
| `front/src/composables/useMemberApi.js` | 인증 필요 회원 API 래퍼 (`401` 시 `/login` 이동) | `memberRequest()` | `ProfileView.vue`, `DevicesView.vue`, `RecommendView.vue`, `HistoryView.vue`, `CompareView.vue` |

### 1-3. 화면(`views/`) · 컴포넌트(`components/`) · 유틸 · 디자인 · 데이터

- **화면 (`front/src/views/`, 16개)**:
  - `HomeView.vue` (`/`): 5-슬라이드 메인 랜딩 및 3D WebGL(`AuraRibbonBg`, `HeroNeonGlobe`, `HeroTrophyStage` — 라우트 지연 로딩 및 `three` 동적 임포트로 초기 진입 JS 경량화)
  - `CatalogView.vue` (`/products`): 6개 제품군 통합 탐색, 한/영·초성 검색, 찜 및 하단 비교함 트레이(`CompareTray.vue`)
  - `DeviceDetailView.vue` (`/products/:category/:modelId`): 단일 기기 상세(`?variant=` / `?sku=`), 사양·참고가격·가격 추이
  - `AuthView.vue` (`/login`, `/register`): 로그인 및 회원가입
  - `ProfileView.vue` (`/profile`, `/devices`는 `/profile#my-devices`로 리다이렉트): 성향 프로필 CRUD 및 보유 기기 통합 관리(`MyDevicesSection.vue`, `SavedDevicesSection.vue`, `UpgradeNotice.vue`)
  - `DevicesView.vue`: 보유 기기 관리 레거시 뷰 (라우트는 `/profile#my-devices`로 통합)
  - `CompareView.vue` (`/compare`): 6개 제품군 선택 및 비교 (`SpecComparison.vue` / `CatalogComparison.vue`, 4분류 객관 배지·실측 성능·가격 추이·쇼핑몰 링크)
  - `RecommendView.vue` (`/recommend`, `/upgrade`): 단계형 맞춤 추천 및 업그레이드 추천 (`RecommendationQuestions.vue`, `RecommendationResult.vue`)
  - `RecommendationDetailView.vue` (`/recommendations/:id`): 과거 추천 상세 조회 (`RecommendationResult.vue`)
  - `HistoryView.vue` (`/history`): 추천 이력 목록 조회·삭제
  - `PcBuilderView.vue` (`/pc`): 조립 PC (`PC-FIT`) 8부품 맞춤 견적·12대 호환성·2단계 비동기 AI 리포트·예산 배분 차트·게임 체감 게이지·내 저장 견적함 및 2개 견적 비교
  - `EditorialView.vue` (`/community`, `/community/:id`, `/notices`): 휴대폰 이야기(익명 댓글·추천·조회수·관련 기기 태그·사진 첨부) 및 공지사항
  - `NewsView.vue` (`/news`, `/news/:id`)는 사진이 확인된 기사를 상단에서 2×2로 순환하고, 목록과 상세에서는 같은 뉴스 사진 정보를 조회한다. 상세의 관련 기기가 세 개면 한 줄에 배치한다. [뉴스 구현 기록](NEWS_IMPLEMENTATION.md)
  - `AdminCandidatesView.vue` (`/admin`, `/admin/test2`는 `/admin`으로 리다이렉트): 통합 관리자 대시보드(운영 요약·이용 추이·가격 상태·후보 검수·콘텐츠 발행·모더레이션·메뉴 설정·회원 관리)
  - `PlaceholderView.vue`: 확장용 공통 안내 뷰
  - `ErrorView.vue` (`/error`, `/:pathMatch(.*)*`): 오류 및 404 안내 (`StatusPanel.vue`)
- **테스트 (`front/test/`, 21개 `.test.cjs`)**: `admin-*`, `community-*`, `compare-ui`, `danawa-price-display`, `device-detail`, `devices-ui`, `editorial-ui`, `headline-rotation`, `history-ui`, `home-ui`, `news-*`, `notice-content`, `pc-builder-ui`, `price-trend-saved`, `recommendation-ui`, `unified-catalog` 등
- **스타일 · 디자인 · 데이터 · 정적 자산**:
  - `front/src/design/tokens.js`, `front/src/plugins/vuetify.js`, `front/src/styles/home-theme.css`, `front/src/styles/global.css`: Spotlight Blue Dark / Spotlight White 듀얼 테마 및 전역 스타일
  - `front/src/data/`: `user-official-renders.json`, `product-color-image-map.json`, `editorial.js`, `news-photo-credits.json`, `globePolys.js`, `supplemental-devices.json`
  - `front/public/`: `index.html`, `favicon.ico`, `favicon.svg`, `images/official/`, `images/products/`, `images/news/`

---

## 2. 화면별 기능 및 API 연결 표

| 화면 | URL 경로 | Vue View | 주요 컴포넌트 | 호출 API | 로그인 필요 | 사용자 수행 작업 |
|---|---|---|---|---|:---:|---|
| **홈** | `/` | `HomeView.vue` | `AuraRibbonBg`, `HeroNeonGlobe`, `HeroTrophyStage` | `GET /api/catalog/categories`, `/api/smartphones` 등 | 아니오 | 서비스 탐색, 빠른 검색, 추천/비교/PC 이동 |
| **전체 기기 탐색 · 상세** | `/products`, `/products/:category/:modelId` | `CatalogView.vue`, `DeviceDetailView.vue` | `ProductCard`, `CompareTray`, `PriceTrendChart`, `MallLookupBar` | `GET /api/smartphones`, `/api/catalog/:category/models*`, `/skus`, `/price-history` | 아니오 | 한/영·초성 검색, 필터, 찜, 비교함 담기, 단일 기기 상세 확인 |
| **로그인 · 회원가입** | `/login`, `/register` | `AuthView.vue` | `AppButton.vue` | `POST /api/auth/login`, `POST /api/auth/register` | 아니오 | 회원가입, 로그인 (비로그인 전용) |
| **프로필 · 보유 기기** | `/profile` (`/devices` 리다이렉트) | `ProfileView.vue` | `MyDevicesSection`, `SavedDevicesSection`, `UpgradeNotice` | `GET/PUT/DELETE /api/profile`, `/api/owned-devices*`, `/api/upgrade-offer*` | **예** | 성향·예산·선호 브랜드 관리, 보유 기기 CRUD, 3년 경과 알림 관리 |
| **제품군별 스펙 비교** | `/compare` | `CompareView.vue` | `SpecComparison.vue` (스마트폰), `CatalogComparison.vue` (기타 5종) | `GET /api/smartphones*`, `GET /api/catalog/:category/*`, `/compare`, `/price-history` | 아니오 | 카테고리 전환, 2~3개 모델/SKU 선택, 옵션 변경, 객관 스펙·실측·가격 추이 비교 |
| **맞춤형 추천 · 업그레이드 판단** | `/recommend`, `/upgrade` | `RecommendView.vue` | `RecommendationQuestions.vue`, `RecommendationResult.vue` | `POST /api/analysis`, `POST /api/recommendations`, `POST /api/catalog/:category/recommendations`, `GET/POST /api/recommendations/conversation`, `GET /api/upgrade-offer` | **예** | 6개 제품군 선택, 자연어/조건 입력, 추가 질문 응답, 추천 및 `KEEP`/`REPLACE`/`DEFER`/`CLARIFY` 확인 |
| **추천 이력 · 상세** | `/history`, `/recommendations/:id` | `HistoryView.vue`, `RecommendationDetailView.vue` | `RecommendationResult.vue` | `GET /api/recommendations`, `GET/DELETE /api/recommendations/:id` | **예** | 과거 추천 목록 조회, 상세 결과 다시 보기, 이력 삭제 |
| **조립 PC (`PC-FIT`)** | `/pc` | `PcBuilderView.vue` | 내장 위자드·예산 차트·호환성·저장 견적 비교 모달 | `GET /api/pc/parts`, `POST /api/pc/builds/recommend`, `/explain`, `/swap`, `/compatibility`, `/compare`, `/owned/diagnosis`, `/builds/save*`, `/saved*` | 조회 공개 / 저장 **예** | 자연어/위자드 8부품 견적 산출, 12대 호환성·부품 교체, 보유 PC 진단, 견적 저장·비교·공유 |
| **커뮤니티 · IT 뉴스 · 공지** | `/community*`, `/news*`, `/notices` | `EditorialView.vue`, `NewsView.vue` | `CommunityEditor`, `CommunityComments`, `CommunityDeviceCard`, `NewsHeadlines` | `GET /api/editorial/*`, `/api/announcements`, `POST/PUT/DELETE /api/editorial/community*` | 조회 공개 / 작성 **예** | 커뮤니티 글·익명 댓글·추천·기기 태그, IT 뉴스 탐색, 공지사항 확인 |
| **관리자 대시보드** | `/admin` (`/admin/test2` 리다이렉트) | `AdminCandidatesView.vue` | `AdminEditorial`, `AdminManagementSettings`, `AdminMenuSettings`, `AdminPriceHealth`, `AdminReviewDesk`, `CommunityModeration` | `GET /api/admin/session`, `/overview`, `/ops-health`, `/activity`, `/users`, `/candidates*`, `/editorial*`, `/announcements*`, `/navigation-settings` | **예** (관리자) | 운영 통계·헬스 확인, 후보 검수·승인, 공지·뉴스·메뉴 관리, 커뮤니티 모더레이션 |

- **기기 이야기 검색** — `/community`의 게시글 검색은 가로 580px 초과 화면에서 분류 오른쪽에, 580px 이하 화면에서 분류 아래에 표시한다. 제목·본문 검색과 분류 필터를 함께 적용하며, 일치하는 글이 없으면 검색 결과 없음 메시지를 표시한다. 검색창은 IT 뉴스 검색창과 같은 라이트·다크 테마 색상과 여백을 사용한다.

---

## 3. 백엔드 API 연결 및 오류 처리

- **`/api` 프록시 및 동일 출처**: 브라우저는 `http://127.0.0.1:8080/api/...`로 요청하고, `front/vue.config.js`가 이를 `http://127.0.0.1:3000`으로 프록시합니다. `client.js`는 `/api/`로 시작하는 동일 출처 상대 경로만 허용하며 `credentials: 'same-origin'`으로 `sid` 쿠키를 전송합니다.
- **CSRF 토큰 흐름**: `GET`/`HEAD` 외의 요청(`POST`, `PUT`, `DELETE`) 시 `client.js`가 메모리에 `csrfToken`이 없으면 `GET /api/auth/csrf`를 먼저 호출해 토큰을 확보한 뒤 `X-CSRF-Token` 헤더에 담아 전송합니다.
- **인증 실패 · 권한 오류**:
  - `router.beforeEach`가 `store.dispatch('restore')`(`/api/auth/me`)로 세션을 복원하며, `requiresAuth` 페이지에서 미인증 시 `/login?next=...`로 이동시킵니다.
  - `useMemberApi.js`는 API 호출 중 `401`이 반환되면 `store.commit('user', null)` 후 `/login`으로 이동시킵니다.
- **로딩 · 빈 결과 · 네트워크 오류**: 네트워크 단절 시 `ApiError(0, 'NETWORK_ERROR')`를 발생시키며 자동 재전송하지 않습니다. 각 화면은 `loading`, `error`, 빈 배열 상태를 분리해 표시합니다.
- **보안 수정 동기화 안내**: 백엔드 관리자 권한(`ADMIN_USER_IDS`) 및 `backend/certs/prod-ca-2021.crt` TLS 검증이 적용되어 있으며, `/api/auth/*` 및 `/api/admin/*` 연동 시 해당 계약을 기준으로 확인합니다.

---

## 4. 주요 UI 정책

1. **내부 추천 점수 화면 비공개**: 서버 응답에서 내부 가중치·점수가 제거되며, 프론트엔드에서도 점수를 표시하거나 역산하지 않습니다.
2. **가격 미확인 제품의 표시 방식**: `priceDisplay.js`와 `catalogComparison.js` (`priceStatusLabel`)를 통해 가격이 없으면 임의 추정을 하지 않고 `가격 확인 불가`, `신품 판매처 확인 불가` 등 실제 상태를 명시합니다. 다나와 참고가에는 `다나와 수집 당시 참고 가격` 안내 문구를 함께 표시합니다.
3. **모델과 SKU 구분**: 스마트폰은 `(모델 + 용량/RAM/색상 variant)` 단위로, 비스마트폰 5개 제품군은 `model` 선택 후 `chooseSku()`로 세부 `SKU` 옵션을 전환합니다.
4. **예산 초과 대안 표시**: `RecommendationResult.vue`에서 기본 예산 내 결과와 구분해 예산 소폭 초과 대안(`budget_alternatives`)을 별도 영역으로 안내합니다.
5. **추천 사유 및 장단점**: 서버가 검증한 `reason_codes`, `evidence`, `explanation`, `uncertainties`만 렌더링합니다.
6. **`KEEP` / `REPLACE` / `DEFER` / `CLARIFY` 표시**: 보유 기기 연계 추천 시 서버가 확정한 업그레이드 판정 배지 및 비교 근거를 표시합니다.
7. **로딩 · 오류 · 빈 상태 및 반응형**: Vuetify `v-alert`, `role="status"`, `StatusPanel.vue`로 상태를 명확히 전달하며 모바일/태블릿/데스크톱 반응형 레이아웃을 지원합니다.

---

## 5. 기기 비교(Compare) 기존 디자인 유지 원칙 (필수 준수)

> **기준 문서**: [`docs/DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) *(향후 MD 통합 과정에서도 삭제하지 않고 **보존 대상**으로 지정)*  
> **원칙**: **기기로움의 기기 비교 화면(`/compare`)은 우리 팀이 기존에 제작한 UI/UX 디자인을 그대로 유지합니다.**

### 현재 적용된 비교 화면 디자인 규칙 (`SpecComparison.vue`, `CatalogComparison.vue`, `tokens.js`)
- **컬러 및 톤**: 화이트(`#FFFFFF`) · 라이트 그레이(`#F5F5F7`) · 블랙(`#111111`) · 뉴트럴 그레이(`#52525B`, `#71717A`, `#E5E5E7`) 중심의 제조사 중립적 팔레트 유지.
- **레이아웃 및 비교표 구조**:
  - **Sticky Comparison Header** (`.sticky-compare-bar`): 스크롤 시에도 비교 중인 기기명과 변경/선택 버튼을 상단에 고정.
  - **수직 제품 컬럼 그리드** (`.apple-columns-grid` / `.device-grid`): 좌측 라벨 컬럼이나 과도한 테두리·주관적 우열 배지 없이 깔끔한 수직 제품 열 중심 배치.
  - **핵심 사양 + 아코디언 상세** (`.detail-accordion-btn`): 핵심 지표 우선 노출 후 전체 세부 사양은 아코디언으로 점진적 공개.
  - **공통 카탈로그 제어**: `차이 있는 항목만 보기` 체크박스, `2개`/`3개 비교` 필 버튼(`rounded="pill"`), SKU 옵션 선택 패널.
- **반응형 · 접근성**: `800px` / `560px` 미디어 쿼리 브레이크포인트, `2px solid #111111` 포커스 링, `@media (prefers-reduced-motion: reduce)` 애니메이션 비활성화.

### 비교 화면 수정 시 엄수 사항
1. 비교 기능 개선이나 API 연동 중 **기존 디자인을 임의로 재설계하거나 외부 템플릿으로 교체하지 않습니다.**
2. 신규 제품군(예: 향후 PC-FIT 등)을 비교에 추가하더라도 `CatalogComparison.vue` / `SpecComparison.vue` 및 `docs/DESIGN_SYSTEM.md`의 기존 비교 UI 구조를 기준으로 확장합니다.
3. 수정 시 반드시 함께 확인할 파일: `front/src/views/CompareView.vue`, `front/src/components/SpecComparison.vue`, `front/src/components/CatalogComparison.vue`, `front/src/utils/catalogComparison.js`, `front/src/design/tokens.js`, `docs/DESIGN_SYSTEM.md`, 그리고 테스트 `front/test/compare-ui.test.cjs` 및 `front/test/danawa-price-display.test.cjs`.

---

## 6. 조원 개발 가이드 (작업별 수정 순서 및 영향 테스트)

| 작업 | 수정할 파일 및 순서 | 함께 실행할 테스트 |
|---|---|---|
| **1. 새로운 화면 추가** | ① `front/src/views/<NewView>.vue` 작성 → ② `front/src/router/index.js` 라우트 등록 (`requiresAuth` 설정) → ③ `front/src/App.vue` 메뉴 링크 추가 | 해당 신규 뷰 테스트 작성 |
| **2. 추천 결과 화면 수정** | ① `front/src/components/RecommendationResult.vue` → ② 필요 시 `front/src/views/RecommendView.vue`, `RecommendationDetailView.vue` → ③ `priceDisplay.js` 확인 | `node --test test/recommendation-ui.test.cjs test/history-ui.test.cjs test/danawa-price-display.test.cjs` |
| **3. 제품 비교 항목 추가** | ① `docs/DESIGN_SYSTEM.md` 확인 → ② 스마트폰: `SpecComparison.vue` / 기타 5종: `CatalogComparison.vue` & `utils/catalogComparison.js` → ③ `CompareView.vue` | `node --test test/compare-ui.test.cjs test/danawa-price-display.test.cjs` |
| **4. 백엔드 API 변경 대응** | ① `front/src/api/*.js` 요청/매핑 수정 → ② `api/messages.js` 오류 코드 추가 → ③ 호출 `views/*.vue` 및 `store/index.js` 반영 | 영향받는 `front/test/*.test.cjs` |
| **5. 회원가입·로그인 UI 수정** | ① `front/src/views/AuthView.vue` → ② `front/src/api/messages.js` → ③ `front/src/store/index.js` (`restore`/`login`) | `node --test test/home-ui.test.cjs` 및 백엔드 `test:auth` |
| **6. 보유 기기·업그레이드 화면 수정** | ① `front/src/views/DevicesView.vue` → ② `front/src/components/UpgradeNotice.vue` → ③ `RecommendView.vue` 연계 확인 | `node --test test/devices-ui.test.cjs` |
| **7. 제품 이미지 추가** | ① 원본 이미지를 `front/assets-source/official-renders/originals/`에 `<모델번호>__<색상명>.<확장자>` 또는 `<모델번호>/<색상명>.<확장자>` 규칙으로 배치 (`metadata.json`에 출처·라이선스·`allowBgRemoval` 선택 등록) → ② `cd front && npm run images:process` 실행 (`front/public/images/official/optimized/` 생성 및 `user-official-renders.json` 자동 갱신, 미매칭은 `processing-report.json` 격리) → ③ `front/src/utils/deviceImages.js` 매니페스트 확인 | `node --test test/compare-ui.test.cjs` |
| **8. Vuetify 공통 스타일 수정** | ① `front/src/design/tokens.js` → ② `front/src/plugins/vuetify.js` → ③ `front/src/styles/global.css` | `npm run build` 및 전체 `front/test/*.cjs` |

---

## 7. 로컬 실행 및 테스트 (`front/package.json` 기준)

### 실행 명령
```bash
cd front
npm install
npm run serve   # 개발 서버 기동: http://127.0.0.1:8080 (/api -> http://127.0.0.1:3000 프록시)
npm run build   # 프로덕션 번들 빌드 검증
```

### 프론트엔드 테스트 명령 (`front/test/*.cjs`)
`front/package.json`에는 별도 `"test"` 스크립트가 정의되어 있지 않으므로, `front/` 디렉터리에서 Node 내장 테스트 러너로 실행합니다.
```bash
cd front
node --test test/compare-ui.test.cjs
node --test test/*.test.cjs
```

### Mac·Windows 실행 차이 및 자주 발생하는 API 연결 오류
- **Origin 불일치 (`CSRF_INVALID` / `403`)**: 브라우저 주소창이 `http://localhost:8080`인데 `backend/.env`의 `APP_ORIGIN`이 `http://127.0.0.1:8080`이면 `Origin` 검증에 실패합니다. **`http://127.0.0.1:8080`으로 통일**해 접속하세요.
- **백엔드 미기동 (`504` / `ECONNREFUSED` / `NETWORK_ERROR`)**: 프론트(`:8080`)만 실행하고 백엔드(`:3000`)를 켜지 않으면 `/api/*` 프록시가 실패합니다. 반드시 `backend`에서 `npm run start`를 먼저 실행하세요.
- **Windows 경로 차이**: `npm run serve`, `npm run build`, `node --test test/*.test.cjs`는 Windows PowerShell에서도 동일하게 동작합니다. (단, `npm run images:process`는 로컬 Python `remove_bg.py` 환경이 필요할 수 있습니다.)
