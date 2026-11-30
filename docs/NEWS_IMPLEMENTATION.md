# IT 뉴스 구현 기록

## 관련 기사 보강 · 2026-11-30

- 프런트 편집 기사에 제조사 보도자료를 바탕으로 작성한 기사 61편을 추가했다. 공개 뉴스는 114편이며, 기사와 연결된 모델은 공개 183개 중 160개다. 상세에서 뉴스가 없던 모델 86개를 새로 연결했다. [제품군별 집계와 남은 모델](NEWS_COVERAGE.md)
- 한 발표에서 모델별 차이가 확인되는 경우에는 같은 기사에서 함께 다룬다. 해외 발표와 국내 판매 구성의 차이는 기사에서 구분한다.
- 신규 기사 19편은 기사에 사진 URL, 대체 텍스트, 캡션, 출처, 이용 조건을 함께 저장한다. 프런트는 기사 ID와 원문 URL 및 출처 정보를 검증하며, 동일 기사에 서버에서 사진이 제공되면 해당 사진을 우선 사용한다. 나머지 기사는 텍스트 카드로 제공한다.
- 공개 카탈로그와 뉴스 API의 읽기 응답에 프런트의 기사 병합 및 모델 매칭 로직을 적용해 집계했다. 사진 검증, 뉴스 목록·상세 렌더링, 기기 상세 관련 뉴스 테스트를 통과했다.

## 기사 현장 사진과 관련 기기 배치 · 2026-11-30

- 공개 기사 53편 중 21편의 사진 정보를 공용 Supabase에 저장했다. DB 기사 4편과 프런트에 포함된 기사 17편을 기존 기사 ID와 원문 URL로 연결했다. 삼성전자 뉴스룸 사진 16편과 위키미디어 공용 사진 5편을 사용했다. [삼성전자 뉴스룸 사진 이용 안내](https://news.samsung.com/kr/삼성전자-뉴스룸-콘텐츠-이용에-대한-안내)
- `GET /api/editorial/news-photos`의 사진 URL·대체 텍스트·캡션·제공처·사진 출처·이용 조건을 헤드라인, 목록과 상세가 공유한다. 기존 서버에서 이 API가 404를 반환하는 동안에는 `front/src/data/news-photos.json`에 기록한 같은 사진을 표시한다. API가 반환한 빈 목록도 적용한다.
- 상단 2×2 영역은 사진이 있는 기사 최대 여섯 편을 양방향으로 순환한다. 마우스를 올려도 같은 속도로 흐른다. 로드에 실패한 사진은 순환에서 제외하고 사진이 있는 다른 기사를 채운다.
- 상단 카드는 뉴스룸명과 발행일 줄을 없애 사진과 제목 영역을 약 7:3으로 배치한다. 제목이 길면 줄바꿈에 필요한 높이를 확보한다.
- 헤드라인과 목록 썸네일은 캡션 줄의 높이를 사진에 쓰며 원래 구도를 유지한다. 상세에는 캡션과 사진 제공처, 이용 조건 링크를 표시한다. 관련 기기가 세 개면 한 줄의 3열로 표시한다. 기기 정보 링크는 기존 경로를 사용한다.
- 기사 목록은 10편씩 보여준다. 넓은 화면에서는 같은 행의 두 카드 높이를 맞추고, 홀수 개일 때 마지막 카드가 행 전체를 사용한다. 좁은 화면에서는 한 열로 표시하며 사진은 4:3 영역 안에 원본 비율로 표시한다.
- 기본 기사 목록의 첫 10편에 사진이 있는 기사가 3편 미만이면, 헤드라인 밖의 최근 사진 기사를 최대 3편까지 첫 화면에 고르게 배치한다. 원문 발행일은 유지하고, 나머지 기사는 최신순으로 이어진다. 검색하거나 필터를 적용하면 결과를 최신순으로 표시한다.
- 사진이 없는 기사 32편은 텍스트로 표시한다. 해당 기사와 표시 근거를 아래에 정리했다.

| 기사 수 | 기사 | 사진을 연결하지 않은 이유 |
|---|---|---|
| 21 | Apple 건강 AI 연구, PROLED XDR MacBook Pro, M6 MacBook Pro 14, M6 iMac, 신형 iPad mini, 가족 디지털 습관, Siri AI, AirPods 5, M3 iPad Air, A17 Pro iPad mini, M3 MacBook Air, M4 iPad Pro, M5 MacBook Air, Apple Watch Series 11, iPhone 17e, AirPods Pro 3, M5 iPad Pro, M4 iPad Air, M4 MacBook Air, M5 MacBook Pro 14, iPhone 16e | 기사 내용에 맞는 현장 사진의 재사용 권한을 확인하지 못했다. M5 MacBook Air의 공용 이미지 후보는 생성형 AI로 편집했다는 표시가 있었다. |
| 5 | One UI 9.5 베타, Samsung Gallery 연동, Galaxy Ring 수면 무호흡 기능, Galaxy Tab S10 Lite, One UI 7 배포 | 공개 자료는 기능 화면, 이미 제작된 제품 이미지 등을 중심으로 제공하며 기사에 직접 연결할 수 있는 현장 사진을 확보하지 못했다. |
| 6 | JBL Flip 7·Charge 6, JBL 휴대용 스피커 Auracast, Sony WF-C710N, Sony WF-1000XM6, Sony LinkBuds Fit·Open, LG xboom CES | 발표 자료와 사진 후보에서 해당 사진의 재사용 조건을 확인하지 못했다. |

- 대표 기사 [갤럭시 S26 언팩](http://localhost:8080/news/release-galaxy-s26), [아이폰 듀오 출시 현장](http://localhost:8080/news/feature-iphone-duo), [갤럭시 버즈 온 체험](http://localhost:8080/news/0ccf9f8e-566e-439a-8c2a-c4a62d25685f).
- 검증은 `node --test --experimental-test-isolation=none test/news-ui.test.cjs test/news-photography.test.cjs test/headline-rotation.test.cjs test/device-detail.test.cjs`로 프런트에서 실행한다. 별도 로컬 API에서 공용 DB 사진 21건과 기사 ID를 재조회했으며, 최초 등록 이후 읽기 전용 Import 계획에서 21건이 모두 기존 값과 일치함을 확인했다.

## 뉴스 전용 피드와 상세 연결 · 2026-11-30

- 공식 원문으로 확인한 발표·출시·업데이트 기사 27편을 `front/src/data/news-edition.json`에 추가했다. 기존 기사 26편과 합쳐 53편을 표시한다. 새 기사에는 요약, 원문 발행일, 본문, 출처와 모델 사진을 등록했다. 기존 iPhone Duo 기사와 상세 링크는 보존했다.
- 뉴스 화면의 카탈로그 요청과 구매 가이드 생성 기능을 제거했다. 기기 상세에서는 해당 모델과 연결된 편집 기사 한 편을 가격 추이 아래에 표시하며, 일치하는 기사가 없으면 패널을 접는다.
- 이전에는 헤드라인이 뉴스 API와 제품군별 카탈로그 6개 요청의 동시 완료에 의존했다. 이제 프로젝트에 포함된 기사로 먼저 렌더링하고 뉴스 API 응답을 받으면 목록을 갱신한다. 전환 중에는 나가는 카드만 클릭 대상에서 제외한다.
- 뉴스 목록과 상세 본문은 공통 페이지 배경과 테마 변수를 사용한다. 확인된 제품 사진을 제공하고, 사진이 없거나 로드에 실패해도 제목·출처·기사 링크를 유지한다.
- 로컬 공개 API 기준으로 제품별 연결 결과를 집계했다. [NEWS_COVERAGE.md](NEWS_COVERAGE.md)

## 자동 전환 정지 조건 수정 · 2026-11-24

상단 전체 mouseenter와 모든 버튼 focusin이 자동 전환을 멈추던 조건을 수정했습니다. 호버 정지는 실제 카드 스택에만 적용하고, 포커스 정지는 카드/기사 읽기 링크에만 적용합니다. 이전·다음·재생 버튼의 포커스는 자동 전환을 차단하지 않습니다. 사용자 일시정지, 숨겨진 탭, 포인터 누름, OS 움직임 줄이기 설정에 의한 정지는 유지합니다.

헤드라인은 4.5초마다 자동 교체하며 동일 시간의 진행 막대와 실제 정지 이유를 표시합니다. 회전/포커스 회귀 테스트 7건과 뉴스 SSR 7건을 검증했습니다. DB 변경 없음. 실브라우저 자동 검사는 프로젝트 규칙에 따라 실행하지 않았습니다.

## 헤드라인 재조정 · 참고 이미지의 사진 스택 반영

- 이미지 위 큰 기사 제목을 제거하고, 얇은 제목 바 + 넓은 사진 + 작은 출처 바의 프레임으로 변경했습니다. 전체 제목과 도입·기사 이동 버튼은 왼쪽에서 읽습니다.
- 스택에 가로 이동·깊이·Y축 회전·기울기를 적용하고, 앞 카드가 내려가며 다음 카드가 드러나는 650ms 퇴장 동작을 추가했습니다. 전환 중 사진 영역 클릭을 잠시 막아 나가는 사진으로 다른 기사에 진입하지 않도록 합니다. 기존 일시정지·포커스·포인터 보호·모션 줄이기는 유지합니다.
- selectHeadlineStories는 원문 날짜가 있는 실제 기사 중 제품군별 첫 기사를 우선 선택하고 부족하면 다음 기사로 채웁니다. 같은 제품군 사진이 계속 반복되는 문제를 줄였으며 인기도를 추정하지 않습니다.
- 뉴스 SSR 7건, 회전/선정 테스트 6건, 사진 테스트 3건 통과. DB·기사 본문·이미지 데이터는 이번 재조정에서 변경하지 않았습니다. 실브라우저 화면 검증은 프로젝트 제한으로 미수행입니다.

## 현재 화면 · 사진 카드와 어두운 뉴스 지면 · 2026-11-24

사용자가 제공한 두 스크린샷을 비교해 흰 카드와 테마 글자색의 충돌로 제목이 보이지 않는 문제를 확인했습니다. 헤드라인 프레임·사진 위 제목·배경 색상을 명시적으로 지정하고 밝은 surface 변수 상속을 제거했습니다.

- 주요 기사: 짙은 보랏빛 프레임, 큰 사진과 그라데이션 위 흰 제목, 최대 4장의 뒤 카드가 위/오른쪽으로 펼쳐지는 스택. 얇은 테두리와 절제된 그림자. 기존 자동 전환·일시정지·포커스/터치 정지·링크 상태는 보존했습니다.
- 하단 목록과 상세에도 NewsArticleImage를 재사용합니다. 공개된 관련 모델의 로컬 image_url을 우선하고, 없으면 CC0 자료사진으로 대체합니다. 이미지 실패 시 그래픽과 기사 제목은 유지됩니다.
- 자료사진은 기사 속 모델 사진이 아니라는 캡션·alt를 표시합니다. 모델이 다른 사진을 제품 실물 이미지로 표시하지 않습니다. 사진 출처와 저작자·사용 조건은 페이지 하단 펼침 영역 및 news-photo-credits.json에 기록했습니다.
- CC0 사진 7장을 Commons API의 개별 라이선스 메타데이터로 확인하고 로컬 /images/news/에 저장했습니다. 외부 이미지 핫링크나 CDN 스크립트 없음. 사진 자체를 생성하거나 변형하지 않았습니다.
- 관련 테스트 15건(뉴스 SSR 7, 회전/타이머 5, 사진 선택·라이선스/파일 검증 3) 통과. Vue/CSS 컴파일 및 단일 프로세스 production 빌드 검증. 실제 브라우저 렌더링은 프로젝트 제한으로 미검증입니다.
- 이번 사진·스타일 변경에서는 DB·기사 데이터 수정 없음. 사진은 참조 라이선스에 따른 자료사진입니다. 예전 기록의 CSS 그래픽 전용 설명은 이전 상태를 뜻합니다.

### 자료사진 출처

- smartphone: [File:Smartphone and coffee (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Smartphone_and_coffee_(Unsplash).jpg) · Maliha Mannan maliha · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- laptop: [File:Half closed laptop (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Half_closed_laptop_(Unsplash).jpg) · Thom thomweerd · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- tablet: [File:Ipad and mac (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Ipad_and_mac_(Unsplash).jpg) · William Iven firmbee · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- smartwatch: [File:Smartwatch-828786.jpg](https://commons.wikimedia.org/wiki/File:Smartwatch-828786.jpg) · Crew · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- pc: [File:Computer motherboard 2.jpg](https://commons.wikimedia.org/wiki/File:Computer_motherboard_2.jpg) · Kurt Kaiser · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- earbuds: [File:Headphones and smartphone (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Headphones_and_smartphone_(Unsplash).jpg) · wu yi takeshi2 · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)
- speaker: [File:Headphones on a loudspeaker (Unsplash).jpg](https://commons.wikimedia.org/wiki/File:Headphones_on_a_loudspeaker_(Unsplash).jpg) · Alphacolor 13 duck58cth · [CC0](https://creativecommons.org/publicdomain/zero/1.0/)

## 이전 텍스트 헤드라인 · Card Swap 방식 · 2026-11-24

- NewsView.vue는 실제 API 기사 중 원문 날짜가 있는 최대 5건을 NewsHeadlines.vue에 전달합니다. 기사와 DB는 이번 변경에서 수정하지 않았습니다.
- 왼쪽 소개·현재 기사·읽기 버튼과 오른쪽 텍스트 카드 스택이 같은 활성 기사 상태를 사용합니다. 각 카드 링크는 해당 기사의 고정 ID를 사용합니다.
- 6.5초 간격 교체, 이전·다음·현재 위치·일시정지 제공. 호버·키보드 포커스·포인터 누름·비활성 탭·움직임 줄이기 설정에서 자동 전환을 중지합니다. 타이머와 이벤트는 컴포넌트 해제 시 정리합니다.
- 뒤 카드는 inert, aria-hidden, tabindex=-1, pointer-events:none으로 탐색·클릭에서 제외합니다. 1건이면 조작 버튼과 자동 전환 없이 표시하고, 0건은 기존 빈 상태를 사용합니다.
- CSS Grid의 같은 셀에 모든 카드를 겹쳐 가장 긴 제목/도입에 맞춰 자연 높이를 확보했습니다. 카드 고정 높이·내용 overflow 자르기는 사용하지 않습니다. 700px 이하에서는 1열과 작은 이동/회전으로 전환하며 900px에서도 간격을 조정합니다.
- 참고 페이지 https://reactbits.dev/c/components/card-swap 및 공식 저장소 CardSwap.jsx, LICENSE.md를 읽었습니다. 공개 소스는 MIT + Commons Clause 조건이므로 일반 MIT로만 취급하지 않았습니다. React 코드/데모 자산을 복사하거나 실행하지 않고 카드 스택 동작을 Vue/CSS로 독립 구현했습니다. React·애니메이션 라이브러리 의존성 추가 없음.
- 검증: 회전 상태/타이머 테스트 5건과 뉴스 SSR 테스트 7건 통과(0/1/여러 기사, 긴 한국어 제목, 링크 일치, 뒤 카드 접근 제한, 사용자 일시정지·포커스·모션 설정, 기존 상세/오류 상태). 실제 DOM에서의 클릭·전환 체감 및 390/768/1440px 화면은 자동 브라우저 검사 제한으로 미검증입니다.
- production 빌드는 기존 환경 제한을 고려해 thread-loader/병렬 minifier 없는 단일 프로세스로 검증합니다. 기본 빌드 설정은 수정하지 않습니다. 최종 단일 프로세스 production 빌드 통과; 기존 CSS 순서/번들 크기 관련 경고 8건이 남았습니다. git diff --check도 통과했습니다.

## 이전 고정 헤드라인 구성 · 2026-11-24

- 뉴스 제목·소개 → 주요 기사 1개와 보조 기사 2개 → 검색·제품군/관련 기기 필터 → 9건씩 기사 목록. 주요 기사는 기본 목록에서 중복 제외하고 검색·필터 결과에서는 전체 기사 검색을 지원합니다.
- 기존 480px 고정 높이·회전·확대·마스크·무한 스크롤을 제거했습니다. 실제 콘텐츠 영역은 자연 높이와 minmax(0,1fr), 긴 제목 줄바꿈으로 구성합니다.
- 900px/600px 분기: 태블릿은 목록 2열, 모바일은 1열. 주요 기사는 데스크톱 2열(대표 기사와 보조 기사), 모바일 1열로 전환합니다.
- 원본 사진 재사용 권리를 확인하지 못한 관계로 CSS 에디토리얼 그래픽을 사용합니다. 실물 사진으로 표시하지 않습니다.
- 상세: 제목·원문 발행일·편집 표기 → 도입 → 소제목별 본문 → 관련 기기 → 원문 출처. 760px 본문 폭, 충분한 행간, 안전한 Vue 텍스트 렌더링. ## 로 시작하는 독립 문단만 h2로 표시하며 HTML 실행은 하지 않습니다.

## 기사와 DB 반영

2026-11-23에는 사용자에게서 팀 협의 완료를 확인하고 009-news-metadata.sql과 공식 기사 20건을 추가했습니다. 2026-11-24에는 이 20건만 한국어 자체 편집 기사로 보완했습니다. 기존 다른 기사 1건은 보존했으며 총 21건입니다.

20건 모두 도입·주요 내용·편집자의 관점·관련 기기 확인 항목으로 구성했습니다. 본문 길이는 506~581자이며 기존 2,500자 제한을 준수합니다. 한국어 공식 원문 10건, 영문 공식 발표를 바탕으로 직접 편집한 한국어 기사 10건입니다. 국내 독립 매체 기사인 것처럼 표시하지 않습니다. 과거 발표는 본문과 실제 원문 날짜로 구분합니다.

관련 기기 연결은 기사 8건/모델 링크 15개를 유지합니다. 기존 community-details.resolveDevice가 현재 공개·검증·non-test 모델을 다시 조회하며 삭제/비공개 모델은 링크에서 제외합니다. 모델 수준 연결이고 SKU·용량·판매가를 임의로 지정하지 않습니다.

editorial_posts의 published_at은 서비스 공개일로 유지하고, 별도 editorial_news_metadata.source_published_on이 원문 발행일입니다. 한국어 원문으로 전환할 때 해당 페이지의 발행일과 제목을 다시 확인했습니다. 원문 URL 변경 시 뉴스 메타데이터가 불일치하지 않도록 기사와 메타데이터를 같은 트랜잭션에서 갱신했습니다.

## 데이터 도구

- import-verified-news.js: --validate-only는 오프라인 형식 검증, 기본 실행은 읽기 전용 Import 계획. --apply는 source_url 중복을 제외한 추가 전용. 200건 한도와 채널 advisory lock을 사용합니다. 이미 반영했으므로 재실행 불필요합니다.
- revise-news-editorial.js: 기본은 읽기 전용 변경 계획. --apply는 news-revision-2026-11-24.json의 before와 현재 기사 제목·본문·매체·원문 제목·날짜·제품군·기기 연결·공개 상태를 대조한 후 일치하는 기사만 갱신합니다. 팀원이 수정한 기사는 건너뛰고, 중복 원문도 건너뜁니다. 새 기사 생성·삭제 없음.
- 이번 실행 결과: matched 20, skipped 0. 서비스 공개일·관련 기기 ID 보존. 별도 스키마 변경 없음.

## 참고와 검증

https://nofee.team/news/4601 을 직접 읽고 제목·발행일·짧은 도입·문단별 설명·하단 원문 출처 흐름을 확인했습니다. 해당 글의 문장·유출 정보·디자인은 복제하지 않았습니다.

- 뉴스 화면 SSR 테스트 5건, 뉴스 메타데이터/데이터 검증 4건 통과. 제목/본문 XSS 방어, 상세 소제목, 출처 순서, 주요 기사 중복 방지, 오류 상태 확인.
- DB 읽기 검증: 21건 중 작성 대상 20건이 새 제목·본문·원문 URL과 일치함.
- production 빌드: 병렬 loader/minifier 실행이 환경의 spawn EPERM에 막혀 단일 프로세스로 검증. 단일 프로세스 production 빌드 통과. 기존 Vuetify CSS 순서 및 번들 크기 관련 경고 8건이 남았습니다. 마지막 문구·카드 스타일 보완 후 Vue/CSS 파싱도 통과했습니다.
- git diff --check 통과. 프로젝트 제한에 따라 자동 브라우저 검사는 수행하지 않았으므로 390/768/1440px 실제 렌더링·모바일 조작·시각적 완성도는 미검증입니다. CSS 분기와 Vue 컴파일/SSR로 검증한 범위를 넘어 화면 확인 완료로 표현하지 않습니다.
- 백엔드가 기존 프로세스라면 메타데이터 응답을 적용하려면 재시작이 필요합니다. 관리자 기존 폼의 편집 계약은 보존했고 새 메타데이터 편집 폼은 추가하지 않았습니다.

## 기사 목록

| 원문 발행일 | 한국어 편집 기사 / 원문 | 연결 모델 ID |
|---|---|---|
| 2026-11-15 | [건강 AI를 일상에서 어떻게 쓰는지 살펴본다](https://www.apple.com/newsroom/2026/11/apple-launches-research-study-to-explore-the-use-of-ai-for-health/) · 애플 뉴스룸 | 제품군 소식 |
| 2026-10-28 | [MacBook Pro, 디스플레이 변화에 주목할 때](https://www.apple.com/kr/newsroom/2026/10/apple-unveils-groundbreaking-macbook-pro-with-proled-xdr-display/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2026-10-27 | [M6 MacBook Pro 14, 발표 내용부터 차분히 살펴보기](https://www.apple.com/kr/newsroom/2026/10/apple-introduces-the-new-14-inch-macbook-pro-with-m6/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2026-10-26 | [M6 iMac 공개, 일체형 데스크톱의 새 소식](https://www.apple.com/kr/newsroom/2026/10/apple-unveils-new-imac-with-m6/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2026-10-26 | [새 iPad mini, 이름이 같아도 세대를 확인하세요](https://www.apple.com/kr/newsroom/2026/10/apple-gives-ipad-mini-its-biggest-update-ever/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2026-09-29 | [가족의 디지털 습관, 기기 설정 전에 나눌 이야기](https://www.apple.com/kr/newsroom/2026/09/apple-releases-new-guide-to-help-families-build-healthy-digital-habits/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2026-09-14 | [차세대 Siri AI 발표, 지원 조건을 함께 확인해야](https://www.apple.com/newsroom/2026/09/siri-ai-a-profoundly-more-capable-and-personal-assistant-is-here/) · 애플 뉴스룸 | 제품군 소식 |
| 2026-09-09 | [AirPods 5 공개, 오픈형 이어폰의 변화](https://www.apple.com/kr/newsroom/2026/09/apple-introduces-airpods-5-with-best-in-class-open-ear-active-noise-cancellation/) · 애플 한국 뉴스룸 | 제품군 소식 |
| 2025-03-04 | [M3 iPad Air와 새 키보드, 태블릿 작업 환경 살펴보기](https://www.apple.com/kr/newsroom/2025/03/apple-introduces-ipad-air-with-powerful-m3-chip-and-new-magic-keyboard/) · 애플 한국 뉴스룸 | 11, 12 |
| 2024-10-15 | [A17 Pro iPad mini, 작은 태블릿의 세대를 읽는 법](https://www.apple.com/kr/newsroom/2024/10/apple-introduces-powerful-new-ipad-mini-built-for-apple-intelligence/) · 애플 한국 뉴스룸 | 16 |
| 2024-09-09 | [AirPods 4와 Pro 2 청각 건강 발표, 모델별로 나눠 보기](https://www.apple.com/newsroom/2024/09/apple-introduces-airpods-4-and-a-hearing-health-experience-with-airpods-pro-2/) · 애플 뉴스룸 | 54, 55, 56 |
| 2024-03-04 | [M3 MacBook Air 13·15, 화면 크기부터 비교하기](https://www.apple.com/kr/newsroom/2024/03/apple-unveils-the-new-13-and-15-inch-macbook-air-with-the-powerful-m3-chip/) · 애플 한국 뉴스룸 | 37, 38 |
| 2024-05-07 | [M4 iPad Pro와 Pencil Pro, 창작 도구 관점에서 보기](https://www.apple.com/kr/newsroom/2024/05/apple-unveils-stunning-new-ipad-pro-with-m4-chip-and-apple-pencil-pro/) · 애플 한국 뉴스룸 | 13, 14 |
| 2026-11-18 | [One UI 9.5 베타 시작, 설치 전에 확인할 것](https://news.samsung.com/global/samsung-begins-one-ui-9-5-beta-program) · 삼성전자 글로벌 뉴스룸 | 제품군 소식 |
| 2026-11-10 | [Samsung Gallery, 여러 Galaxy에서 사진 보는 경험 소개](https://news.samsung.com/global/samsung-gallery-makes-it-easier-to-access-photos-and-videos-across-galaxy-devices) · 삼성전자 글로벌 뉴스룸 | 제품군 소식 |
| 2026-11-03 | [Galaxy Ring 수면 무호흡 기능, 승인 소식과 이용 조건](https://news.samsung.com/global/upgraded-sleep-apnea-feature-now-available-on-galaxy-ring-following-regulatory-approvals-from-us-fda-and-korea-mfds) · 삼성전자 글로벌 뉴스룸 | 제품군 소식 |
| 2026-10-27 | [Galaxy Buds On, 일상 사용 장면을 다룬 공식 소개](https://news.samsung.com/global/hands-on-comfort-convenience-and-more-a-day-with-galaxy-buds-on) · 삼성전자 글로벌 뉴스룸 | 제품군 소식 |
| 2025-04-02 | [Galaxy Tab S10 FE·FE+, 두 모델을 구분해 보기](https://news.samsung.com/global/galaxy-tab-s10-fe-series-brings-intelligent-experiences-to-the-forefront-with-premium-versatile-design) · 삼성전자 글로벌 뉴스룸 | 79, 120 |
| 2025-03-25 | [Sony WF-C710N 공개, 소음 제어와 통화 경험 소개](https://www.sony.co.uk/presscentre/sony-announces-the-wf-c710n-truly-wireless-noise-cancelling-earbuds-and-adds-new-colours-to-the-wh-ch720n-and-wh-ch520-wireless-headphone-ranges) · 소니 영국 뉴스룸 | 126 |
| 2024-07-10 | [Galaxy Z Fold6·Flip6와 Buds3, 함께 공개된 기기들](https://news.samsung.com/global/samsung-galaxy-z-fold-6-and-z-flip-6-elevate-galaxy-ai-to-new-heights) · 삼성전자 글로벌 뉴스룸 | 4, 57 |
# 뉴스 자동 전환 문구 정리 (2026-11-24)

`NewsHeadlines.vue`에서 자동 전환 시간 안내 문장만 제거했다. 4,500ms 전환과 진행 표시, 이전/다음/일시정지, 기사 링크, 호버/포커스 정지 및 움직임 줄이기 처리는 유지한다. 일시정지 상태의 접근성 안내도 유지한다. 기사 데이터와 공용 DB는 변경하지 않았다.

