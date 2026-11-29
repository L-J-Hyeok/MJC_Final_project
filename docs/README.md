# 기기로움 (Kikirowum) 기술 문서 목차 (`docs/README.md`)

> 프로젝트 루트의 [README.md](../README.md)(팀원 온보딩·실행) 및 [AGENTS.md](../AGENTS.md)(AI 개발 공통 규칙)와 함께 참조하는 `docs/` 문서 안내입니다.

---

## 1. 현황 · 변경 이력 · 아키텍처 기준서

| 문서 | 역할 |
|---|---|
| [CURRENT_STATUS.md](CURRENT_STATUS.md) | 현재 프로젝트 최신 상태, 검증 수치 및 인수인계 요약 |
| [WORK_SUMMARY.md](WORK_SUMMARY.md) | 최근 작업 종합 정리 (2026-11-26 ~ 11-29 우선순위 랭킹·25축 필터·4단계 리팩토링·E2E 검증) |
| [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) | 일자별 개발·검증 누적 로그 |
| [BACKEND.md](BACKEND.md) | Express REST API 명세, 파일별 역할, 인증/CSRF·AI 검증 흐름 |
| [FRONTEND_INTEGRATION.md](FRONTEND_INTEGRATION.md) | Vue 3 라우팅, 화면별 API 연동, 비교 디자인 유지 원칙 |
| [DB_SCHEMA.md](DB_SCHEMA.md) | Supabase PostgreSQL 운영 테이블(`001`~`010`), RLS·TLS 보안 및 복구 가이드 |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | 듀얼 테마 및 `/compare` 비교 화면 기존 팀 디자인 보존 기준 *(필수 보존)* |
| [DECISIONS.md](DECISIONS.md) | 주요 기술·운영 의사결정(ADR) 누적 기록 |
| [TEST_PLAN.md](TEST_PLAN.md) | 기능별 테스트 명세 및 추천 품질 평가 기준 |

---

## 2. 데이터 · 가격 · 성능 · 추천 알고리즘

| 문서 | 역할 |
|---|---|
| [DEVICE_DATA_MANAGEMENT.md](DEVICE_DATA_MANAGEMENT.md) | 6개 제품군 DB·실측 성능·가격 정책(24h 신선도·이력 보존)·다나와 자동화 단일 기준서 |
| [CATALOG_FIELD_MAP.md](CATALOG_FIELD_MAP.md) | 6개 제품군 DB 컬럼·`JSONB`·추천/비교/업그레이드 엔진 매핑 기준 |
| [DATA_COLLECTION_GUIDE.md](DATA_COLLECTION_GUIDE.md) | 조원용 6개 제품군 데이터 수집 규격, CSV 템플릿(`templates/`), Import 절차 |
| [PERFORMANCE_DATA_SPEC.md](PERFORMANCE_DATA_SPEC.md) | 전 제품군 실측 벤치마크 지표·단위·`protocol_key` 입력 규격 |
| [GAME_REQUIREMENTS_GUIDE.md](GAME_REQUIREMENTS_GUIDE.md) | 게임 최소·권장·상급 요구사양(`003`) 입력·버전 관리 가이드 |
| [ALGORITHM_MODIFY.md](ALGORITHM_MODIFY.md) | 자연어 파싱·4단계 소비 성향·25축 필터·우선순위 랭킹·엔진 리팩토링 기준 |
| [PRICE_COLLECTION_PLAN.md](PRICE_COLLECTION_PLAN.md) | *(초기 설계 이력)* 초기 가격·실측 수집 계획서 (현행 운영 기준은 `DEVICE_DATA_MANAGEMENT.md` 참조) |

---

## 3. 조립 PC (`PC-FIT`)

| 문서 | 역할 |
|---|---|
| [PC_FIT_IMPLEMENTATION_SUMMARY.md](PC_FIT_IMPLEMENTATION_SUMMARY.md) | 조립 PC(`/pc`, `/api/pc/*`) 8부품 추천·12대 호환성·2단계 비동기 AI 리포트·DB 스키마(`006`) 종합 정리 |

---

## 4. 커뮤니티 · IT 뉴스 · 관리자

| 문서 | 역할 |
|---|---|
| [CONTENT_STORAGE.md](CONTENT_STORAGE.md) | 커뮤니티·뉴스·공지·관리자 메뉴·후보 검수의 Supabase PostgreSQL 저장 및 정책 |
| [ADMIN_CONTENT_INTEGRATION.md](ADMIN_CONTENT_INTEGRATION.md) | 관리자 대시보드(`/admin`) 통합 범위, 권한 경계 및 운영 점검 기록 |
| [COMMUNITY_DETAILS.md](COMMUNITY_DETAILS.md) | 커뮤니티 작성자 가명, 조회수/추천 중복 방지, 관련 기기 태그(`007`) |
| [COMMUNITY_COMMENTS.md](COMMUNITY_COMMENTS.md) | 게시글별 댓글 익명 번호(`익명 1..N` / `작성자`) 및 보유 기기 연동(`008`) |
| [COMMUNITY_PHOTOS.md](COMMUNITY_PHOTOS.md) | 커뮤니티 사진 첨부(`010`, Supabase Storage 비공개 버킷, `upload_ready: true` 검증) |
| [NEWS_IMPLEMENTATION.md](NEWS_IMPLEMENTATION.md) | IT 뉴스(`009`) 메타데이터, 헤드라인 카드 스택, CC0 자료사진 출처·라이선스 |
