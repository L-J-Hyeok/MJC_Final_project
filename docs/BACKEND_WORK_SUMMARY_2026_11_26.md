# 백엔드 교차 검증 수정 · Track B 90개 모델 DB 반영 · 감사 개선 정리 (2026-11-26)

## 1. `catalog-validation.js` 및 교차 계층 필드 정합성 수정

팀원 요청으로 엔진이 이미 참조 중인 6개 필드와 추가 점검에서 확인된 3개 필드를 [backend/services/catalog-validation.js](backend/services/catalog-validation.js) 허용 키 목록에 반영했습니다.

- **추가 허용된 `specs_json` 키 (총 9개)**:
  - `tablet`: `refresh_hz` (양의 정수), `os`, `ports`
  - `smartwatch`: `battery_hours` (양수), `battery_condition`
  - `earbuds`: `case_battery_hours` (양수), `multipoint` (boolean/text), `transparency_mode`
  - `speaker`: `multipairing` (boolean/text)
  - 공통 날짜 검증: `dateOnly` 캘린더 왕복 검증 강화 (`2026-02-30` 등 비정상 날짜 차단)
- **연관 교차 계층 보완**:
  - [backend/services/member-validation.js](backend/services/member-validation.js): 보유 기기 검증에 `multipairing`, `battery_condition` 허용
  - [backend/services/catalog-recommendation-engine.js](backend/services/catalog-recommendation-engine.js): `wireless_dongle` 및 `case_battery_hours` 매핑 보완
  - [backend/services/catalog-upgrade-advisor.js](backend/services/catalog-upgrade-advisor.js): `battery_condition`, `multipairing` null/boolean 포맷 보존 및 `compareRuntime` 폴백 보완
  - [docs/CATALOG_FIELD_MAP.md](docs/CATALOG_FIELD_MAP.md) 동기화 및 [backend/test/catalog-validation.test.js](backend/test/catalog-validation.test.js) 추가

---

## 2. Track B 90개 모델 공용 DB 반영 완료

- 대상 데이터: `backend/data/engine-enrichment-v2-conditional-2026-11-25.json` (**총 90개 모델**)
  - `tablet`: 31건 (`refresh_hz`)
  - `smartwatch`: 15건 (`battery_hours`, `battery_condition`)
  - `earbuds`: 30건 (`case_battery_hours`, `multipoint`)
  - `speaker`: 14건 (`multipairing`)
- 반영 스크립트: `backend/scripts/apply-engine-enrichment-v2.js` (`--apply --include-conditional`)
- 반영 후 재검증:
  - `--dry-run --include-conditional` 기준 `already_applied: 90`, `planned_if_approved: 0`, `validator_conflicts_confirmed: 0`, `errors: []`
  - `pc_fit`, `price`, `user_app` 테이블 쓰기 0건(`PASS`)
  - 실서버 읽기 전용 HTTP 스모크 조회에서 태블릿 `refresh_hz` 31건, 스마트워치 `battery_hours` 15건, 이어폰 `case_battery_hours` 30건, 스피커 `multipairing` 14건 정상 반환 확인

---

## 3. 백엔드 감사 개선 내역 (1~5단계)

1. **보안(TLS 검증) 통일**: `apply-engine-enrichment-v2.js`, `apply-laptop-benchmark-enrichment.js`의 `rejectUnauthorized: false` 및 수동 `.env` 파싱 제거 → `config/loadEnv` + `db/connection`(`loadSupabaseCa()` + SHA-256 지문 검증) 사용으로 통합
2. **HTTP 에러 코드 매핑 수정**: [backend/app.js](backend/app.js)에 `ADMIN_REGISTRATION_DISABLED`(403), `CATALOG_IMPORT_CONFLICT`(409), `AUTH_CONFIG_INVALID`(503) 등록 (`503` 오변환 해소)
3. **커뮤니티 N+1 쿼리 제거 및 회원 세션 검증 통일**: [backend/services/community-details.js](backend/services/community-details.js)의 다중 게시글 기기 조회를 `IN (:ids)` 배치 쿼리로 통합하고, [backend/routes/community.js](backend/routes/community.js)·[backend/routes/pc.js](backend/routes/pc.js) 쓰기/개인 조회에 `users.findByPk` 기반 활성 회원 검증 적용
4. **카탈로그·가격·이미지 조회 최적화**:
   - [backend/routes/smartphones.js](backend/routes/smartphones.js): 유효한 직접 관측가가 있는 SKU는 4중 self-join peer 가격 조회에서 제외
   - [backend/services/catalog-recommendation-engine.js](backend/services/catalog-recommendation-engine.js)·[backend/routes/recommendations.js](backend/routes/recommendations.js): `verifyCatalogSnapshotFreshness`가 대표 `skuIds`만 재조회하도록 최적화
   - [backend/services/product-image-resolver.js](backend/services/product-image-resolver.js): `fs.statSync` TTL 캐싱 적용
5. **중복 AI 캐시 및 미사용 의존성 정리**: `routes/pc.js`의 독자 AI 캐시를 `createAiResponseCache`로 통합하고 `app.js`/`package.json`의 미사용 `cookie-parser`, `pg-hstore` 제거
6. **테스트 및 문서**: [backend/test/backend-audit-fixes.test.js](backend/test/backend-audit-fixes.test.js) 추가, [docs/BACKEND.md](docs/BACKEND.md) 현행화, 미참조 `2026-11-19` supplement 8개 파일 정리, [front/test/admin-candidates-ui.test.cjs](front/test/admin-candidates-ui.test.cjs) mock 보완

---

## 4. 검증 요약

- `npm --prefix backend run check:syntax`: 116개 백엔드 JS 파일 0 errors
- `npm --prefix backend test` (`AI_PROVIDER=mock`, `NODE_ENV=test`): 346 tests (2 suites) — **333 pass / 0 fail / 13 skipped**
- `npm --prefix front run build`: 프로덕션 빌드 성공
- `front/test/` 11개 테스트 파일: 모두 0 fail (`compare-ui` 1건만 Windows Python3 환경 조건부 스킵)
- 실DB + 로컬 개발 서버(`127.0.0.1:8080` / `3000`) 읽기 전용 점검:
  - 태블릿 `120Hz+` 필터 추천(Top 3: Galaxy Tab S11 Ultra / S10 Ultra / S9 Ultra) 및 워치·이어폰·스피커 업그레이드 비교 정상 동작
  - 브라우저 E2E(`/` · `/compare` · `/pc` · `/community` · `/login`): 전 경로 렌더링 및 데이터 조회 정상 (`tablet` 31, `smartwatch` 15, `earbuds` 30, `speaker` 14, PC 8부품 호환 견적 산출, 커뮤니티 상세/댓글/연결 기기)
  - 참고 관찰 사항: `/compare` 태블릿 비교에서 `refresh_hz`는 `디스플레이` 행 내부 텍스트로 표시되며, 다크 모드 상세 사양 표 왼쪽 `rowheader` 대비 개선 여지가 있음
