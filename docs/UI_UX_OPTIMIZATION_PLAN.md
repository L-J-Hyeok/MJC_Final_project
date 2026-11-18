# 기기로움(GIKIROUM) UI/UX · 검색 · 디자인 통합 · 성능 최적화 8단계 기획서

> 작성일: 2026-11-17
> 목적: 사용자 피드백 1~8번(다크 모드 네비바 버그, 보유 기기 마이페이지 통합, 한/영 검색 및 끊김 제거, MJC 페이지 디자인/배경 통일, 비교 가격 UI 개선, 우측 네비바 정리, 전체 성능 최적화)에 대한 원인 분석 및 단계별 구현 계획.

---

## 전체 진행 순서 요약

| Step | 핵심 과제 | 주요 영향 파일 |
|---|---|---|
| **Step 1** | 다크 모드 `전체` 드롭다운 및 카테고리 이동 시 네비바 이상 전환 수정 | `App.vue`, `router/index.js`, `global.css`, `home-theme.css` |
| **Step 2** | 상단 네비바 `보유 기기` 제거 및 마이페이지(`/profile`) 내부 통합 | `App.vue`, `router/index.js`, `ProfileView.vue`, `DevicesView.vue` |
| **Step 3** | `/products` 한/영 양방향 검색 + 접두/부분(`i`·한글 등) 실시간 매칭 | `unifiedCatalog.js`, 신규 `catalogSearch.js`, `CatalogView.vue` |
| **Step 4** | `/products` 검색 시 입력 끊김(랙) 제거 & IME/렌더링 분리 | `CatalogView.vue`, `ProductCard.vue`, `unifiedCatalog.js` |
| **Step 5** | 나머지 MJC 페이지 배경·로고·테마 통합 (다크/화이트 일관화) | `App.vue`, `global.css`, `RecommendView.vue`, `ProfileView.vue`, `HistoryView.vue`, `AuthView.vue`, `CompareView.vue` 등 |
| **Step 6** | `/compare` 판매처 안내 소형화 + `다나와 · 네이버 · 쿠팡` 3버튼 적용 | `SpecComparison.vue`, `CatalogComparison.vue`, `CompareView.vue`, `shopping.js` |
| **Step 7** | 우측 네비바 정리 (`로그인/회원가입/추천시작하기` 묶음 + `DARK/WHITE` 맨 오른쪽) | `App.vue`, `global.css` |
| **Step 8** | 사이트 전체 렉(성능/GPU/API/DOM) 최적화 | `HeroTrophyStage.vue`, `AuraRibbonBg.vue`, `HeroNeonGlobe.vue`, `HomeView.vue`, `unifiedCatalog.js`, `ProductCard.vue` |

---

## Step 1. 다크 모드 `전체` 드롭다운 · 카테고리 이동 시 네비바 이상 전환 해결

### 1) 관측된 근본 원인
1. **일부 라우트만 테마 셸(`isThemedShell`) 적용**: `front/src/router/index.js`에서 `meta: { themedShell: true }`가 `/`와 `/products`에만 설정되어 있음.
   - `App.vue`는 `:data-home-theme="isThemedShell ? themeStore.current : undefined"`로 테마를 바인딩하므로, `/compare`·`/recommend`·`/login` 등에 진입하는 순간 `header.site-header`에서 `is-home-shell`과 `data-home-theme="dark"`가 사라짐.
   - 그 결과 다크 모드(`DARK`) 토글이 켜진 상태에서도 네비바와 드롭다운이 즉시 밝은 흰색(`global.css`의 `rgba(255, 255, 255, 0.94)`)으로 뒤집힘.
2. **전환 순간 회색 글씨 플래시**: `.desktop-nav a`의 `transition: color 0.15s ease`와 헤더 배경색 즉시 스냅이 어긋나, 다크 페이지(`/products`) → `/compare` 이동 직후 잠깐 흰 배경 위에 밝은 회색(`#cbd5e1`) 링크가 희미하게 보이는 현상 발생.
3. **드롭다운 Active 표시 및 투과 가독성 문제**:
   - `<router-link :to="{ path: '/products', query: { category: ... } }">`가 쿼리를 무시하고 경로(`/products`)만 일치해도 6개 항목 모두에 `router-link-active router-link-exact-active`를 동시에 부여함.
   - `.nav-dropdown__menu` 배경이 반투명(`var(--glass-s)`)이어서 드롭다운 뒤 Hero 제목이나 카드 텍스트가 글자 사이로 비쳐 보임.
4. **미세 좌우 시프트(약 7.5~15px)**: `/`는 `position: fixed` + `html.snap-lock`(스크롤바 없음 `1280px`), `/products`·서브페이지는 `position: sticky` + 스크롤바(`1265px`)가 생겨 전환 시 네비바 우측 여백이 흔들림.

### 2) 해결 설계
- **전 라우트 상시 테마 셸 유지**: `App.vue`에서 특정 라우트 분기를 제거하고 최상위 루트(`<v-app>` 및 `header.site-header`)에 `data-home-theme="themeStore.current"`와 `is-home-shell` 클래스를 상시 적용.
- **드롭다운 불투명도 및 Active 정확도 개선**:
  - `.nav-dropdown__menu` 배경 불투명도를 상향(Dark `rgba(10, 20, 38, 0.96)`, White `rgba(255, 255, 255, 0.98)`), 가독성 확보.
  - Vue Router 기본 `router-link-active` 의존 대신 `isCategoryActive(item)` 헬퍼로 `route.path === '/products' && (route.query.category || '') === itemCat`인 **단 1개 항목만** 활성화 표시.
- **레이아웃 시프트 차단**: `html`에 `scrollbar-gutter: stable` 검토 및 `.desktop-nav a`의 hover/active `font-weight` 변경으로 폭이 늘어나지 않도록 `text-shadow`/색상/하단 인디케이터로 강조.

### 3) 검증 기준
- 다크 모드에서 `/` → `전체` hover → `스마트폰` → `태블릿` → `노트북` → `스마트워치` → `오디오` → `/compare` → `/recommend` 순회 시 헤더 배경, 글자색, 높이(`64px`), 좌우 정렬이 단 한 프레임도 튀지 않고 동일하게 유지됨.

---

## Step 2. 상단 네비바 `보유 기기` 제거 및 마이페이지(`/profile`) 통합

### 1) 현황
- `App.vue` `navigation` 배열에 `{ to: '/devices', label: '보유 기기' }`가 포함되어 상단 네비바와 모바일 메뉴에 독립 노출됨.
- `ProfileView.vue` 상단에는 `"보유 기기 관리하기 →"` 이동 링크만 존재하고, 실제 기기 CRUD UI는 `DevicesView.vue`(187줄)에 분리되어 있음.

### 2) 해결 설계
- **상단 네비바·모바일 메뉴 정리**: `App.vue`의 `navigation` 및 푸터 링크에서 독립 `보유 기기` 항목 제거.
- **재사용 컴포넌트 추출**: `DevicesView.vue`의 핵심 보유 기기 관리 UI(목록 카드, 등록/수정/삭제 다이얼로그, 대표 스마트폰 지정, `UpgradeNotice`, `/upgrade?device=` 연동)를 `front/src/components/profile/MyDevicesSection.vue`로 분리.
- **마이페이지(`/profile`) 통합**:
  - 로그인 사용자가 `/profile`에 진입하면 상단에 **회원 정보 + 내 보유 기기 관리(`#my-devices`)** 섹션(또는 깔끔한 상단 탭: `생활·선호 프로필` / `보유 기기 관리`)이 바로 나타나고, 아래로 기존 공통 성향·스마트폰 선호 폼이 자연스럽게 이어짐.
  - 기존 `/devices` URL은 **호환용 리다이렉트**(`redirect: '/profile#my-devices'`)로 유지하여 추천 화면(`/recommend`, `/upgrade`)이나 과거 북마크에서 접근해도 깨지지 않도록 보장.

### 3) 검증 기준
- 상단 네비바에 `보유 기기` 메뉴가 보이지 않음.
- 로그인 후 `/profile`에서 보유 기기 조회·등록·수정·삭제·대표 스마트폰 지정 및 유지/교체 판단 이동이 모두 정상 동작.

---

## Step 3. `/products` 한/영 양방향 검색 및 부분·접두(`i`, 한글) 즉시 매칭

### 1) 현황 및 한계 (`front/src/api/unifiedCatalog.js`)
- 현재 `filterUnifiedProducts`는 단순 문자열 포함(`hay.includes(normQ)`)만 검사.
- DB/모델명이 대부분 영문(`iPhone 17 Pro Max`, `Galaxy S25 Ultra`, `MacBook Air 15`, `LG gram Pro`)으로 저장되어 있어 `"아이폰"`, `"갤럭시"`, `"맥북"`, `"버즈"`, `"워치"` 같은 한글 검색 시 결과 0건 반환.
- `"i"` 한 글자 검색 시 단어 시작(`iPhone`, `iPad`, `IdeaPad`)뿐 아니라 중간 철자(`Titanium`, `Xiaomi`, `Flip`, `Pixel` 등)까지 섞여 직관성이 떨어짐.

### 2) 해결 설계: `front/src/utils/catalogSearch.js`
1. **한 ↔ 영 브랜드·라인업·모델 별칭 사전 구축**:
   - 브랜드: `애플↔apple`, `삼성↔samsung`, `엘지↔lg`, `소니↔sony`, `보스↔bose`, `가민↔garmin`, `샤오미↔xiaomi`, `레노버↔lenovo`, `에이수스/아수스↔asus`, `제이비엘↔jbl`.
   - 시리즈/제품어: `아이폰↔iphone`, `갤럭시↔galaxy`, `에스↔s`, `제트↔z`, `플립↔flip`, `폴드↔fold`, `울트라↔ultra`, `플러스↔plus`, `프로↔pro`, `맥스↔max`, `미니↔mini`, `에어↔air`, `아이패드↔ipad`, `탭↔tab`, `맥북↔macbook`, `그램↔gram`, `젠북↔zenbook`, `비보북↔vivobook`, `싱크패드/씽크패드↔thinkpad`, `아이디어패드↔ideapad`, `리전↔legion`, `터프↔tuf`, `워치/애플워치↔watch`, `버즈↔buds`, `에어팟↔airpods`, `스피커↔speaker`.
   - 붙여쓰기·구분자 정규화: `"아이폰17"` / `"아이폰 17"` / `"iphone17"` / `"갤S25"` 모두 동일 토큰으로 인식.
2. **초성 & 부분 입력 매칭 지원**:
   - 한글 모델/별칭 문자열에 대한 초성 인덱스(`ㅇㅇㅍ` → `아이폰`, `ㄱㄹㅅ` → `갤럭시`) 및 자모/부분 음절(`"아이"`, `"갤"`, `"맥"`) 접두 일치 지원.
3. **사전 인덱스 생성 + 관련도 스코어 정렬**:
   - 카탈로그 로드 시 제품당 `searchIndex`(원문 소문자 + 정규화 토큰 + 한글 확장 키워드 + 초성 문자열)를 **1회만 미리 생성**.
   - 1~2글자 짧은 검색어(예: `"i"`, `"g"`, `"s"`, `"아"`)는 **단어/모델명 접두사(`startsWith`) 또는 별칭 접두사 매칭을 우선** 적용해 `"i"` 입력 시 `iPhone` · `iPad` · `IdeaPad` 계열이 깔끔하게 쭉 나오고, 다중 단어 입력(`"애플 17 프로"`)은 공백 분리 AND 매칭으로 정밀 필터링.

### 3) 검증 기준
- `/products`에서 `"아이폰"`, `"아이"`, `"ㅇㅇㅍ"`, `"i"`, `"갤럭시"`, `"울트라"`, `"맥북"`, `"그램"`, `"워치"`, `"버즈"` 입력 시 각각 의도된 기종이 즉시 상단에 정확히 노출됨.

---

## Step 4. `/products` 검색 시 입력 끊김(뚝뚝 끊김) 제거

### 1) 관측된 근본 원인 (`CatalogView.vue`, `ProductCard.vue`, `home-theme.css`)
1. **키 입력 ↔ URL 동기화 ↔ Watcher 피드백 루프**:
   - `<input v-model="qInput">` 변경 즉시 `filteredProducts` computed가 108개 전체를 필터/정렬하고 DOM을 바꿈.
   - 260ms 뒤 `onSearchInput`이 `router.replace()`를 호출하면 `watch(() => route.query)`가 다시 실행되어 7개 필터 ref를 재대입.
2. **108장 카드 동시 렌더링 + `backdrop-filter` 합성 비용**:
   - 필터 변경마다 화면 밖 카드까지 포함한 최대 108개의 `<ProductCard>` 전체 DOM diff/레이아웃 재계산이 발생하고, `.card`의 `backdrop-filter: blur(18px)`가 스크롤/타이핑 프레임을 끌어내림.
3. **한글 IME 조합 간섭**: 한글 입력 중(`composition`) 매 자모마다 검색이 발화하면 조합 끊김과 함께 불필요한 잦은 재렌더 유발.

### 2) 해결 설계
- **입력 State와 필터 State 분리**:
  - `qInput`(input 즉시 바인딩, `v-model` 유지해 타이핑 체감 지연 0ms)과 `debouncedQuery`(120~140ms 디바운스 후 실제 필터 계산)를 분리.
  - 한글 조합 중에는 불필요한 URL sync를 보류하고, `router.replace()`는 `400ms` 디바운스 + `JSON` 비교로 동일 쿼리면 건너뛰어 route watcher 역반영 루프 차단.
- **렌더링 부하 절감 (`ProductCard` & 그리드)**:
  - 카탈로그 검색 시 매번 객체를 새로 만들지 않도록 `searchIndex` 사전 계산 + `filterUnifiedProducts` 결과를 가볍게 유지.
  - `.pcard`에 `content-visibility: auto; contain-intrinsic-size: auto 390px;` 적용 + 초기 렌더 상한(예: 24~30개 우선 렌더 후 스크롤/더 보기 확장 또는 `IntersectionObserver` 점진 증가)으로 타이핑 시 실제 DOM 패치 수를 최소화.
  - 그리드 카드에서는 과도한 `backdrop-filter: blur(18px)`를 제거하고 반투명/단색 서피스 + 1px 보더로 대체해 GPU 합성 병목 해소.

### 3) 검증 기준
- 한글/영문 빠른 연속 타자(예: `"갤럭시 S25 울트라"`, `"iphone 17 pro max"`) 시 입력창 지연이나 프레임 드랍 없이 부드럽게 타이핑·갱신됨.

---

## Step 5. 나머지 MJC 페이지 디자인/배경/로고/테마 통합

### 1) 현황 및 주의사항
- 현재 `/`와 `/products`만 Spotlight Blue Dark(`#02050b` + 블루 방사형 스포트라이트) / White(`#f1f5fb`) 테마와 블루 `g.` 브랜드 마크, 글래스 카드 UI를 사용함.
- `/recommend`, `/upgrade`, `/profile`, `/history`, `/login`, `/register`, `/pc`, `/compare`는 `global.css`의 `.v-application { background: #fff !important; }`와 `#111111` 하드코딩 모노크롬 스타일이 적용되어 서로 다른 두 사이트처럼 단절되어 보임.
- **팀 규칙 확인 (`AGENTS.md` §6 Rule 5)**: `/compare`는 `docs/DESIGN_SYSTEM.md` 기존 디자인 유지를 규정하고 있으므로, Step 5 실행 시 `/compare`는 **기존 정보 구조·2~3열 비교 테이블·시맨틱 배지(`값 다름`/참고 가격 경고)는 그대로 보존**하면서 배경·카드 표면·문자 색상만 테마 변수(`--bg`, `--card`, `--text`, `--line`, `--acc`)와 연동해 화이트/다크 모드 모두 이질감 없이 녹아들도록 설계 (`docs/DESIGN_SYSTEM.md`에도 듀얼 테마 확장 규칙 보완 필요).

### 2) 해결 설계
- **전역 테마 캔버스 통일 (`App.vue`, `home-theme.css`, `global.css`)**:
  - `<v-app :data-home-theme="themeStore.current">`를 전 페이지 공통 래퍼에 적용.
  - `.v-application` 배경을 `background: var(--bg) !important; background-image: var(--bg-spotlight) !important; color: var(--text) !important;`로 전환하고, 헤더/푸터·브랜드 로고(`g. 기기로운` + `var(--acc)`)가 사이트 전역에서 일관되게 표시되도록 `global.css`의 `.site-header`/`.brand-mark` 하드코딩 오버라이드를 정리.
- **각 MJC 페이지 테마 토큰 치환**:
  - `RecommendView.vue` / `UpgradeNotice.vue` / `RecommendationQuestions.vue` / `RecommendationResult.vue` / `ProfileView.vue` / `HistoryView.vue` / `AuthView.vue` / `PlaceholderView.vue`(`/pc`) / `CompareView.vue` 내부의 하드코딩 `#ffffff`, `#f5f5f7`, `#111111`, `#e5e5e7`를 `var(--card)`, `var(--card-inner)`, `var(--frag)`, `var(--text)`, `var(--text2)`, `var(--mute)`, `var(--line)`, `var(--acc)` 등 `[data-home-theme]` 변수로 매핑.
  - 화이트 모드에서는 깔끔한 `#f1f5fb` 스포트라이트 화이트 + 화이트 글래스 카드, 다크 모드에서는 `#02050b` 스포트라이트 다크 + 다크 글래스 카드로 사이트 전체가 하나의 통합 제품으로 보이게 정렬.
  - 시맨틱 색상(경고/참고 가격 `#92400E`·오류 `#B42318`·유지/검증 `#176B50`)은 다크 모드에서도 명도 대비가 확보되도록 전용 CSS 변수(`--sem-warn-bg/ink` 등)로 분리 보존.

### 3) 검증 기준
- `/`, `/products`, `/compare`, `/recommend`, `/upgrade`, `/profile`, `/history`, `/login`, `/register`, `/pc` 모두에서 배경, `g.` 로고, 버튼 스타일, 카드 테두리가 다크·화이트 양쪽 모드에서 시각적으로 100% 통일됨.

---

## Step 6. `/compare` 가격 안내 문구 축소 + `다나와 · 네이버 · 쿠팡` 3버튼 적용

### 1) 현황 (`SpecComparison.vue`, `CatalogComparison.vue`, `CompareView.vue`)
- **스마트폰 비교(`SpecComparison.vue:188-228`)**: `"다나와에서 가격 비교하기 (다나와 상품 보기)"` 텍스트 링크 + `<details><summary>판매처별 조회 가격 · 구매 조건 확인 필요</summary>`가 큰 영역을 차지함.
- **5개 카탈로그 제품군(`CatalogComparison.vue:53-69`)**: `reference_price`가 있는 모델만 텍스트 링크가 노출되고, 네이버/쿠팡 바로가기나 통일된 버튼 바가 없음.
- **하단 각주(`CompareView.vue:167`)**: `"MySQL 데이터베이스"` 오기가 남아 있음(현재 운영 DB는 PostgreSQL/Supabase).

### 2) 해결 설계
- **공통 가격 조회 바 컴포넌트 (`front/src/components/common/MallLookupBar.vue`) 신설**:
  - `/products`(`ProductCard.vue:195-211`)와 동일한 디자인의 compact `실시간 가격조회` + **3개 버튼(`다나와` · `네이버` · `쿠팡`)** UI 추출.
  - **URL 생성 우선순위**:
    1. `다나와`: 해당 제품/SKU에 검증된 직링크(`getDanawaUrl(product)` 또는 `sku.reference_price.product_url` 중 다나와 도메인)가 있으면 해당 직링크를 사용하고, 없으면 `buildShoppingMallLinks(...)`의 다나와 검색 URL 사용.
    2. `네이버` · `쿠팡`: `buildShoppingMallLinks({ brandName, name })`로 생성해 모든 6대 제품군 비교 슬롯에서 3버튼을 항상 균일하게 제공.
- **판매처 안내 문구 소형화**:
  - 기존 `"판매처별 조회 가격 · 구매 조건 확인 필요"` 아코디언/텍스트를 가격 아래 **아주 작은 보조 캡션(`10.5px~11px`, `var(--mute)`)** 1줄(예: `※ 판매처·옵션별 실제 가격 및 조건 상이` / 상세 확인은 hover·compact 토글)로 축소.
- **부수 정정**: `CompareView.vue:167`의 `"MySQL 데이터베이스"` → `"공식 카탈로그 데이터베이스"`로 정정.

### 3) 검증 기준
- `/compare`의 스마트폰 및 태블릿·노트북·스마트워치·이어버드·스피커 슬롯 모두에서 `/products`와 동일한 `다나와 / 네이버 / 쿠팡` 3버튼이 렌더링되고, 안내 문구는 작고 깔끔하게 정돈됨.

---

## Step 7. 우측 네비바 정리 (`로그인/회원가입/추천시작하기` 묶음 + `DARK/WHITE` 토글 맨 오른쪽)

### 1) 현황 (`App.vue:76-143`)
- 현재 우측 `.header-actions` 배치: `[DARK/WHITE 토글]` → `[게스트 · 스펙 비교 이용 가능 배지]` → `[로그인]` → `[회원가입]` → `[추천 시작하기 CTA]` → `[모바일 메뉴]`.
- 항목 수가 많아 1280px 전후 뷰포트에서도 헤더 우측 밀도가 높고, 테마 스위치가 액션 버튼들 왼쪽에 위치함.

### 2) 해결 설계
- **우측 `.header-actions` 순서 재정렬**:
  1. **로그인/회원가입/추천시작하기 통합 그룹(`.header-auth-pill` 또는 컴팩트 1그룹)**:
     - 불필요한 `게스트 · 스펙 비교 이용 가능` 상시 배지는 제거(비교 화면 내부 안내문으로 충분).
     - 비로그인 상태: `[ 로그인 · 회원가입 ]` 단일 통합 계정 링크(또는 `/login` ↔ `/register` 탭 통합/미니 구분자 캡슐)와 `추천 시작하기` 버튼을 하나의 정돈된 우측 액션 그룹으로 결합하거나, 하나의 통합 CTA 드롭다운/캡슐로 압축(최종 형태는 깔끔한 **1개의 캡슐 그룹 `[로그인 | 회원가입]` + `[추천 시작하기]`** 또는 **계정 메뉴 1개 + `추천 시작하기`** 중 가장 슬림한 2요소 묶음).
     - 로그인 상태: `[사용자명 · 마이페이지 드롭다운(프로필·보유기기·추천이력·로그아웃)]` 1개 + `[추천 시작하기]`로 대폭 간소화.
  2. **맨 오른쪽 끝**: `DARK / WHITE` (`Uiverse`) 테마 스위치를 `.header-actions` **가장 마지막 우측 끝**으로 이동 (`모바일` 햄버거 아이콘은 `<=1080px`에서만 그 옆 노출).

### 3) 검증 기준
- 데스크톱 네비바 가장 오른쪽 끝에 `DARK / WHITE` 스위치가 고정되고, 그 왼쪽에 로그인·회원가입·추천 시작 영역이 과밀 없이 컴팩트하게 묶여 1280px~1440px에서도 여유 있게 1줄 정렬됨.

---

## Step 8. 사이트 전체 렉(GPU · 프레임 · 네트워크 · DOM) 최적화

### 1) 점검된 주요 병목 지점
1. **3D/WebGL 렌더 루프 과다 실행**:
   - `HeroTrophyStage.vue`: `minInterval` 제한 없이 `requestAnimationFrame` 매 틱(`120~144Hz` 모니터 포함) `renderer.render()` 호출, `window.pointermove`마다 `getBoundingClientRect()` 호출 및 `THREE.MeshStandardMaterial` 폰 3대 상시 회전.
   - `HomeView.vue`: `<AuraRibbonBg :paused="false" />`가 어떤 슬라이드/모달 상태에서도 일시정지 없이 상시 실행.
   - `AuraRibbonBg.vue` & `HeroNeonGlobe.vue`: 프래그먼트 셰이더 8회 루프 + 파티클 155개 + 지구본 3패스 + 2D 오버레이 동시 구동.
2. **과다한 `backdrop-filter: blur(...)` 중첩**:
   - `App.vue`, `home-theme.css` (`.card, .glass` `18px`), `CompareTray.vue` (`18px`), `SpecComparison.vue` (`12px`), `global.css` (`12px`) 등이 한 화면에 수십 개 겹치면 스크롤/마우스 이동 시 브라우저 합성 스레드 급증.
3. **카탈로그 API 반복 호출 및 이미지 디코딩**:
   - `/` ↔ `/products` ↔ `/compare` 이동 시 `fetchUnifiedCatalog()` 캐시가 없어 커서 기반 페이지네이션 재요청을 반복.
   - `/products`에서 `108`장 이미지를 한 번에 디코딩/레이아웃 계산.

### 2) 해결 설계
1. **Home WebGL 경량화 & 적응형 프레임 제어**:
   - `HeroTrophyStage.vue`: 목표 FPS 캡(`minInterval = 30ms` ≈ 33fps), `resize` 시에만 스테이지 크기 캐싱(`pointermove`는 `stageRef` 범위 이벤트로 축소 + `getBoundingClientRect()` 반복 호출 제거), `devicePixelRatio` 최대 `1.0~1.1` 제한 및 슬라이드 미표시 시 즉시 정지.
   - `AuraRibbonBg.vue` & `HeroNeonGlobe.vue`: 초기 렌더 해상도 스케일 최적화, `ecoTier` 기본 프레임 타겟 완화(`28~33ms`), 스크롤/전환 완료 후 유휴 상태에서 낮은 FPS 유지.
   - 모바일 또는 저사양(`lowGpu`)에서는 3D 트로피 스테이지 및 파티클 밀도 추가 감축.
2. **`backdrop-filter` 선택적 사용**:
   - 고정 헤더(`.site-header`)와 플로팅 트레이(`.tray`), 드롭다운에만 제한적으로 낮은 `blur(8~12px)` 유지하고, 본문 리스트/그리드 카드(`.pcard`, `.member-card`, `.filter-bar`)에서는 `backdrop-filter` 제거(고대비 반투명/단색 배경 사용).
3. **카탈로그 메모리 캐시 (`unifiedCatalog.js`)**:
   - TTL(예: 5분) Promise 캐시 도입으로 `/` → `/products` → `/compare` 왕복 시 중복 네트워크 호출 및 재파싱 0ms 달성 + 필요 시 수동 새로고침 무효화 메서드 제공.
4. **이미지 & 리스트 렌더링 최적화**:
   - `ProductCard.vue` `<img>`에 `decoding="async"` + `loading="lazy"` + 명시적 크기/비율 힌트 부여, `CatalogView.vue` 점진 표시 및 `content-visibility: auto`.

### 3) 검증 기준
- Chrome Performance / Network / Live 인터랙션 기준: 페이지 이동 시 카탈로그 중복 API 요청 제거, 홈 스크롤 및 슬라이드 전환 부드러움 개선, `/products` 검색·스크롤·호버 시 체감 렉 대폭 감소.

---

## 구현 시 체크리스트 (의사결정 필요 사항)
1. **Step 5와 `AGENTS.md` §6 Rule 5 조화**: `/compare`의 기존 비교 테이블·차이 하이라이트·시맨틱 배지 UX는 유지하되, 사용자 요청(전체 디자인 통합)에 맞춰 배경·다크/화이트 테마 토큰 연동을 적용하고 `docs/DESIGN_SYSTEM.md`에도 듀얼 테마 확장 기준을 함께 반영합니다.
2. **Step 7 우측 네비바 묶음 스타일**: 비로그인 시 `[로그인 / 회원가입] + [추천 시작하기]`(2블록 컴팩트) vs `[시작하기 / 로그인]` 드롭다운(1블록) 중 원하는 강도를 확정해 구현합니다.
