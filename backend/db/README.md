# DB 연결 및 초기 마이그레이션

상태: 코드 작성 완료, 실제 MySQL 적용·Sequelize 런타임 검증 전. Express 4.16.4 유지.

## 패키지 설치 상태

- sequelize: v6 계열 모델·연결 관리.
- mysql2: v3 계열 MySQL 드라이버.
- sequelize 6.37.8/mysql2 3.22.3 설치 완료. 원본 lock 버전 고정, Node v26.3.0 모델 등록·단위 테스트 통과.
- dotenv/sequelize-cli는 불필요하다. 환경 변수와 직접 실행하는 단방향 마이그레이션을 사용한다.
- 사용자 승인으로 package.json·package-lock.json 반영. 실제 DB 접속 설정 대기.

## 준비

MySQL 8.0.16 이상 8.0.x의 **기존 빈 데이터베이스**와 계정을 준비한다. 이 코드는 DB·계정을 자동 생성하거나 MySQL 서비스를 시작하지 않는다.
DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD를 실행 환경으로 주입한다. 값은 로그에 출력하지 않는다.
backend/.env의 DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD만 자동 로드한다. 실행 환경 변수가 우선하며 cwd와 무관하게 backend/.env를 읽는다. Node 내장 util.parseEnv가 필요하며 현재 Node v26.3.0에서 검증했다. 실제 .env는 Git 제외 대상이다. .env.example을 참고해 전용 final_project DB와 전용 계정의 값을 사용자 환경에서 설정한다. 이전 프로젝트 DB·인증정보는 복사하지 않는다.

## 명령 (backend에서 실행)

- node --test test/db.test.js test/env.test.js: 외부 의존성·DB 없는 단위 검증.
- node db/check.js: 읽기 전용 연결 및 서버 버전 검사.
- node db/migrate.js --apply: 빈 DB에만 8테이블 생성. --apply 없이는 DDL을 수행하지 않는다.
- npm start: DB 인증·버전 확인 성공 후에만 Express가 포트를 연다.
- GET /api/health/db: 연결 확인만 수행(200/503). 스키마 완전성 검사는 아님.

패키지 설치·연결 정보 준비 전에는 DB_DEPENDENCY_MISSING 또는 DB_CONFIG_INVALID로 종료한다.

## 개발용 공식 스마트폰 적재

초기 스키마와 스마트폰 상세·RAM 확장(002·003)이 적용된 전용 로컬 MySQL에서 실행한다. 목록·상세 API의 판매처 조회까지 확인하려면 005도 적용된 DB를 사용한다. `NODE_ENV=development`, 루프백 `DB_HOST`, `DB_NAME=final_project_dev` 또는 `final_project_test_…`와 DB 접속 설정을 실행 환경에 주입한다.

```powershell
# 프로젝트 루트에서 실행
node backend/scripts/import-development-smartphones.js
node backend/scripts/import-development-smartphones.js --apply
```

첫 명령은 DB에서 대상 모델·옵션을 읽어 추가·보완·유지 건수를 보여준다. `--apply`는 iPhone 17·17e와 Galaxy S26·S26 Ultra의 국내 256GB 블랙 옵션을 트랜잭션으로 반영한다. 기존 행의 ID와 확인된 사양을 보존하며 모델·옵션 식별이나 출고가에 충돌이 있으면 중단한다.

같은 DB로 앱을 실행하면 `/compare`에서 기기를 조회할 수 있다. `ALLOW_DEVELOPMENT_PRICES=true`를 명시하면 공식 출고가를 개발 참고 가격으로 표시한다. 표시가와 실측 점수는 판매 관측치나 추천 점수로 저장하지 않는다.

## 데이터 보존

초기 SQL은 정확히 8개 업무 테이블만 만든다. 메타데이터 테이블·시드 데이터·자동 sync/alter·롤백 삭제는 없다.
마이그레이션은 전용 DDL 계정으로 단독 실행한다. 앱 계정에는 필요한 DML만 부여한다.
기존 테이블/뷰가 하나라도 있으면 DB_SCHEMA_NOT_EMPTY로 중단한다. 재실행도 중단하며 자동 덮어쓰지 않는다.
MySQL DDL은 자동 커밋된다. 도중 실패하면 일부 테이블이 남을 수 있으므로 생성 완료 테이블명만 보고하고 중단한다. 자동 삭제·재시도하지 말고 실제 상태 확인 후 별도 전진 마이그레이션을 작성한다.
SQL 파일은 초기 스키마의 기준이며 Sequelize 모델은 매핑용이다. sessions.sid_hash는 실제 BINARY(32), 모델은 Buffer를 읽고 쓰는 BLOB 타입으로 매핑한다. 모델로 스키마를 생성하지 않는다.

## 이번 범위 밖

세션 Store 동작·인증 API·프로필/기기 CRUD·가격 24시간 검증·추천·유형별 manual_specs 검증·삭제/보존 작업은 다음 단계다.
DB에는 설계의 FK·UNIQUE·CHECK·NULL 제약을 적용한다. DB CHECK만으로 사용자별 20개 상한·외부 출처 신뢰·개인정보 정책이 구현됐다고 간주하지 않는다.

## 이전 프로젝트와 비교

ZIP의 환경 변수 → Sequelize 인스턴스 → 모델 초기화 함수 흐름을 확인했다. 현재 모델 등록 구조는 동일한 책임 분리를 유지한다. 환경 파일 로딩만 보완했고 dotenv 추가 설치·기존 코드 실행은 하지 않았다. 원본의 환경 덮어쓰기, sync({ alter }), 관리자 자동 생성은 적용하지 않는다. 원본 실행 성공은 이번에 검증하지 않았다.

## 로컬 태블릿·노트북 카탈로그 적용

`backend/data/tablet-laptop-catalog-2026-11-16.json`에 국내 5개 제품군과 8개 옵션을 정리했다. 국립전파연구원 기록으로 기기 모델을 식별하고, 판매 용량·색상·메모리·칩셋은 제조사의 국내 제품별 자료에서 확인했다. 판매 품번 미확인은 `null`이다.

```powershell
# 프로젝트 루트에서 데이터 구조와 중복을 오프라인 검증
node backend/scripts/prepare-tablet-laptop-catalog.js
```

격리 MySQL에서 006 스키마와 8개 옵션 적재, 재실행, 비교 조회를 검증했다. 006은 아래 명령에서 명시적으로 적용한다. DB의 `pending`은 공개 전 검수 상태다.

### 로컬 개발 DB에서 비교 화면 사용

초기 001의 8개 테이블이 이미 있는 로컬 DB를 사용한다. `DB_HOST`는 루프백, `DB_NAME`은 `final_project`, `final_project_dev` 또는 `final_project_test_...`로 설정한다. 로컬 접속 설정은 `backend/.env` 또는 실행 환경에 준비한다. 006 테이블이 없으면 적용 명령을 실행하는 계정에 테이블 생성 권한이 필요하다.

```powershell
# 프로젝트 루트에서 실행
$env:NODE_ENV = 'development'
node backend/db/check.js
node backend/scripts/import-development-device-catalog.js --apply
```

기존 DB 설정으로 앱을 시작한 뒤 `/compare`의 태블릿과 노트북을 각각 선택한다.

명령은 006 테이블 중 누락된 것만 만들고 카탈로그의 새 행을 하나의 트랜잭션으로 적재한다. 기존 행과 검수 상태를 보존하며 같은 키의 옵션 사양이 다르면 적재 트랜잭션을 중단한다. MySQL의 DDL 자동 커밋으로 생성된 테이블은 남을 수 있다. 중단 원인을 확인한 다음 같은 명령으로 재실행할 수 있다. 조회 API는 DB의 `approved` 옵션만 반환한다.
