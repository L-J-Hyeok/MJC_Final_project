> 후속 구현: 이야기·뉴스의 기본 저장소는 PostgreSQL로 전환했습니다. 사용자 글·댓글 정책과 적용 완료된 005·006 마이그레이션은 [CONTENT_STORAGE.md](CONTENT_STORAGE.md)를 참고하세요. 아래는 기존 통합 당시 기록입니다.

# 관리자·콘텐츠 기능 통합 및 검증 기록

> 2026-11-25 관리자 진입 통합: `/admin`이 기존 test2 화면을 제공하는 유일한 기본 관리자 진입점이다. test1 전환 메뉴와 화면 진입은 폐기했다. `/admin/test2`는 query/hash를 보존해 `/admin`으로 리다이렉트한다. `adminWorkspace` 셸·로그인·서버 관리자 검사는 유지한다. 아래 test1/test2 비교는 통합 이전 기록이며 현재 두 화면을 선택할 수 있다는 의미가 아니다. 수동 가격 스냅샷 입력 UI는 새 기본 화면에 추가하지 않았고 기존 가격 이력·서버 API·DB는 삭제하지 않았다.

기준일: 2026-11-19 (Asia/Seoul)

## 통합 기준

- 대상: `L-J-Hyeok/MJC_Final_project`의 `main`, 기준 커밋 `2470fbce437c646365d1c20f6040a52700f9680f`.
- 작업 브랜치: `feature/admin-content-workspace`.
- 추가 범위: 휴대폰 이야기, IT 뉴스, 공지사항 화면·수정, 관리자 운영 대시보드.
- 시연 ZIP의 전체 소스를 덮어쓰지 않고 기능 파일·공통 셸·라우터를 필요한 범위만 병합했다.
- 메인의 최신 추천 랭커·브랜드 확장·가격 보존·인증·프로필·보유 기기·이력·비교 화면 코드를 유지했다. 의존성 버전과 두 lock 파일도 유지했다.

## 화면과 API

| 기능 | 화면 | 계약 |
|---|---|---|
| 휴대폰 이야기 | `/community`, `/community/:id` | 공개 GET `/api/editorial/community`, `/:id` |
| IT 뉴스 | `/news`, `/news/:id` | 공개 GET `/api/editorial/news`, `/:id`; HTTPS 출처 링크 필수 |
| 공지사항 | `/notices` | 기존 GET `/api/announcements`; 관리자 PUT `/api/admin/announcements/:id` 추가 |
| 운영 대시보드 | `/admin/test2` | 기존 `/admin`도 유지. 섹션·필터 URL 복원, 관리자 세션 확인, 권한 상실 처리 |
| 발행 도구 | `/admin/test2?tab=editorial` | 관리자 GET·POST `/api/admin/editorial/:channel`, PUT·DELETE `/:id` |
| 메뉴 편집 | `/admin/test2?tab=pages` | GET `/api/navigation-settings`, 관리자 PUT `/api/admin/navigation-settings` |
| 이용 추이 | `/admin/test2?tab=operations` | 관리자 GET `/api/admin/activity?days=7`, `14`, `30`; KST 기준 |

관리자 세션·`ADMIN_USER_IDS`·CSRF·Origin 검사를 유지한다. 비공개 게시물은 공개 목록·상세에서 제외하며, 공지 작성자 `created_by`는 기존 메인 정책대로 공개 응답에서 제외한다. 게시물 본문은 Vue의 텍스트 보간으로 표시한다.

이야기·뉴스는 관리자 발행형이다. 일반 회원 글 작성·댓글 저장 및 뉴스 자동 수집은 구현 범위에 포함되지 않는다. 댓글 UI에는 개발 예정 상태를 표시한다.

## Supabase PostgreSQL 및 로컬 저장

운영 연결은 기존 메인의 Supabase PostgreSQL 설정을 그대로 사용한다. `config/database.js`, `db/connection.js`, TLS CA, Sequelize 모델과 마이그레이션을 변경하지 않았다. 공용 DB 마이그레이션·시드·제품 Import·시험 쓰기를 실행하지 않았다.

| 대상 | 실제 저장 위치 | 운영 조건 |
|---|---|---|
| 회원·세션·프로필·기기·추천 | 기존 Supabase 테이블 | 기존 API·권한 계약 유지 |
| 공지사항 | 기존 `public.admin_announcements` | 기존 컬럼·권한 필요 |
| 이야기·뉴스 | `backend/data/editorial.local.json` | 서버의 지속·쓰기 가능한 디스크와 백업 필요 |
| 메뉴 설정 | `backend/data/admin-navigation.local.json` | 같은 서버의 지속 디스크 필요 |
| 후보 검수 상태 | 기존 로컬 검수 저장 정책 | 기존 운영 저장 허용 플래그 유지 |

**이야기·뉴스는 Supabase 테이블로 이전한 구현이 아니다.** 기존 인수인계 규격의 파일 저장 방식을 유지했다. 다중 서버 또는 일회성 디스크 환경에서 공유·보존하려면 별도 저장소 설계와 팀 합의가 필요하다. 실행 JSON과 임시 파일은 `.gitignore`로 제외했다.

운영 전 담당자가 기존 공지 테이블의 존재·컬럼·SELECT/INSERT/UPDATE/DELETE 권한을 확인해야 한다. 이번 환경에서는 실제 운영 DB 연결 정보에 접근하거나 운영 스키마를 조회하지 않았으므로 라이브 호환성을 확정하지 않는다. 테이블이 없거나 다르면 팀 합의 후 담당자가 별도 마이그레이션으로 처리한다. 이미 구축된 운영 DB에 전체 마이그레이션·시드를 재실행하지 않는다.

읽기 전용 컬럼 확인 SQL:

```sql
SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'admin_announcements'
ORDER BY ordinal_position;
```

사용 컬럼은 `id`, `title`, `body`, `level`, `active`, `created_by`, `created_at`, `updated_at`이다. 공지 본문 제한은 기존 400자다.

실제 비밀 설정은 사용자가 로컬에서 준비한다. `APP_ORIGIN`은 프론트 주소와 일치시킨다(기본 `http://127.0.0.1:8080`). 관리자 권한은 기존 사용자의 ID를 `ADMIN_USER_IDS`로 승인한다. 시연용 계정을 운영 DB에 만들지 않는다. AI 비용 없는 검증에는 `AI_PROVIDER=mock`을 사용한다. 실제 `.env`는 읽거나 복사하거나 커밋하지 않았다.

수동 가격 API의 HTTPS URL 검증, 24시간 신선도, 미확인 배송비·판매조건, 모델·SKU 소속 확인과 생성 컬럼 보호는 메인 구현을 유지했다. 관리자 수동 입력을 검증된 실구매가로 승격하지 않는다. 상세 정책은 [기기 DB·가격 데이터 통합 관리](DEVICE_DATA_MANAGEMENT.md)를 따른다.

## 설치·실행

Node.js 22.17 이상을 권장한다. CMD·PowerShell·macOS 셸에서 각각 별도 터미널로 실행한다.

```text
cd backend
npm ci
npm start
```

```text
cd front
npm ci
npm run serve
```

일반 운영 진입점·포트는 기존 `3000` API, `8080` 프론트다. `front/.npmrc`의 `legacy-peer-deps=true`는 기존 lock 파일의 Vue CLI·Vuetify 선택적 peer 조건을 재현하기 위한 설정이다. 패키지 버전이나 lock은 변경하지 않았다.

## 실제 검증 결과

환경: Windows, Node.js 24.22.3, npm 10.9.2. DB 관련 검증은 메모리 Mock, AI는 mock, 라이브 DB·Gemini 테스트 플래그는 비활성화했다.

| 검증 | 최종 결과 |
|---|---|
| 관리자·권한·후보 및 실제 Express 앱 신규 콘텐츠 통합 | 10개 통과 |
| 기존 백엔드 회귀 (`test` 및 `services`의 테스트, 아래 제외 범위 참조) | 192개 통과, 12개 건너뜀 |
| 관리자 UI | 10개 통과 |
| 기존 프론트 회귀 | 60개 통과, Pillow 검사 1개 건너뜀 |
| 신규 이야기·뉴스·공지·발행 도구 렌더링 | 4개 통과 |
| 프로덕션 프론트 빌드 | 성공. CSS 추출 순서 6개, 에셋·진입 번들 크기 2개 경고 |

최종 합계는 **276개 통과, 13개 건너뜀**이다. 초기 실패를 수정한 뒤 관련 파일만 다시 실행한 결과를 합산했다. 전체가 한 번에 통과한 단일 실행 결과로 표기하지 않는다.

`env.test.js`와 `db.test.js`는 환경파일 접근을 피하기 위해 실행에서 제외했다. 격리 PostgreSQL·라이브 AI·비활성화된 레거시 MySQL 시험은 건너뜀으로 남겼다. 개인 MySQL이나 공용 Supabase에 시험 연결·쓰기하지 않았다.

주요 명령 (`backend`에서 실행):

```text
node --test test/admin-dashboard.test.js test/admin-content.test.js test/admin-authorization.test.js test/smartphone-verification-admin.test.js
node --test services/smartphone-price-preview.test.js test/cross-verification.test.js test/publication-import.test.js test/smartphone-discovery.test.js
```

백엔드 회귀 범위는 `test/`, `services/`의 `*.test.js`에서 `env.test.js`, `db.test.js`와 위에서 별도로 실행한 관리자 테스트를 제외했다. `--test-concurrency=2`, `NODE_ENV=test`, `AI_PROVIDER=mock`, `RUN_ISOLATED_DB_TESTS=0`, `RUN_LIVE_GEMINI_TESTS=0`으로 실행했다. 프론트는 `front/test/*.test.cjs`를 파일 목록으로 전달해 실행했다.

### 발견 후 수정한 호환성 문제

- Windows Git의 CRLF 체크아웃으로 공개 카탈로그 증거 파일의 바이트 해시가 달라졌다. `.gitattributes`로 해시 검증 대상 4개 JSON을 LF로 고정했다. 제품 값이나 기대 해시는 변경하지 않았다.
- 보유 기기 UI 테스트가 LF 문자열에만 초기 데이터를 주입해 Windows에서 빈 화면을 검증하던 문제를 수정했다.
- 공개 기기 SQL 테스트의 예전 MySQL `= 0` 기대를 메인의 PostgreSQL `IS FALSE`로 맞췄다.
- 후보 검색 CLI 테스트의 출력 경로를 저장소 내부의 플랫폼 호환 경로로 수정했다.
- 검증 실판매가 테스트에 현재 메인이 요구하는 유효한 출처 URL fixture를 보완했다. 가격 검증 코드는 변경하지 않았다.

### 실제 빌드 브라우저 확인

커밋 제외 대상인 임시 harness에서 실제 메인 `backend/app.js`·라우터와 `front/dist`를 연결했다. 메모리 DB·격리 JSON만 사용했다. 확인한 항목:

- 휴대폰 이야기 목록·상세와 댓글 개발 예정 상태.
- 뉴스 목록·상세·출처 링크, 공지 목록.
- 비로그인 관리자 진입의 로그인 이동과 로그인 후 `/admin/test2` 복귀.
- 관리자 콘텐츠 발행 폼의 비공개 초안 저장 → 공개 전환 → 공개 목록 반영.
- 확인 시 브라우저 오류 로그 없음.

임시 harness와 예시 자료는 `.tmp`에만 있으며 커밋에 포함하지 않는다. 이 브라우저 확인은 운영 DB와 모든 기존 기능을 끝까지 검증한 E2E를 대신하지 않는다.

## 변경 파일과 미검증 항목

- 백엔드: `routes/admin-dashboard.js`, `services/admin-dashboard.js`, `services/editorial-store.js`, `app.js` 오류 코드 및 관련 테스트·fixture.
- 프론트: 공통 `App.vue`, 라우터, 관리자 API, 관리자 부모 뷰, 신규 관리자 컴포넌트 4개, `EditorialView.vue`, `CommunityComments.vue`, `data/editorial.js` 및 관련 테스트.
- 설정·문서: `.gitignore`, `.gitattributes`, `front/.npmrc`, 이 문서와 README 링크.
- 추천·인증·비교·DB 스키마·패키지 lock 파일의 운영 구현은 유지했다.
- 미검증: 운영 Supabase 스키마·권한과 실제 사용자 쓰기 흐름, 실제 Gemini, 다중 서버 파일 저장, 운영 배포 및 CSS 경고의 모든 뷰포트 영향.

리뷰 후 이 기능 브랜치를 `main`에 병합한다. 테스트 통과를 운영 DB 연결·배포 완료로 해석하지 않는다.
# 관리자 관리 설정 (2026-11-24)

- `/admin/test2`의 **관리 설정** 버튼과 사이드 메뉴는 `/admin/test2?tab=settings`를 연다. `area=devices|pc|common`으로 영역을 구분한다. test1과 기존 전환 기능은 유지한다.
- 휴대폰·IT 기기: 6개 제품군 공개 카탈로그 확인, 기존 스마트폰 후보 승인·보류·반려 및 데이터/가격 상태 화면 연결. 카탈로그 링크는 편집 기능이 아니다.
- 조립 PC: 서버에 저장되는 PC 메뉴 노출 설정과 공개 PC-FIT 확인. 부품·가격 편집 관리자 API는 없어 추가하지 않았다. 기존 검증·Import 절차를 유지한다.
- 공통 서비스: 기존 `AdminEditorial`로 공지·뉴스·휴대폰 이야기 작성/수정/삭제/공개 설정, 메뉴 노출, 기존 글·댓글 숨김/복구/삭제 및 회원 운영 화면 연결. 일반 사용자 신고 접수 기능을 의미하지 않는다.
- 메뉴 설정은 공개 GET `/api/navigation-settings`, 관리자 PUT `/api/admin/navigation-settings` 및 Supabase 저장소를 재사용한다. 저장 완료 이벤트로 현재 앱 메뉴를 갱신하고 다른 브라우저는 기존 공개 조회로 저장값을 읽는다. 메뉴 숨김은 URL 접근 차단이 아니다.
- 기존 관리자 세션·서버 관리자 권한·CSRF/Origin 검사에 의존하며, 설정 화면은 검증된 관리자 세션에서만 표시한다. 미리보기에서는 설정을 제공하지 않는다.
- 메뉴 저장 전 전체 사용자 적용 확인, 로딩/오류/재시도, 실패 시 초안 보존을 제공한다. 콘텐츠 편집과 영역/페이지 이동에는 미저장 변경 확인을 적용한다.
- 이번 작업은 공용 DB 쓰기·마이그레이션을 실행하지 않았다. `front/test/admin-settings.test.cjs` 및 기존 관리자 콘텐츠/저장/권한 테스트를 오프라인 Mock으로 검증한다. 실제 브라우저·공용 DB 저장 검증은 별도이다.

## test2 테마·운영 점검 (2026-11-25)

### 수정과 원인

- 이용 추이의 조회 기간은 네이티브 select다. option 배경/글자가 `#fff/#111`로 고정돼 있었고 select의 `--panel`이 프로젝트 테마에 없어 흰색으로 대체됐다. test2 범위에서 실제 `--bg-surface`, `--text`, `--line2`와 color-scheme을 적용했다.
- 메뉴 저장은 별도 색 지정이 없는 Vuetify v-btn으로, 전역 Vuetify 테마가 `dark:false`로 고정돼 CSS 기반 다크 테마와 일치하지 않았다. 공통 플러그인은 변경하지 않고 test2에 한정해 기본/주요/선택/호버/포커스/비활성 색상을 적용했다. 기본 테마 변수도 test2 안에서만 보완했다.
- 운영 추이에 로딩 중 비활성화·실패 후 재시도·빈 데이터 안내를 추가했다. 기간 값과 조회 API는 유지한다.
- 메뉴 불러오기 실패와 로딩을 구분하고 재시도를 제공한다. 저장 전 전체 사용자 적용 확인, 실패 시 초안 유지, 저장 이벤트 전달과 재조회가 동작한다. 관리 설정에서 변경한 값은 메뉴 편집 진입 때 다시 조회한다. 전체 새로고침은 메뉴 초안을 덮어쓰지 않는다.
- 메뉴 편집과 콘텐츠 발행의 미저장 변경도 탭/버전 이동·새로고침 경고 대상에 포함했다. test1 기능을 추가·삭제하거나 공용 DB 값을 변경하지 않았다.

### 기능 비교 (실제 렌더링·API 연결 기준)

| 기능 | test1 `/admin` | test2 `/admin/test2` | 차이·경로 |
|---|---|---|---|
| 관리자 세션·권한·버전 전환 | 지원 | 지원 | 서버 requireAdmin 공유. 일반 회원은 로그인했어도 관리자 API 403 |
| 운영 홈·서비스 요약 | overview | overview | test1은 통계 카드 중심, test2는 확인할 작업과 운영 도구 중심 |
| 추천 결과·예산 집계 | analytics | analytics | test1은 AI 모델/상위 용도/최대 예산 등 상세 집계, test2는 결과별 필터·최근 최대 8건 기록 중심 |
| 기간별 가입·추천 조회 | 별도 기간 선택 없음 | operations | test2에서 7/14/30일 선택. test1의 기존 7일 통계와 구분 |
| 제품군별 가격 관측 집계 | analytics | price-health | test2는 마지막 관측·확인 필요 필터, test1은 커버리지와 수동 기록 진입 |
| 스마트폰 후보 검수·비공개 등록 | moderation | moderation | 같은 서버 API와 승인/중복/등록 준비 조건, UI는 서로 다른 컴포넌트 |
| 공지 생성·공개/숨김·삭제 | control | editorial 또는 settings 공통 | test2는 본문 수정 포함 통합 발행 도구, test1은 기존 생성·토글·삭제 UI |
| 뉴스·이야기 작성/수정/삭제·공개 | 제공 안 함 | editorial 또는 settings 공통 | test2 전용 AdminEditorial |
| 사용자 글·댓글 숨김/복구·영구 삭제 | 제공 안 함 | editorial | test2 전용 CommunityModeration. 사용자 신고 접수 기능은 아님 |
| 회원 조회·검색·일반 계정 삭제 | control | control | 기존 서버 API 공유, 관리자 삭제 금지와 삭제 확인 유지 |
| 메뉴 표시 저장 | control | pages 또는 settings | 저장 구조와 공개 화면 갱신 계약 공유. 메뉴 숨김은 권한 차단이 아님 |
| 가격 스냅샷 수동 입력 | control | 제공 안 함 | test1 전용. test2에 임의 가격 입력 기능을 추가하지 않음 |
| 6개 기기/PC/공통 관리 허브 | 제공 안 함 | settings | 기존 화면 연결, PC 메뉴 노출 저장과 공개 PC 화면 확인 |
| PC 부품 직접 편집·추천 가중치 설정 | 제공 안 함 | 제공 안 함 | 별도 관리자 편집 API가 없으며 새로 구현하지 않음 |

test2가 test1의 모든 기능을 포함하는 상위 호환 화면은 아니다. 화면 구조·노출 통계의 차이와 실제 생성/변경 기능의 차이를 구분해야 한다. 오프라인 미리보기의 예시 집계는 운영 DB 결과가 아니며 설정·실제 등록 검증 대상에서 제외한다.

### 점검 결과와 한계

| 영역 | 결과·근거 |
|---|---|
| 9개 탭 직접 진입·query 복원·버전 변환 | Mock 초기화/이동 테스트 통과 |
| 이용 추이 | 7/14/30일 요청, 오류·재시도, 오래된 응답 무시 테스트 통과 |
| 메뉴 저장·사용자 반영 | Mock 저장/재조회/이벤트/실패 보존 및 백엔드 저장소 재생성·공개 조회 테스트 통과 |
| 관리 설정·미저장 경고 | 영역 이동, 콘텐츠 편집 기준값, 메뉴·콘텐츠 탭/버전 이탈 취소·확인 테스트 통과 |
| 운영 홈·추천 집계·가격 상태 | 기존 SSR/Mock 집계·결과 필터·최신 관측 표시 테스트 통과 |
| 후보 검수 | 필터/페이지/상세 프론트 테스트 및 기존 서버 검수·중복·등록 조건 테스트 통과. 실제 제품 등록 미실행 |
| 공지·뉴스·이야기·글/댓글 관리 | 기존 SSR·Mock DB·HTTP 콘텐츠/소유권/숨김/삭제 테스트 통과. 실제 운영 변경 미실행 |
| 회원 관리 | 기존 Mock HTTP 조회·검색·삭제·관리자 보호 테스트 통과. 실제 계정 변경 미실행 |
| 권한·세션·Origin·CSRF | 비로그인/일반 회원/관리자·권한 상실 Mock/HTTP 검사 통과 |
| 테마·모바일 | CSS 구문·토큰·테마 상태/SSR 검사. 실제 브라우저에서 두 테마·네이티브 선택 목록·모바일 화면·실제 관리자 로그인은 미검증 |

검증: 신규 `front/test/admin-workspace-flows.test.cjs` 8건, 기존 프론트 관리자/설정/콘텐츠 19건, 백엔드 관리자/콘텐츠/저장/검수 19건, 합계 46건 통과. 프론트 단일 프로세스 production 빌드와 git diff --check를 실행한다. 이전부터 있던 CSS 순서 6건·자산 크기 1건·초기 로딩 크기 1건의 빌드 경고는 별도 문제다. 모든 기능의 실제 운영 E2E가 통과했다고 해석하면 안 된다.
