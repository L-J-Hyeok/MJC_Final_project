# PC-FIT (조립 PC 맞춤 견적 · 호환성 · AI 리포트) 구현 및 검증 종합 정리

> 작성일: 2026-11-22 | 대상 경로: `/pc`, `/api/pc/*` | DB: 팀 공용 Supabase PostgreSQL

---

## 1. 핵심 요약

기존 플레이스홀더/로컬 JSON 단계였던 **조립 PC 추천(`/pc`)** 영역을 **Supabase DB 정식 연동 + 정밀 8부품 조합·12대 호환성 알고리즘 + Gemini AI 자연어 분석·비동기 피드백 리포트 + 내 저장 견적함(`pc_builds`) + 시각화(예산 배분 차트·게임 체감 게이지·2개 견적 나란히 비교)**까지 완결형으로 고도화했습니다.

- **기존 6개 제품군(스마트폰·태블릿·노트북·워치·이어폰·스피커) 무손상**: 기존 운영 테이블 29개 및 기존 API 계약 변경 없음 (회귀 테스트 **34/34 통과**)
- **PC-FIT 자동 테스트 & 실기 검증 완료**: 백엔드 **22/22**, 프론트 **4/4**, 실시간 Supabase 19개 시나리오 **19/19**, 브라우저 E2E **5/5** 모두 통과

---

## 2. Supabase DB 추가 및 데이터 파이프라인

### 2-1. 신규 추가 테이블 (4개 — [006-pc-catalog.sql](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/backend/db/migrations/postgres/006-pc-catalog.sql))

> 기존 운영 테이블 29개(`smartphones`, `catalog_*`, `users`, `recommendations`, `games` 등)는 일체 수정하지 않았습니다.

| 테이블명 | 역할 | 현재 적재 건수 | 비고 |
|---|---|---:|---|
| `public.pc_parts` | 8대 PC 부품 마스터 카탈로그 (`cpu`, `gpu`, `motherboard`, `ram`, `storage`, `psu`, `cooler`, `case`) | **340건** | `canonical_key`, `danawa_pcode` 유니크 제약, 12대 호환성 `specs_json` |
| `public.pc_part_benchmarks` | `protocol_key` 격리 실측 벤치마크 | **271건** | CPU 36종 · GPU 65종 검증 실측치 |
| `public.pc_part_price_observations` | 다나와 참고가 관측 이력 | **196건** | 24시간 TTL 이후에도 마지막 유효가 유지 정책 준수 |
| `public.pc_builds` | 로그인 사용자 저장 견적 스냅샷 | **0건** | 서버 가격·호환성 재검증 저장 (`user_id` FK) |

- **게임 공식 사양 연동**: 기존 Supabase `games`(25종) · `game_requirements`(65건) 테이블을 실시간 조회 (`data_source: {"parts": "supabase_db", "games": "supabase_db"}`)

### 2-2. 카탈로그 보강 & 원클릭 가격 동기화
- **국내 인기 부품 16종 추가** ([enrich-pc-korean-popular.js](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/backend/scripts/enrich-pc-korean-popular.js)): `RTX 5060`, `WD BLACK SN850X 1TB`, `KLEVV DDR4 듀얼채널`, `마이크로닉스/FSP/시소닉 80+ Gold ATX 3.1 파워`, `Thermalright/DeepCool 쿨러`, `darkFlash/3RSYS/잘만/NZXT 케이스` 등 다나와 실거래가·이미지 검증 모델 추가 (`324 → 340개`, 가격·이미지 보유 `121 → 196개`)
- **다나와 동기화 안전장치** ([sync-pc-danawa-prices.js](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/backend/scripts/sync-pc-danawa-prices.js)): 매칭 실패 시 기존 유효 가격 보존(`retained_observation: true`), 용량/규격/정격 일치 검증, 이상치 단가·중복 `pcode` 차단
- **원클릭 운영 명령** (`backend/package.json`):
  - `npm run pc:sync`: 누락 보강 동기화 + Supabase 멱등 업서트
  - `npm run pc:sync:full`: 전체 다나와 재동기화 + Supabase 멱등 업서트

---

## 3. 정밀 8부품 추천 · 호환성 · 가중치 알고리즘

### 3-1. 5단계 추천 파이프라인 ([backend/services/pc/engine.js](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/backend/services/pc/engine.js))

```mermaid
flowchart TD
  A["자연어 한 줄 요청 (Gemini / 규칙 폴백)\n또는 1~3단계 위자드 선택"] --> B["1단계: hard(필수) vs soft(선호) 정규화"]
  B --> C["2단계: 7차원 동적 가중치 산출\n(용도 × 소비성향 × 우선순위 순번 배율)"]
  C --> D["3단계: 2-Stage Beam Search (~140ms)\nStage 1: CPU×GPU×RAM×SSD 상위 40개 + 게임 사양 하드 필터\nStage 2: 보드×쿨러×파워×케이스 + 12대 물리·전력 호환성"]
  D --> E["4단계: 7차원 정규화 가중 합산 → Top-3 확정\n(내부 점수 제거, 호환 대안 부착)"]
  E --> F["5단계: 2단계 비동기 Gemini AI 피드백 리포트\n+ validatePcAiExplanation 변조 차단 검증"]
```

### 3-2. 7차원 동적 가중치
용도별 기본 가중치(`예산 적합`, `게이밍`, `작업/AI`, `병목 균형`, `발열/소음`, `업그레이드성`, `저장/메모리`)에 **소비 성향**(`budget_saver` / `value` / `balanced` / `premium`)과 **우선순위 순번 배율**(`[1.0, 0.72, 0.48, 0.35, 0.25]`)을 가산해 합이 `1.0`이 되도록 정규화합니다.

### 3-3. 12대 물리 · 전력 호환성 검사 (`checkBuildCompatibility`)
1. CPU ↔ 메인보드 소켓 일치 (`AM4`/`AM5`/`LGA1700`/`LGA1851`)
2. RAM ↔ 메인보드 메모리 규격 (`DDR4`/`DDR5`)
3. RAM 모듈 수·총 용량 ≤ 메인보드 슬롯·최대 용량
4. 쿨러 ↔ CPU 소켓 브래킷 지원
5. 쿨러 냉각 성능(TDP) ≥ CPU 기본/최대 전력
6. 파워 정격 용량 ≥ 시스템 피크 전력 × 안전계수 (`1.2x` 최소 / `1.45x` 권장)
7. GPU `12VHPWR` 포트 ↔ 파워 ATX 3.x 직결 지원
8. 케이스 ↔ 메인보드 폼팩터 (`ATX`/`mATX`/`ITX`)
9. GPU 길이(mm) · 슬롯 두께 ≤ 케이스 허용치
10. 공랭 쿨러 높이·RAM 간섭 / 수랭 라디에이터 규격 ↔ 케이스 지원
11. 파워 규격(`ATX`/`SFX`) · 길이 ≤ 케이스 파워 챔버
12. 화면 출력 경로(외장 GPU 없을 시 내장그래픽 필수) + M.2 슬롯

### 3-4. 보강된 전문가 조합 규칙 6종
1. **메인보드 등급·폼팩터 매칭**: 180만 원 이상 또는 중상급 CPU(`max_power_w ≥ 125W`)에 보급형(`H610`/`A520`/`A620`) 대신 중급 이상 전원부(`B650`/`B760`/`B850`/`Z790`) 우선, 비-ITX 요청 시 ATX/mATX 우선
2. **SSD 용량 현실화**: 150만 원 이상 또는 게임 선택 시 `1TB+` NVMe SSD 우선
3. **듀얼채널 RAM 우선**: `2x16GB` / `2x8GB` 듀얼채널 킷 별도 후보 보존 및 가산점
4. **게이밍 GPU 예산 배분**: 120만 원 이상 게이밍 PC에서 전체 예산의 `36~56%`를 GPU에 투자한 균형 조합 우대
5. **고예산 쿨러·파워 등급 매칭**: 220만 원+ 또는 고발열 CPU에 `220W+` 쿨러, 200만 원+에 Tier-A `80+ Gold ATX 3.1` 파워 우선
6. **AI/3D 작업용 현대 12GB+ VRAM GPU 우선**: 250만 원+ `coding_ai`/`3d_ai`에서 8GB 또는 구형 GPU 대신 `VRAM ≥ 12GB & 성능지수 ≥ 100` 우선

### 3-5. AI 역할 분리 및 변조 차단 (`AGENTS.md` §5.6 준수)
- **Gemini 담당**: 자연어 의도 해석(`analyzePcRequest`) + 확정 견적의 추천 이유·강점·체크 포인트·업그레이드 팁 리포트 생성(`explainPcBuilds`)
- **서버 검증기 (`validatePcAiExplanation`)**: AI가 서버가 확정한 `rank`, `total_reference_krw`, `part_ids`, `reason_codes`를 단 하나라도 변경하면 `AI_INVALID_RESULT`로 차단하고 서버 안전 리포트로 폴백

---

## 4. 구현된 기능 및 API 명세

### 4-1. 백엔드 API (`/api/pc/*` — [backend/routes/pc.js](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/backend/routes/pc.js))

| 엔드포인트 | 인증 / 보안 | 기능 |
|---|---|---|
| `GET /api/pc/parts` | 공개 | 8대 부품 검색·목록 조회 (`data_source` 포함) |
| `POST /api/pc/builds/recommend` | CSRF + Rate Limit | 자연어 분석(`interpreted_input`) + 8부품 Top-3 추천 (`defer_ai_report: true` 지원) |
| `POST /api/pc/builds/explain` | CSRF + Rate Limit | **신규** 2단계 비동기 Gemini AI 피드백 리포트 (서버 `part_ids` 재검증) |
| `POST /api/pc/builds/save` | 로그인(`401`) + CSRF + Rate Limit | **신규** 서버 가격·호환성 재검증 후 `pc_builds` 저장 (최대 20건) |
| `GET /api/pc/builds/saved` | 로그인(`401`) | **신규** 내 저장 견적 조회 + 저장 당시 vs 현재 다나와 참고가 변동·최신 스펙 보강 |
| `DELETE /api/pc/builds/saved/:id` | 로그인(`401`) + CSRF | **신규** 본인 소유 검증 후 저장 견적 삭제 |
| `POST /api/pc/builds/swap` | CSRF | 부품 `↓ 더 싸게 / ↑ 더 좋게` 실시간 교체 + 종속 부품 일괄 자동 호환 수정 |
| `POST /api/pc/compatibility` | CSRF | 12대 물리·전력 호환성 및 병목 단독 검사 |
| `POST /api/pc/compare` | CSRF | 동일 `protocol_key` 기반 2부품 실측 벤치마크·가격 비교 |
| `GET/POST /api/pc/owned/diagnosis` | GET 로그인 / POST CSRF | 보유 PC 부품 `KEEP / REPLACE / CLARIFY` 진단 및 KEEP 부품 유지 견적 연동 |

### 4-2. 프론트엔드 UX (`/pc` — [front/src/views/PcBuilderView.vue](file:///e:/MJC_Final_project-c47f585f784d0b42f2db7a5f52045ba6dc825709/front/src/views/PcBuilderView.vue))
- **자연어 한 줄 요청**: `Gemini AI 자연어 견적` 배지 + 원클릭 예시 칩 3종 + **"AI가 이렇게 이해했어요"** 배너 + 1~3단계 위자드 자동 반영
- **2단계 비동기 AI 피드백 리포트**: 8부품·다나와 가격·예산 차트 즉시 표시 후 백그라운드로 Gemini 리포트 로딩 (`AbortController`로 중복 요청 취소)
- **예산 배분 밸런스 바 차트**: GPU / CPU / 보드·RAM·SSD / 파워·쿨러·케이스 4대 영역 비중(%) 및 적정 배분 배지 (부품 교체 시 실시간 갱신)
- **게임 체감 게이지 바**: 선택한 게임별 공식 사양 대비 여유도를 색상 게이지(`매우 쾌적 · 고주사율 여유` ~ `사양 부족`)로 시각화
- **`no_match` / 예산 초과 대안 원클릭 재산출**: 티어 하향(`고사양(High)로 바로 다시 산출`), 예산 `+50만 원`, 예산 소폭 초과 대안 원클릭 적용
- **내 저장 견적함 & 공유**: `내 견적함에 저장`, `견적 요약 복사`, 저장 목록 가격 변동 배지, **2개 견적 나란히 비교 모달**, 원클릭 견적 불러오기

---

## 5. 변경 파일 목록

### 신규 생성 (5개)
- `backend/db/migrations/postgres/006-pc-catalog.sql`
- `backend/scripts/import-pc-catalog-postgres.js`
- `backend/scripts/enrich-pc-korean-popular.js`
- `docs/PC_FIT_PHASE3_PLAN.md`
- `docs/PC_FIT_IMPLEMENTATION_SUMMARY.md` *(본 문서)*

### 수정 · 보강 (13개)
- `backend/data/pc/pc-parts-catalog.json`
- `backend/scripts/sync-pc-danawa-prices.js`
- `backend/services/pc/engine.js`
- `backend/services/ai-adapter.js`
- `backend/routes/pc.js`
- `backend/package.json`
- `front/src/api/pc.js`
- `front/src/views/PcBuilderView.vue`
- `backend/test/pc-catalog-step1-2.test.js`
- `backend/test/pc-engine.test.js`
- `backend/test/pc-routes.integration.test.js`
- `front/test/pc-builder-ui.test.cjs`

---

## 6. 최종 검증 결과

| 검증 항목 | 결과 | 비고 |
|---|---|---|
| PC-FIT + 게임 사양 백엔드 테스트 | ✅ **22/22 통과** | `AI_PROVIDER=mock`, Mock DB 격리 (공용 DB 오염 0건) |
| 기존 스마트폰 · 5개 제품군 회귀 테스트 | ✅ **34/34 통과** | `recommendation`, `hybrid-recommendation`, `catalog-recommendation` |
| PC-FIT 프론트엔드 UI 테스트 & Vue 빌드 | ✅ **4/4 통과** | 경고 0건, Vue CLI `602ms` 컴파일 |
| 실시간 Supabase 19개 시나리오 검증 | ✅ **19/19 통과** | `data_source: supabase_db`, 12대 호환성·예산·다나와 링크 100% |
| 브라우저 E2E 실기 검증 (`/pc`) | ✅ **5/5 통과** | 자연어 AI, 비동기 Gemini 리포트, 예산 차트, 부품 교체, `no_match` 원클릭 복구, 콘솔 에러 0건 |
