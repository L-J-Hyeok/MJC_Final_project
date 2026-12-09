# 기기로움 (Gigirowoom) — 최종 수정 사항 정리 (`2026-12-09`)

> **진행 방식**
> - **최종 수정·커밋 담당자 1명을 제외하고 아무도 코드를 수정하지 않습니다.**
> - 팀원 4명은 각자 테스트하면서 발견한 문제를 **이 문서에만 기록**합니다. (`어떤 문제가 있고 → 이렇게 수정해야 한다`)
> - 기록이 모두 모이면 **마지막 담당자 1명이 본인 PC에서 단일 AI 에이전트로 이 문서를 보고 코드를 일괄 수정**한 뒤 **하나의 최종 커밋본**으로 마무리합니다.

> **[AI 에이전트 필독 규칙 — 2단계 모드]**
> - **기본 모드 (팀원 문제 기록 단계 · 코드 수정 절대 금지)**: 사용자가 명시적으로 **“최종 통합 수정 실행”**이라고 지시하지 않았다면, **소스 코드·설정 파일은 일체 수정하지 마세요.** 코드를 읽기(Read-only)로 분석해 정확한 파일·원인을 찾은 뒤, 이 `FINAL_FIX_REQUESTS.md`의 해당 팀원 구역에 **`화면 / 위치 · 문제 · 수정 방향`**만 기록하세요. (다른 팀원 구역도 건드리지 마세요.)
> - **최종 수정 모드 (마지막 담당자 전용)**: 사용자가 명시적으로 **“최종 통합 수정 실행”**을 지시한 경우에만 아래 `최종 통합 수정 담당자` 규칙에 따라 코드를 일괄 수정하고 테스트·빌드·단일 커밋을 진행하세요.

---

## 작성 방법

- **본인 이름 구역에만** 아래 형식으로 적어주세요. (코드는 절대 수정 금지)
- 항목이 많으면 복사해서 번호만 늘리면 됩니다.

```markdown
- [ ] **화면 / 위치**: (예: `/compare` 노트북 비교 화면)
  - **문제**: 어떤 문제가 있는지
  - **수정 방향**: 어떻게 수정해야 하는지
```

> **[작성 예시 — 참고용, 실제 수정 대상 아님]**
> - ~~**화면 / 위치**: `/recommend` 스마트폰 추천 결과 카드~~
>   - **문제**: 모바일 화면에서 참고 가격 옆 수집 시각 텍스트가 오른쪽으로 잘림
>   - **수정 방향**: 모바일 폭에서는 수집 시각이 다음 줄로 내려오게 줄바꿈 처리

---

## 1. 서무영 (팀장)

- [x] **화면 / 위치**: `/login`, `/register`, `/profile` — 에러·성공 알림 및 보조 안내문 (`front/src/styles/global.css`, `front/src/styles/home-theme.css`)
  - **문제**: `.auth-error`(`#b42318 !important`)와 `.auth-success`(`#176b50 !important`)가 라이트 모드 색상으로 하드코딩되어 다크 모드 카드 위에서 명도 대비가 낮음. `.auth-card small`, `.member-card small`, `.member-form small`도 다크 모드 `--muted: #64748b`를 사용해 비밀번호 안내문 가독성이 떨어짐
  - **수정 방향**: `var(--sem-err-ink, #b42318)`, `var(--sem-ok-ink, #176b50)` 및 `var(--mute, #64748b)` 테마 토큰으로 교체

- [x] **화면 / 위치**: `/signup`, `/login` — 라우팅 및 폼 검증 (`front/src/router/index.js`, `front/src/views/AuthView.vue`)
  - **문제**: 회원가입 경로가 `/register`로만 열려 있어 사용자가 `/signup`으로 접근 시 404(`페이지를 찾을 수 없어요`)가 표시됨. *(※ 로그인/회원가입 `novalidate` 커스텀 인라인 검증은 아래 2차 점검 항목으로 분리)*
  - **수정 방향**: `/signup` → `/register` 리다이렉트 라우트 추가

- [x] **화면 / 위치**: `/profile` — 업그레이드 안내 카드 링크 (`front/src/components/UpgradeNotice.vue`)
  - **문제**: `유지·교체 판단하기 →` 링크가 `/upgrade?device=...`가 아닌 일반 구매 추천 `/recommend?device=...`로 연결되어 클릭 시 유지·교체 판단 화면이 열리지 않음
  - **수정 방향**: 대상 경로를 `/upgrade?device=...` (ID 없을 시 `/upgrade`)로 수정

- [x] **화면 / 위치**: `/profile` — 최근 추천 이력 · 더보기 메뉴 (`front/src/views/ProfileView.vue`)
  - **문제**: ① `formatBudget(rec.input_snapshot?.hard?.budget_max_krw)`처럼 숫자만 전달해 `예산 무제한` 이력이 `예산 미지정`으로 잘못 표기되고 카테고리 배지도 누락됨. ② 모델명 누락 시 fallback이 `'스마트폰'`으로 고정되어 비스마트폰 이력도 `'스마트폰'`으로 표시됨. ③ 날짜가 `YYYY-MM-DD`(`en-CA`)로 출력되어 다른 화면(`YYYY년 M월 D일`)과 불일치하며, 더보기 메뉴 위험 액션(`.danger`)도 다크 모드 대비가 낮음
  - **수정 방향**: `formatBudget(rec.input_snapshot?.hard)` 전달, 카테고리별 fallback 라벨 적용, `ko-KR` 날짜 포맷 통일

- [x] **화면 / 위치**: `/profile` — 내 보유 기기 섹션 및 기기 등록 모달 (`front/src/components/profile/MyDevicesSection.vue`)
  - **문제**: ① `전체` 검색 시 스마트폰과 타 카테고리 `id`가 숫자(`1`, `2` 등)로 겹쳐 라디오 버튼이 동시에 선택되고 잘못된 기기로 등록됨. ② 직접 입력 카테고리 드롭다운에 `스마트워치`(`watch`/`smartwatch`)가 2번 중복되고, `1024GB`가 `1TB`로 변환되지 않으며, `connectivity` 원시 영문(`wifi` 등)과 `선택한 옵션 ID` 내부 PK가 노출됨
  - **수정 방향**: 라디오 값·`openEdit`·`payload`에 `${category}:${id}` 복합 키 사용, `watch` 중복 키 제거, `formatStorageCapacity`·한글 연결성 포맷 적용 및 내부 옵션 ID 문구 제거

- [x] **화면 / 위치**: `/profile` — 찜한 기기 빈 상태 안내 (`front/src/components/profile/SavedDevicesSection.vue`, `front/src/components/product/BookmarkIcon.vue`)
  - **문제**: 실제 제품 카드·상세의 저장 버튼은 북마크 리본 아이콘인데 빈 상태 문구는 `"카탈로그에서 하트를 눌러..."`로 안내해 아이콘과 용어가 불일치함
  - **수정 방향**: `"북마크 버튼을 눌러 관심 기기를 모아보세요."` 등으로 아이콘과 문구 일치

- [x] **화면 / 위치**: `/history`, `/recommendations/:id`, `/recommend` — OS·포트·우선순위 표기 (`HistoryView.vue`, `RecommendationDetailView.vue`, `RecommendView.vue`)
  - **문제**: OS 코드를 `.toUpperCase()`로 변환해 `IOS`, `IPADOS`, `MACOS`, `ANDROID`, `WINDOWS`로 부자연스럽게 표기되고, 포트(`THUNDERBOLT`, `SD`) 및 확장 우선순위 키(`price`, `weight`, `sound`, `anc`, `durability`, `gaming`, `health`, `connectivity`)가 원시 영문 그대로 노출됨
  - **수정 방향**: 공용 OS·포트·우선순위 한글 맵을 적용

- [x] **화면 / 위치**: `/pc` — 다크 모드 자연어 입력창 텍스트 실종 버그 (`front/src/views/PcBuilderView.vue`)
  - **문제**: `.pc-nl-textarea`에 다크 모드 분기 없이 밝은 흰색 그라데이션 배경이 고정되어 있는데 글자색은 `var(--text)`를 따라 다크 모드에서 **흰 배경 + 흰 글씨**로 입력 내용이 보이지 않음
  - **수정 방향**: 기본 배경을 `var(--frag, rgba(15, 23, 42, 0.72))` 등 다크 테마 토큰으로 지정하고 `[data-home-theme='white']`에서만 흰 배경 적용

- [x] **화면 / 위치**: `/pc` — 화이트 모드 부품 썸네일 및 다크 모드 상태 태그·버튼·모달 (`front/src/views/PcBuilderView.vue`)
  - **문제**: ① `.pc-part-thumb`가 `#0b1324`로 고정되어 화이트 모드에서 이미지 없는 부품이 검은 사각형으로 보임. ② `.pc-tag--ok/--warn/--err` 대비 저하. ③ 로그인 링크가 `<a href="/login?next=/pc">`라 SPA 새로고침 발생 및 UTC 기준 날짜 표기
  - **수정 방향**: 테마 토큰(`var(--fill)`, `--sem-*-ink`) 적용, `<router-link>` 전환 및 `Asia/Seoul` 기준 날짜 포맷 통일

- [x] **화면 / 위치**: `/community` → `/notices` 전환 검색어 초기화 (`front/src/views/EditorialView.vue`)
  - **문제**: `/community`에서 검색어를 입력한 뒤 `/notices`로 이동하면 `category`만 초기화되고 `search`가 남아 검색창 없는 `/notices` 목록이 빈 화면으로 필터링됨
  - **수정 방향**: 채널 변경 시 `search.value = ''` 함께 초기화

- [x] **화면 / 위치**: `/products` — 브랜드 필터 동적 생성 · 버튼 줄바꿈 · 셀렉트 정렬 (`front/src/views/CatalogView.vue`, `ProductCard.vue`)
  - **문제**: ① 브랜드 필터가 10개 정적 목록으로 고정되어 실제 등록된 브랜드(`Sennheiser`, `HP`, `Dell`, `MSI` 등) 필터링이 불가함. ② `'비교함 담김'` 버튼이 고정 높이 안에서 3줄로 줄바꿈되어 세로로 잘림. ③ 필터 `<select>` 텍스트가 상단으로 치우쳐 있고 `'오디오 통합 (44)'`가 2줄로 깨짐
  - **수정 방향**: `p.brand?.slug`/`p.brand?.name` 기반 동적 브랜드 목록 생성, 버튼 `white-space: nowrap`, `<select>` 세로 정렬 및 라벨 정리

- [x] **화면 / 위치**: `/products/:category/:modelId` — 북마크 가격 누락 · 내부 PK 노출 · `<main>` 중첩 (`DeviceDetailView.vue`, `deviceDetail.js`)
  - **문제**: ① 비스마트폰 상세에서 북마크 저장 시 선택된 SKU의 가격·이미지를 병합하지 않아 마이페이지에 `가격 정보 없음`으로 저장됨. ② 상세 사양 모달에 `모델 ID`, `선택 옵션 ID` 등 내부 DB PK와 `connectivity` 원시 영문(`wifi`, `bluetooth`)이 노출됨. ③ `<main>` 태그가 이중 중첩됨
  - **수정 방향**: `sku.reference_price` 및 SKU 이미지 병합 저장, 내부 PK 행 제거 및 `connectivity` 한글/정식 표기 통일, 중복 `<main>` 제거

- [x] **화면 / 위치**: `/compare` — 로그인 쿼리 유실 · 내부 개발 문구 · 브랜드/아이콘 대비 (`CompareView.vue`, `CatalogComparison.vue`, `priceDisplay.js`)
  - **문제**: ① 비로그인 안내 배너 로그인 링크가 `/login?next=/compare`로 고정되어 로그인 후 선택 카테고리와 비교 기기 쿼리가 초기화됨. ② `"개발용 참고 가격"`, `"출고가 · 조원 참고"` 등 내부/오타 문구가 노출됨. ③ 5개 카테고리 비교 `displayBrand` 일부 누락 및 다크 모드 `?` 아이콘 저대비
  - **수정 방향**: `next=`에 `route.fullPath` 전달, `"참고 가격"`/`"출고가 · 참고용"` 문구 통일, `displayBrand` 일괄 적용 및 `?` 아이콘 대비 상향

- [x] **화면 / 위치**: `/recommend`, `/upgrade` — 스마트워치 용도 키 불일치 · 탭 전환 초기화 · 개수 제한 미작동 · 다크 모드 대비 (`RecommendView.vue`, `PriorityRankerBar.vue`, `RecommendationResult.vue`)
  - **문제**: ① 스마트워치 기본 용도 `'exercise'`가 `'fitness'`와 불일치해 원시 영문 `'exercise'` 칩이 노출됨. ② `/upgrade` 탭 전환 시 `form.intent = ''`로 빈 값 표시. ③ `만족/불편 (최대 6개)` 개수 제한 및 상호 배타 누락. ④ 확장 우선순위·연결성 원시 영문 및 다크 모드 대비 부족
  - **수정 방향**: `'fitness'` 수정, 기본 `intent` 유지, 6개 제한·상호 배타 칩 UI 적용, 한글 맵 확장 및 다크 모드 토큰 적용

- [x] **화면 / 위치**: `/` — 홈 드리프트 월 카테고리 표기 · 예산 간격 (`HomeDriftWall.vue`, `HomeView.vue`)
  - **문제**: 드리프트 월 메타 라벨이 `'이어폰'`으로 표기되어 `'무선이어폰'`과 불일치하며, 예산 슬라이더 `"만 원"` 앞 간격이 넓게 보임
  - **수정 방향**: `'무선이어폰'` 통일 및 `"만원"` 간격 보정

- [x] **화면 / 위치**: 전역 — 웹폰트(`Pretendard` / `JetBrains Mono`) 로드 · 음수 자간 완화 · 컨테이너 정렬 기준 통일 (`index.html`, `global.css`, `home-theme.css`, `EditorialView.vue`, `RecentDevices.vue`)
  - **문제**: 웹폰트 미로드 및 글꼴 스택 불일치, `-0.05em`~`-0.055em` 과도한 음수 자간, 페이지별 컨테이너 `max-width` 불일치, `RecentDevices` 1536px 겹침, `.status-panel p` 다크 모드 저대비
  - **수정 방향**: CDN 웹폰트 로드, 자간 `-0.025em` 완화, `--container-max: 1280px`·`--container-gutter` 공통 토큰 도입 및 `.status-panel p` 대비 보정

### [2차 심층 점검 · 디자인 / 색감 / 정렬 / 잔여 엣지케이스]

- [ ] **화면 / 위치**: `/admin` 관리자 대시보드 — 다크 모드 색감·대비 · 입력창/버튼 스타일 · API 계약 불일치 (`front/src/views/AdminCandidatesView.vue`, `AdminReviewDesk.vue`, `AdminManagementSettings.vue`, `AdminEditorial.vue`)
  - **문제**: ① `#4f46e5`, `#2563eb`, `#dc2626`, `#64748b` 등 하드코딩된 83개 hex 색상이 다크 모드(`#0a1224`) 위에서 대비가 떨어지고, `.v2-user-search input`에 테두리·패딩·배경 토큰이 없으며, `<v-alert>` 내 `다시 불러오기` 버튼이 무스타일임. ② `<v-card class="member-card admin-v2-card">`가 세로 flex라 `.workspace-primary-action` 버튼이 전폭으로 늘어남. ③ 가격 스냅샷 폼에 `"상품 출처 URL (선택, https://)"`로 적혀 있으나 백엔드(`admin-dashboard.js`)는 HTTPS URL을 필수 검증해 422가 발생하고, `mysql_catalog_write_enabled: false`여도 `"비공개로 등록"` 버튼이 활성화됨. ④ `switchAdminTab`이 `...route.query`를 유지해 탭 이동 후 `?area=` 쿼리가 잔존하며 비동기 `loadMenu()`와 `error` 초기화가 경합함
  - **수정 방향**: 관리자 화면 하드코딩 색상을 테마 변수로 치환, 검색 input·오류 버튼·CTA 정렬 스타일링, 가격 스냅샷 URL 필수 안내 및 `mysql_catalog_write_enabled` UI 게이트 연동, 탭 전환 시 불필요한 쿼리 정리 및 `await` 동기화

- [ ] **화면 / 위치**: `/login`, `/register` — 인증 UX · `next` 쿼리 유실 · 비밀번호 토글/검증 (`front/src/views/AuthView.vue`)
  - **문제**: ① `/login`↔`/register` 전환 링크와 가입 완료 후 `router.replace('/login?registered=1')`가 `route.query.next`를 떨어뜨려 원래 가려던 페이지로 돌아가지 못함. ② `route.query.expired` 안내문에 상태 배너 스타일이 없고 비밀번호 보기/숨기기 토글이 없으며, 500/네트워크 일시 오류 시에도 입력한 비밀번호를 지워버림. ③ 빈 칸 제출 시 브라우저 기본 툴팁이 노출됨
  - **수정 방향**: `next` 쿼리 보존, `expired` 안내 스타일 및 비밀번호 표시 토글 추가, 일시 오류 시 입력값 유지 및 `novalidate` + 테마 인라인 검증 적용

- [ ] **화면 / 위치**: `/community`, `/community/:id` — 글/댓글 작성 폼 스타일·검증·옵션 매칭 (`front/src/components/CommunityEditor.vue`, `CommunityDevicePicker.vue`)
  - **문제**: ① 비로그인 CTA `<router-link>`와 `CommunityDevicePicker` 내 `보유 기기 등록`·`연결 해제` 버튼에 스타일이 없어 일반 텍스트처럼 보임. ② 댓글 인라인 수정 `<textarea required>`가 `<form>` 밖에 있어 빈 값 검증이 동작하지 않고 `취소` 버튼에 `:disabled="busy"`가 빠져 있으며, 글/댓글 입력에 `.trim`이 없고 하단 댓글 에러가 최상단에만 표시됨. ③ `CommunityDevicePicker`의 `same(p)`가 `defaultVariantId`만 비교해 비대표 스마트폰 옵션 연결 시 `"연결된 기기"`로 표시됨
  - **수정 방향**: 링크/버튼에 명확한 테마 버튼 스타일 적용, 인라인 수정 폼 검증·`.trim`·하단 댓글 에러 분리, `same(p)`가 선택된 `variant_id` 기준으로 정확히 매칭되도록 수정

- [ ] **화면 / 위치**: `/news` — 헤드라인 마퀴 상하단 클리핑 & 빈 `<img>` 태그 (`front/src/views/NewsView.vue`, `front/src/components/NewsHeadlines.vue`)
  - **문제**: 모바일(`390x844`) 및 데스크톱(`1280x800`)에서 `주요 소식` 마퀴 카드 상하단이 그라데이션 페이드 없이 중간에서 잘려 보이며, 이미지 없는 기사에 `src=""`인 `0x0` 빈 `<img>` 요소가 렌더링됨
  - **수정 방향**: 마퀴 상하단 `mask-image` 페이드(또는 카드 클리핑 해제) 적용 및 이미지 없는 기사 `<img>` 조건부 렌더링

- [ ] **화면 / 위치**: `/compare` — 모바일 플로팅 바 가림 & 셀렉트 좌측 보더 아티팩트 (`front/src/views/CompareView.vue`, `front/src/components/CatalogComparison.vue`)
  - **문제**: 모바일(`390x844`)에서 하단 `차이 있는 항목만 보기` 플로팅 바가 `기기 2` 셀렉터 위를 덮고, `1280x800`에서도 3번째 카드 하단과 일부 겹침. 기기 선택 `<select>`/`quick-select` 좌측 둥근 모서리에 두꺼운 검은/파란 세로 보더가 잘려 보임
  - **수정 방향**: 모바일에서는 플로팅 바를 컴팩트 우하단 배치하거나 표 상단 인라인으로 이동하고, `<select>` 좌측 보더를 내부 배지/도트로 변경

- [ ] **화면 / 위치**: 전역 듀얼 테마 색감 일관성 — 컴포넌트별 잔존 하드코딩 hex 색상 정리 (`PcBuilderView.vue` 159건, `RecommendView.vue` 125건, `CompareView.vue` 108건, `ProfileView.vue` 83건, `DevicePreferences.vue` 45건, `ReviewMediaShelf.vue` 41건 등)
  - **문제**: White/Dark 듀얼 테마 토큰(`home-theme.css`)이 있음에도 주요 뷰·컴포넌트 CSS에 수십~백여 개의 고정 hex 색상과 `rgba(15, 23, 42, ...)`가 혼재해 테마 전환 시 일부 버튼/배지/경계선 색감 이질감 및 대비 저하가 발생함 *(예: `/pc` 화이트 모드 Step 01 비활성 CTA, 다크 모드 `부품 역할` `?` 아이콘)*
  - **수정 방향**: 반복되는 표면·텍스트·강조·경계선 색상을 `var(--card)`, `var(--card-inner)`, `var(--text)`, `var(--text2)`, `var(--mute)`, `var(--line2)`, `var(--acc)` 등 공용 테마 토큰으로 단계적 일원화

- [ ] **화면 / 위치**: 제품 상세 옵션 그리드 & 가격 추이 차트 접근성 (`front/src/components/DeviceOptions.vue`, `front/src/components/common/PriceTrendChart.vue`)
  - **문제**: ① `DeviceOptions.vue`에서 `.variant-options-grid--adaptive .variant-selector-group`(특이성 `0,2,0`)가 `@container (max-width: 300px)` 내부 규칙(`0,1,0`)을 덮어써 좁은 컨테이너에서 열 배치가 풀리지 않음. ② `PriceTrendChart.vue` 차트 SVG가 `@mousemove`/`@mouseleave`만 지원해 터치·키보드 포커스 시 툴팁 확인이 불가하고, `:href="danawaUrl"`에 HTTP/HTTPS 스킴 가드가 없음
  - **수정 방향**: `@container` 내부 선택자 특이성을 맞춰 좁은 폭 반응형 복원, 차트 SVG에 터치/키보드 포커스 핸들러 및 안전한 URL 검증 추가

- [ ] **화면 / 위치**: 백엔드 보유 기기 전체 검색 페이지네이션 & 카탈로그 스토어 저장 검증 (`backend/routes/member.js`, `front/src/composables/useCatalogStore.js`)
  - **문제**: ① `GET /api/owned-device-options?category=all` 응답이 `next_cursor: null`로 고정되어 결과 더 보기가 동작하지 않음. ② `useCatalogStore.js`가 `localStorage`에서 비교함/보관함 목록을 읽을 때 최대 개수(`COMPARE_MAX`)·단일 카테고리 일관성·탭 간 `storage` 동기화 검증이 없음
  - **수정 방향**: `category=all` 오프셋 기반 `next_cursor` 지원 및 `useCatalogStore.js` 로드 시 스키마·개수·카테고리 정합성 검증 및 `storage` 이벤트 리스너 추가

### [3차 정밀 점검 · 오타 / 조사 / 표기 통일 / 카테고리·페이지 간 불일치]

- [ ] **화면 / 위치**: `/recommend`, `/upgrade`, `/admin` — 선택형 조사(`이(가)`, `(으)로`) 노출 (`RecommendView.vue:45,154`, `AdminCandidatesView.vue:1622,1780`)
  - **문제**: `RecommendView.vue`에 이미 한국어 받침 판별 헬퍼(`currentCategorySubject`)가 있음에도 45·154행에 `"등록된 {{ currentCategoryLabel }}이(가) 없어요"`가 남아 있고, `AdminCandidatesView.vue` 1622·1780행에도 `'(으)로'`가 그대로 노출됨
  - **수정 방향**: 받침 판별 조사 헬퍼를 공용으로 적용해 자연스러운 한국어 조사(`이`/`가`, `으로`/`로`)로 치환

- [ ] **화면 / 위치**: `/recommend`, `/upgrade`, `/compare` — 잔여 내부·오타·영문 코드 문구 (`RecommendationResult.vue:266`, `SpecComparison.vue:1140-1142,1192-1194`, `RecommendView.vue:6`, `CatalogComparison.vue:340`)
  - **문제**: `RecommendationResult.vue:266`에 `'개발용 참고가'`, `SpecComparison.vue` 레거시 정의에 `'출고가 기준 (조원 제공 참고 데이터)'`, `RecommendView.vue:6`에 `'유지(KEEP)·보류(DEFER)·교체 추천'`, `CatalogComparison.vue:340`에 `'(동일 프로토콜)'` 등 내부/오타/영문 코드가 남아 있음
  - **수정 방향**: `'참고 가격'`, `'출고가 참고'`, `'유지·보류·교체'`, `'(동일 기준)'` 등 사용자 친화 문구로 일괄 정리

- [ ] **화면 / 위치**: 전역 6개 카테고리 공용 문구 — `'스마트폰'` 하드코딩 및 `'이어폰'`/`'무선 이어폰'` 불일치 (`RecommendationResult.vue:733`, `HistoryView.vue:192`, `RecommendationDetailView.vue:152`, `ProfileView.vue:151,519,530`, `SpecComparison.vue:412-416`, `HomeView.vue:170,223,262`, `NewsView.vue:117`, `deviceDetail.js:4`, `AdminManagementSettings.vue:34`, `service-guides.json:8`, `RecommendView.vue:1342,1387,1404`, `App.vue:560`)
  - **문제**: ① 비스마트폰 이력/추천/비교/홈에서 fallback이나 범위 문구가 `'스마트폰'`으로 하드코딩되어 있고 `ProfileView.vue:530`은 `smartphone.preferred_brands`만 요약함. ② `HomeView`, `NewsView`, `deviceDetail.js`, `AdminManagementSettings`, `service-guides.json` 등에 `'이어폰'`이 남아 있으며 `RecommendView.vue` 안에서도 `'무선이어폰'`/`'무선 이어폰'` 띄어쓰기가 섞여 있음
  - **수정 방향**: 카테고리별 동적 라벨/선호 브랜드 요약으로 일반화하고 모든 제품군 명칭을 `'무선이어폰'`으로 통일

- [ ] **화면 / 위치**: 전역 저장 용량(`1024GB` vs `1TB`) 및 금액(`만원` vs `만 원`) 표기 불일치 (`shared/device-preferences.json:80,236,240,529,533`, `RecommendationResult.vue:117,612,618,621`, `CommunityDeviceCard.vue:12`, `ProfileView.vue:496`, `HomeView.vue:246,258,270`, `RecommendView.vue:60,1272-1405`, `PcBuilderView.vue:69,226-227,354`)
  - **문제**: 같은 추천 카드 안에서도 노트북은 `1TB`, 태블릿·스마트폰은 `1024GB`로 표기되고(`CommunityDeviceCard`, `ProfileView`, `device-preferences.json` 동일), `'만원'`과 `'만 원'` 띄어쓰기가 한 파일 안에서도 혼용됨
  - **수정 방향**: 공용 `formatStorageCapacity`로 `1024GB` 이상을 `TB`로 통일하고 금액 단위 띄어쓰기를 `'만원'`(또는 `'만 원'`) 한 기준으로 통일

- [ ] **화면 / 위치**: `/compare` — 스마트폰(`CompareView`/`SpecComparison`) vs 5개 카테고리(`CatalogComparison`) 기능·구조 누락 (`CompareView.vue:257-269`, `CatalogComparison.vue:174-187,316,320-378,469-481`, `SpecComparison.vue:18,226-234,293,302-304`)
  - **문제**: ① 하단 AI 추천 연결 배너 및 비교·가격 정책 각주(`.compare-notes`)가 스마트폰 블록에만 있고 5개 카테고리 탭에서는 빠짐. ② `CatalogComparison`은 `:can-filter` prop이 없고 `onlyDifferences` 시 `performanceComparisons` 행이 필터링되지 않으며 빈 슬롯 `.pedestal` 클릭이 불가함. ③ 상세 사양표 `<thead>` 슬롯 메타와 제조사 한/영 표기(`삼성` vs `삼성전자`, `BRAND_KR_MAP` 7개만 한글화)가 서로 다름
  - **수정 방향**: `.compare-notes`를 6개 카테고리 공통 하단에 배치하고 `CatalogComparison`에 `:can-filter`·성능 행 차이 필터·빈 단상 클릭·통일된 브랜드/헤더 표기를 적용

- [ ] **화면 / 위치**: 형제 페이지 간 문구·라벨·접근성 불일치 (`HistoryView.vue`, `RecommendationDetailView.vue`, `ProfileView.vue`, `RecommendView.vue`, `RecommendationResult.vue`, `EditorialView.vue`, `NewsView.vue`, `HomeView.vue`, `App.vue`)
  - **문제**: ① `HistoryView`(`GB+`, `'조건 일치 없음'`) vs `RecommendationDetailView`(`GB 이상`, `marshall` 브랜드 누락) vs `ProfileView`(`'조건 불일치'`) 라벨이 다름. ② `RecommendView`(`IOS`/`ANDROID`) vs `RecommendationResult`(`ios`/`android`, `'Wi-Fi / 블루투스'` vs `'Bluetooth'`, 대체 추천 가격 기준 미표기) 표기가 어긋남. ③ `EditorialView.vue:8` 활성 탭에 `aria-current="page"`가 누락되었고 `HomeView.vue:715-728` 자체 푸터에만 `소식` 링크가 없음
  - **수정 방향**: 공용 상태·조건·OS·브랜드 포맷터로 형제 화면 표기를 통일하고 `EditorialView` `aria-current="page"` 및 `HomeView` 푸터 `소식` 링크 추가

- [ ] **화면 / 위치**: 전역 세밀한 UX 불일치 — 날짜 포맷 4종 · `찜`/`북마크`/`관심 기기` 혼용 · 내부 SPA `↗` 아이콘 · PC `0원` 표기 (`ProfileView.vue:208`, `SavedDevicesSection.vue:55`, `PcBuilderView.vue:493,645,1917`, `DeviceDetailView.vue:49`, `DeviceRelatedNews.vue:9`, `DeviceOptions.vue:29`, `EditorialView.vue:100`, `AdminManagementSettings.vue:7,13`, `AdminEditorial.vue:5`)
  - **문제**: ① 날짜 포맷이 `YYYY년 M월 D일` / `YYYY. MM. DD.` / 시각 포함 등 4가지로 파편화됨. ② `ProfileView:208`은 `'찜 버튼'`, `SavedDevicesSection:55`는 `'찜한 기기'`·`'북마크 버튼'`·`'관심 기기'`를 한 문장에 혼용함. ③ 내부 `<router-link>` 이동에 외부 새 탭 아이콘 `↗`가 쓰였고, `PcBuilderView` 내에서도 `0원 (재사용)`과 `0원 (보유 부품)`이 혼용됨
  - **수정 방향**: 날짜 포맷(`Asia/Seoul`)·저장 용어(`북마크` 또는 `관심 기기`)·내부 이동 화살표(`→`)·보유 부품 라벨을 단일 기준으로 통일

---

## 2. 김예찬

- [ ] **화면 / 위치**: 전역 상단 헤더 (`front/src/App.vue`, `1280~1366px` 데스크톱 · Dark/White 공통)
  - **문제**: `@media (max-width: 1280px)` 브레이크포인트 때문에 표준 `1280px` 노트북 화면에서도 데스크톱 메뉴가 햄버거 메뉴로 접히고 홈 히어로 3D 지구본이 아래로 밀림. `1366px`에서는 우측 `시작하기 · 로그인` 버튼이 `시작하기 · 로...`로 잘림
  - **수정 방향**: 모바일 메뉴 전환 기준을 `1024px` 또는 `1279px` 이하로 조정하고, 계정 버튼 라벨·여백을 정리해 잘림 해소

- [ ] **화면 / 위치**: 전역 헤더 드롭다운 (`front/src/App.vue`, Dark 모드)
  - **문제**: `전체`·`AI 추천`·`소식` 드롭다운 배경이 반투명해 바로 아래 공지 티커 글자가 비쳐 겹쳐 보임. `시작하기 · 로그인` 드롭다운은 열자마자 1번 항목(`AI 추천 시작하기`)이 파란 Primary 배경으로 채워져 이미 선택된 항목처럼 보임
  - **수정 방향**: 드롭다운 배경 불투명도를 높여 뒤쪽 텍스트 비침을 차단하고, `시작하기 · 로그인` 첫 항목은 기본 중립 스타일(hover 시 강조)로 정리

- [ ] **화면 / 위치**: 전역 하단 `CompareTray` (`front/src/components/layout/CompareTray.vue`, `/pc`·`/news`·`/notices`·`/community`)
  - **문제**: 비교함에 기기가 담겨 있으면 비교와 무관한 `/pc`, `/news`, `/notices`, `/community`에서도 하단 트레이가 고정 노출되어 `/pc` 산출 완료 토스트와 `/community`의 `도움됐어요` 버튼을 가림
  - **수정 방향**: `CompareTray` 노출 경로를 `/products`, `/products/:category/:modelId` 등 탐색 화면으로 제한하거나 하단 토스트·버튼과 겹치지 않게 처리

- [ ] **화면 / 위치**: `/` 메인 홈 — White 모드 전환 및 `HomeLiveAiPanel` (`front/src/views/HomeView.vue`, `front/src/components/home/HomeLiveAiPanel.vue`)
  - **문제**: White 모드 전환 시 3D 캔버스·하위 섹션 배경이 어두운 색으로 남아 있는데 텍스트만 어두워져 제목·버튼·푸터가 배경에 묻혀 읽히지 않음. 또한 `HomeLiveAiPanel`의 비활성 `AI 답변` 표시가 활성 파란 CTA 버튼과 똑같이 보이고, `풀스펙` 칩이 `풀 / 스펙`으로 2줄 깨짐
  - **수정 방향**: White 모드 전환 시 캔버스·섹션 배경이 라이트 톤으로 즉시 동기화되도록 수정하고, `AI 답변`은 배지 스타일로 구분하며 칩에 `white-space: nowrap` 적용

- [ ] **화면 / 위치**: `/products`, `/` DriftWall, `/products/:category/:modelId`, `/news` 이미지 누락·오매칭
  - **문제**: `MacBook Air 13/15 (M5)` 카드가 빈 흰색 박스로 나오고, `MacBook Pro 14 (M4 Pro/Max)`에 `"M6"` 이미지가, `MacBook Pro 14 (M3 Pro)` 상세에는 다나와 스펙 텍스트 배너가 노출됨. `/news` 상단 헤드라인 4개 카드 중 2개(`갤럭시 워치9`, `갤럭시 탭 S11`)도 썸네일이 미로드되어 빈 박스로 표시됨
  - **수정 방향**: 오매칭·누락된 `image_url`/`thumbnail_url`을 정상 제품 이미지로 교체하고, 이미지 로드 실패 시 공통 폴백 플레이스홀더와 `object-fit` 적용

- [ ] **화면 / 위치**: `/products/:category/:modelId` 기기 상세 하단 플로팅 버튼 (`front/src/views/DeviceDetailView.vue`)
  - **문제**: 하단 중앙 고정 `다른 기기와 비교하기 ↗` 버튼이 스크롤 시 관련 뉴스 썸네일, `YouTube 정식 리뷰`·`네이버 블로그` 버튼, 노트북 옵션 버튼 위를 직접 덮어 클릭을 방해함
  - **수정 방향**: 플로팅 고정을 해제하고 상단 요약 액션 영역 또는 콘텐츠와 겹치지 않는 인라인 위치로 이동

- [ ] **화면 / 위치**: 기기 상세 사양 모달 · `/pc` 성능 비교 모달 · `/compare`·`/recommend` 출처 (`front/src/utils/deviceDetail.js`, `front/src/views/PcBuilderView.vue`, `front/src/components/SpecComparison.vue`)
  - **문제**: 스마트폰 상세 사양 모달에서 `망원 카메라`가 `mp: 10 · optical_zoom_x: 3` 원시 키로 출력되고 OS가 소문자 `android`로 표기됨. `/pc` 성능 비교 모달에는 내부 변수명 `protocol_key`가, 비교·추천 출처에는 내부 크롤러명 `danawa-cli`가 그대로 노출됨
  - **수정 방향**: 카메라 사양 포맷터(`10MP (3배 광학 줌)`), OS 대소문자 정규화(`Android`), `protocol_key` → `동일 벤치마크 기준`, `danawa-cli` → `다나와 참고`로 사용자 친화 문구 치환

- [ ] **화면 / 위치**: `/products/laptop/:modelId` 노트북 상세 `실사용 리뷰` 영역 (`front/src/components/common/ReviewMediaShelf.vue`)
  - **문제**: 노트북 상세(`/products/laptop/35` 등)에서 `실사용 리뷰` 제목·부제 박스만 뜨고 내부 탭·영상·검색 링크가 전혀 표시되지 않아 빈 박스로 보임
  - **수정 방향**: API 응답이 비거나 키가 없을 때도 스마트폰과 동일하게 안전한 YouTube·네이버 검색 폴백 링크가 정상 렌더링되도록 수정

- [ ] **화면 / 위치**: `/compare` 플로팅 `차이 있는 항목만 보기` 버튼 (`front/src/views/CompareView.vue`, Dark/White 공통)
  - **문제**: 플로팅 토글 바(`z-index: 55`)가 `상세 사양표 보기`·`? 스펙 용어 쉽게 보기` 모달 백드롭 위로 떠서 모달과 겹치며, Dark 모드에서도 밝은 흰색 배경 그대로 유지됨
  - **수정 방향**: 모달 열림 시 플로팅 바를 숨기거나 모달 `z-index` 아래로 내리고, Dark 모드 표면/텍스트 토큰 적용

- [ ] **화면 / 위치**: `/compare` `? 스펙 용어 쉽게 보기` 모달 및 `기기 선택` 피커 모달 (`front/src/views/CompareView.vue`, Dark 모드)
  - **문제**: 태블릿·스피커 등 비스마트폰 탭에서도 `? 스펙 용어 쉽게 보기` 버튼이 스마트폰 가이드만 열고, Dark 모드에서 모달 배경은 흰색인데 제목·본문이 연한 색/흰색으로 바뀌어 읽히지 않음. 스마트폰 탭에서도 두 모달만 Dark 모드 미적용(흰 배경)으로 같은 페이지의 어두운 `상세 사양표 보기` 모달과 어긋남
  - **수정 방향**: 비스마트폰은 스마트폰 전용 안내 노출을 제한하거나 카테고리별 용어로 분기하고, `/compare`의 모든 모달이 Dark/White 테마 토큰을 일관되게 따르도록 수정

- [ ] **화면 / 위치**: `/compare` `3개 비교` 모드 선택줄 및 카드 `제거` 버튼 (`front/src/views/CompareView.vue`, `front/src/components/SpecComparison.vue`, `front/src/components/CatalogComparison.vue`)
  - **문제**: `3개 비교` 선택 시 1행 끝이 `기기 2 [셀렉트] VS`로 끝나고 `기기 3`만 2행으로 떨어져 고아 `VS`가 남음. 각 카드 우상단 `제거` 버튼도 테두리·배경 없는 일반 텍스트로 표시되어 버튼 인지가 약함
  - **수정 방향**: 3슬롯 선택줄을 1행 균등 배치(또는 `VS` 구분자 정렬)로 개선하고, `제거` 버튼을 작은 칩/아이콘 버튼 스타일로 통일

- [ ] **화면 / 위치**: `/pc` 조립 PC 결과 탭바 · 줄바꿈 · 비활성 CTA (`front/src/views/PcBuilderView.vue`, White/Dark 공통)
  - **문제**: White 모드에서도 결과 상단 `간략하게 보기 | 상세보기 | 1·2·3순위 서로 비교하기` 탭 바가 진한 남색 배경으로 유지됨. Step 01 카드(`프/레임 방어`, `동/시 송출`)와 저장 견적함 `새로고/침` 버튼이 단어 중간에서 줄바꿈되며, White 모드 비활성 CTA(`바로 견적 산출` 등)가 연한 하늘색 + 흰 글자로 대비가 낮음
  - **수정 방향**: 결과 탭 바에 White 테마 토큰 적용, 버튼·카드에 `white-space: nowrap` / `word-break: keep-all` 적용, 비활성 CTA 대비 상향

- [ ] **화면 / 위치**: `/community` 작성 버튼 및 `/news` vs `/notices`·`/community` 서브 내비·필터 통일 (`front/src/views/EditorialView.vue`, `front/src/views/NewsView.vue`)
  - **문제**: `/community` 비로그인 `로그인 후 작성하기`가 긴 입력창(`input`)처럼 보여 오인됨. 소식 계열 서브 탭에서 `/notices`·`/community`는 활성 하단 파란 밑줄이 있는데 `/news`에는 없고, 필터 칩 스타일도 서로 다름 (`/news` 다크모드 체크박스도 무스타일 흰 사각형)
  - **수정 방향**: `로그인 후 작성하기`를 명확한 버튼 스타일로 바꾸고, `/news`·`/notices`·`/community`의 서브 탭 활성 밑줄·필터 칩·체크박스 스타일을 하나로 통일

- [ ] **화면 / 위치**: 전 페이지 모달 닫기 버튼 · 외부 링크 `↗` 아이콘 · Dark 모드 활성 칩 통일 (`CompareView.vue`, `PcBuilderView.vue`, `DeviceSpecsModal.vue`, `ComparisonSpecsModal.vue`, `SpecComparison.vue`, `CatalogComparison.vue`)
  - **문제**: ① 모달 닫기가 `✕` / `닫기` / `✕+닫기` 중복으로 제각각임. ② 내부 모달을 여는 `상세 사양표 보기 ↗`에 외부 새 탭 링크 아이콘(`↗`)이 잘못 쓰임. ③ Dark 모드 활성 옵션 칩이 기기 상세는 흰 배경, `/compare`는 파란 배경이고 비교표 첫 열 제목도 스마트폰(`세부 비교 항목`) vs 5개 제품군(`비교 항목`)으로 다름
  - **수정 방향**: 모달 닫기를 우상단 `✕` 기준으로 통일하고, 내부 모달 버튼에서 `↗` 아이콘 제거, Dark 모드 활성 칩 색상과 비교표 첫 열 제목(`비교 항목`)을 통일

---

## 3. 이재혁

- [ ] **화면 / 위치**: 전체 페이지 공통 하단 푸터 (`front/src/App.vue`, `front/src/views/HomeView.vue`)
  - **문제**: 푸터 문구가 여전히 `"스마트폰 AI 추천 · 6대 제품군 스펙 비교 플랫폼"`으로 되어 있어 현재 6대 IT 기기·조립 PC 전체 AI 추천 범위와 맞지 않음
  - **수정 방향**: `"6대 IT 기기 · 조립 PC AI 추천 · 스펙 비교 플랫폼"` 등 현재 서비스 전체 범위를 반영한 문구로 통일

- [ ] **화면 / 위치**: 전역 기기 선택 버튼 문구 · `/products` 상단 빠른 필터와 카테고리 드롭다운 · 공통 상단 메뉴 · `/compare` 상단 제품군 탭 (`front/src/views/CatalogView.vue`, `front/src/api/unifiedCatalog.js`, `front/src/App.vue`, `front/src/views/CompareView.vue`)
  - **문제**: `/products` 빠른 필터의 `오디오`, 드롭다운의 `오디오 통합`처럼 같은 범위에 다른 문구가 쓰임. 같은 제품군도 `/products` 드롭다운·카탈로그 정의·공통 메뉴 부제에는 `이어버드`, `/compare`·`/recommend`·`/history`·`/profile`에는 `무선이어폰`으로 표기됨
  - **수정 방향**: 화면마다 제품군을 선택하는 버튼과 메뉴의 문구를 공통 기준으로 맞춤. 무선이어폰과 스피커는 각각 `무선이어폰`, `스피커`로 표기하고, 두 제품군을 함께 가리키는 선택지도 같은 명칭을 사용

- [ ] **화면 / 위치**: `/` 메인 홈 — 예산별 기기 탐색 `이어폰 · 워치` 카드 (`front/src/views/HomeView.vue` `PLANS`)
  - **문제**: 삭제된 멀티 쇼핑몰 링크 문구(`"다나와·네이버·쿠팡 가격 검색 연동"`)가 그대로 남아 있음
  - **수정 방향**: 현재 다나와 단일 실시간 가격조회 정책에 맞게 `"다나와 참고 가격 · 실시간 가격조회 연동"` 등으로 문구 수정

- [ ] **화면 / 위치**: `/` 메인 홈 — 상단 공지 티커 바 (`front/src/components/home/HomeNoticeTicker.vue`, 데스크톱 기준)
  - **문제**: 자동 24시간 크롤링이 아닌데 `"다나와 24시간 자동 시세 동기화 가동 · 최신 실측 최저가 반영"`으로 표기되어 있고, 업그레이드 안내에 영문 코드 `"KEEP / REPLACE / DEFER"`가 그대로 노출됨 *(모바일은 수정 제외)*
  - **수정 방향**: 참고 가격 기준에 맞는 정확한 문구로 수정하고, `"KEEP / REPLACE / DEFER"`를 한글(`유지 · 교체 · 보류`)로 변경

- [ ] **화면 / 위치**: `/` 메인 홈 — 중간 소개 카드(섹션 4) & 예산 슬라이더 구간 제목 (`front/src/views/HomeView.vue`, 데스크톱 전체화면 기준)
  - **문제**: 데스크톱 전체화면 기준으로 일부 카드에서 한글·제품명 줄바꿈(`"시/리즈"`, `"대/조"` 등)이 어색하고, 예산 슬라이더 구간 제목에서 `"원"` 앞 간격이 넓게 보임
  - **수정 방향**: 전체화면 기준으로 `word-break: keep-all` 등 줄바꿈을 정돈하고 예산 구간 제목 `"원"` 앞 간격 보정

- [ ] **화면 / 위치**: `/products` 상단 검색 입력창 (`front/src/views/CatalogView.vue`, 문구만 수정 · 모바일 제외)
  - **문제**: placeholder 문구가 `"한글·영문 검색 (예: 아이폰, 갤럭시, 맥북, 그램, iPhone, i)"`로 마지막 예시 단어가 중간에서 잘려 있음
  - **수정 방향**: `"모델명·브랜드 검색 (예: 아이폰, 갤럭시, 맥북, 그램)"`처럼 깔끔하고 완성된 문구로 수정

- [ ] **화면 / 위치**: `/products` 스마트폰 제품 카드 상단 브랜드 배지 (`front/src/utils/shopping.js` `resolveBrandInfo`, `front/src/api/unifiedCatalog.js`, `front/src/components/product/ProductCard.vue`)
  - **문제**: 스마트폰 카드는 소문자 `"apple"`, `"samsung"`으로 표시되고 다른 카테고리는 `"Apple"`, `"Samsung"`, `"LG"`로 표기되어 대소문자가 불일치함 (`resolveBrandInfo` / `unifiedCatalog`에서 소문자 그대로 전달)
  - **수정 방향**: 브랜드 정규화 단계(`resolveBrandInfo` 등)에서 스마트폰 브랜드명도 다른 카테고리와 동일하게 정식 표기(`Apple`, `Samsung`)로 통일

- [ ] **화면 / 위치**: `/products/:category/:modelId` 멀티 옵션(SKU) 기기 상세 첫 진입 화면 (`front/src/views/DeviceDetailView.vue`, `front/src/utils/deviceDetail.js`)
  - **문제**: 옵션(SKU)이 여러 개인 기기(예: 노트북 `MacBook Air 13 (M5)`) 상세 페이지에 옵션 쿼리 없이 처음 진입하면 기본 옵션이 선택되지 않아 가격·최저가 추이 차트·비교 버튼이 숨겨지고 `"옵션을 선택해 주세요"` 안내만 노출됨
  - **수정 방향**: 옵션 쿼리 없이 상세 페이지에 진입하더라도 대표 옵션(유효 참고가가 있는 최저가 SKU 또는 첫 번째 SKU)을 자동으로 기본 선택해 가격·최저가 추이 차트·비교 버튼이 바로 표시되도록 수정

- [ ] **화면 / 위치**: `/compare` 제품 카드 하단 버튼 영역 (`front/src/views/CompareView.vue`, `front/src/components/common/PriceTrendChart.vue`, `front/src/components/common/MallLookupBar.vue`)
  - **문제**: 카드 하단의 `최저가 추이` 버튼과 `실시간 가격조회` 버튼의 폭·높이 균형이 맞지 않고, `최저가 추이` 버튼 정렬이 어긋나 보임
  - **수정 방향**: `최저가 추이` 버튼과 `실시간 가격조회` 버튼의 폭·높이 균형을 맞추고, `최저가 추이` 버튼들은 가운데 정렬되도록 통일

- [ ] **화면 / 위치**: `/recommend`, `/upgrade` — `조건을 직접 선택하기` 내 `만족하는 항목` · `개선하고 싶은 불편` 선택 영역 (`front/src/views/RecommendView.vue`)
  - **문제**: `/recommend`와 `/upgrade` 양쪽 페이지의 `조건을 직접 선택하기` 안에 있는 `만족하는 항목 (최대 6개)`와 `개선하고 싶은 불편 (최대 6개)` 소제목(`<legend>`)이 해당 카드 내 다른 소제목들과 폰트·크기가 다르고, 체크 영역과 각 항목이 기본 HTML 체크박스 나열 형태로 되어 있어 현재 테마(WHITE/DARK)와 어울리지 않고 가독성·선택 경험(UI/UX)이 떨어짐
  - **수정 방향**: `/recommend`와 `/upgrade` 모두 공통으로 적용되도록, ① `만족하는 항목`·`개선하고 싶은 불편` 소제목의 폰트·크기·굵기를 해당 카드 안의 다른 소제목과 동일하게 맞추고, ② 체크 영역과 각 체크별 항목들을 페이지 테마(WHITE/DARK)에 맞춘 토글 칩/버튼 카드형 UI(선택 상태·`N/6` 개수 표시 포함)로 개선하며 두 영역의 시각적 구분과 간격을 깔끔하게 정리

- [ ] **화면 / 위치**: `/recommend`, `/upgrade` — 상단 `AI 자연어 상담` 배지 옆 라벨·안내 문구 (`front/src/views/RecommendView.vue`, 다크모드)
  - **문제**: 다크모드에서 `AI 자연어 상담` 배지 옆 라벨(`구매 목적·예산·필수 조건` / `만족도·불편·교체 이유`, `.nl-prompt-label`에 `#1e3a8a !important` 하드코딩)과 옆 안내 문구(`.nl-prompt-hint`에 `#475569` 하드코딩)가 어두운 배경에 묻혀 잘 보이지 않음
  - **수정 방향**: 하드코딩된 어두운 색상을 테마 변수(`var(--text)`, `var(--text2)` / 다크모드 밝은 강조색)로 교체해 다크모드에서도 선명하게 읽히도록 수정 *(포커스 시 입력창 배경/글자 대비도 함께 점검)*

- [ ] **화면 / 위치**: `/recommend`, `/upgrade`, `/recommendations/:id` 추천 결과 카드 하단 가격 영역 (`front/src/components/RecommendationResult.vue`)
  - **문제**: 비교·상세 페이지는 `formatPriceBasis`(`YYYY년 M월 D일 H시 기준`) 및 `실시간 가격조회` 형식으로 통일됐으나, 추천 결과 카드는 여전히 구형 `수집 시각` 및 `다나와 가격 보기 →`로 표기가 다름
  - **수정 방향**: 기기 비교 페이지(`/compare`)의 가격 표시 형식·기준 시각·`실시간 가격조회` 링크 스타일과 일치하도록 통일

- [ ] **화면 / 위치**: `/notices` 공지사항 안 내용 (`backend/data/notices/service-guides.json` 및 DB 공지 데이터 확인 · `휴대폰 이야기` 구 명칭 2건, 커뮤니티 테스트 글은 유지)
  - **문제**: 공지사항 안 내용에 이전 게시판 명칭인 `"휴대폰 이야기"`가 그대로 남아 있음 (현재 게시판명은 `"기기 이야기"`)
  - **수정 방향**: `backend/data/notices/service-guides.json`(및 필요 시 DB/관리자 공지 데이터) 안 내용의 `"휴대폰 이야기"`를 `"기기 이야기"`로 수정 *(커뮤니티 테스트 게시글은 삭제하지 않고 유지)*

- [ ] **화면 / 위치**: `/compare` 상단 제품군 탭 전환 (`front/src/views/CompareView.vue`, `front/src/components/CatalogComparison.vue`, 데스크톱 기준)
  - **문제**: 스마트폰과 노트북에서 기기를 바꾼 뒤 다른 제품군을 보고 돌아오면 선택한 기기가 기본 모델로 돌아감. 비교 개수와 `차이 있는 항목만 보기`는 스마트폰에서 유지되지만 노트북에서는 초기화됨
  - **수정 방향**: 6개 제품군 모두 같은 기준으로 상태를 관리하고, 탭을 다시 열면 해당 제품군의 선택 기기·비교 개수·차이 필터 상태를 복원

- [ ] **화면 / 위치**: `/compare` 스마트폰 비교 — 차이 필터를 켠 뒤 카드에서 기기 제거 (`front/src/views/CompareView.vue`, `front/src/components/SpecComparison.vue`, 데스크톱 기준)
  - **문제**: 한 대만 남아 비교할 수 없는데 `차이가 있는 핵심 사양이 없습니다`가 표시되고, 상세 사양표 버튼에도 `0개 영역`이 표시됨
  - **수정 방향**: `비교할 기기를 한 대 더 선택해 주세요`를 표시하고, 비교할 기기가 두 대 이상 선택될 때 상세 사양표 버튼을 표시

- [ ] **화면 / 위치**: `/compare` 태블릿·노트북·스마트워치·무선이어폰·스피커의 기기 선택·변경 팝업 (`front/src/components/CatalogComparison.vue`, 데스크톱 다크 테마)
  - **문제**: 다크 테마에서 기기를 바꾸려고 팝업을 열면 일부 글자와 제조사 배지가 배경에 묻혀 읽기 어려움. 스피커의 JBL 배지, 노트북의 ASUS 배지에서 확인
  - **수정 방향**: 스마트폰 외 5개 제품군의 기기 선택·변경 팝업에 한해 읽기 어려운 글자와 배지의 글자색 또는 배경색 대비를 높임

- [ ] **화면 / 위치**: `/compare` 상단 기기 선택·변경 팝업 (`front/src/views/CompareView.vue`, `front/src/components/CatalogComparison.vue`, 데스크톱 기준)
  - **문제**: 스마트폰 선택창에는 `스마트폰 선택 · 기기 1` 제목과 제조사 칩이 보이지만, 나머지 5개 제품군은 `비교할 기기 선택` 제목과 제조사 드롭다운을 사용해 바꾸는 칸의 번호를 팝업에서 알기 어려움
  - **수정 방향**: 6개 제품군의 선택창 제목에 제품군과 기기 번호를 표시하고 검색창과 제조사 필터 배치를 통일

- [ ] **화면 / 위치**: `/compare` 제품 카드 이미지 영역 (`front/src/components/SpecComparison.vue`, `front/src/components/CatalogComparison.vue`, 데스크톱 기준)
  - **문제**: 스마트폰의 제품 이미지 영역은 280px, 나머지 5개 제품군은 240px여서 제품군을 전환하면 이미지 영역과 아래 모델명 위치가 달라짐
  - **수정 방향**: 6개 제품군에 공통 이미지 영역 높이를 적용하고, 제품 이미지는 영역 안에서 원래 비율을 유지

- [ ] **화면 / 위치**: `/compare` 6개 제품군 제품 카드와 상세 사양표의 가격 영역 (`front/src/components/SpecComparison.vue`, `front/src/components/CatalogComparison.vue`, 데스크톱 기준)
  - **문제**: 스마트폰과 다른 제품군의 가격 문구가 다름. 노트북은 가격을 확인할 수 없는 경우에도 `단종·품절 또는 해외직구 모델`이 붙고, 스마트폰 상세 사양표에는 수집 당시 가격이 `현재 판매가`로 표시됨
  - **수정 방향**: 스마트폰 가격 카드의 표기 형식을 기준으로 6개 제품군의 가격 문구를 통일. 가격과 `YYYY년 M월 D일 H시 가격 기준`을 같은 순서로 표시하고, 가격을 확인할 수 없는 경우도 공통 안내를 사용. 상세 사양표의 가격 항목명은 실제 표시하는 가격의 성격에 맞춰 통일

- [ ] **화면 / 위치**: `/compare` 스마트폰 외 5개 제품군의 `상세 사양표 보기` 버튼 (`front/src/components/CatalogComparison.vue`, `front/src/components/ComparisonSpecsModal.vue`, 데스크톱 기준)
  - **문제**: 버튼에는 `4개 영역`으로 표시되지만, 팝업에는 일반 사양 4개 영역에 더해 `하드웨어 실측 성능 비교` 영역이 표시됨
  - **수정 방향**: 팝업에 실제 표시되는 영역 수와 버튼의 개수 표시를 맞춤


---

## 4. 성용운

- [ ] **화면 / 위치**: `/products` 기기 탐색 — 출시일 표시 및 출시 연도 필터
  - **문제**: 출시일이 없는 JBL Flip 7이 `2025-01-01` 출시로 표시되고 2025년 필터에도 나옴. 공개 모델 183개 중 24개에서 출시일 데이터 누락을 확인함.
    JBL Flip 7을 검색한 뒤 출시 연도를 2025년으로 선택하면, 실제 출시일이 확인되지 않은 기기도 결과에 포함되는 것을 볼 수 있음.
  - **수정 방향**: 임의 날짜를 채우는 처리를 제거하고, 출시일을 확인할 수 없는 모델은 전체 목록에 표시하되 특정 연도 필터에서는 제외.
    최신 출시순에서도 날짜가 없는 기기가 임의 날짜를 기준으로 정렬되지 않는지 확인.

- [ ] **화면 / 위치**: `/history` 나의 추천 이력 — 목록 상단
  - **문제**: 여러 제품군의 추천 이력이 한 목록에 섞여 있어 스마트폰 등 원하는 제품군의 기록만 찾아보기 어려움.
  - **수정 방향**: `전체·스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커` 필터 버튼을 추가. 기본값은 `전체`로 두고, 선택한 제품군의 기록만 최신순으로 표시. 해당 기록이 없으면 제품군에 맞는 안내를 표시.
    추천 요청에 저장된 제품군을 기준으로 필터링하고, `전체`를 다시 누르면 모든 이력이 최신순으로 표시되는지 확인.

- [ ] **화면 / 위치**: `/admin` 콘텐츠 관리 — 커뮤니티 게시글 상세
  - **문제**: 게시글 상세와 댓글을 열어둔 상태에서 `새로고침`을 누르면 목록만 갱신되고 현재 보고 있는 상세와 댓글은 이전 상태로 남음.
    다른 관리자가 같은 글이나 댓글의 상태를 바꿨을 때, 상세 화면에서 새로고침해도 최신 상태를 바로 확인하기 어려움.
  - **수정 방향**: 상세 화면에서 새로고침하면 현재 게시글과 펼쳐진 댓글도 다시 조회.
    새로고침이 끝나면 같은 게시글 상세에서 최신 정보를 볼 수 있게 하고, 조회에 실패하면 실패 안내를 표시.

- [ ] **화면 / 위치**: `/pc` 내 저장 견적함 — 견적 카드의 저장 날짜
  - **문제**: `2026. 12. 01.`에서 `01.`만 다음 줄로 내려가 날짜가 두 줄로 끊겨 보임.
  - **수정 방향**: 날짜 전체를 한 줄로 표시하고, 공간이 부족하면 날짜를 통째로 제목 아래로 이동.
    긴 견적 제목이 들어간 카드와 모바일 화면에서도 날짜가 제목이나 조작 버튼과 겹치지 않는지 확인.

- [ ] **화면 / 위치**: `/pc` 내 저장 견적함 — 현재 참고가
  - **문제**: 일부 부품의 최신 참고가가 없으면 저장 당시 가격이 합계에 포함되는데, 화면에는 전체가 `현재 참고가`로 표시됨.
    합계만 보면 모든 부품의 가격을 최신 기준으로 확인한 것으로 받아들일 수 있음.
  - **수정 방향**: 부품별 가격 기준을 전달하고, 저장 당시 가격이 섞인 합계에는 그 사실을 표시.
    최신 참고가를 모두 확인한 경우와 일부만 확인한 경우를 각각 검증하고, 두 경우의 안내가 구분되는지 확인.

- [ ] **화면 / 위치**: 홈 — 예산 탐색의 대표 매치업
  - **문제**: 대표 매치업에는 `iPhone 17 Pro ↔ Galaxy S25`가 표시되지만, `1:1 스펙 비교하기`를 누르면 `Galaxy S26 FE ↔ iPhone Duo`가 열림.
    홈에서 확인한 제품 조합을 비교 화면에서 다시 찾아 선택해야 함.
  - **수정 방향**: 링크에 대표 매치업으로 표시한 두 기기의 옵션 ID를 전달해 같은 조합이 열리도록 수정.
    예산 구간을 바꾼 뒤에도 각 매치업의 표시 기기와 비교 화면에 처음 선택된 기기가 일치하는지 확인.

- [ ] **화면 / 위치**: `/admin?tab=analytics` 추천 결과별 집계 — 최근 처리 기록
  - **문제**: `조건에 맞는 기기 없음`이 누적 6건이어도 전체 최근 8건 안에 해당 유형이 없으면 아래 상세 목록에 0건으로 표시됨.
    현재는 전체의 최근 8건을 가져온 뒤 결과 유형을 골라, 드물게 발생하는 유형의 이전 사례를 집계 카드에서 열어보기 어려움.
  - **수정 방향**: 결과 유형을 먼저 필터링한 뒤 해당 유형의 최근 8건을 조회하고, 누적 집계와 최근 기록의 범위를 각각 표시.
    특정 유형을 선택했을 때 해당 유형만 최신순으로 나오고, `전체 보기`를 누르면 전체 최근 기록으로 돌아오는지 확인.

- [ ] **화면 / 위치**: `/profile` 비교함·찜목록 — 최근 추천 이력
  - **문제**: 이력 조회에 실패하면 `아직 저장된 AI 추천 이력이 없어요`가 표시돼 실제로 기록이 없는 경우와 구분하기 어려움.
    이전에 추천을 받은 사용자도 기록이 사라졌다고 오해할 수 있음.
  - **수정 방향**: 조회 실패와 이력 0건을 구분하고, 실패 시 다시 불러오기 버튼을 제공.
    재시도에 성공하면 실패 안내를 지우고 최근 추천 이력을 표시하는지 확인.

- [ ] **화면 / 위치**: 홈 — 예산 탐색의 예산 이하 모델 수
  - **문제**: 카탈로그 조회에 실패하거나 예산 이하 모델이 실제로 0개일 때도 `24종`, `78종` 같은 대체 숫자가 표시됨.
    화면에 표시된 수량이 실제로 예산에 맞는 기기의 개수처럼 보임.
  - **수정 방향**: 로딩·조회 실패·실제 0건을 각각 처리하고, 조회에 성공하면 실제 데이터로 계산한 모델 수를 표시.
    예산 슬라이더를 바꿨을 때 집계가 함께 갱신되고, 조건에 맞는 모델이 없을 때 `0종`으로 표시되는지 확인.

- [ ] **화면 / 위치**: `/community` 게시글 상세 — 댓글 영역
  - **문제**: 댓글을 불러오지 못하면 `댓글을 불러오지 못했습니다`와 `아직 댓글이 없습니다`가 함께 표시됨.
    댓글이 실제로 없는지, 일시적으로 읽어오지 못한 것인지 구분하기 어려움.
  - **수정 방향**: 로딩·조회 실패·댓글 0건을 구분하고, 실패 시 댓글만 다시 불러올 수 있게 수정.
    재시도에 성공하면 게시글 상세를 유지한 채 댓글 목록과 댓글 수를 갱신하는지 확인.

- [ ] **화면 / 위치**: `/login` 및 `/register` — 원래 페이지 복귀
  - **문제**: 로그인 후 이용할 수 있는 페이지에서 로그인 화면으로 이동한 뒤 회원가입으로 전환하면, 원래 가려던 페이지 주소가 사라짐.
    처음 하려던 작업 화면을 가입과 로그인 이후 다시 찾아 들어가야 함.
  - **수정 방향**: 로그인·회원가입 간 이동과 가입 완료 후에도 검증된 복귀 주소를 전달해 로그인 후 원래 페이지로 이동.
    서비스 내부 주소만 복귀 대상으로 허용하고, 유효한 주소에 들어 있는 제품군이나 탭 정보도 보존되는지 확인.

- [ ] **화면 / 위치**: `/profile` 최근 추천 이력 — 결과 카드
  - **문제**: 상태 배지에 `추가 확인 필요`나 `보류`가 표시돼도 카드 본문에는 `조건에 맞는 후보가 없었습니다`가 표시됨.
    사용자는 상담에 추가 답변이 필요한 상태와 조건에 맞는 제품이 없었던 상태를 혼동할 수 있음.
  - **수정 방향**: 추가 확인·보류·조건 불일치에 맞는 본문을 각각 표시.
    같은 기록을 `/history`에서도 열어 보고, 두 화면의 안내가 같은 추천 결과를 설명하는지 확인.

- [ ] **화면 / 위치**: 홈 상단 공지 띠배너 — 개별 공지 제목 링크
  - **문제**: 특정 공지 제목을 눌러도 `/notices` 목록만 열리고, 선택한 공지는 접힌 상태로 남음.
    띠배너에서 본 공지 제목을 목록에서 다시 찾아 펼쳐야 함.
  - **수정 방향**: 링크에 공지 ID를 포함하고, 공지사항 화면에서 해당 공지를 펼쳐 바로 읽을 수 있게 이동.
    목록 아래쪽에 있는 공지를 눌러도 해당 본문까지 이동하는지 확인.

- [ ] **화면 / 위치**: `/compare?category=earbuds` 무선이어폰 3대 비교 — 비어 있는 세 번째 카드
  - **문제**: `기기 선택` 버튼이 빈 카드에서 멀리 떨어진 아래쪽에 있어, 빈 카드에서 바로 선택 버튼을 찾기 어려움.
    다른 두 카드의 옵션이나 가격 영역이 길어지면 빈 카드와 선택 버튼 사이의 간격이 더 크게 느껴짐.
  - **수정 방향**: 버튼을 빈 카드 안의 `선택된 기기 없음` 문구 바로 아래로 이동. 같은 비교 카드를 쓰는 다른 제품군에서도 확인.
    데스크톱과 모바일에서 버튼을 눌렀을 때 해당 슬롯의 기기 선택창이 정상적으로 열리는지 확인.

- [ ] **화면 / 위치**: `/products/laptop/128` LG gram Pro 16 상세 — 디스플레이 옵션
  - **문제**: `2560 × 1600`이 두 줄로 갈라지고 긴 디스플레이 칩이 열을 채워 주변 옵션과 배치가 어긋나 보임.
    해상도의 두 숫자가 서로 다른 줄에 놓여 값 전체를 한눈에 읽기 어려움.
  - **수정 방향**: 해상도를 한 묶음으로 표시하고 긴 설명은 의미 단위로 줄바꿈. 다른 기기의 상세 옵션에서도 같은 현상을 확인하고, 원인이 같으면 공통으로 수정한 뒤 해당 모델을 정리.
    화면이 좁아질 때 긴 옵션명이 잘리거나 가로 스크롤을 만들지 않는지, 짧은 옵션과 함께 놓여도 정렬이 자연스러운지 확인.

- [ ] **화면 / 위치**: `/products/smartwatch/110` Galaxy Watch9 44mm 상세 — 옵션 버튼 아래 구분선 및 주요 사양 영역
  - **문제**: 케이스 크기·연결 방식·케이스 소재·색상 버튼의 마지막 줄과 아래 구분선 사이에 여백이 커서, 옵션을 고른 뒤 주요 사양으로 이어지는 흐름이 끊겨 보임.
    첨부 이미지에서 빨간색으로 표시한 부분은 옵션 버튼 마지막 줄 아래부터 구분선 위까지의 간격임.
  - **수정 방향**: 옵션 영역 하단과 구분선 주변의 여백을 줄여 주요 사양이 자연스럽게 이어지도록 정리. 스마트폰·태블릿·노트북·스마트워치·무선이어폰·스피커 상세를 확인하고, 같은 원인이면 공통 스타일에서 수정.
    데스크톱과 모바일에서 옵션이 한 줄인 기기와 여러 줄인 기기를 각각 확인. 옵션 변경에 따른 이미지·가격 갱신과 비교 버튼 동작도 함께 점검.

---

## 최종 통합 수정 담당자 · AI 에이전트 참고 (`"최종 통합 수정 실행"` 지시 시에만 수행)

1. 위 `1~4번` 팀원 구역에 실제 내용이 채워진 미완료(`[ ]`) 항목만 반영합니다. (상단 작성 예시 및 빈 템플릿 제외)
2. 중복으로 적힌 문제는 하나로 묶어 수정하고, 모호한 항목만 최종 담당자에게 먼저 확인합니다.
3. 수정 완료 후 아래 검증을 통과시킨 뒤 **하나의 최종 커밋**으로 정리합니다.
   ```bash
   cd backend && npm run check:syntax && npm test
   node --test front/test/*.test.*
   cd front && npm run build
   ```
4. 처리한 항목은 `[x]`로 체크합니다.
