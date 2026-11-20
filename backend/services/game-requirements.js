'use strict';

const { QueryTypes } = require('sequelize');
const { chipsetKey } = require('./chipset-performance');

// 게임 최소·권장·상급 사양 조회 및 기기 적합성 평가 엔진
// 기준 스키마: docs/GAME_REQUIREMENTS_GUIDE.md (public.games / public.game_platforms / public.game_requirements)

const TIERS = ['minimum', 'recommended', 'high', 'ultra'];
const TIER_ORDER = { minimum: 1, recommended: 2, high: 3, ultra: 4 };
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// 자연어 게임 타이틀/줄임말 -> 표준 slug 매핑
const GAME_ALIAS_RULES = [
  { slug: 'cyberpunk-2077', pcSlug: 'cyberpunk-2077', mobileSlug: null, rx: /사이버펑크(?:\s*2077)?|사펑|cyberpunk(?:\s*2077)?/i },
  { slug: 'valorant', pcSlug: 'valorant', mobileSlug: null, rx: /발로란트|(?<![가-힣])발로(?![가-힣])|\bvalorant\b/i },
  { slug: 'teamfight-tactics', pcSlug: 'teamfight-tactics', mobileSlug: 'teamfight-tactics', rx: /롤체|롤토체스|전략적\s*팀\s*전투|\btft\b/i },
  { slug: 'wild-rift', pcSlug: null, mobileSlug: 'wild-rift', rx: /와일드\s*리프트|롤\s*모바일|wild\s*rift/i },
  { slug: 'league-of-legends', pcSlug: 'league-of-legends', mobileSlug: null, rx: /리그\s*오브\s*레전드|(?<![가-힣])롤(?:\s*(?:게임|돌리|하|할|하려|용|추천|최소|권장|144|프레임))|\blol\b/i },
  { slug: 'pubg-battlegrounds', pcSlug: 'pubg-battlegrounds', mobileSlug: 'pubg-mobile', rx: /배틀그라운드|배그|\bpubg\b/i },
  { slug: 'genshin-impact', pcSlug: 'genshin-impact', mobileSlug: 'genshin-impact', rx: /원신|genshin(?:\s*impact)?/i },
  { slug: 'honkai-star-rail', pcSlug: 'honkai-star-rail', mobileSlug: 'honkai-star-rail', rx: /붕괴\s*[:·]?\s*스타레일|스타레일|붕괴|honkai\s*star\s*rail/i },
  { slug: 'wuthering-waves', pcSlug: 'wuthering-waves', mobileSlug: 'wuthering-waves', rx: /(?<![가-힣])명조(?![가-힣])|wuthering\s*waves/i },
  { slug: 'zenless-zone-zero', pcSlug: 'zenless-zone-zero', mobileSlug: 'zenless-zone-zero', rx: /젠레스(?:\s*존\s*제로)?|zenless\s*zone\s*zero/i },
  { slug: 'overwatch', pcSlug: 'overwatch', mobileSlug: null, rx: /오버워치(?:\s*2)?|옵치|overwatch(?:\s*2)?/i },
  { slug: 'diablo-4', pcSlug: 'diablo-4', mobileSlug: null, rx: /디아블로(?:\s*4|IV)?|\bdiablo\b/i },
  { slug: 'monster-hunter-wilds', pcSlug: 'monster-hunter-wilds', mobileSlug: null, rx: /몬스터\s*헌터|몬헌|monster\s*hunter/i },
  { slug: 'lost-ark', pcSlug: 'lost-ark', mobileSlug: null, rx: /로스트\s*아크|(?<![가-힣])로아(?:\s*(?:하|할|돌리|용|게임|권장|최소))|lost\s*ark/i },
  { slug: 'maplestory', pcSlug: 'maplestory', mobileSlug: 'maplestory-m', rx: /메이플\s*스토리|메이플|maplestory/i },
  { slug: 'fc-online', pcSlug: 'fc-online', mobileSlug: 'fc-mobile', rx: /피파\s*온라인|FC\s*온라인|피온|\bfc\s*online\b/i },
  { slug: 'minecraft', pcSlug: 'minecraft', mobileSlug: 'minecraft', rx: /마인크래프트|(?<![가-힣])마크(?:\s*(?:하|할|돌리|용|게임))|\bminecraft\b/i },
  { slug: 'roblox', pcSlug: 'roblox', mobileSlug: 'roblox', rx: /로블록스|\broblox\b/i },
  { slug: 'elden-ring', pcSlug: 'elden-ring', mobileSlug: null, rx: /엘든\s*링|elden\s*ring/i },
  { slug: 'baldurs-gate-3', pcSlug: 'baldurs-gate-3', mobileSlug: null, rx: /발더스\s*게이트(?:\s*3)?|baldur'?s\s*gate/i },
  { slug: 'gta-5', pcSlug: 'gta-5', mobileSlug: null, rx: /GTA\s*5|그타\s*5|grand\s*theft\s*auto\s*(?:v|5)/i },
  { slug: 'grand-theft-auto-vi', pcSlug: 'grand-theft-auto-vi', mobileSlug: 'grand-theft-auto-vi', rx: /GTA\s*(?:6|VI)|그타\s*6|grand\s*theft\s*auto\s*(?:vi|6)/i },
  { slug: 'crimson-desert', pcSlug: 'crimson-desert', mobileSlug: null, rx: /붉은\s*사막|crimson\s*desert/i },
  { slug: 'dokkaebi-world', pcSlug: 'dokkaebi-world', mobileSlug: 'dokkaebi-world', rx: /도깨비|dokkaebi/i },
  { slug: 'call-of-duty-modern-warfare-4', pcSlug: 'call-of-duty-modern-warfare-4', mobileSlug: null, rx: /콜\s*오브\s*듀티|모던\s*워페어|call\s*of\s*duty/i },
  { slug: 'starcraft-remastered', pcSlug: 'starcraft-remastered', mobileSlug: null, rx: /스타크래프트|(?<![가-힣])스타\s*(?:리마스터|크래프트|돌리|할|하)|starcraft/i },
  { slug: 'sudden-attack', pcSlug: 'sudden-attack', mobileSlug: null, rx: /서든어택|(?<![가-힣])서든(?![가-힣])|sudden\s*attack/i },
  { slug: 'goddess-of-victory-nikke', pcSlug: null, mobileSlug: 'goddess-of-victory-nikke', rx: /승리의\s*여신\s*[:·]?\s*니케|(?<![가-힣])니케(?![가-힣])|nikke/i },
  { slug: 'brawl-stars', pcSlug: null, mobileSlug: 'brawl-stars', rx: /브롤\s*스타즈|브롤/i },
  { slug: 'block-blast', pcSlug: null, mobileSlug: 'block-blast', rx: /블록\s*블라스트|block\s*blast/i },
  { slug: 'royal-match', pcSlug: null, mobileSlug: 'royal-match', rx: /로얄\s*매치|royal\s*match/i },
  { slug: 'cookie-run-kingdom', pcSlug: null, mobileSlug: 'cookie-run-kingdom', rx: /쿠키런\s*킹덤|쿠키런/i },
  { slug: 'pokemon-go', pcSlug: null, mobileSlug: 'pokemon-go', rx: /포켓몬\s*고|pokemon\s*go/i }
];

function extractTargetGames(text, category = 'smartphone') {
  const t = String(text || '');
  const isMobileCat = category === 'smartphone' || category === 'tablet';
  const slugs = [];

  for (const rule of GAME_ALIAS_RULES) {
    if (rule.rx.test(t)) {
      const resolved = isMobileCat
        ? (rule.mobileSlug || rule.slug)
        : (rule.pcSlug || rule.slug);
      if (resolved && !slugs.includes(resolved)) {
        slugs.push(resolved);
      }
    }
  }

  let tier = null;
  if (slugs.length > 0) {
    if (/울트라|4K\s*RT|레이\s*트레이싱|풀옵|최고\s*옵션|극옵/i.test(t)) tier = 'ultra';
    else if (/144\s*(?:fps|Hz|헤르츠)|고주사율|상옵|높음\s*옵션|하이\s*옵션/i.test(t)) tier = 'high';
    else if (/최소\s*사양|돌아가기만|구동만|켜지기만/i.test(t)) tier = 'minimum';
    else tier = 'recommended';
  }

  return {
    target_games: slugs.slice(0, 5),
    game_tier: tier
  };
}

function parseJsonField(val, fallback) {
  if (val == null) return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch (_) { return fallback; }
  }
  return val;
}

// 가이드 §7 스키마 기준 DB 조회 결과를 게임 단위 번들 배열로 그룹핑
function groupRequirementRows(rows) {
  const bySlug = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !row.slug) continue;
    const slug = String(row.slug).trim().toLowerCase();
    let bundle = bySlug.get(slug);
    if (!bundle) {
      const supported = parseJsonField(row.platforms_supported, []);
      bundle = {
        slug,
        official_title: row.official_title || slug,
        title_ko: row.title_ko || row.official_title || slug,
        release_status: row.release_status || 'released',
        platforms_supported: Array.isArray(supported)
          ? [...new Set(supported.map(p => String(p).trim().toLowerCase()))]
          : [],
        verification_status: row.game_verification_status || row.verification_status || 'unverified',
        requirements: []
      };
      bySlug.set(slug, bundle);
    }
    if (row.os_family && row.platform_is_supported !== false) {
      const osNorm = String(row.os_family).trim().toLowerCase();
      if (osNorm && !bundle.platforms_supported.includes(osNorm)) {
        bundle.platforms_supported.push(osNorm);
      }
    }
    if (row.os_family && row.tier) {
      bundle.requirements.push({
        os_family: String(row.os_family).trim().toLowerCase(),
        distribution_channel: row.distribution_channel || null,
        tier: String(row.tier).trim().toLowerCase(),
        spec_version: row.spec_version || null,
        verification_status: row.verification_status || 'unverified',
        os_min_raw: row.os_min_raw || null,
        os_min_version: row.os_min_version || null,
        architecture: row.architecture || null,
        cpu_raw: row.cpu_raw || null,
        cpu_alternatives: parseJsonField(row.cpu_alternatives, []),
        gpu_raw: row.gpu_raw || null,
        gpu_alternatives: parseJsonField(row.gpu_alternatives, []),
        ram_mb: row.ram_mb != null ? Number(row.ram_mb) : null,
        ram_raw: row.ram_raw || null,
        vram_mb: row.vram_mb != null ? Number(row.vram_mb) : null,
        storage_mb: row.storage_mb != null ? Number(row.storage_mb) : null,
        storage_raw: row.storage_raw || null,
        ssd_required: row.ssd_required == null ? null : Boolean(row.ssd_required),
        graphics_api: row.graphics_api || null,
        supported_chipsets: parseJsonField(row.supported_chipsets, []),
        supported_devices: parseJsonField(row.supported_devices, []),
        target_resolution: row.target_resolution || null,
        target_fps: row.target_fps != null ? Number(row.target_fps) : null,
        graphics_preset: row.graphics_preset || null,
        extra_conditions: row.extra_conditions || null,
        notes: row.notes || null,
        source_priority: row.source_priority != null ? Number(row.source_priority) : null,
        source_name: row.source_name || null,
        source_url: row.source_url || null,
        checked_on: row.checked_on || null
      });
    }
  }
  return [...bySlug.values()];
}

async function loadCurrentGameRequirements(db, { slugs = [] } = {}) {
  const cleanSlugs = [...new Set((Array.isArray(slugs) ? slugs : [])
    .map(s => typeof s === 'string' ? s.trim().toLowerCase() : '')
    .filter(s => s && SLUG_REGEX.test(s)))];
  if (!cleanSlugs.length || !db || typeof db.query !== 'function') return [];

  try {
    const rows = await db.query(`
      SELECT
        g.slug,
        g.official_title,
        g.title_ko,
        g.release_status,
        g.verification_status AS game_verification_status,
        gp.os_family,
        gp.is_supported AS platform_is_supported,
        gp.distribution_channel,
        gr.tier,
        gr.spec_version,
        gr.verification_status,
        gr.os_min_raw,
        gr.os_min_version,
        gr.architecture,
        gr.cpu_raw,
        gr.cpu_alternatives,
        gr.gpu_raw,
        gr.gpu_alternatives,
        gr.ram_mb,
        gr.ram_raw,
        gr.vram_mb,
        gr.storage_mb,
        gr.storage_raw,
        gr.ssd_required,
        gr.graphics_api,
        gr.supported_chipsets,
        gr.supported_devices,
        gr.target_resolution,
        gr.target_fps,
        gr.graphics_preset,
        gr.extra_conditions,
        gr.notes,
        gr.source_priority,
        gr.source_name,
        gr.source_url,
        gr.checked_on
      FROM public.games g
      LEFT JOIN public.game_platforms gp ON gp.game_id = g.id
      LEFT JOIN public.game_requirements gr ON gr.platform_id = gp.id AND gr.is_current = TRUE
      WHERE g.slug IN (:slugs)
      ORDER BY g.slug ASC, gp.os_family ASC, gr.tier ASC
    `, {
      replacements: { slugs: cleanSlugs },
      type: QueryTypes.SELECT
    });
    return groupRequirementRows(rows);
  } catch (error) {
    // 003-game-requirements.sql 미적용 환경에서도 기존 추천이 안전하게 동작하도록 빈 배열 반환
    const code = error?.original?.code || error?.code;
    if (['42P01', 'ER_NO_SUCH_TABLE', '42703'].includes(code)) return [];
    throw error;
  }
}

function resolveDeviceOsFamily(device, category) {
  const brandLower = String(device?.brand_lower || device?.brand || '').trim().toLowerCase();
  const rawOs = String(device?.os || device?.specifications?.os || '').trim().toLowerCase();
  if (category === 'smartphone') {
    if (rawOs === 'ios' || brandLower === 'apple') return 'ios';
    if (rawOs === 'android') return 'android';
    return null;
  }
  if (category === 'tablet') {
    if (/ipados|\bios\b/.test(rawOs) || brandLower === 'apple') return 'ios';
    if (/android|one\s*ui|zui/.test(rawOs) || ['samsung', 'lenovo'].includes(brandLower)) return 'android';
    return null;
  }
  if (category === 'laptop') {
    if (/macos/.test(rawOs) || brandLower === 'apple') return 'macos';
    if (/windows/.test(rawOs)) return 'windows';
    return null;
  }
  return null;
}

function requirementNeedsDiscreteGpu(req) {
  if (!req) return false;
  if (Number.isFinite(req.vram_mb) && req.vram_mb >= 4096) return true;
  const alts = Array.isArray(req.gpu_alternatives) ? req.gpu_alternatives : [];
  const texts = [
    req.gpu_raw || '',
    ...alts.map(a => (a && typeof a === 'object' ? `${a.vendor || ''} ${a.model || ''}` : String(a || '')))
  ].filter(Boolean);
  if (!texts.length) return false;
  const integratedPattern = /intel\s*(?:hd|uhd|iris)|radeon\s*vega|integrated|내장/i;
  if (texts.some(t => integratedPattern.test(t))) return false;
  const discretePattern = /\b(?:RTX|GTX|GeForce|Radeon\s*RX|Arc\s*A\d{3})\b/i;
  return texts.some(t => discretePattern.test(t));
}

function deviceHasDiscreteGpu(device) {
  const gpuStr = String(device?.options?.gpu || device?.specifications?.gpu || '');
  return /\b(?:NVIDIA|RTX|GTX|GeForce|Radeon\s*RX|Arc\s*A\d{3})\b/i.test(gpuStr);
}

function parseMobileChipTier(normChip) {
  const appleM = normChip.match(/apple\s+m(\d+)/i);
  if (appleM) return { family: 'apple', rank: 100 + Number(appleM[1]) };
  const appleA = normChip.match(/apple\s+a(\d+)/i);
  if (appleA) return { family: 'apple', rank: Number(appleA[1]) };
  const sdElite = normChip.match(/snapdragon\s+8\s+elite(?:\s+gen\s*(\d+))?/i);
  if (sdElite) return { family: 'snapdragon8', rank: 895 + (sdElite[1] ? Number(sdElite[1]) : 0) };
  const sdGen = normChip.match(/snapdragon\s+8(\s*s|\+)?\s+gen\s*(\d+)(\+)?/i);
  if (sdGen) {
    const plusBonus = (sdGen[1]?.includes('+') || sdGen[3]) ? 0.5 : 0;
    const sPenalty = /s/i.test(sdGen[1] || '') ? -0.5 : 0;
    return { family: 'snapdragon8', rank: 890 + Number(sdGen[2]) + plusBonus + sPenalty };
  }
  const sdNum = normChip.match(/snapdragon\s+(8\d{2}|7\d{2}|6\d{2})/i);
  if (sdNum) return { family: 'snapdragon8', rank: Number(sdNum[1]) };
  const dim = normChip.match(/dimensity\s+(\d{3,4})/i);
  if (dim) return { family: 'dimensity', rank: Number(dim[1]) };
  return null;
}

function checkChipsetListMatch(device, supportedChipsets) {
  if (!Array.isArray(supportedChipsets) || supportedChipsets.length === 0) return 'not_applicable';
  const rawChip = device?.chipset || device?.specifications?.chipset || device?.specifications?.cpu || null;
  if (!rawChip) return 'unknown';
  const normDevice = (chipsetKey(rawChip, device) || String(rawChip)).toLowerCase();
  const deviceTier = parseMobileChipTier(normDevice);
  const matched = supportedChipsets.some(entry => {
    if (typeof entry !== 'string' || !entry.trim()) return false;
    const normEntry = (chipsetKey(entry) || entry).toLowerCase();
    if (normDevice === normEntry || normDevice.includes(normEntry) || normEntry.includes(normDevice)) return true;
    if (deviceTier) {
      const entryTier = parseMobileChipTier(normEntry);
      if (entryTier && entryTier.family === deviceTier.family && deviceTier.rank >= entryTier.rank) return true;
    }
    return false;
  });
  return matched ? 'matched' : 'unmatched';
}

function evaluateSingleTier(device, category, req) {
  if (!req || !['verified', 'partial'].includes(req.verification_status)) {
    return { comparable: false, passed: null, checks: {} };
  }
  const checks = {};
  let anyComparable = false;
  let allPassed = true;

  if (Number.isFinite(req.ram_mb) && req.ram_mb > 0) {
    if (Number.isFinite(Number(device?.ram_gb)) && Number(device.ram_gb) > 0) {
      anyComparable = true;
      const ok = Number(device.ram_gb) * 1024 >= req.ram_mb;
      checks.ram = { status: ok ? 'pass' : 'fail', required_mb: req.ram_mb, device_mb: Number(device.ram_gb) * 1024 };
      if (!ok) allPassed = false;
    } else {
      checks.ram = { status: 'unknown', required_mb: req.ram_mb, device_mb: null };
    }
  }

  if (Number.isFinite(req.storage_mb) && req.storage_mb > 0) {
    if (Number.isFinite(Number(device?.storage_gb)) && Number(device.storage_gb) > 0) {
      anyComparable = true;
      const ok = Number(device.storage_gb) * 1024 >= req.storage_mb;
      checks.storage = { status: ok ? 'pass' : 'fail', required_mb: req.storage_mb, device_mb: Number(device.storage_gb) * 1024 };
      if (!ok) allPassed = false;
    } else {
      checks.storage = { status: 'unknown', required_mb: req.storage_mb, device_mb: null };
    }
  }

  if (category === 'laptop' && requirementNeedsDiscreteGpu(req)) {
    const gpuStr = String(device?.options?.gpu || device?.specifications?.gpu || '').trim();
    if (gpuStr) {
      anyComparable = true;
      const ok = deviceHasDiscreteGpu(device);
      checks.discrete_gpu = { status: ok ? 'pass' : 'fail', required: req.gpu_raw || '외장 GPU', device_gpu: gpuStr };
      if (!ok) allPassed = false;
    } else {
      checks.discrete_gpu = { status: 'unknown', required: req.gpu_raw || '외장 GPU', device_gpu: null };
    }
  }

  if (Number.isFinite(req.target_fps) && req.target_fps > 60) {
    if (Number.isFinite(Number(device?.refresh_hz)) && Number(device.refresh_hz) > 0) {
      anyComparable = true;
      const ok = Number(device.refresh_hz) >= req.target_fps;
      checks.refresh_hz = { status: ok ? 'pass' : 'fail', target_fps: req.target_fps, device_hz: Number(device.refresh_hz) };
      if (!ok) allPassed = false;
    } else {
      checks.refresh_hz = { status: 'unknown', target_fps: req.target_fps, device_hz: null };
    }
  }

  if ((category === 'smartphone' || category === 'tablet') && Array.isArray(req.supported_chipsets) && req.supported_chipsets.length > 0) {
    const chipStatus = checkChipsetListMatch(device, req.supported_chipsets);
    if (chipStatus !== 'not_applicable') {
      checks.chipset = { status: chipStatus, supported_chipsets: req.supported_chipsets };
      if (chipStatus === 'matched') anyComparable = true;
    }
  }

  return { comparable: anyComparable, passed: anyComparable ? allPassed : null, checks };
}

function evaluateDeviceAgainstGame(device, category, gameBundle, desiredTier = 'recommended') {
  const targetTier = TIERS.includes(desiredTier) ? desiredTier : 'recommended';
  const title = gameBundle.title_ko || gameBundle.official_title || gameBundle.slug;
  const cautions = [];

  if (gameBundle.release_status === 'console_only') {
    return {
      game_slug: gameBundle.slug,
      title_ko: title,
      official_title: gameBundle.official_title,
      desired_tier: targetTier,
      status: 'unsupported_platform',
      score: 0,
      platform_supported: false,
      checks: {},
      matched_tier: null,
      source: null,
      summary_note: `${title}은(는) 콘솔 전용 타이틀로 해당 기기 플랫폼을 공식 지원하지 않습니다.`,
      cautions
    };
  }

  if (!['verified', 'partial'].includes(gameBundle.verification_status)) {
    return {
      game_slug: gameBundle.slug,
      title_ko: title,
      official_title: gameBundle.official_title,
      desired_tier: targetTier,
      status: 'unverified_spec',
      score: null,
      platform_supported: null,
      checks: {},
      matched_tier: null,
      source: null,
      summary_note: `${title}의 공식 요구 사양이 아직 검증되지 않아 임의 추정을 생략했습니다.`,
      cautions: [`${title} 공식 사양 미공개/미검증 상태입니다.`]
    };
  }

  const deviceOs = resolveDeviceOsFamily(device, category);
  const supportedPlatforms = Array.isArray(gameBundle.platforms_supported) ? gameBundle.platforms_supported : [];
  if (deviceOs && supportedPlatforms.length > 0 && !supportedPlatforms.includes(deviceOs)) {
    return {
      game_slug: gameBundle.slug,
      title_ko: title,
      official_title: gameBundle.official_title,
      desired_tier: targetTier,
      status: 'unsupported_platform',
      score: 0,
      platform_supported: false,
      checks: {},
      matched_tier: null,
      source: null,
      summary_note: `${title}은(는) ${deviceOs.toUpperCase()} 플랫폼을 공식 지원하지 않습니다 (지원: ${supportedPlatforms.join(', ')}).`,
      cautions
    };
  }

  const osReqs = (gameBundle.requirements || [])
    .filter(r => (!deviceOs || r.os_family === deviceOs) && ['verified', 'partial'].includes(r.verification_status))
    .sort((a, b) => (TIER_ORDER[a.tier] || 99) - (TIER_ORDER[b.tier] || 99));

  const byTier = new Map(osReqs.map(r => [r.tier, r]));
  const minReq = byTier.get('minimum') || null;
  const recReq = byTier.get('recommended') || null;
  const targetReq = byTier.get(targetTier) || recReq || minReq || null;

  if (!targetReq) {
    return {
      game_slug: gameBundle.slug,
      title_ko: title,
      official_title: gameBundle.official_title,
      desired_tier: targetTier,
      status: 'unverified_spec',
      score: null,
      platform_supported: deviceOs ? (supportedPlatforms.length ? supportedPlatforms.includes(deviceOs) : null) : null,
      checks: {},
      matched_tier: null,
      source: null,
      summary_note: `${title}의 ${deviceOs ? deviceOs.toUpperCase() : '해당 플랫폼'} 정량 요구 사양이 등록되어 있지 않습니다.`,
      cautions: [`${title} 플랫폼별 공식 요구 사양 데이터가 확인되지 않았습니다.`]
    };
  }

  const minEval = minReq ? evaluateSingleTier(device, category, minReq) : { comparable: false, passed: null, checks: {} };
  const recEval = recReq ? evaluateSingleTier(device, category, recReq) : { comparable: false, passed: null, checks: {} };
  const targetEval = evaluateSingleTier(device, category, targetReq);

  const source = {
    source_name: targetReq.source_name,
    source_url: targetReq.source_url,
    checked_on: targetReq.checked_on,
    spec_version: targetReq.spec_version,
    verification_status: targetReq.verification_status
  };

  if (Object.values(targetEval.checks).some(c => c?.status === 'unknown')) {
    cautions.push(`${title} 요구 사양 중 일부 기기 사양(예: 비공개 RAM)이 확인되지 않아 확인된 항목만 비교했습니다.`);
  }

  let status;
  let score;
  let matchedTier = null;

  if (!minEval.comparable && !recEval.comparable && !targetEval.comparable) {
    status = 'unverified_spec';
    score = null;
  } else if (minEval.comparable && minEval.passed === false) {
    status = 'below_minimum';
    score = 0.15;
  } else if ((targetTier === 'high' || targetTier === 'ultra') && byTier.has(targetTier) && targetEval.comparable && targetEval.passed === true) {
    status = 'meets_target_tier';
    score = 1.0;
    matchedTier = targetTier;
  } else if (recEval.comparable && recEval.passed === true) {
    status = 'meets_recommended';
    score = (targetTier === 'high' || targetTier === 'ultra') && byTier.has(targetTier) ? 0.85 : 1.0;
    matchedTier = 'recommended';
  } else if (minEval.comparable && minEval.passed === true) {
    status = 'meets_minimum';
    score = targetTier === 'minimum' ? 0.90 : 0.62;
    matchedTier = 'minimum';
  } else if (recEval.comparable && recEval.passed === false) {
    status = 'below_minimum';
    score = 0.25;
  } else {
    status = 'unverified_spec';
    score = null;
  }

  const labelMap = {
    meets_target_tier: `${title} ${targetTier.toUpperCase()} 사양 충족 확인`,
    meets_recommended: `${title} 공식 권장 사양 충족 확인`,
    meets_minimum: `${title} 최소 사양 충족 (권장 사양 일부 미달)`,
    below_minimum: `${title} 공식 최소 사양 미달 항목 존재`,
    unverified_spec: `${title} 정량 요구 사양 비교 자료 부족`
  };

  return {
    game_slug: gameBundle.slug,
    title_ko: title,
    official_title: gameBundle.official_title,
    desired_tier: targetTier,
    status,
    score,
    platform_supported: true,
    checks: targetEval.checks,
    matched_tier: matchedTier,
    source,
    summary_note: labelMap[status] || `${title} 사양 확인`,
    cautions
  };
}

function evaluateDeviceForGames(device, category, gameBundles = [], desiredTier = 'recommended') {
  if (!Array.isArray(gameBundles) || gameBundles.length === 0) {
    return { has_unsupported_platform: false, game_fit_score: null, results: [], notes: [], cautions: [] };
  }
  const results = gameBundles.map(bundle => evaluateDeviceAgainstGame(device, category, bundle, desiredTier));
  const hasUnsupported = results.some(r => r.status === 'unsupported_platform');
  const scored = results.map(r => r.score).filter(s => typeof s === 'number' && Number.isFinite(s));
  const gameFitScore = scored.length > 0
    ? Number((scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(6))
    : null;
  const notes = results.map(r => r.summary_note).filter(Boolean);
  const cautions = [...new Set(results.flatMap(r => r.cautions || []))];

  return {
    has_unsupported_platform: hasUnsupported,
    game_fit_score: gameFitScore,
    results,
    notes,
    cautions
  };
}

module.exports = {
  TIERS,
  SLUG_REGEX,
  GAME_ALIAS_RULES,
  extractTargetGames,
  groupRequirementRows,
  loadCurrentGameRequirements,
  resolveDeviceOsFamily,
  requirementNeedsDiscreteGpu,
  evaluateDeviceAgainstGame,
  evaluateDeviceForGames
};
