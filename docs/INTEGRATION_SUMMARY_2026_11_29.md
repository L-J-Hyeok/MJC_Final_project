# 통합 작업 및 변경 사항 핸드오프 문서 (2026-11-29)

이 문서는 팀 공용 원격 저장소(`origin/main`)의 최신 5개 커밋과 로컬 작업분(**YouTube/네이버 블로그 미디어 리뷰 시스템 · 메인 페이지 개편 및 렉/HD 배경/상세링크 최적화 · PC-FIT 추천 엔진 고도화 및 가독성 개편 · 다나와 가격 자동 갱신 배치 · `/compare` 개인화 카드 및 상세 페이지 연결 개선**)을 통합·검증한 인수인계 문서입니다.

다른 팀원이 이 문서를 읽고 바로 이어서 개발·리뷰·배포할 수 있도록 **통합 기준, 파일별 변경 목록, API/환경변수 설정, DB 및 16개 시나리오 검증 결과**를 정리했습니다.

---

## 1. 통합 기준 및 베이스 커밋

- **베이스 커밋**: `origin/main` 최신 커밋 `c83265f` (충돌 없이 깔끔하게 통합)
- **보존 확인된 `origin/main` 최신 5개 커밋**:
  1. `06d8244` — `feat(catalog): 1차 기기 상세 구성 선택 체계 정비 및 사양 정보 가독성 개선`
  2. `bac8a11` — `fix(catalog): 기기 목록 카드의 상세 페이지 연결 누락 수정`
  3. `b1c0e3a` — `feat(backend): 추천·우선순위·25축 필터·비교 개인화 및 4단계 엔진 리팩토링`
  4. `a289371` — `feat(front): 우선순위 랭킹 UI·/compare 개인화·다크모드 대비 개선 및 테스트 보강`
  5. `c83265f` — `docs: 기술 문서 체계 정리 및 최근 작업·알고리즘·백엔드 리팩토링 반영`

---

## 2. 한눈에 보는 추가·수정 기능 요약

| 영역 | 핵심 내용 |
|---|---|
| **미디어 리뷰 시스템 (신규)** | YouTube Data API v3 + 네이버 블로그 검색 API를 연동하여 `/pc`(조립 PC 견적 결과 하단)와 `/products/:category/:modelId`(기기 상세 하단)에 실사용 영상·블로그 리뷰 노출. 네이버 블로그도 모바일 `og:image` 대표 썸네일을 추출해 유튜브와 동일한 **16:9 썸네일 카드 UI**로 통일 |
| **메인 페이지 개편 · 렉/가독성/링크 개선** | 공지 티커(`HomeNoticeTicker`), 라이브 AI 패널(`HomeLiveAiPanel`), 제품 드리프트 월(`HomeDriftWall`), 맞춤 멤버 카드(`HeroMemberCard`) 통합. 티커 `scrollWidth` 강제 리플로우 제거, 드리프트 월 3D 마스크 제거 및 `Pretendard` 고대비 폰트 적용, 카드 클릭 시 `/compare`가 아닌 **기기 상세(`/products/:category/:modelId`)**로 이동, 배경 줄기(`AuraRibbonBg`) **1540px HD 8가닥 + 도트펄(Dot Pearl) & 284개 발광 도트 입자** 리마스터 |
| **PC-FIT 추천 엔진 & UI 가독성 개편** | 저예산/사무용 SSD·RAM 과투자 페널티, `coding_ai` VRAM ≤ 8GB 페널티, 고발열/고예산 쿨러(240W+) 보정, 조건 미충족 폴백 추가. `/pc` 결과 화면에서 장문 AI 리포트를 접힘 아코디언(`AI 상세 피드백 리포트`)으로 정리하고 8부품 사양을 **핵심 키워드 칩** 중심으로 개편 |
| **PC 다나와 가격 수집 및 자동화 배치** | 이상치 가격 필터(`isPriceReasonable`), `danawa_pcode` 중복 충돌 방어, 구버전 이상치 `invalid` 처리, 일일 순환 갱신 스크립트 및 GitHub Actions 배치(`09:47 KST`) 구축 |
| **`/compare` 개인화 리포트 & 이미지 상세 연결** | `"내 성향 맞춤 비교 ON"` 클릭 시 표 맨 아래에 있던 네모칸 리포트 카드(`PERSONALIZED VERDICT`)를 상단 배너 바로 아래로 이동하여 즉시 보이도록 개선하고, 비교 화면 상단 제품 이미지·모델명 클릭 시 해당 기기 상세 페이지로 이동하도록 연결 |

---

## 3. 변경 파일 전체 목록 (총 30개 + 본 문서)

### 3-1. 신규 추가 파일 (10개)

| 파일 경로 | 역할 및 상세 설명 |
|---|---|
| `backend/routes/media-reviews.js` | 미디어 리뷰 Express 라우터 (`GET /api/media-reviews/pc`, `GET /api/media-reviews/device`). IP당 분당 20회 Rate Limiter 및 입력값 검증 적용 |
| `backend/services/review-media.js` | 검색어 정규화(파생 모델 오매칭 차단: 예 `RTX 5060` vs `5060 Ti`), 쇼츠/스팸 필터, `videoEmbeddable=true`, 네이버 블로그 모바일 `og:image` 대표 썸네일 추출(`fetchNaverBlogThumbnail`), 24시간 디스크 LRU 캐시(`.cache/media-reviews-cache.json`), API 키 미설정/실패 시 안전한 검색 링크 폴백 |
| `backend/test/review-media.test.js` | 미디어 리뷰 서비스 단위 테스트 5건 (검색어 정규화, 파생 모델 차단, XSS/URL 방어, 폴백 동작, 블로그 OG 썸네일 추출 및 24시간 캐시 히트) |
| `backend/scripts/refresh-pc-danawa-prices.js` | PC 부품 다나와 가격 순환 갱신 스크립트 (`--plan`, `--live --dry-run`, `--live --apply`). 1회 실행당 최대 40건, 요청 간 15초 대기, 진행 상태 `.cache/pc-danawa-refresh-state.json` 기록 |
| `.github/workflows/refresh-pc-danawa-prices.yml` | PC 다나와 가격 일일 자동 갱신 워크플로 (`cron: '47 0 * * *'`, 매일 **09:47 KST** 실행 — 기존 카탈로그 배치 09:17 KST와 30분 간격 분리) |
| `front/src/api/mediaReviews.js` | 프론트 API 클라이언트 (`fetchPcMediaReviews`, `fetchDeviceMediaReviews`). `AbortController`로 중복/취소 요청 정리 |
| `front/src/components/common/ReviewMediaShelf.vue` | 공용 리뷰 미디어 섹션 컴포넌트. `IntersectionObserver` 지연 로드, 탭별 지연 호출, 인앱 `youtube-nocookie.com/embed/{videoId}` 재생 모달, 16:9 썸네일형 네이버 블로그 카드(로드 실패 시 브랜드 커버 폴백) 제공 |
| `front/src/components/home/HomeNoticeTicker.vue` | 메인 페이지 상단 실시간 공지 티커 (`ResizeObserver` 기반 너비 캐싱으로 강제 리플로우 제거, 탭 비활성 자동 정지, Primary/Semantic/Accent 배지 구분) |
| `front/src/components/home/HomeLiveAiPanel.vue` | 메인 페이지 Section A 인터랙티브 라이브 AI 추천/PC-FIT 오토 데모 패널 |
| `front/src/components/home/HomeDriftWall.vue` | 메인 페이지 Section B 공식 기기 갤러리 월 (`deviceInfoRoute` 연동으로 카드 클릭 시 `/products/:category/:modelId` 기기 상세 이동, 2D GPU 합성 최적화 및 `Pretendard` 고대비 타이포그래피 적용) |

### 3-2. 수정 파일 (20개)

| 파일 경로 | 변경 내용 |
|---|---|
| `backend/.env.example` | 선택 환경변수 템플릿 3종 추가: `YOUTUBE_API_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` |
| `backend/config/loadEnv.js` | 환경변수 허용 목록(`keys`)에 `YOUTUBE_API_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` 추가 |
| `backend/app.js` | `/api/media-reviews` 라우터 마운트 |
| `backend/services/pc/engine.js` | 저예산/사무용 SSD·RAM 과투자 페널티, `coding_ai` VRAM ≤ 8GB 페널티(-18), 고TDP/고예산 쿨러 240W+ 보정, 조건 미충족 시 `no_match_reason` · 최소 예산 안내 · 비게임 용도 `budget_alternatives` 폴백 추가 |
| `backend/scripts/import-pc-catalog-postgres.js` | `RETURNING id` 매핑, `danawa_pcode` UNIQUE 충돌 방어, `isPriceReasonable` 이상치 스킵, 기존 DB 이상치 `status = 'invalid'` 처리 |
| `backend/scripts/sync-pc-danawa-prices.js` | `isPriceReasonable` 임계치 보정, `DISQUALIFY_RX` 필터 확장, `--dry-run` 모드 추가, 공용 헬퍼 export |
| `front/src/App.vue` | 상단/모바일 네비게이션 문구 `조립 PC · 예정` → `조립 PC · PC-FIT` 변경 |
| `front/src/components/HeroSlideshow.vue` | PC-FIT 슬라이드 문구를 정식 서비스 안내로 변경 |
| `front/src/components/home/AuraRibbonBg.vue` | 원본 S자 세로 줄기(`spineX`) 구도를 유지하면서 1540px HD 해상도 · 8가닥 실크 코어 · 줄기 위를 흐르는 광점(Dot Pearl) · 284개 고선명 도트 입자로 리마스터 |
| `front/src/components/home/HeroNeonGlobe.vue` | 네온 글로브 WebGL DPR/FPS 프레임 간격 최적화 |
| `front/src/components/home/HeroMemberCard.vue` | 보유 기기 클릭 경로를 구 `/devices/...`에서 실제 상세 경로 `/products/:category/:modelId`(`?variant=...` / `?sku=...`)로 수정 |
| `front/src/views/HomeView.vue` | 개편된 메인 섹션 통합, `<HomeDriftWall>`에 `allProducts` 카탈로그 전달, PC-FIT 정식 전환 |
| `front/src/styles/home-theme.css` | 팀의 다크모드 비교표 대비 보정을 유지하면서 다크모드 상단 배경 스포트라이트 비중(70:20:10) 미세 조정 |
| `front/src/router/index.js` | `/pc` 라우트 메타 설명을 정식 서비스 기준으로 업데이트 |
| `front/src/views/PcBuilderView.vue` | 상단 헤더 1줄 요약, AI 상세 리포트 접힘 아코디언화, 8부품 카드의 중복 장문 제거 및 핵심 사양 키워드 칩화, 가격 기준일 표시, 최소 1.3초 로딩 UX, 하단 `<ReviewMediaShelf mode="pc" />` 연동 |
| `front/src/views/DeviceDetailView.vue` | 팀의 2단 상세 레이아웃 및 구성 선택 UI를 유지하면서 하단에 `<ReviewMediaShelf mode="device" />` 연동 |
| `front/src/views/CompareView.vue` | `"내 성향 맞춤 비교 ON"` 클릭 시 `PERSONALIZED VERDICT` 네모칸 리포트 카드가 상단 배너 바로 아래(비교표 위)에 즉시 노출되도록 위치 이동 |
| `front/src/components/SpecComparison.vue` | 스마트폰 비교 화면 상단 제품 이미지·모델명 클릭 시 해당 기기 상세 페이지(`/products/smartphone/:modelId?variant=...`)로 이동하도록 링크 연결 |
| `front/src/components/CatalogComparison.vue` | 일반 기기 비교 화면에서도 `PERSONALIZED VERDICT` 네모칸 리포트 카드를 상단 배너 바로 아래로 이동하고, 제품 이미지·모델명 클릭 시 상세 페이지(`/products/:category/:modelId?sku=...`)로 연결 |
| `front/test/device-detail.test.cjs` & `front/test/home-ui.test.cjs` | `ReviewMediaShelf.vue` 스텁 및 메인 페이지(`HomeNoticeTicker`, `HomeDriftWall` 상세 링크, `HeroMemberCard` `/products/...` 경로) 검증 테스트 반영 |

---

## 4. 미디어 리뷰 API 및 환경변수 설정 가이드

### 4-1. 로컬 `.env` 설정 (선택 사항)

`backend/.env` 파일에 아래 3개 키를 추가하면 실시간 YouTube 영상 + 네이버 블로그 리뷰 카드가 노출됩니다. **키가 없어도 에러가 나지 않으며, 안전한 검색 링크 폴백 카드가 자동 표시됩니다.**

```env
YOUTUBE_API_KEY=
NAVER_CLIENT_ID=
NAVER_CLIENT_SECRET=
```

- **할당량 및 캐시**:
  - YouTube Data API v3 무료 할당량은 하루 10,000 units(검색 1회 = 100 units, 하루 서로 다른 신규 검색 100회)이며, 네이버 검색 API는 하루 25,000회입니다.
  - 서버가 **24시간 디스크·메모리 캐시**(`backend/.cache/media-reviews-cache.json`)를 사용하므로 동일한 기기나 PC 조합을 반복 새로고침해도 추가 할당량이 소모되지 않습니다.

---

## 5. 통합 검증 및 PC-FIT 16개 시나리오 점검 결과

### 5-1. 자동화 테스트 및 빌드

| 검증 항목 | 실행 명령 | 결과 |
|---|---|---|
| 백엔드 문법 검사 | `cd backend && npm run check:syntax` | **141개 JS 파일, 오류 0건** |
| 백엔드 핵심 단위 테스트 | `cd backend && node --test test/compare-personalization.test.js test/env.test.js test/review-media.test.js` | **9/9 통과 (0 실패)** |
| 백엔드 PC-FIT 테스트 | `cd backend && npm run test:pc` | **13/13 통과 (0 실패)** |
| 프론트 UI/비교/상세 테스트 | `cd front && node --test test/home-ui.test.cjs test/compare-ui.test.cjs test/device-detail.test.cjs` | **71 통과 / 0 실패 / 1 스킵** *(Python PIL 미설치 1건)* |
| 프론트 프로덕션 빌드 | `cd front && npm run build` | **성공 (exit code 0)** |

### 5-2. PC-FIT 16개 시나리오 & DB 정합성 점검
- 사무용(80만/100만), FHD·QHD·4K 게이밍(120만~500만), 고예산 가성비(350만/400만), 영상편집(180만/300만), 로컬 AI·코딩(200만/300만), 원컴 방송(220만) 등 **16개 시나리오 전수 테스트 결과 16/16 호환성 통과(`OK`) 및 예산 활용률 91~100%** 확인 (예: 400만 가성비 게이밍 → 366만 `91%` Ryzen 9 9950X3D + RX 9070 XT 추천).
- 공용 Supabase DB PC 카탈로그: 공개 부품 **358건**, 벤치마크 **293건**, 정상 가격 **211건**, 깨진 이미지 URL **0건** 확인.
