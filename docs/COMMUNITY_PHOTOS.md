# 휴대폰 이야기 사진 첨부

사진 파일은 **Supabase Storage의 비공개 `community-photos` 버킷**, 소유권·순서는 공용 PostgreSQL의 `public.community_photos`에 저장한다. 로컬 JSON·로컬 디스크·localStorage 저장은 사용하지 않는다. 브라우저 object URL은 업로드 전 미리보기에만 쓰며 화면 종료 시 해제한다.

## 배포 준비

- 서버에서 `npm install sharp` 실행이 필요하다. 현재 작업 환경은 패키지 네트워크 접근이 차단되어 native 이미지 처리 라이브러리를 설치하지 못했다. 설치되지 않으면 사진 기능은 비활성화된다.
- 서버 환경변수 이름: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `COMMUNITY_PHOTOS_ENABLED=true`. 값은 운영자가 직접 설정하며 클라이언트에 전달하지 않는다. 기존 PostgreSQL 접속 정보만으로 Storage 관리자 API를 인증할 수 없다.
- Supabase 관리 콘솔에서 **비공개** `community-photos` 버킷을 만든다. Public 옵션은 꺼 두고 업로드 MIME을 `image/webp`, 크기를 5MiB로 제한한다. 브라우저용 업로드·읽기 정책은 만들지 않는다. 서버는 매번 비공개 여부를 확인하며 공개로 바뀌면 차단한다.
- `node scripts/deploy-community-photos.js`는 읽기 전용 상태 조회다. 승인된 `--apply`는 오직 `010-community-photos.sql`만 적용하며 기존 마이그레이션·시드는 실행하지 않는다.
- 서버 재시작 후 `/api/editorial/community-features`의 `photos.enabled`를 확인한다. 설정·라이브러리·테이블·비공개 버킷이 모두 준비되어야 true다.
- `backend`에서 `node scripts/check-community-photos.js`로 활성화 조건을 읽기 전용 점검할 수 있다. 설정 존재 여부만 출력하고 URL·키·버킷 파일 목록은 출력하지 않는다. `upload_ready:true`가 되어야 실제 업로드 검증을 진행한다.

## 동작·보안

최대 5장, 입력 장당 10MiB, JPG·PNG·WebP. 서버가 시그니처와 실제 디코딩을 확인하고 애니메이션·24M 픽셀 초과·가로/세로 12,000 초과 입력을 거부한다. 회전 보정 후 최대 2400px WebP로 재인코딩하고 EXIF 위치 정보 등 메타데이터를 유지하지 않는다. 저장 결과물은 5MiB 이하여야 하므로 기존 DB 제약·버킷 저장 제한 변경은 필요 없다. 동시 이미지 처리 2개, 사용자별 PUT 12회/분·대기 10개·최근 24시간 30개 제한을 적용한다.

`PUT /api/editorial/community-photos/:uploadKey`는 인증·Origin·CSRF 검사를 거치며 바이너리만 받는다. 업로드 UUID와 입력 해시로 재시도 중복을 막는다. 파일 전송 전 DB에 의도를 기록하고 전송 동안 행을 잠가 취소·정리와 경합하지 않게 한다. 실패한 전송도 추적 가능한 행을 남긴다.

기존 글 작성·수정 API의 `photo_ids` 배열이 사진 연결과 순서를 정한다. 첫 사진이 대표다. 사진 소유권·기존 연결·만료를 검증하며 글 저장과 같은 트랜잭션으로 연결한다. 배열을 생략한 기존 클라이언트는 기존 사진을 보존한다. 기존 사진 제거는 저장 완료 시 연결만 해제하며 폼 취소 시 보존된다.

이미지는 `/api/editorial/community-photos/:id`로만 제공한다. 서버가 글 접근 권한을 파일 조회 전후에 확인하며 Storage 경로·서명 링크를 공개하지 않는다. 공개 글은 공개 열람, 비공개는 작성자만 열람, 숨김·삭제 글과 분리된 기존 사진은 차단한다. 응답은 `private,no-store`다. 이미 다운로드한 파일이나 사용자가 저장한 사본까지 회수할 수는 없다.

## 취소·보관·정리

새 업로드의 제거·작성 취소는 미연결 파일만 삭제한다. 실패·탭 종료로 남은 업로드는 24시간 후 정리 대상이다. 숨김 글은 파일을 보존해 복구할 수 있다. 삭제 글은 즉시 접근 차단하고 7일 뒤 정리 대상이다. 영구 삭제·회원 삭제도 FK SET NULL로 파일 추적 행은 남는다.

`node scripts/cleanup-community-photos.js`는 정리 대상 수만 조회한다. 운영자가 `--apply`를 명시한 경우만 최대 100개를 재검증·잠금 후 삭제한다. 작업 중인 업로드나 다른 글의 파일을 제거하지 않는다. 운영 환경에서 정기 실행이 필요하며 자동 스케줄 등록은 하지 않았다.

## 검증 한계

### 2026-11-26 로컬 활성화 및 검증 완료

- `node scripts/check-community-photos.js` 읽기 전용 점검 결과 `table_exists: true`, `rls_enabled: true`, `decoder_available: true`, `storage_url_configured: true`, `storage_key_configured: true`, `feature_flag_enabled: true`, `private_bucket_verified: true`, **`upload_ready: true`**(최대 5장 / 입력 장당 10MiB)를 확인했다.
- 백엔드 [community-photos.test.js](../backend/test/community-photos.test.js) **12/12 통과**(0 스킵 — 네이티브 이미지 디코더 `sharp`의 EXIF 메타데이터 제거·시그니처 검증 포함), 프론트엔드 [community-photos.test.cjs](../front/test/community-photos.test.cjs) + [community-photo-flows.test.cjs](../front/test/community-photo-flows.test.cjs) **9/9 통과**를 확인했다.
- 공용 DB·Storage에 테스트 파일을 직접 업로드하는 쓰기 E2E 및 실제 브라우저·모바일 파일 선택 업로드는 별도 확인 대상이다.

### 2026-11-25 후속 점검 (이전 상태 기록)

- 공용 DB를 읽기 전용으로 다시 조회해 RLS 활성화·제약 12개·사진 행 0건을 확인했다. 이번 후속 작업에서는 DB/Storage 변경·테스트 파일 생성·정리를 실행하지 않았다.
- 현재 런타임은 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`가 없고 기능 플래그도 꺼져 있다. `npm install sharp --save --offline=false --prefer-online --no-audit --no-fund --fetch-retries=0 --fetch-timeout=15000`은 네트워크 연결 거절로 실패했다. package.json/lock은 불일치하게 수작업 변경하지 않았다. 운영 활성화는 완료되지 않았다.
- 관리자 `/admin?tab=editorial`의 이야기·댓글 관리에서 제목 검색·상태 필터 → 검토 → 사진 확대·관련 기기 확인 → 숨김/복구/영구 삭제 흐름을 제공한다. 작성자 삭제 상태는 숨김 해제로 복구되지 않는다. 삭제 전 대상과 영향을 확인한다.
- 관리자 `GET /api/admin/community/:id`와 `GET /api/admin/community-photos/:id`는 기존 관리자 미들웨어를 사용한다. 숨김·비공개·작성자 삭제 글의 연결된 사진은 관리자만 검토할 수 있다. 미연결·영구 삭제된 글의 사진은 관리자 검토 경로로도 조회하지 못한다. 공개 이미지 경로의 숨김 차단은 그대로다.
- 관리자 목록은 Storage 연결이 준비되지 않아도 DB의 실제 사진 개수를 표시한다. 파일 조회는 Storage 준비 여부를 별도로 검사한다.
- 발행 도구는 작성자가 있는 사용자 글을 읽기 전용으로 표시하며 서버 save/remove도 거부한다. 원문 수정은 작성자 기능, 운영 조치는 moderation/purge 경로로 분리한다.
- 신고 접수 API·저장 구조는 없다. 가짜 신고 화면을 추가하지 않았다. 기존 감사 저장소는 기기 후보 검수 전용이므로 커뮤니티 이력을 끼워 넣지 않았다. 커뮤니티 신고·조치 감사 기록을 도입하려면 대상·관리자·사유·전후 상태를 저장하는 별도 설계와 스키마 합의가 필요하다.
- 작성 취소 동안 중복 조작을 막고 원래 본문·기기·사진을 복원한다. 업로드가 끝난 미리보기 object URL은 해제한다. 성공한 사진은 유지하고 실패한 사진만 같은 업로드 키로 재시도한다.
- 검증은 오프라인 SQL/Storage Mock, 실제 인증 미들웨어를 사용하는 로컬 HTTP 테스트, Vue 상태·SSR 테스트다. native 이미지 디코딩은 sharp 미설치로 skip한다. 실제 Storage 전송·관리자 브라우저 로그인·390/768/1440px·라이트/다크 시각 확인은 미검증이다.

2026-11-25 사용자 요청에 따라 공용 DB에 메타데이터 테이블을 실제 적용했다. 컬럼 13개·RLS 활성화를 재조회했으며 기존 게시글·회원·댓글 개수는 적용 전후 같았다. Storage URL·서버 키가 설정되지 않아 버킷 생성·실제 파일 전송은 진행하지 않았다.

공용 DB·Storage에 테스트 파일이나 테스트 사용자를 만들지 않는다. 권한·공개 상태·ID 검증은 오프라인 Mock으로 검증한다. native sharp 미설치 환경에서는 디코딩·메타데이터 제거 실제 테스트가 skip된다. 실제 브라우저·휴대폰 업로드는 별도 확인이 필요하다.
