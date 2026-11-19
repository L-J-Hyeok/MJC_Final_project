# 기기로움 (Kikirowum) — 전 제품군 하드웨어 성능 데이터 입력 규격 (`PERFORMANCE_DATA_SPEC.md`)

> 작성일: 2026-11-19  
> 대상: 데이터 수집 담당자 · 백엔드 담당자  
> 관련 구현: `backend/db/migrations/postgres/004-catalog-performance-measurements.sql`, `backend/services/catalog-performance.js`, `backend/services/smartphone-performance.js`, `backend/services/catalog-comparison.js`

---

## 1. 저장 위치 및 스키마 구분

| 제품군 | 저장 테이블 | 식별 키 | 마이그레이션 |
|---|---|---|---|
| **스마트폰 (`smartphone`)** | `public.smartphone_performance_measurements` *(기존 테이블 재사용)* | `smartphone_id` (+ 선택 `variant_id`) | `001-supabase-schema.sql` (기적용) |
| **공통 카탈로그 5종 (`tablet`, `laptop`, `smartwatch`, `earbuds`, `speaker`)** | `public.catalog_performance_measurements` *(신규 테이블)* | `(category_code, model_id)` (+ 선택 `sku_id`) | `004-catalog-performance-measurements.sql` *(팀 합의 후 적용)* |

> **안전 장치**: `catalog_performance_measurements` 테이블이 아직 적용되지 않은 환경에서도 백엔드(`catalog-performance.js`)가 `42P01`/`ER_NO_SUCH_TABLE`을 감지해 빈 배열(`[]`)을 반환하므로 기존 추천·비교 기능에 영향이 없습니다.

---

## 2. 허용 성능 지표(`metric`) · 단위(`unit`) · 허용 범위

| `metric` | 허용 `unit` | 허용 범위 | 주요 대상 제품군 | 비고 |
|---|---|---|---|---|
| `cpu` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet, laptop | 종합 CPU 벤치마크 |
| `cpu_single` | `score` | `0 < v <= 1,000,000,000` | tablet, laptop | CPU 싱글코어 (Geekbench, Cinebench 등) |
| `cpu_multi` | `score` | `0 < v <= 1,000,000,000` | tablet, laptop | CPU 멀티코어 |
| `gpu` | `score`, `fps` | score `<= 1e9` / fps `<= 10,000` | smartphone, tablet, laptop | `graphics_api` 명시 권장 (`metal`, `vulkan`, `opencl`, `dx12`, `cuda`) |
| `sustained` | `score`, `fps` | score `<= 1e9` / fps `<= 10,000` | smartphone, tablet, laptop | 지속 성능·발열 스트레스 테스트 (`device_measured` 전용) |
| `battery_runtime` | `minutes` | `0 < v <= 43,200` (스마트폰 `<= 10,080`) | 전 제품군 | 분(minutes) 단위 통일, 동일 시험 조건 필수 |
| `anc_attenuation` | `db` | `0 < v <= 100` | earbuds | 평균 소음 감쇄량(dB) |
| `camera_photo` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet | 검증된 실측 사진 평가 점수 (`device_measured` 전용) |
| `camera_video` | `score` | `0 < v <= 1,000,000,000` | smartphone, tablet | 검증된 실측 동영상 평가 점수 (`device_measured` 전용) |

---

## 3. 비교 무결성 및 `protocol_key` 규칙

1. **실측(`device_measured`) vs 칩셋 참고(`chipset_reference`) 분리**
   - `evidence_kind`는 `'device_measured'` 또는 `'chipset_reference'`만 허용합니다.
   - `'chipset_reference'`는 `cpu`, `cpu_single`, `cpu_multi`, `gpu`에만 허용됩니다. (`sustained`, `battery_runtime`, `camera_*`, `anc_attenuation`은 기기별 실측만 가능)
2. **동일 `protocol_key`만 비교**
   - `protocol_key`는 아래 조합의 SHA-256 해시로 서버(`normalizeMeasurement`)가 자동 생성합니다:
     `[category_code, metric, unit, evidence_kind, graphics_api, method_name, method_version, test_conditions, device_settings, source_name]`
   - 서로 다른 벤치마크 버전(예: Geekbench 6.2 vs 6.3), 서로 다른 그래픽 API(예: Metal vs Vulkan), 서로 다른 시험 조건은 `protocol_key`가 달라지므로 **절대 혼합 비교되지 않습니다.**
3. **검증 및 공개 게이트**
   - `verification_status`는 기본 `'pending'`이며, 검토자 승인(`reviewed: true`, `'verified'`)된 레코드만 추천·업그레이드·기기 비교에 반영됩니다.
   - `source_url`은 자격정보 없는 `https://` URL만 허용되며, `checked_on >= measured_on` 및 미래 날짜 금지가 강제됩니다.
   - 등록 대상 모델(`catalog_models` / `smartphones`)과 SKU(`catalog_skus` / `smartphone_variants`)의 모델번호(`model_number` / `domestic_model_number`)가 DB와 정확히 일치해야 합니다.

---

## 4. 백엔드 반영 위치

| 반영 영역 | 모듈 | 반영 방식 |
|---|---|---|
| **AI 추천 랭킹** | `recommendation-ranker.js`, `catalog-recommendation-engine.js` | 후보 전체가 동일 `protocol_key` 보유 시 정규화 점수 블렌딩(노트북 `cpu_gpu`, 태블릿 `memory_storage`, 배터리·ANC). 일부만 보유 시 ±0.025 제한 보정(미측정 기기 임의 점수 생성 금지). |
| **업그레이드 판단** | `upgrade-advisor.js`, `catalog-upgrade-advisor.js` | 보유 기기와 후보가 동일 `protocol_key`의 `device_measured` 실측을 보유하고, 회귀 없이 +10% 이상 향상 시 객관적 개선(`REPLACE`) 근거로 인정. |
| **기기 비교 API** | `catalog-comparison.js` (`GET /api/catalog/:category/compare`) | **개인화 미적용**. 정형 사양 4분류 판정(`a_leads`/`b_leads`/`leader`/`tie`/`not_comparable`) + 동일 `protocol_key` 기반 `performance_comparisons` 반환. |

---

## 5. 데이터 입력 JSON 예시 (`catalog-performance.js` → `storeMeasurement`)

### 5.1 노트북 CPU 멀티코어 실측 예시
```json
{
  "category_code": "laptop",
  "model_id": "42",
  "sku_id": "105",
  "model_number": "16Z90SP-ED7HK",
  "metric": "cpu_multi",
  "unit": "score",
  "evidence_kind": "device_measured",
  "graphics_api": null,
  "method_name": "Cinebench R24",
  "method_version": "2024.1",
  "test_conditions": "AC power, 10-minute loop, 23C ambient",
  "device_settings": "Balanced power profile, Windows 11 24H2",
  "measured_value": 812,
  "source_name": "Notebookcheck",
  "source_url": "https://www.notebookcheck.net/example-review",
  "measured_on": "2025-03-10",
  "checked_on": "2026-11-19",
  "verification_status": "verified"
}
```

### 5.2 태블릿 GPU 실측 예시 (`graphics_api` 명시)
```json
{
  "category_code": "tablet",
  "model_id": "11",
  "sku_id": null,
  "model_number": "A3354",
  "metric": "gpu",
  "unit": "score",
  "evidence_kind": "device_measured",
  "graphics_api": "metal",
  "method_name": "Geekbench 6 GPU",
  "method_version": "6.3.0",
  "test_conditions": "Room temperature, battery >= 80%",
  "device_settings": "Default iPadOS settings",
  "measured_value": 24800,
  "source_name": "Geekbench Browser",
  "source_url": "https://browser.geekbench.com/v6/compute/example",
  "measured_on": "2025-04-01",
  "checked_on": "2026-11-19",
  "verification_status": "verified"
}
```
