# 게임 최소·권장 사양 데이터 입력·관리 가이드

> 기준 마이그레이션: `backend/db/migrations/postgres/003-game-requirements.sql`  
> 적재 스크립트: `backend/scripts/import-game-requirements.js`  
> 기준 데이터셋: `backend/data/game-requirements-2026-11-19.json`

---

## 1. JSON 입력 규격 및 구조

최상위 객체는 `games` 배열을 포함합니다.

```json
{
  "schema_version": "game-requirements-dataset-v1",
  "checked_on": "YYYY-MM-DD",
  "games": [
    {
      "slug": "kebab-case-unique-slug",
      "requested_list_group": "pc | mobile | pc_and_mobile | separate",
      "official_title": "Official Game Title",
      "title_ko": "한글 게임명",
      "developer": "Developer Name",
      "publisher": "Publisher Name",
      "release_status": "released | console_only | upcoming | discontinued",
      "released_on": "YYYY-MM-DD | null",
      "platforms_supported": ["windows", "macos", "android", "ios"],
      "official_site_url": "https://...",
      "verification_status": "verified | partial | unverified | unpublished",
      "requirements": []
    }
  ]
}
```

---

## 2. 필수 필드 및 선택 필드

### 게임(`games`) 단위
- **필수**: `slug` (소문자 영숫자·하이픈), `requested_list_group`, `official_title`, `title_ko`, `release_status`, `verification_status`
- **선택**: `developer`, `publisher`, `released_on` (`YYYY-MM-DD`), `official_site_url` (`https://`), `requested_index`, `requested_title`, `notes`

### 요구 사양(`requirements[]`) 단위
- **필수**: `platform` (`windows|macos|android|ios|console`), `os_family` (`platform`과 반드시 일치), `tier` (`minimum|recommended|high|ultra`), `verification_status`, `source_priority` (`1~4`), `source_name`, `source_url` (`https://` 공식 링크), `checked_on` (`YYYY-MM-DD`), `spec_version` (미기재 시 `baseline-YYYY-MM-DD` 자동 부여)
- **선택 (미공개 시 반드시 `null`)**: `os_min_raw`, `os_min_version`, `architecture`, `cpu_raw`, `cpu_alternatives`, `gpu_raw`, `gpu_alternatives`, `ram_mb` (MB 정수), `ram_raw`, `vram_mb` (MB 정수), `storage_mb` (MB 정수), `storage_raw`, `ssd_required` (`true|false|null`), `graphics_api`, `supported_chipsets`, `supported_devices`, `target_resolution`, `target_fps`, `graphics_preset`, `extra_conditions`, `notes`

---

## 3. 공식 출처 및 데이터 정합성 작성 원칙

1. **출처 우선순위 (`source_priority`)**:
   - `1`: 개발사·배급사 공식 홈페이지 및 공식 패치 공지
   - `2`: 공식 고객지원 센터(Riot Support, Activision Support, Niantic Helpshift, Blizzard Support 등)
   - `3`: Steam 등 PC 공식 스토어 페이지
   - `4`: Apple App Store / Google Play 스토어 공식 목록
2. **추정·보간 금지**:
   - 비공식 블로그, 위키, APK 사이트 수치를 `verified`로 입력하지 않습니다.
   - 공식 최소·권장 사양이 없거나 RAM/저장공간이 미공개인 경우 임의 추정 대신 `null`을 유지합니다.
   - App Store의 **앱 다운로드 크기(App Size)**는 설치 여유 공간(`storage_mb`)에 넣지 않고 `extra_conditions` 또는 `notes`에만 참고 기재합니다.
3. **보류 규칙**:
   - `verification_status = 'unverified'` 또는 `'unpublished'` 항목에는 성능 수치를 입력하지 않으며, 적재 스크립트가 자동으로 `game_requirements` 삽입을 보류합니다.

---

## 4. CPU / GPU 대안 모델 및 티어 구분 방법

- **`cpu_alternatives` / `gpu_alternatives`**: 반드시 `{ "vendor": "...", "model": "..." }` 객체 배열로 기록합니다(선택적으로 `"note"` 포함).
  ```json
  "cpu_alternatives": [
    { "vendor": "Intel", "model": "Core i5-10400" },
    { "vendor": "AMD", "model": "Ryzen 5 3600" }
  ]
  ```
- **모바일 SoC**: `supported_chipsets` 문자열 배열(`["Qualcomm Snapdragon 855", "Apple A13"]`)을 함께 유지합니다.
- **티어(`tier`) 구분**:
  - `minimum`: 최소 구동 사양
  - `recommended`: 공식 권장(60 FPS / 표준 환경) 사양
  - `high` / `ultra`: 발로란트 144fps, 모던 워페어 4 4K RT처럼 공식 문서가 별도 상급 티어를 분리한 경우에만 사용

---

## 5. 게임 업데이트 시 사양 변경 이력 등록 방법

`game_requirements`는 `UNIQUE (platform_id, tier, spec_version)` 및 활성 행 부분 유니크 인덱스(`WHERE is_current = TRUE`)를 통해 버전을 관리합니다.

1. 기존 버전(`baseline-2026-11-19`)의 JSON/DB 행은 수정·삭제하지 않습니다.
2. 새 패치 사양이 공지되면 **새로운 `spec_version`**(예: `patch-14.23` 또는 `2027-03-update`)과 새 `checked_on`, 새 `source_url`을 부여해 적재합니다.
3. 적재 스크립트는 동일 `(platform_id, tier)`의 기존 `is_current = TRUE` 행을 `is_current = FALSE, superseded_at = CURRENT_TIMESTAMP(3)`로 전환한 뒤 신규 버전 행을 `is_current = TRUE`로 추가합니다.

---

## 6. Dry-run 및 실제 DB 등록·검증 명령

`backend` 디렉터리에서 실행합니다(민감한 DB 환경변수는 출력되지 않습니다).

```bash
# 1. 단위 테스트 및 JSON 규격 검증
node --test test/game-requirements-import.test.js

# 2. Dry-run (기본 모드, DB 쓰기 없음)
node scripts/import-game-requirements.js

# 3. 신규 테이블 마이그레이션 + 실제 Supabase INSERT 실행
node scripts/import-game-requirements.js --migrate --apply

# 4. 중복 실행 idempotency 재확인 (이미 등록된 버전은 모두 건너뜀)
node scripts/import-game-requirements.js --apply
```

### 오류 확인 및 복구 방법
- 스크립트는 단일 PostgreSQL 트랜잭션(`BEGIN ... COMMIT`)으로 동작하므로 검증·제약조건 오류 발생 시 자동 `ROLLBACK` 됩니다(부분 저장 없음).
- 오류 코드 예시: `INVALID_REQ_SOURCE_URL`, `UNVERIFIED_ROW_CONTAINS_SPECS`, `INVALID_CPU_ALT_ENTRY`, `PLATFORM_NOT_SUPPORTED_BY_GAME`.
- 오류 발생 시 로그에 출력된 `slug`와 필드 오류 코드를 기준으로 JSON을 수정한 뒤 Dry-run으로 먼저 재검증하고 `--apply`를 다시 실행합니다.

---

## 7. 백엔드 성능 평가 엔진 연동 쿼리 예시

현재 활성 사양(`is_current = TRUE`) 기준 조회 예시입니다.

```sql
-- 1) 특정 게임의 플랫폼별 현재 활성 최소·권장 사양 전체 조회
SELECT g.slug, g.title_ko, gp.os_family, gp.distribution_channel,
       gr.tier, gr.spec_version, gr.verification_status,
       gr.os_min_version, gr.cpu_raw, gr.cpu_alternatives,
       gr.gpu_raw, gr.gpu_alternatives,
       gr.ram_mb, gr.vram_mb, gr.storage_mb, gr.ssd_required,
       gr.supported_chipsets, gr.source_url, gr.checked_on
FROM public.games g
JOIN public.game_platforms gp ON gp.game_id = g.id
JOIN public.game_requirements gr ON gr.platform_id = gp.id AND gr.is_current = TRUE
WHERE g.slug = 'cyberpunk-2077'
ORDER BY gp.os_family, gr.tier;

-- 2) 보유 기기 RAM(예: 16GB = 16384MB) 기준 실행 가능한 Windows 게임 권장 사양 필터
SELECT g.slug, g.title_ko, gr.ram_mb, gr.storage_mb, gr.verification_status
FROM public.games g
JOIN public.game_platforms gp ON gp.game_id = g.id AND gp.os_family = 'windows'
JOIN public.game_requirements gr ON gr.platform_id = gp.id AND gr.is_current = TRUE
WHERE gr.tier = 'recommended'
  AND gr.ram_mb IS NOT NULL
  AND gr.ram_mb <= 16384
ORDER BY gr.ram_mb ASC, g.slug ASC;
```
