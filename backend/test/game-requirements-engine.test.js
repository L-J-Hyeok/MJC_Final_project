'use strict';

process.env.AI_PROVIDER = 'mock';

const test = require('node:test');
const assert = require('node:assert/strict');

const gameReq = require('../services/game-requirements');
const nlParser = require('../services/nl-parser');
const aiAdapter = require('../services/ai-adapter');
const validator = require('../services/recommendation-validator');
const smartphoneCatalog = require('../services/smartphone-catalog');
const ranker = require('../services/recommendation-ranker');
const catalogEngine = require('../services/catalog-recommendation-engine');

// 테스트용 샘플 게임 번들 (공식 사양 구조 기준)
const CYBERPUNK_BUNDLE = {
  slug: 'cyberpunk-2077',
  official_title: 'Cyberpunk 2077',
  title_ko: '사이버펑크 2077',
  release_status: 'released',
  platforms_supported: ['windows'],
  verification_status: 'verified',
  requirements: [
    {
      os_family: 'windows',
      tier: 'minimum',
      spec_version: '2.0',
      verification_status: 'verified',
      ram_mb: 12288,
      storage_mb: 71680,
      vram_mb: 6144,
      gpu_raw: 'GeForce GTX 1060 6GB or Radeon RX 570',
      gpu_alternatives: [{ vendor: 'NVIDIA', model: 'GeForce GTX 1060 6GB' }],
      target_fps: 30,
      source_name: 'CD PROJEKT RED Support',
      source_url: 'https://support.cdprojektred.com/en/cyberpunk/pc/sp-technical/issue/1556/cyberpunk-2077-system-requirements',
      checked_on: '2026-11-19'
    },
    {
      os_family: 'windows',
      tier: 'recommended',
      spec_version: '2.0',
      verification_status: 'verified',
      ram_mb: 16384,
      storage_mb: 71680,
      vram_mb: 8192,
      gpu_raw: 'GeForce RTX 2060 SUPER or Radeon RX 5700 XT',
      gpu_alternatives: [{ vendor: 'NVIDIA', model: 'GeForce RTX 2060 SUPER' }],
      target_fps: 60,
      source_name: 'CD PROJEKT RED Support',
      source_url: 'https://support.cdprojektred.com/en/cyberpunk/pc/sp-technical/issue/1556/cyberpunk-2077-system-requirements',
      checked_on: '2026-11-19'
    }
  ]
};

const VALORANT_BUNDLE = {
  slug: 'valorant',
  official_title: 'VALORANT',
  title_ko: '발로란트',
  release_status: 'released',
  platforms_supported: ['windows'],
  verification_status: 'verified',
  requirements: [
    {
      os_family: 'windows',
      tier: 'minimum',
      verification_status: 'verified',
      ram_mb: 4096,
      storage_mb: 30720,
      vram_mb: 1024,
      gpu_raw: 'Intel HD 4000 / Radeon R5 200',
      target_fps: 30,
      source_name: 'Riot Games Support',
      source_url: 'https://support-valorant.riotgames.com/hc/en-us/articles/360044136134',
      checked_on: '2026-11-19'
    },
    {
      os_family: 'windows',
      tier: 'recommended',
      verification_status: 'verified',
      ram_mb: 4096,
      storage_mb: 30720,
      vram_mb: 1024,
      gpu_raw: 'Geforce GT 730 / Radeon R7 240',
      target_fps: 60,
      source_name: 'Riot Games Support',
      source_url: 'https://support-valorant.riotgames.com/hc/en-us/articles/360044136134',
      checked_on: '2026-11-19'
    },
    {
      os_family: 'windows',
      tier: 'high',
      verification_status: 'verified',
      ram_mb: 4096,
      storage_mb: 30720,
      vram_mb: 1024,
      gpu_raw: 'GTX 1050 Ti / Radeon R7 370',
      target_fps: 144,
      source_name: 'Riot Games Support',
      source_url: 'https://support-valorant.riotgames.com/hc/en-us/articles/360044136134',
      checked_on: '2026-11-19'
    }
  ]
};

const GENSHIN_MOBILE_BUNDLE = {
  slug: 'genshin-impact',
  official_title: 'Genshin Impact',
  title_ko: '원신',
  release_status: 'released',
  platforms_supported: ['windows', 'android', 'ios'],
  verification_status: 'verified',
  requirements: [
    {
      os_family: 'android',
      tier: 'minimum',
      verification_status: 'verified',
      ram_mb: 4096,
      storage_mb: 30720,
      supported_chipsets: ['Snapdragon 845', 'Snapdragon 8 Gen 3', 'Snapdragon 8 Elite'],
      source_name: 'HoYoverse Official',
      source_url: 'https://genshin.hoyoverse.com/',
      checked_on: '2026-11-19'
    },
    {
      os_family: 'android',
      tier: 'recommended',
      verification_status: 'verified',
      ram_mb: 8192,
      storage_mb: 61440,
      supported_chipsets: ['Snapdragon 8 Gen 3', 'Snapdragon 8 Elite'],
      source_name: 'HoYoverse Official',
      source_url: 'https://genshin.hoyoverse.com/',
      checked_on: '2026-11-19'
    },
    {
      os_family: 'ios',
      tier: 'recommended',
      verification_status: 'verified',
      ram_mb: 6144,
      storage_mb: 61440,
      supported_chipsets: ['Apple A17 Pro', 'Apple A18 Pro', 'Apple M4'],
      source_name: 'HoYoverse Official',
      source_url: 'https://genshin.hoyoverse.com/',
      checked_on: '2026-11-19'
    }
  ]
};

function makeLaptopCandidate(overrides = {}) {
  return {
    category: 'laptop',
    model_id: overrides.model_id || '101',
    sku_id: overrides.sku_id || '1001',
    sku_code: overrides.sku_code || 'LP-1001',
    brand: overrides.brand || 'ASUS',
    model_name: overrides.model_name || 'ASUS TUF Gaming',
    model_number: overrides.model_number || 'FX507',
    storage_gb: overrides.storage_gb ?? 512,
    ram_gb: overrides.ram_gb !== undefined ? overrides.ram_gb : 16,
    screen_inches: overrides.screen_inches ?? 15.6,
    refresh_hz: overrides.refresh_hz ?? 144,
    battery_wh: overrides.battery_wh ?? 76,
    weight_g: overrides.weight_g ?? 1950,
    options: {
      cpu: 'Intel Core i7-13620H',
      gpu: 'NVIDIA GeForce RTX 4060',
      ...(overrides.options || {})
    },
    specifications: {
      os: 'Windows 11 Home',
      cpu: 'Intel Core i7-13620H',
      gpu: 'NVIDIA GeForce RTX 4060',
      ...(overrides.specifications || {})
    },
    price: {
      observation_id: 1,
      amount_krw: overrides.amount_krw ?? 1500000,
      amount_minor: overrides.amount_krw ?? 1500000,
      currency: 'KRW',
      price_source: 'danawa_reference',
      price_label: '다나와 참고가',
      ...(overrides.price || {})
    },
    sources: []
  };
}

function makeSmartphoneCandidate(overrides = {}) {
  return {
    variant_id: overrides.variant_id || 'v1',
    smartphone_id: overrides.smartphone_id || 's1',
    brand: overrides.brand || 'samsung',
    brand_lower: (overrides.brand || 'samsung').toLowerCase(),
    os: overrides.os || 'android',
    model_name: overrides.model_name || 'Galaxy S25',
    domestic_model_number: overrides.domestic_model_number || 'SM-S931N',
    released_on_kr: overrides.released_on_kr || '2025-02-07',
    storage_gb: overrides.storage_gb ?? 256,
    ram_gb: overrides.ram_gb !== undefined ? overrides.ram_gb : 12,
    chipset: overrides.chipset || 'Snapdragon 8 Elite',
    screen_inches: overrides.screen_inches ?? 6.2,
    refresh_hz: overrides.refresh_hz ?? 120,
    battery_mah: overrides.battery_mah ?? 4000,
    weight_g: overrides.weight_g ?? 162,
    price: {
      observation_id: 10,
      total_krw: overrides.total_krw ?? 1150000,
      price_source: 'danawa_reference',
      ...(overrides.price || {})
    }
  };
}

test('자연어 게임 타이틀·티어 추출 및 플랫폼별 slug 분기', () => {
  const cp = gameReq.extractTargetGames('사이버펑크 2077 권장 사양 돌아가는 노트북 추천해줘', 'laptop');
  assert.deepEqual(cp.target_games, ['cyberpunk-2077']);
  assert.equal(cp.game_tier, 'recommended');

  const val = gameReq.extractTargetGames('발로란트 144fps 안정적으로 돌릴 노트북', 'laptop');
  assert.deepEqual(val.target_games, ['valorant']);
  assert.equal(val.game_tier, 'high');

  const genshinUltra = gameReq.extractTargetGames('원신 풀옵으로 돌릴 태블릿', 'tablet');
  assert.deepEqual(genshinUltra.target_games, ['genshin-impact']);
  assert.equal(genshinUltra.game_tier, 'ultra');

  const pubgLaptop = gameReq.extractTargetGames('배그 최소 사양 노트북', 'laptop');
  assert.deepEqual(pubgLaptop.target_games, ['pubg-battlegrounds']);
  assert.equal(pubgLaptop.game_tier, 'minimum');

  const pubgPhone = gameReq.extractTargetGames('배그 최소 사양 폰', 'smartphone');
  assert.deepEqual(pubgPhone.target_games, ['pubg-mobile']);
  assert.equal(pubgPhone.game_tier, 'minimum');

  // 롤체(TFT)는 league-of-legends로 오탐되지 않아야 함
  const tft = gameReq.extractTargetGames('롤체 가볍게 할 태블릿', 'tablet');
  assert.deepEqual(tft.target_games, ['teamfight-tactics']);
  assert.equal(tft.target_games.includes('league-of-legends'), false);

  // 게임 비선호 문장은 target_games 비어 있음
  const noGame = gameReq.extractTargetGames('게임 안 해 가벼운 문서용 노트북', 'laptop');
  assert.deepEqual(noGame.target_games, []);
  assert.equal(noGame.game_tier, null);

  // nl-parser가 게임 타이틀 언급 시 gaming 페르소나를 자동 활성화
  const persona = nlParser.detectImplicitPersonaScenarios('사이버펑크 2077 돌릴 노트북', 'laptop');
  assert.ok(persona.inferredUsages.includes('gaming'));
});

test('ai-adapter + recommendation-validator 파이프라인이 target_games/game_tier를 보존한다', async () => {
  const laptopText = '사이버펑크 2077 권장 사양 노트북 200만원 이하로 추천해줘';
  const laptopAnalysis = aiAdapter.mockAnalyze({
    purpose: 'purchase',
    text: laptopText,
    category: 'laptop'
  });
  const validatedLaptop = validator.validateAnalysisOutput(
    'purchase',
    laptopAnalysis.output,
    laptopText,
    'laptop'
  );
  assert.deepEqual(validatedLaptop.draft.soft.target_games, ['cyberpunk-2077']);
  assert.equal(validatedLaptop.draft.soft.game_tier, 'recommended');

  const phoneText = '원신 144fps 폰 130만원 이하';
  const phoneAnalysis = aiAdapter.mockAnalyze({
    purpose: 'purchase',
    text: phoneText,
    category: 'smartphone'
  });
  const validatedPhone = validator.validateAnalysisOutput(
    'purchase',
    phoneAnalysis.output,
    phoneText,
    'smartphone'
  );
  assert.deepEqual(validatedPhone.draft.soft.target_games, ['genshin-impact']);
  assert.equal(validatedPhone.draft.soft.game_tier, 'high');
});

test('발로란트(Windows 전용) 요청 시 macOS 노트북을 GAME_PLATFORM_UNSUPPORTED로 제외한다', () => {
  const macbook = makeLaptopCandidate({
    model_id: '201',
    sku_id: '2001',
    brand: 'Apple',
    model_name: 'MacBook Air 15 M3',
    ram_gb: 16,
    storage_gb: 512,
    weight_g: 1510,
    amount_krw: 1700000,
    options: { cpu: 'Apple M3', gpu: 'Apple M3 10-core GPU' },
    specifications: { os: 'macOS', cpu: 'Apple M3', gpu: 'Apple M3 10-core GPU' }
  });
  const winLaptop = makeLaptopCandidate({
    model_id: '202',
    sku_id: '2002',
    brand: 'ASUS',
    model_name: 'ASUS ROG Zephyrus',
    ram_gb: 16,
    storage_gb: 512,
    refresh_hz: 144,
    amount_krw: 1750000
  });

  const ranked = catalogEngine.rankCatalogCandidates({
    category: 'laptop',
    candidates: [macbook, winLaptop],
    profile: { common: { usages: ['gaming'] } },
    purchaseConditions: {
      hard: { budget_max_krw: 2000000 },
      soft: { target_games: ['valorant'], game_tier: 'high' }
    },
    gameRequirements: [VALORANT_BUNDLE]
  });

  assert.equal(ranked.ranked_candidates.length, 1);
  assert.equal(ranked.ranked_candidates[0].candidate.sku_id, '2002');
  assert.equal(ranked.excluded_candidates.length, 1);
  assert.equal(ranked.excluded_candidates[0].reason, 'GAME_PLATFORM_UNSUPPORTED');
  assert.equal(ranked.ranked_candidates[0].candidate.game_compatibility[0].status, 'meets_target_tier');

  // 모두 제외된 경우 완화 안내 문구에 게임 OS 미지원이 포함됨
  const allExcludedQuestions = catalogEngine.buildCatalogRelaxationQuestions(
    'laptop',
    { budget_max_krw: 2000000 },
    [{ sku_id: '2001', reason: 'GAME_PLATFORM_UNSUPPORTED' }]
  );
  assert.ok(allExcludedQuestions.some(q => q.includes('요청 게임 OS 미지원')));
});

test('사이버펑크 2077 권장 사양 노트북 추천 시 16GB+RTX 모델이 1순위가 되고 출처·요약이 포함된다', () => {
  const rtx16 = makeLaptopCandidate({
    model_id: '301',
    sku_id: '3001',
    model_name: 'Legion 5 RTX 4060',
    ram_gb: 16,
    storage_gb: 512,
    weight_g: 2100,
    amount_krw: 1550000,
    options: { cpu: 'Intel Core i7-13650HX', gpu: 'NVIDIA GeForce RTX 4060' },
    specifications: { os: 'Windows 11 Home', cpu: 'Intel Core i7-13650HX', gpu: 'NVIDIA GeForce RTX 4060' }
  });
  const igpu16 = makeLaptopCandidate({
    model_id: '302',
    sku_id: '3002',
    model_name: 'SlimBook 16 iGPU',
    ram_gb: 16,
    storage_gb: 512,
    weight_g: 1350,
    amount_krw: 1200000,
    options: { cpu: 'Intel Core Ultra 7 155H', gpu: 'Intel Arc Graphics (내장)' },
    specifications: { os: 'Windows 11 Home', cpu: 'Intel Core Ultra 7 155H', gpu: 'Intel Arc Graphics (내장)' }
  });
  const lowRam8 = makeLaptopCandidate({
    model_id: '303',
    sku_id: '3003',
    model_name: 'BudgetBook 8GB',
    ram_gb: 8,
    storage_gb: 256,
    weight_g: 1400,
    amount_krw: 900000,
    options: { cpu: 'Intel Core i5-1335U', gpu: 'Intel Iris Xe' },
    specifications: { os: 'Windows 11 Home', cpu: 'Intel Core i5-1335U', gpu: 'Intel Iris Xe' }
  });

  const ranked = catalogEngine.rankCatalogCandidates({
    category: 'laptop',
    candidates: [lowRam8, igpu16, rtx16],
    profile: { common: { usages: ['gaming'] } },
    purchaseConditions: {
      hard: { budget_max_krw: 2000000 },
      soft: { target_games: ['cyberpunk-2077'], game_tier: 'recommended' }
    },
    gameRequirements: [CYBERPUNK_BUNDLE]
  });

  assert.equal(ranked.ranked_candidates[0].candidate.sku_id, '3001');
  const topGame = ranked.ranked_candidates[0].candidate.game_compatibility[0];
  assert.equal(topGame.status, 'meets_recommended');
  assert.equal(topGame.source.source_name, 'CD PROJEKT RED Support');

  const lowEntry = ranked.ranked_candidates.find(e => e.candidate.sku_id === '3003');
  assert.equal(lowEntry.candidate.game_compatibility[0].status, 'below_minimum');

  const fallback = catalogEngine.buildCatalogFallbackRecommendationOutput(ranked, {
    profile_snapshot: { common: { usages: ['gaming'] } },
    purchase_conditions: { hard: { budget_max_krw: 2000000 }, soft: { target_games: ['cyberpunk-2077'] } }
  });
  assert.ok(fallback.items[0].pros.some(p => p.includes('사이버펑크 2077 공식 권장 사양 충족')));
});

test('비공개 RAM(null), unverified/unpublished, console_only를 정직하게 처리한다', () => {
  // Apple 기기의 ram_gb === null은 임의 추정하지 않고 unknown으로 처리
  const ipadUnknownRam = {
    category: 'tablet',
    brand: 'Apple',
    model_name: 'iPad Pro 13 M4',
    ram_gb: null,
    storage_gb: 256,
    specifications: { os: 'iPadOS', chipset: 'Apple M4' }
  };
  const ipadEval = gameReq.evaluateDeviceAgainstGame(ipadUnknownRam, 'tablet', GENSHIN_MOBILE_BUNDLE, 'recommended');
  assert.equal(ipadEval.checks.ram.status, 'unknown');
  assert.equal(ipadEval.checks.storage.status, 'pass');
  assert.equal(ipadEval.status, 'meets_recommended');
  assert.ok(ipadEval.cautions.some(c => c.includes('비공개 RAM')));

  // unverified / unpublished 게임은 추정하지 않고 score: null
  const unverifiedGame = {
    slug: 'gta-6',
    official_title: 'Grand Theft Auto VI',
    title_ko: 'GTA 6',
    release_status: 'upcoming',
    platforms_supported: ['windows'],
    verification_status: 'unpublished',
    requirements: []
  };
  const unverifiedEval = gameReq.evaluateDeviceAgainstGame(makeLaptopCandidate(), 'laptop', unverifiedGame, 'recommended');
  assert.equal(unverifiedEval.status, 'unverified_spec');
  assert.equal(unverifiedEval.score, null);

  // console_only 게임은 unsupported_platform
  const consoleOnlyGame = {
    slug: 'zelda-totk',
    official_title: 'The Legend of Zelda: Tears of the Kingdom',
    title_ko: '젤다의 전설 티어스 오브 더 킹덤',
    release_status: 'console_only',
    platforms_supported: ['switch'],
    verification_status: 'verified',
    requirements: []
  };
  const consoleEval = gameReq.evaluateDeviceAgainstGame(makeLaptopCandidate(), 'laptop', consoleOnlyGame, 'recommended');
  assert.equal(consoleEval.status, 'unsupported_platform');
  assert.equal(consoleEval.score, 0);
});

test('스마트폰 추천 엔진(recommendation-ranker) 원신 연동 및 미요청 시 기준 불변성', () => {
  const flagship = makeSmartphoneCandidate({
    variant_id: 'sp-1',
    smartphone_id: 's-1',
    model_name: 'Galaxy S25 Ultra',
    ram_gb: 12,
    storage_gb: 256,
    chipset: 'Snapdragon 8 Elite',
    total_krw: 1400000
  });
  const entryPhone = makeSmartphoneCandidate({
    variant_id: 'sp-2',
    smartphone_id: 's-2',
    model_name: 'Galaxy A16',
    ram_gb: 4,
    storage_gb: 64,
    chipset: 'Helio G99',
    total_krw: 350000
  });

  const withGame = ranker.rankSmartphoneCandidates({
    candidates: [entryPhone, flagship],
    profile: { common: { usages: ['gaming'] } },
    purchaseConditions: {
      hard: { budget_max_krw: 1500000 },
      soft: { target_games: ['genshin-impact'], game_tier: 'recommended' }
    },
    gameRequirements: [GENSHIN_MOBILE_BUNDLE]
  });
  assert.equal(withGame.ranked_candidates[0].candidate.variant_id, 'sp-1');
  assert.equal(withGame.ranked_candidates[0].candidate.game_compatibility[0].status, 'meets_recommended');
  const fallback = ranker.buildFallbackRecommendationOutput(withGame, {
    profile_snapshot: { common: { usages: ['gaming'] } },
    purchase_conditions: { hard: { budget_max_krw: 1500000 }, soft: { target_games: ['genshin-impact'] } }
  });
  assert.ok(fallback.items[0].pros.some(p => p.includes('원신 공식 권장 사양 충족')));

  // 게임 요구 사양이 비어 있을 때는 game_compatibility 필드가 추가되지 않으며 기존과 동일하게 동작
  const baseline = ranker.rankSmartphoneCandidates({
    candidates: [entryPhone, flagship],
    profile: { common: { usages: ['general'] } },
    purchaseConditions: { hard: { budget_max_krw: 1500000 }, soft: {} },
    gameRequirements: []
  });
  assert.equal(baseline.ranked_candidates[0].candidate.game_compatibility, undefined);
});

test('loadCurrentGameRequirements는 테이블 미존재(42P01/ER_NO_SUCH_TABLE) 시 안전하게 빈 배열을 반환하고 정상 행을 그룹핑한다', async () => {
  const missingPgDb = {
    async query() {
      const err = new Error('relation "public.games" does not exist');
      err.original = { code: '42P01' };
      throw err;
    }
  };
  const emptyResult = await gameReq.loadCurrentGameRequirements(missingPgDb, { slugs: ['cyberpunk-2077'] });
  assert.deepEqual(emptyResult, []);

  const mockDb = {
    async query() {
      return [
        {
          slug: 'valorant',
          official_title: 'VALORANT',
          title_ko: '발로란트',
          release_status: 'released',
          platforms_supported: ['windows'],
          game_verification_status: 'verified',
          os_family: 'windows',
          tier: 'recommended',
          verification_status: 'verified',
          ram_mb: 4096,
          storage_mb: 30720,
          source_name: 'Riot Games Support',
          source_url: 'https://support-valorant.riotgames.com/',
          checked_on: '2026-11-19'
        }
      ];
    }
  };
  const loaded = await gameReq.loadCurrentGameRequirements(mockDb, { slugs: ['valorant'] });
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].slug, 'valorant');
  assert.equal(loaded[0].requirements.length, 1);
  assert.equal(loaded[0].requirements[0].ram_mb, 4096);
});

test('입력 검증기(smartphone-catalog, catalog-recommendation-engine)가 target_games와 game_tier를 검증한다', () => {
  const spOk = smartphoneCatalog.validateCandidateInput({
    expected_profile_version: 1,
    hard: { budget_max_krw: 1200000, usages: ['gaming'] },
    soft: { target_games: ['genshin-impact'], game_tier: 'recommended' }
  });
  assert.deepEqual(spOk.soft.target_games, ['genshin-impact']);
  assert.equal(spOk.soft.game_tier, 'recommended');

  assert.throws(() => smartphoneCatalog.validateCandidateInput({
    expected_profile_version: 1,
    hard: { budget_max_krw: 1200000, usages: ['gaming'] },
    soft: { target_games: ['genshin-impact'], game_tier: 'extreme' }
  }), { code: 'INVALID_INPUT' });

  const catOk = catalogEngine.validateCatalogRecommendationInput({
    expected_profile_version: 1,
    hard: { budget_max_krw: 1800000, usages: ['gaming'] },
    soft: { target_games: ['cyberpunk-2077', 'valorant'], game_tier: 'high' }
  }, 'laptop');
  assert.deepEqual(catOk.soft.target_games, ['cyberpunk-2077', 'valorant']);
  assert.equal(catOk.soft.game_tier, 'high');

  assert.throws(() => catalogEngine.validateCatalogRecommendationInput({
    expected_profile_version: 1,
    hard: { budget_max_krw: 1800000, usages: ['gaming'] },
    soft: { target_games: ['INVALID SLUG!'] }
  }, 'laptop'), { code: 'INVALID_INPUT' });
});

test('003-game-requirements.sql 실제 스키마(gp.is_supported 기반 플랫폼), DB 25종 게임 slug 및 신형 칩셋 세대 호환을 지원한다', async () => {
  // 1. SQL에 존재하지 않는 g.platforms_supported를 조회하지 않고 gp.os_family/platform_is_supported로 플랫폼 집계
  let capturedSql = '';
  const schemaDb = {
    async query(sql) {
      capturedSql = sql;
      return [
        {
          slug: 'overwatch',
          official_title: 'Overwatch',
          title_ko: '오버워치',
          release_status: 'released',
          game_verification_status: 'verified',
          os_family: 'windows',
          platform_is_supported: true,
          tier: 'recommended',
          verification_status: 'verified',
          ram_mb: 8192,
          source_name: 'Blizzard Support',
          source_url: 'https://us.battle.net/support/',
          checked_on: '2026-11-19'
        },
        {
          slug: 'overwatch',
          official_title: 'Overwatch',
          title_ko: '오버워치',
          release_status: 'released',
          game_verification_status: 'verified',
          os_family: 'macos',
          platform_is_supported: false,
          tier: null
        }
      ];
    }
  };
  const ow = await gameReq.loadCurrentGameRequirements(schemaDb, { slugs: ['overwatch'] });
  assert.equal(capturedSql.includes('g.platforms_supported'), false);
  assert.deepEqual(ow[0].platforms_supported, ['windows']);

  // 2. DB 25종 기준 신규/교정 게임 slug 추출
  assert.deepEqual(gameReq.extractTargetGames('오버워치 144fps 노트북', 'laptop').target_games, ['overwatch']);
  assert.deepEqual(gameReq.extractTargetGames('붉은사막 권장 사양 노트북', 'laptop').target_games, ['crimson-desert']);
  assert.deepEqual(gameReq.extractTargetGames('스타크래프트 리마스터 노트북', 'laptop').target_games, ['starcraft-remastered']);
  assert.deepEqual(gameReq.extractTargetGames('승리의 여신 니케 폰 추천', 'smartphone').target_games, ['goddess-of-victory-nikke']);
  assert.deepEqual(gameReq.extractTargetGames('GTA 6 노트북', 'laptop').target_games, ['grand-theft-auto-vi']);

  // 3. 최소 기준 칩셋(Snapdragon 855, Apple A13) 대비 최신 세대(8 Elite, Apple A19) 통과 검증
  const s26Eval = gameReq.evaluateDeviceAgainstGame(
    makeSmartphoneCandidate({ os: 'android', brand: 'samsung', ram_gb: 12, storage_gb: 256, chipset: 'Snapdragon 8 Elite' }),
    'smartphone',
    {
      ...GENSHIN_MOBILE_BUNDLE,
      requirements: [
        { os_family: 'android', tier: 'recommended', verification_status: 'verified', ram_mb: 6144, storage_mb: 40960, supported_chipsets: ['Qualcomm Snapdragon 855'], source_name: 'HoYoverse', source_url: 'https://genshin.hoyoverse.com/', checked_on: '2026-11-19' }
      ]
    },
    'recommended'
  );
  assert.equal(s26Eval.checks.chipset.status, 'matched');

  const iphone17Eval = gameReq.evaluateDeviceAgainstGame(
    makeSmartphoneCandidate({ os: 'ios', brand: 'apple', ram_gb: null, storage_gb: 256, chipset: 'Apple A19' }),
    'smartphone',
    {
      ...GENSHIN_MOBILE_BUNDLE,
      requirements: [
        { os_family: 'ios', tier: 'recommended', verification_status: 'verified', ram_mb: 4096, storage_mb: 40960, supported_chipsets: ['Apple A13'], source_name: 'HoYoverse', source_url: 'https://genshin.hoyoverse.com/', checked_on: '2026-11-19' }
      ]
    },
    'recommended'
  );
  assert.equal(iphone17Eval.checks.chipset.status, 'matched');

  const y700Eval = gameReq.evaluateDeviceAgainstGame(
    { brand: 'lenovo', model_name: 'Legion Tab Y700', storage_gb: 256, ram_gb: 12, specifications: { os: 'Android 14', chipset: 'Snapdragon 8+ Gen 1 (4nm)' } },
    'tablet',
    {
      ...GENSHIN_MOBILE_BUNDLE,
      slug: 'wuthering-waves',
      requirements: [
        { os_family: 'android', tier: 'recommended', verification_status: 'verified', storage_mb: 12288, supported_chipsets: ['Qualcomm Snapdragon 8 Gen 1+', 'Qualcomm Snapdragon 8 Gen 2'], source_name: 'Kuro Games', source_url: 'https://wutheringwaves.kurogames.com/', checked_on: '2026-11-19' }
      ]
    },
    'recommended'
  );
  assert.equal(y700Eval.checks.chipset.status, 'matched');

  const s26UltraEval = gameReq.evaluateDeviceAgainstGame(
    makeSmartphoneCandidate({ os: 'android', brand: 'samsung', ram_gb: 12, storage_gb: 256, chipset: 'Snapdragon 8 Elite Gen 5 for Galaxy' }),
    'smartphone',
    {
      ...GENSHIN_MOBILE_BUNDLE,
      slug: 'wuthering-waves',
      requirements: [
        { os_family: 'android', tier: 'recommended', verification_status: 'verified', storage_mb: 12288, supported_chipsets: ['Qualcomm Snapdragon 8 Gen 3'], source_name: 'Kuro Games', source_url: 'https://wutheringwaves.kurogames.com/', checked_on: '2026-11-19' }
      ]
    },
    'recommended'
  );
  assert.equal(s26UltraEval.checks.chipset.status, 'matched');
});
