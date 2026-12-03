# 기기로움 프론트엔드 가이드 (`docs/FRONTEND.md`)

> **프로젝트**: 기기로움(Gigirowoom) — 6대 IT 기기 통합 탐색·비교·AI 추천 & 조립 PC(`PC-FIT`) 웹 플랫폼  
> **기준 코드**: `front/` (Vue 3 + Vuetify 3 + Vue Router 4 + Vuex 4)  
> **관련 문서**: [프로젝트 소개 (`README.md`)](../README.md) · [백엔드 가이드 (`docs/BACKEND.md`)](BACKEND.md) · [데이터베이스 가이드 (`docs/DATABASE.md`)](DATABASE.md)

---

## 1. 기술 스택 및 실행 환경

| 영역 | 기술 / 버전 | 역할 |
|---|---|---|
| **코어 프레임워크** | Vue `3.2.13` (Composition API `<script setup>`) | SPA UI 렌더링 및 상태 반응성 |
| **UI 컴포넌트** | Vuetify `3.0.0-beta.0`, `@mdi/font 5.9.55` | 버튼·모달·알림·레이아웃 보조 |
| **라우팅 / 상태 관리** | Vue Router `4.0.3`, Vuex `4.0.0` | 페이지 전환, 인증 가드(`requiresAuth`), 전역 로그인 상태 |
| **인터랙티브 비주얼** | HTML5 Canvas 2D | 메인 랜딩 히어로 인터랙티브 그래픽 (`AuraRibbonBg`, `HeroNeonGlobe`) |
| **스타일링** | CSS Custom Properties (`home-theme.css`, `global.css`) | Spotlight White / Spotlight Blue Dark 듀얼 테마 |
| **빌드 / 개발 서버** | Vue CLI `5` (`webpack`), Node.js `22 LTS` 권장 | `http://127.0.0.1:8080` 개발 서버 + `/api` → `http://127.0.0.1:3000` 프록시 |

---

## 2. 디렉토리 및 파일 구조

```text
front/
├── public/                        # 정적 HTML, 파비콘, 공식 제품 렌더/뉴스 이미지
├── scripts/
│   └── process-official-renders.mjs   # 공식 제품 이미지 정규화 스크립트 (npm run images:process)
├── src/
│   ├── main.js                    # Vue 앱 마운트, Vuetify·Router·Store 연결
│   ├── App.vue                    # 전역 헤더·네비게이션·테마 토글·전역 오류 배너·비교 트레이
│   ├── router/index.js            # 전체 라우트 정의 및 로그인/세션 복원 가드
│   ├── store/index.js             # Vuex 인증 상태(user, authError, restore/login/logout)
│   ├── api/                       # 도메인별 Express API 클라이언트 (10개)
│   ├── composables/               # 재사용 상태 훅 4개 (useMemberApi, useRecentDevices, useSavedStore 등)
│   ├── views/                     # 라우트 단위 페이지 뷰 (15개)
│   ├── components/                # 도메인·공통 UI 컴포넌트 (46개)
│   ├── utils/                     # 검색·비교·상세 옵션·가격 표시·이미지 매핑 유틸 (13개)
│   ├── data/                      # 정적 렌더 매핑·게시판 정의·보조 메타데이터 (9개)
│   ├── design/tokens.js           # 듀얼 테마 디자인 토큰 정의
│   └── styles/                    # home-theme.css, global.css
└── test/                          # Node 기반 UI/유틸 회귀 테스트 (21개 *.test.cjs)
```

### 2-1. API 클라이언트 (`front/src/api/`)

| 파일 | 담당 역할 |
|---|---|
| `client.js` | 공통 `fetch` 래퍼(`request`, `ApiError`). `/api/*` 동일 출처 상대 경로만 허용하며 `POST`/`PUT`/`PATCH`/`DELETE` 시 `/api/auth/csrf` 토큰을 자동 조회해 `X-CSRF-Token` 헤더로 주입 |
| `smartphones.js` | 스마트폰 목록(페이지네이션), 상세, 검색 API |
| `catalog.js` | 6대 제품군 카테고리, 모델/SKU 목록·상세, 가격 추이, 스펙 비교 API |
| `unifiedCatalog.js` | 스마트폰과 공통 5대 제품군 응답을 단일 목록/상세 UI 모델로 통합 정규화 |
| `comparePersonalization.js` | 로그인 사용자 맞춤 비교 인사이트 및 AI 비교 리포트 API |
| `recommendations.js` | 자연어 성향 분석, 6대 기기 AI 추천, 대화형 질문·답변, 추천 이력 CRUD |
| `pc.js` | `PC-FIT` 부품 조회, 8부품 추천, 비동기 AI 설명, 12대 호환성·스왑·비교, 보유 PC 진단, 저장 견적·공유 API |
| `mediaReviews.js` | 유튜브·언론 리뷰 미디어 조회 API |
| `admin.js` | 관리자 세션, 운영 요약·헬스, 후보 검수·등록, 공지·소식·메뉴·회원 관리 API |
| `messages.js` | 백엔드 오류 코드 → 한국어 사용자 안내 문구 매핑 |

---

## 3. 페이지 라우트 및 주요 화면 (`front/src/views/`)

| 경로 | 뷰 파일 | 로그인 | 주요 기능 및 핵심 컴포넌트 |
|---|---|:---:|---|
| `/` | `HomeView.vue` | 공개 | 5-슬라이드 메인 히어로, Canvas 2D 인터랙티브 배경(`AuraRibbonBg`, `HeroNeonGlobe`), 라이브 AI 프리뷰(`HomeLiveAiPanel`), 공지 티커(`HomeNoticeTicker`), 제품 드리프트 월(`HomeDriftWall`) |
| `/products` | `CatalogView.vue` | 공개 | 6대 기기(스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커) 통합 탐색, 한/영·초성 검색(`catalogSearch.js`), 브랜드/예산 필터, 찜(`BookmarkIcon`), 최근 본 기기(`RecentDevices`), 하단 비교함(`CompareTray`) |
| `/products/:category/:modelId` | `DeviceDetailView.vue` | 공개 | 단일 기기 상세(`?variant=` / `?sku=` URL 동기화), 연관 옵션 구성 카드(`DeviceConfigurationCards`) 또는 독립 칩(`DeviceOptions`), 수집 참고가·가격 추이 차트(`PriceTrendChart`), 쇼핑몰 조회(`MallLookupBar`), 리뷰 미디어(`ReviewMediaShelf`), 관련 IT 뉴스(`DeviceRelatedNews`), 전체 스펙표 |
| `/compare` | `CompareView.vue` | 공개 | 6대 기기 2~3개 나란히 비교 (`SpecComparison.vue` / `CatalogComparison.vue`), Sticky 비교 바, 핵심 4~6지표 + 상세 사양 아코디언, 실측 성능(동일 `protocol_key`), 로그인 시 맞춤형 AI 비교 인사이트 |
| `/recommend`, `/upgrade` | `RecommendView.vue` | **필수** | 단계형 구매 가이드(`01 예산 → 02 용도 → 03 선호/확인`) + 자연어 요청, 추가 질문(`RecommendationQuestions`), 서버 결정 순위·트레이드오프·예산 소폭 초과 대안·업그레이드 판정(`KEEP`/`REPLACE`/`DEFER`/`CLARIFY`) 표시(`RecommendationResult`) |
| `/recommendations/:id` | `RecommendationDetailView.vue` | **필수** | 과거 저장된 추천 결과 불변 스냅샷 상세 재열람 |
| `/history` | `HistoryView.vue` | **필수** | 최근 90일 추천 이력 조회 및 개별 삭제 |
| `/pc` | `PcBuilderView.vue` | 조회 공개 / 저장 **필수** | **PC-FIT**: 자연어 한 줄 견적 & 3단계 위자드, 8부품 Top-3 추천, 2단계 비동기 Gemini 피드백 리포트(`AbortController` 중복 취소), 4대 영역 예산 배분 차트, 선택 게임 체감 게이지, 부품 `↓ 더 싸게 / ↑ 더 좋게` 실시간 호환 교체, 보유 PC 진단, 내 저장 견적함 및 2개 견적 나란히 비교·공유 링크 |
| `/profile` (`/devices` 리다이렉트) | `ProfileView.vue` | **필수** | 사용자 구매 성향 프로필 CRUD, 보유 기기 통합 관리(`MyDevicesSection`), 찜한 기기 가격 추이(`SavedDevicesSection`), 3년 경과 업그레이드 알림(`UpgradeNotice`) |
| `/news`, `/news/:id` | `NewsView.vue` | 공개 | IT 소식 2×2 사진 헤드라인 순환(`NewsHeadlines`), 기사 검색, 관련 기기 카드 연결(`DeviceDetailView` 이동) |
| `/community`, `/community/:id`, `/notices` | `EditorialView.vue` | 조회 공개 / 작성 **필수** | 기기 이야기 커뮤니티(글·사진 첨부 `CommunityPhotoEditor`/`Gallery`, 기기 태그 `CommunityDevicePicker`, 익명 댓글 `익명 1..N`/`작성자`, 조회/추천 수) 및 서비스 공지사항 |
| `/login`, `/register` | `AuthView.vue` | 비로그인 전용 | 회원가입 및 로그인 (세션 복원 및 `?next=` 원복) |
| `/admin` (`/admin/test2` 리다이렉트) | `AdminCandidatesView.vue` | **관리자** | 운영 현황·헬스(`AdminWorkspaceSignals`), 가격 수집 상태(`AdminPriceHealth`), 후보 기기 검수·승인(`AdminReviewDesk`), 뉴스·공지 관리(`AdminEditorial`), 커뮤니티 모더레이션(`CommunityModeration`), 네비게이션 메뉴(`AdminMenuSettings`), 회원 관리(`AdminManagementSettings`) |
| `/error`, `/*` | `ErrorView.vue` | 공개 | 404 및 시스템 오류 안내 (`StatusPanel`) |

---

### 마이페이지 성향 설정과 사용 목적

- `/profile`의 성향 영역은 **저장된 성향 · IT기기 선호**로 표시하며 `components/profile/DevicePreferences.vue`에서 6개 제품군을 독립적으로 편집합니다. 데스크톱은 6열, 모바일은 3열 카테고리 탭과 1열 입력 폼을 사용합니다.
- `shared/device-preferences.json`이 UI 항목·단위·옵션·우선순위와 서버 검증의 공통 계약입니다. 스마트폰은 화면·무게, 태블릿은 펜·키보드, 노트북은 인치·CPU·그래픽, 워치는 케이스 mm·센서, 이어폰은 ANC·코덱, 스피커는 전원·연결·크기·출력 등 각기 다른 항목을 제공합니다.
- 모든 기기별 항목은 선택 사항입니다. 편집 중 카테고리를 바꿔도 입력을 유지하며, 기기마다 최대 3개 우선순위를 위·아래 버튼으로 정렬할 수 있습니다. 현재 기기 초기화와 전체 성향 저장·재불러오기를 구분합니다. 요약 카드의 설정 버튼은 해당 기기 편집 화면으로 이동합니다.
- 착용 형태·음악 감상·통화·착용감·사용 장소 등 정형 평가 데이터가 부족한 항목은 상담 참고용으로 표시합니다. 코덱 지원·출력·센서 지원을 음질이나 의료 정확도로 표현하지 않습니다.
- 추천 화면에서 스마트폰 브랜드·OS·우선순위를 다른 제품군에 자동으로 채우지 않습니다. 저장된 선호는 서버의 보조 기준으로만 반영하며, 이번 구매 입력은 별도로 유지합니다.
- 공통 사용 목적은 기존 6개에 **음악 감상(`music`) · 학습·필기(`study`) · 운동·건강 관리(`fitness`) · 디자인·콘텐츠 제작(`creative`)**를 더한 10개입니다. 프론트엔드 라벨과 허용 키는 `front/src/constants/usages.js`에서 관리하며, 프로필·추천 입력·이력·홈 요약이 함께 사용합니다.
- 화면의 **이용 빈도**는 기존 `common.mobility` 값을 사용합니다. 이번 변경은 표시 문구에 한정하며, 서버에서는 기존과 같이 이동성·휴대성 판단에 활용합니다.
- 회원가입 비밀번호 길이 오류는 “비밀번호는 8~128자로 입력해 주세요.”로 안내합니다. 문자 수와 최대 512바이트 검증은 유지합니다.

---

## 4. 디자인 시스템 및 UI 정책

### 4-1. 듀얼 테마 & 시각 원칙
- **듀얼 테마 통합 (`[data-home-theme='white' | 'dark']`)**:
  - **Spotlight White**: `#F1F5FB` 배경 · `#FFFFFF` 카드 · `#0077FF` 포인트
  - **Spotlight Blue Dark**: `#02050B` 배경 · `#0A1224` 글래스 카드 · `#0096FF` 포인트
- **시맨틱 컬러 보존**: 경고/참고 가격(`--sem-warn-*`), 오류(`--sem-err-*`), 검증/유지(`--sem-ok-*`) 토큰으로 라이트/다크 모두에서 가독성과 명도 대비를 보장합니다.
- **기기 비교 화면(`/compare`) 디자인 유지 원칙**:
  - 스크롤 시에도 비교 대상을 고정하는 **Sticky Comparison Header** 유지
  - 좌측 과도한 테두리나 주관적 우열 배지 없이 수직 제품 컬럼 중심의 중립적 스펙 비교표 유지
  - 핵심 지표 선노출 + 긴 상세 스펙 아코디언 구조 유지

### 4-2. 데이터 정직성 · 투명성 정책
1. **내부 점수 비공개**: 추천 순위는 서버가 결정하며, 내부 점수나 가중치 수치는 UI에 노출하거나 역산하지 않습니다.
2. **가격 미확인·참고 가격 명시**: 가격 관측치가 없으면 추정하지 않고 `가격 확인 불가` / `신품 판매처 확인 불가`를 표시하며, 다나와 참고가에는 수집 당시 기준 안내를 병기합니다.
3. **옵션과 SKU의 엄격한 매핑**: 스마트폰은 `?variant=`, 나머지 5대 기기는 `?sku=` 단위로 관리하며, 미존재 SKU를 다른 용량이나 최저가 SKU로 임의 대체하지 않습니다. 연관 옵션이 함께 바뀌는 제품은 `DeviceConfigurationCards.vue`로, 독립 선택 가능한 제품은 `DeviceOptions.vue` 칩으로 구분해 표시합니다.
4. **최근 본 기기 · 찜 · 커뮤니티 UX**: `RecentDevices.vue` + `useRecentDevices.js`가 확정된 상세 옵션을 `localStorage`에 최대 5건까지 최신순으로 보관하며, 커뮤니티에서는 익명 댓글 번호(`익명 1..N` / `작성자`)·기기 태그·사진 첨부를 지원합니다.
5. **접근성 및 모션 안전성**: `prefers-reduced-motion` 설정 시 애니메이션과 자동 슬라이드를 비활성화하며, 키보드 `Tab`/`Enter`/`Space` 탐색과 포커스 링을 지원합니다.

---

## 5. 로컬 실행 및 테스트

> 백엔드 서버(`http://127.0.0.1:3000`)가 먼저 실행되어 있어야 `/api` 프록시가 정상 동작합니다.  
> Vue CLI 5 호환을 위해 **Node.js 22 LTS** 사용을 권장합니다.

```bash
cd front

# 1. 의존성 설치 (최초 1회)
npm ci --legacy-peer-deps

# 2. 개발 서버 실행 (http://127.0.0.1:8080)
npm run serve

# 3. 프로덕션 번들 빌드
npm run build

# 4. 프론트엔드 단위/UI 테스트 실행 (front 디렉토리 기준)
node --test test/*.test.cjs
```
