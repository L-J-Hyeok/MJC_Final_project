> 후속 댓글 UI·보유 기기 연동과 승인 대기 008은 [COMMUNITY_COMMENTS.md](COMMUNITY_COMMENTS.md)를 참고하세요.

# 휴대폰 이야기: 작성자·집계·관련 기기

## 적용 상태 (2026-11-22 KST)

사용자가 이번 변경의 팀 합의를 확인한 뒤 007-community-details.sql만 공용 Supabase에 적용했다. 기존 005/006을 재실행하거나 회원·게시글·댓글 테이블을 변경하지 않았다. 적용 전후 기존 게시글 1건, 댓글 0건이 유지되었다. 새 네 테이블은 RLS를 켜고 PUBLIC/anon/authenticated 권한을 회수했다.

| 테이블 | 역할 |
|---|---|
| editorial_post_devices | 게시글당 관련 기기 1개. 스마트폰 variant와 공통 catalog model을 별도 FK로 구분 |
| editorial_post_metrics | 조회수 누계. 음수 금지 |
| editorial_post_views | 글·방문자 해시별 최근 집계 시각. 복합 PK로 중복 방지 |
| editorial_post_recommendations | 글·사용자별 추천. 복합 PK로 1회 추천 보장 |

## 표시와 정책

- 기존 회원 구조에는 닉네임 필드가 없다. 서버 세션 시크릿을 이용한 HMAC으로 고정 가명 `기기친구-XXXXXXXX`를 만든다. 이메일·로그인 ID를 사용하지 않는다. 시크릿 회전 시 가명은 달라질 수 있다. 계정 식별과 소유권은 기존 서버 ID로 검사한다.
- 작성자가 null인 기존 글과 탈퇴 회원 글은 구분할 원본 정보가 없으므로 `작성자 정보 없음`으로 표시한다. 관리자 작성이라고 임의로 추정하지 않는다.
- 작성 시간은 기존 created_at을 한국 시간(Asia/Seoul), 날짜·시·분으로 표시한다. 수정은 작성 시간을 변경하지 않는다.
- 목록/상세 GET은 집계하지 않는다. 상세가 보이는 탭에서 2초 이상 렌더링되면 CSRF 보호 POST를 호출한다. prefetch/prerender 요청은 서버에서 제외한다.
- 같은 로그인 사용자는 브라우저가 달라도 30분 내 재열람을 집계하지 않는다. 비로그인은 기존 서명된 세션 기준이다. 쿠키 삭제·다른 계정 사용까지 방지하는 부정 조회 탐지 시스템은 아니다.
- DB에는 원본 사용자 ID·세션 ID·IP를 조회 식별자로 저장하지 않고 HMAC 해시만 저장한다. 24시간 지난 식별 행은 해당 글의 다음 집계 때 정리한다. 전체 누계는 유지된다. 백그라운드 자동 정리를 수행하는 스케줄러는 추가하지 않았다.
- 글 행 잠금, 조건부 upsert 및 원자 증가로 조회 중복과 동시 갱신을 처리한다. 비공개·숨김·삭제·없는 글은 집계/추천하지 않는다.
- 추천은 로그인 사용자만 가능하고 본인 글 추천은 불가하다. PUT의 recommended true/false는 멱등적이며 총계는 추천 행 COUNT로 계산하여 음수가 되지 않는다.

## 관련 기기·해시태그

기존 fetchUnifiedCatalog와 6개 카테고리를 기기 선택에 재사용한다. 스마트폰은 실제 variant_id, 나머지는 실제 model_id를 선택한다. 다른 테이블의 동명 숫자 ID를 혼용하거나 사용자 지정 URL을 저장하지 않는다.

서버는 기존 스마트폰 공개 판정(product-publication.sql)과 공통 catalog 공개·검증·비테스트 조건을 적용한다. 글 저장과 관련 기기 변경은 같은 트랜잭션이다. 연결 제품이 비공개가 되면 공개 DTO에서 카드를 제외하고, 제품 삭제 시 연결 행만 FK CASCADE로 제거하여 글은 유지한다.

선택한 DB 제품명에서 공백을 제거한 `#기기명`을 표시한다. 본문에 그 정확한 태그가 있으면 제품 링크로 렌더링한다. 다른 일반 태그와 더 긴 모델명의 일부는 링크로 만들지 않는다. HTML은 실행하지 않고 Vue 텍스트 보간을 사용한다.

관련 기기 카드와 해시태그는 단일 기기 상세 화면으로 이동한다. 기존 ProductCard 및 저장된 `/compare` URL은 변경하지 않는다.

- 스마트폰: /products/smartphone/<model_id>?variant=<variant_id>
- 기타: /products/<category>/<model_id> (명시적인 SKU가 있는 경우 ?sku=<sku_id>)

`deviceInfoRoute`는 응답의 모델·옵션 ID로 경로를 생성하므로 이전 서버가 `info_route=/compare`를 반환해도 새 상세 동선을 제공한다. 서버의 `info_route`도 동일한 상세 경로를 제공한다. 뉴스는 같은 관련 기기 카드와 서버 resolver를 재사용한다.

상세 화면은 공개 카탈로그 모델 상세·SKU 목록 GET만 사용한다. 연결된 옵션을 찾지 못하면 다른 SKU로 대체하지 않는다. 여러 SKU가 있고 모델만 지정된 경우 옵션을 선택하기 전에는 개별 가격을 표시하지 않는다. 비교하기는 스마트폰 `variants`, 기타 `model_id`·`sku_id`로 기존 비교 화면에 선택값을 전달한다.

오른쪽 기기 카드와 해시태그는 같은 경로로 이동한다. 임의 가격을 표시하지 않는다. 데스크톱은 본문/댓글 왼쪽·카드 오른쪽, 850px 이하에서는 카드가 아래로 배치된다.

## API와 변경 파일

- community-details.js: 공개 제품 검증, 가명, 조회·추천·연결 저장 및 DTO 보강.
- editorial-postgres.js: 작성 시간 DTO와 작성자 소유권을 유지하며 기기 연결을 글 저장 트랜잭션에 포함.
- routes/community.js: GET /api/editorial/community-features, POST /api/editorial/community/:id/view, PUT /api/editorial/community/:id/recommendation. 기존 세션·Origin·CSRF 사용.
- routes/admin-dashboard.js: 공개 이야기 목록/상세 응답에 표시명·집계·기기 정보 추가. 기존 뉴스·공지사항 계약 유지.
- CommunityEditor/CommunityDevicePicker: 기기 선택·변경·해제와 태그 안내.
- EditorialView/CommunityEngagement/CommunityDeviceCard: 작성자·시간·집계·추천·기기 카드·해시태그.
- communityPresentation.js: KST 시간 및 안전한 태그 텍스트 분리.
- CompareView: flex 줄바꿈 시 마지막 버튼만 치우치는 배치를 공통 3열 격자(600px 이하 2열)로 변경. 동일 높이·여백·정렬 사용. 제품 선택 쿼리 코드는 변경하지 않음.

007 미적용 환경은 기능 감지 API로 기존 글 조회/작성만 유지한다. 신규 기기 연결·집계 요청은 명시적 503 코드로 거부하며 JSON 폴백은 없다.

## 검증과 한계

오프라인 DB 대체 도구로 조회 중복·동시 요청·추천 유일성·취소·본인 글 제한·비공개 차단·기기 네임스페이스·권한·저장 롤백·해시태그 링크·KST·인증/Origin/CSRF 경계를 검증했다. Mock은 실제 PostgreSQL 동시 실행 테스트를 대신하지 않는다.

실제 DB 적용 후 읽기 전용 API에서 features=true, 목록·상세 200, 가명·작성 시각·조회/추천 0을 확인했다. 예시 earbuds model_id=116은 공개 기기로 조회되고 /compare 링크가 만들어짐을 확인했다. GET 검사 후 조회 기록·추천 행은 0건이었다.

실제 운영 쓰기 E2E와 데스크톱·모바일 브라우저 시각 검사는 수행하지 않았다. 브라우저 제어 도구를 사용할 수 없어 정렬은 CSS·템플릿·빌드 기준으로 확인했다. 글·댓글·추천·조회 테스트 데이터를 공용 DB에 생성하지 않았다.

## 사용자 확인·복구

백엔드 재시작, 프론트 새로고침 후 정상 계정으로 글 편집에서 기기를 선택한다. 선택 태그를 본문에 넣고 저장한 뒤 카드/태그가 같은 기기로 이동하는지 확인한다. 상세를 연 뒤 조회수, 다른 계정에서 추천/취소, 서버 재시작 후 유지 여부를 확인한다.

적용 직전 스키마 존재 여부·기존 건수 기록은 .tmp/community-details-backups/2026-11-21T17-12-11-027Z/schema-before.json에 있다. 이번 SQL은 새 테이블 생성만 수행했다. 초기 메타데이터는 새로 생긴 사용자 데이터의 백업이 아니므로, 운영 후 복구 시에는 네 새 테이블과 기존 게시글을 일관된 DB 백업으로 확보한다. 자동 DROP/TRUNCATE나 기존 글 덮어쓰기는 하지 않는다.
