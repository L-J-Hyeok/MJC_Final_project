# PC-FIT 3단계 고도화 기획서 (UX 속도 · 시각화 · 비교 · 가격 자동화)

> 작성일: 2026-11-22 | 대상 저장소: `기기로움 (Kikirowum)` | 범위: `/pc` 조립 PC 맞춤 견적 3단계 고도화

---

## 1. 기획 배경 및 목표

2단계까지 완료된 PC-FIT은 **Supabase DB 4개 테이블 연동(340개 부품 · 271개 벤치마크 · 196개 다나와 참고가)**, **12대 호환성 검사**, **Gemini 자연어 분석 및 AI 피드백 리포트**, **내 저장 견적함(`pc_builds`)**까지 핵심 기능을 모두 갖추었습니다.

3단계 고도화는 **"사용자가 체감하는 완성도와 발표·시연 설득력"**을 한 단계 더 끌어올리는 데 집중합니다.

| 목표 영역 | 현재 상태 | 3단계 완료 후 목표 |
|---|---|---|
| **체감 응답 속도** | 8부품 계산(50ms) + Gemini 리포트(2~4초)를 한 번에 대기 | **0.1초 만에 8부품 견적·다나와 가격 먼저 표시** + AI 리포트 비동기 스트림/교체 |
| **시각적 설득력** | 텍스트 위주로 총액과 부품 나열 | **부품군별 예산 배분 바 차트** + 용도별 적정 GPU/CPU 비중 진단 표시 |
| **견적 비교 경험** | 저장 견적을 하나씩 불러와 확인 | `내 저장 견적함`에서 **2개 견적을 체크해 나란히 스펙·가격·전력 비교** |
| **가격 유지보수** | 동기화·DB 적재 스크립트를 개별 실행 | **`npm run pc:sync` 원클릭 명령**으로 다나와 최신가 → Supabase 자동 반영 |

---

## 2. Feature 1 — 2단계 비동기 AI 피드백 리포트 (체감 속도 개선)

### 2-1. 아키텍처 흐름

```mermaid
sequenceDiagram
  actor U as 사용자 (/pc)
  participant FE as PcBuilderView.vue
  participant API as Express (/api/pc/*)
  participant ENG as pc/engine.js (~50ms)
  participant AI as Gemini AI (2~4s)

  U->>FE: "맞춤 8부품 견적 산출" 클릭
  FE->>API: POST /api/pc/builds/recommend { ..., defer_ai_report: true }
  API->>ENG: 2-Stage Beam Search + 12대 호환성
  ENG-->>API: 확정 Top-3 견적 (기본 요약 포함)
  API-->>FE: 200 OK (~80ms) { builds, ai_report_meta: { status: "pending" } }
  FE->>U: 8부품 · 다나와 이미지/가격/링크 즉시 렌더링 + AI 리포트 영역 로딩 스켈레톤

  FE->>API: POST /api/pc/builds/explain { constraints, builds } (백그라운드)
  API->>AI: explainPcBuilds() + validatePcAiExplanation()
  AI-->>API: 검증된 Gemini 피드백 리포트
  API-->>FE: 200 OK { reports, ai_report_meta: { provider: "gemini", status: "ready" } }
  FE->>U: 스켈레톤 → Gemini AI 피드백 리포트 부드럽게 교체
```

### 2-2. 백엔드 계약
- **`POST /api/pc/builds/recommend`** (기존 계약 100% 하위 호환):
  - `req.body.defer_ai_report === true`일 때만 Gemini 설명 호출을 생략하고 서버 확정 Top-3 견적을 즉시 반환 (`ai_report_meta: { provider: 'pending', status: 'pending', validated: true }`).
  - `defer_ai_report`가 없거나 `false`면 기존과 동일하게 동기 방식으로 AI 리포트까지 함께 반환.
- **신규 `POST /api/pc/builds/explain`** (CSRF/Origin + Rate Limit 적용):
  - 입력: `{ constraints, part_ids_list }` 또는 서버 확정 `builds` 요약(단, **보안상 서버가 `part_ids`로 부품·가격·호환성을 재확인**한 뒤 Gemini에 전달하여 클라이언트 조작 차단).
  - 검증: `pcEngine.validatePcAiExplanation()` 통과 결과만 반환, 실패/타임아웃 시 안전 폴백 반환.

### 2-3. 프론트엔드 UX
- 8부품 견적이 즉시 화면에 뜨면서 AI 리포트 카드에만 은은한 Shimmer 스켈레톤(`Gemini AI가 선택하신 조건에 맞춰 피드백 리포트를 작성 중입니다...`) 표시.
- 사용자가 다른 조건으로 재요청 시 `AbortController`로 이전 AI 설명 요청을 즉시 취소해 응답 꼬임(Race Condition) 방지.

---

## 3. Feature 2 — 예산 배분 시각화 차트 & 저장 견적 2개 나란히 비교

### 3-1. 예산 배분 바 차트 (외부 라이브러리 0개, 순수 CSS)
- 견적 카드 상단(AI 피드백 리포트 바로 아래)에 **4대 영역 예산 비중 스택 바** 표시:
  1. **그래픽카드 (GPU)** — 예: `49% (144만 원)`
  2. **CPU** — 예: `15% (43만 원)`
  3. **핵심 기판 · 메모리 · 저장장치 (보드+RAM+SSD)** — 예: `24% (70만 원)`
  4. **전력 · 쿨링 · 외함 (파워+쿨러+케이스)** — 예: `12% (34만 원)`
- **용도별 적정 배분 피드백 1줄**:
  - `gaming`: GPU 비중 `36~56%` → `"게이밍 정석 GPU 투자 비율(적정)"` 배지 표시
  - `work` / `coding_ai`: CPU+GPU+RAM 비중 `75%+` → `"작업·AI 연산 자원 집중 배분"` 배지 표시
  - `office`: 내장그래픽 기반 균형 배분 안내

### 3-2. 저장 견적 2개 나란히 비교 (`내 저장 견적함` 탭)
- **UX 흐름**:
  1. `내 저장 견적함` 각 카드 좌상단에 `비교 선택` 체크박스 추가 (최대 2개 선택)
  2. 2개가 선택되면 상단에 **`선택한 2개 견적 나란히 비교하기`** 버튼 활성화
  3. 클릭 시 비교 모달/패널 오픈:
     - **헤더**: 견적 A vs 견적 B (제목, 등급, 현재 다나와 참고가 합계 및 가격 차이 `±N원`)
     - **핵심 지표 비교**: 예상 피크 전력(W), CPU·GPU 병목 상태, 12대 호환성 통과 여부
     - **8부품 1:1 비교표**: CPU / GPU / 메인보드 / RAM / SSD / 파워 / 쿨러 / 케이스 모델명 + 단가 비교 (서로 다른 부품 행은 하이라이트)
     - **원클릭 적용**: `견적 A 불러오기` / `견적 B 불러오기` 버튼

---

## 4. Feature 3 — 다나와 가격 원클릭 동기화 파이프라인

### 4-1. `backend/package.json` 스크립트 추가
- `npm run pc:sync`: 누락/만료 중심 보강 동기화 + Supabase DB 멱등 업서트
  ```json
  "pc:sync": "node scripts/sync-pc-danawa-prices.js --only-missing && node scripts/import-pc-catalog-postgres.js",
  "pc:sync:full": "node scripts/sync-pc-danawa-prices.js && node scripts/import-pc-catalog-postgres.js"
  ```
- **효과**:
  - 발표 전날 또는 주 1회 명령 한 번으로 다나와 최신 참고가·이미지를 Supabase `pc_part_price_observations`에 적재
  - 기존 유효 가격은 매칭 실패 시에도 `retained_observation: true`로 보존([DEVICE_DATA_MANAGEMENT.md](DEVICE_DATA_MANAGEMENT.md) 준수)
  - `내 저장 견적함`의 **"저장 당시 vs 현재가 변동"** 배지가 실제 시세 변동을 반영

---

## 5. 향후 확장 로드맵 (Phase 4 참고)
- **Supabase `pgvector` 감성·후기 하이브리드 검색**:
  - 추상적 취향(`"책상 위가 예쁜 미니멀 화이트 어항 PC"`)을 임베딩으로 1차 후보 가중치에 반영하고, 최종 확정과 12대 호환성은 기존 서버 결정적 엔진이 100% 보장하는 구조로 확장 가능.

---

## 6. 파일별 변경 계획

| 영역 | 파일 | 변경 내용 |
|---|---|---|
| Backend API | `backend/routes/pc.js` | `POST /builds/recommend`에 `defer_ai_report` 옵션 추가 + 신규 `POST /builds/explain` 엔드포인트 |
| Backend Scripts | `backend/package.json` | `pc:sync`, `pc:sync:full` 원클릭 동기화 명령 추가 |
| Frontend API | `front/src/api/pc.js` | `explainPcBuilds()` 래퍼 추가 |
| Frontend UI | `front/src/views/PcBuilderView.vue` | 2단계 비동기 AI 리포트 로딩 + `AbortController` + 예산 배분 스택 바 차트 + 저장 견적 2개 나란히 비교 모달 |
| Tests | `backend/test/pc-routes.integration.test.js`, `front/test/pc-builder-ui.test.cjs` | `defer_ai_report` + `/builds/explain` 통합 테스트 + 예산 바 차트 & 2개 비교 UI 테스트 추가 |

---

## 7. 검증 기준 (Definition of Done)
- [ ] `POST /api/pc/builds/recommend` (`defer_ai_report: true`) 응답 시간 `< 150ms` 확인 및 기존 동기 호출 하위 호환 유지
- [ ] `POST /api/pc/builds/explain`에서 서버 재검증 + `validatePcAiExplanation` 통과 및 실패 시 안전 폴백 확인
- [ ] 예산 배분 4대 영역 합계 = 100%, 8부품 교체(`swap`) 시 차트 실시간 갱신 확인
- [ ] 저장 견적 2개 선택 → 나란히 비교 모달에서 가격 차이·8부품 비교·불러오기 정상 동작 확인
- [ ] 기존 스마트폰·5개 제품군 + PC-FIT 전체 자동 테스트 100% 통과
