# 기기로움 기능·회귀 점검 — 2026-11-22 KST

## 결과 범위

이번 실행: 백엔드 40개 중 38개 통과·2개 조건부 생략, 프론트 Node/SSR 53개 중 52개 통과·1개 조건부 생략. 합계 **90개 통과·3개 생략**. Node/SSR은 브라우저 시각 검사나 실제 클릭 E2E가 아니다.

이번 수정은 EditorialView의 관리 버튼 배치, editorial-ui.test.cjs의 오래된 기대값 갱신, 008 마이그레이션의 구버전 INSERT 호환 트리거, apply-comment-aliases.js 및 관련 문서다. 인증·요청 제한·추천 정책을 변경하지 않았다.

## 경로·기능 매핑과 검사

| 기능 | 화면 / API / 저장 | 이번 확인 | 남은 검증 |
|---|---|---|---|
| 인증·세션·권한 | /login, /register → /api/auth/*, /api/admin/session → users/sessions | auth 6개, admin-authorization 1개 통과. 비로그인 admin/session·candidates 401 | 운영 회원가입·로그인·로그아웃·브라우저 쿠키 E2E |
| 프로필·보유 기기 | /profile → /api/profile, owned-devices → profiles/owned_devices | member 5개 입력/모델 검증 통과. 비로그인 profile/owned-devices 401. 앞선 보유 기기 소유권·SKU 연결 Mock 검증 유지 | 운영 DB 등록·수정·삭제 E2E |
| 6개 제품군 | /products → /api/catalog/:category/models, skus | 실제 DB 6개 제품군 목록·SKU HTTP 200, unified-catalog 5개·devices UI 4개 통과 | 브라우저 검색·모바일 상호작용 |
| 비교 | /compare, category/model_id/peer_model_id/variants → catalog compare | 실제 공개 모델·SKU 두 개씩 선택하여 6개 제품군 비교 API HTTP 200. compare UI 19개 중 18개 통과 | 실제 URL 새로고침·CSS 시각 검사 |
| 추천·대화·업그레이드 | /recommend, /upgrade, /history, /recommendations/:id → recommendations/upgrade APIs | recommendation 16개, conversation 4개, upgrade 4개, catalog recommendation 2개 통과. 추천 UI 16개·이력 UI 5개 통과 | 격리 PostgreSQL 쓰기 통합·실제 Gemini·운영 저장 E2E |
| 소식·댓글 | /community, /news, /notices → editorial/community/auth/admin routers → editorial_posts/comments | 실제 공개 목록/공지/댓글 200, 댓글 4건 보존·익명 매핑 2건·작성자 댓글 2건. editorial SSR 4개 통과 | 실제 글·댓글 편집/숨김·추천 클릭 E2E |
| 관리자 메뉴·후보 검수 | /admin/test2 → navigation-settings/admin/candidates → admin_storage_documents/history | 실제 메뉴 조회 200, 비로그인 후보 API 401. 앞선 동일 코드 Mock의 저장·중복·이력 검증 유지 | 운영 로그인 후 실제 설정·검수 저장 |

실제 API 점검은 새 코드를 로딩한 임시 앱 인스턴스에서 공용 DB 읽기만 수행했다. 검증용 회원·세션·댓글·조회·추천·제품·검수 기록을 생성하지 않았다. 사용자의 실제 댓글·추천 등이 있는 DB를 읽었으므로 조회수/추천수가 0이라고 가정하지 않았다.

## 발견·조치

1. 게시글 관리 버튼이 제목 아래에 있었다. 본문과 관련 기기 태그 뒤, 카드 내부 오른쪽의 별도 관리 영역으로 이동했다. 편집 폼·기기 선택 상태·삭제 확인을 유지하고 모바일은 줄바꿈 가능한 기존 흐름을 사용한다. 추천·댓글과 분리했다.
2. 소식 SSR 테스트가 댓글 기능 개발 예정 및 비활성 입력을 기대하고 있었다. 현재 컴포넌트와 API 대체 도구로 갱신하여 실제 댓글 작성 UI, HTML 이스케이프, 버튼이 본문 뒤에 위치하는지 검증했다. 오래된 테스트를 통과시키기 위해 기능을 비활성화하지 않았다.
3. 구버전 서버는 008 신규 컬럼 없이 INSERT할 수 있었다. BEFORE INSERT 트리거로 부모 글 잠금·작성자 제외·번호 조회/할당을 보장했다. 함수 권한은 SECURITY INVOKER이며 PUBLIC/anon/authenticated에 부여하지 않는다.

## DB 적용·백업

008만 적용했다. 실행 도구는 부분 적용 스키마 발견 시 중단한다. ACCESS EXCLUSIVE 댓글 잠금, 5초 lock timeout, 30초 statement timeout, 전체 트랜잭션을 사용한다. 적용 직전 기존 댓글과 글 작성자 관계를 로컬 백업하고, 새 컬럼을 제외한 원본 행 체크섬 일치·번호 관계·RLS/권한을 검사했다.

백업 위치: .tmp/comment-alias-backups/2026-11-21T17-51-40-925Z/. comments-before.json은 운영 댓글을 포함하므로 Git/공개 공유 대상이 아니다. 기존 005~007과 공식 제품/가격 Import는 실행하지 않았다. 새 운영 댓글을 만든 후 초기 백업으로 덮어쓰지 말고, 쓰기를 멈추고 현재 댓글·매핑을 일관되게 백업한 뒤 전진 수정한다.

## 생략·남은 위험

- catalog-recommendation의 실제 DB/저장 통합 2개는 RUN_ISOLATED_DB_TESTS 환경이 없어 생략했다. 공용 DB를 테스트 DB로 대체하지 않았다.
- compare UI의 이미지 처리 1개는 Python/Pillow 환경이 없어 생략됐다.
- 프론트 압축 포함 빌드는 프로세스 생성 제한에 맞춰 단일 프로세스로 실행해 통과했다. CSS 순서·번들 크기 등 경고 8개가 남아 있다.
- 브라우저 제어 도구가 없어 콘솔·데스크톱/모바일·밝은/어두운 테마의 실제 시각 검사와 클릭 E2E는 미실시다.
- 추천 대화와 일부 요청 제한은 서버 메모리 기반이다. 서버 재시작/다중 인스턴스 운영 시 대화 유지·분산 제한은 별도 설계가 필요하다. 이번 작업에서 변경하지 않았다.
- 전체 API 요청 제한은 기존 IP당 분당 120회다. 제품 목록을 짧은 시간에 반복 조회하면 인증 요청에도 영향을 줄 가능성이 남아 있다. 사용자 지시에 따라 정책을 변경하지 않았다.
- /pc는 향후 확장용 플레이스홀더이며 작동하는 조립 PC 추천 기능으로 보고하지 않는다.
- 실제 Gemini 호출·다나와 실시간 수집·가격 Import·정기 작업·외부 배포는 실행하지 않았다.

## 사용자 확인 우선순위

1. 백엔드 터미널 Ctrl+C 후 backend에서 npm start, 프론트 새로고침. DB 트리거는 적용됐지만 기존 프로세스가 가진 옛 공개 응답/UI 코드는 재시작해야 바뀐다. 다른 팀원도 새 코드를 받고 재시작해야 한다.
2. 글 상세에서 본문 끝 오른쪽 관리 버튼, 수정 후 기기 연결 보존, 삭제 확인 확인.
3. 기존 댓글 작성자 배지·익명 1/2·상대 시간 확인. 정상 사용자로 새 댓글을 작성한 뒤 재조회·정렬·숨김/복구 시 번호 유지 확인.
4. 일반 계정에서 관리자 직접 URL 차단, 본인 보유 기기 연결 및 다른 사람의 수정/삭제 차단 확인.
5. 실제 추천·이력 저장과 모바일 테마 화면을 배포 전 확인한다.

점검한 범위에서 새로운 기능 충돌은 재현되지 않았다. 미검증 항목을 포함한 전체 정상이나 운영 E2E 완료를 의미하지 않는다.
