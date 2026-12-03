'use strict';

const schema = require('../../shared/device-preferences.json');
const own = (x, key) => Object.hasOwn(x, key);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const fail = () => Object.assign(new Error('INVALID_INPUT'), { code: 'INVALID_INPUT', status: 422 });

function validatePreferences(category, input) {
  const config = schema[category];
  if (!own(schema, category) || !object(input)) throw fail();
  const fields = new Map(config.fields.map(field => [field.key, field]));
  if (Object.keys(input).some(key => key !== 'priorities' && !fields.has(key))) throw fail();
  const result = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'priorities') {
      if (!Array.isArray(value) || value.length > 3 || new Set(value).size !== value.length ||
          value.some(v => !config.priorities.some(p => p.value === v))) throw fail();
      result[key] = [...value];
      continue;
    }
    const field = fields.get(key);
    if (field.type === 'multi') {
      if (!Array.isArray(value) || value.length > field.max || new Set(value).size !== value.length ||
          value.some(v => !field.options.some(option => option.value === v))) throw fail();
      result[key] = [...value];
    } else if (value === null) {
      result[key] = null;
    } else if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max ||
          (!['screen_inches', 'case_size_mm', 'max_dimension_cm'].includes(key) && !Number.isInteger(value))) throw fail();
      result[key] = value;
    } else {
      if (!field.options.some(option => option.value === value)) throw fail();
      result[key] = value;
    }
  }
  return category === 'smartphone'
    ? { preferred_brands: [], preferred_os: null, priorities: [], ...result }
    : result;
}

function validateDeviceMap(input) {
  if (!object(input)) throw fail();
  const result = {};
  for (const [category, value] of Object.entries(input)) {
    if (category === 'smartphone' || !own(schema, category)) throw fail();
    result[category] = validatePreferences(category, value);
  }
  return result;
}

function getPreferences(profile, category) {
  if (!own(schema, category)) return {};
  return (category === 'smartphone' ? profile?.smartphone : profile?.common?.device_preferences?.[category]) || {};
}

// AI receives only the selected category. All preference values remain soft;
// existing profile JSON never becomes a source of mandatory purchase filters.
function scopeProfile(profile, category) {
  if (!profile) return profile;
  const common = { ...(profile.common || {}) };
  delete common.device_preferences;
  const preferences = getPreferences(profile, category);
  if (category !== 'smartphone' && own(schema, category) && Object.keys(preferences).length) {
    common.device_preferences = { [category]: preferences };
  }
  return { ...profile, common, smartphone: category === 'smartphone' ? (profile.smartphone || {}) : {} };
}

function isGift(reason) {
  return require('./nl-parser').isGiftQuery(reason || '');
}

function withDeviceDefaults(profile, category, conditions = {}) {
  if (isGift(conditions.purchase_reason)) return conditions;
  const prefs = getPreferences(profile, category);
  const hard = conditions.hard || {};
  const soft = { ...(conditions.soft || {}) };
  const text = conditions.purchase_reason || '';
  const mentioned = require('./nl-parser').extractCanonicalConstraints(text, category, 'purchase');
  const strictBrands = hard.allowed_brands?.length && !(category === 'smartphone' && hard.allowed_brands.length === 2);
  const explicitBrand = strictBrands || hard.excluded_brands?.length || soft.preferred_brands?.length ||
    mentioned.hard?.allowed_brands?.length || mentioned.hard?.excluded_brands?.length || mentioned.soft?.preferred_brands?.length;
  const explicitOs = hard.required_os || soft.preferred_os || mentioned.hard?.required_os || mentioned.soft?.preferred_os;
  const defaults = { ...(conditions._devicePreferenceDefaults || {}) };
  if (!explicitBrand && !explicitOs && prefs.preferred_brands?.length) {
    soft.preferred_brands = [...prefs.preferred_brands];
    defaults.brands = true;
  }
  if (!explicitOs && !explicitBrand && prefs.preferred_os) soft.preferred_os = prefs.preferred_os;
  return { ...conditions, soft, _devicePreferenceDefaults: defaults };
}

const AXES = {
  storage: { hard: ['min_storage_gb'], text: /저장|용량|SSD|\bTB\b|\bGB\b/i },
  ram: { hard: ['min_ram_gb'], text: /메모리|\bRAM\b|램/i },
  screen: { hard: ['min_screen_inches', 'max_screen_inches'], text: /화면|인치|디스플레이|큰\s*거|작은\s*거/i },
  weight: { hard: ['max_weight_g'], text: /무게|가벼|가볍|무거|휴대|경량|\d\s*(?:kg|g|그램)/i },
  battery: { hard: ['min_battery_mah'], text: /배터리|충전|지속\s*시간/i },
  pen: { hard: ['require_pen'], text: /펜|필기|드로잉/i },
  keyboard: { hard: ['require_keyboard'], text: /키보드/i },
  gps: { hard: ['require_gps'], text: /GPS|위치|러닝/i },
  water: { hard: ['require_water_resistance'], text: /방수|방진|IP[X\d]/i },
  gpu: { hard: ['require_discrete_gpu'], text: /그래픽|\bGPU\b|지포스|라데온|\bRTX\b/i },
  cpu: { hard: [], text: /CPU|칩셋|프로세서|인텔|라이젠|스냅드래곤|Apple\s*M|애플\s*M|\bM[1-9]\b/i },
  anc: { hard: ['require_anc'], text: /노캔|노이즈|ANC|소음/i },
  connection: { hard: ['compatible_os', 'require_cellular'], text: /연결|블루투스|Bluetooth|Wi-?Fi|코덱|LDAC|aptX|AAC|SSC|LC3|멀티포인트/i },
  size: { hard: ['max_case_size_mm', 'min_case_size_mm'], text: /케이스|손목|\d\s*mm/i },
  health: { hard: [], text: /센서|심박|건강|운동/i },
  power: { hard: [], text: /출력|전원|콘센트|\d\s*W\b/i }
};

function axisExplicit(axis, hard, soft, reason) {
  const rule = AXES[axis];
  if (rule?.hard.some(key => hard[key] != null && hard[key] !== false)) return true;
  if (rule?.text.test(reason || '')) return true;
  const conceded = soft.conceded_axes || [];
  return conceded.includes(axis === 'weight' ? 'portability' : axis === 'screen' ? 'display' : axis);
}

function applySavedPriorityWeights(weights, profile, category, conditions = {}) {
  const soft = conditions.soft || {};
  const hard = conditions.hard || {};
  const reason = conditions.purchase_reason || '';
  if (isGift(reason) || soft.priorities?.length || require('./nl-parser').extractOrderedPriorities(reason, category).length) return weights;
  const priorities = getPreferences(profile, category).priorities || [];
  const axisForMetric = { battery: 'battery', battery_portability: 'battery', battery_durability: 'battery', portability: 'weight', size_portability: 'size', display: 'screen', memory_storage: 'storage', memory_spec: 'ram', storage: 'storage', cpu_gpu: 'cpu', gps_sensors: 'health', anc: 'anc', connectivity_codecs: 'connection', connectivity: 'connection', power_output: 'power', pen_productivity: 'pen' };
  priorities.forEach((value, index) => {
    const priority = schema[category]?.priorities.find(item => item.value === value);
    for (const metric of priority?.metrics || []) {
      if (weights[metric] !== undefined && !axisExplicit(axisForMetric[metric], hard, soft, reason)) weights[metric] += 0.06 * (3 - index);
    }
  });
  return weights;
}

// Small, bounded spec-match bonus, not a predicted quality score. Unknown specs
// never count as matches. Explicit purchase axes disable their saved defaults.
function preferenceMatchDelta(profile, category, candidate, hard = {}, soft = {}, reason = '') {
  if (isGift(reason)) return 0;
  const prefs = getPreferences(profile, category);
  const specs = candidate.specifications || candidate.specs_json || {};
  const options = candidate.options || candidate.options_json || {};
  const matches = [];
  const rawNumber = key => candidate[key] ?? options[key] ?? specs[key];
  const number = key => { const n = rawNumber(key); return n != null && typeof n !== 'boolean' && Number.isFinite(Number(n)) ? Number(n) : null; };
  const add = (key, axis, known, match) => {
    if (prefs[key] != null && !axisExplicit(axis, hard, soft, reason)) matches.push(known && match ? 1 : 0);
  };
  const numeric = (key, axis, specKey, predicate) => {
    const n = number(specKey);
    add(key, axis, n != null, n != null && predicate(n, prefs[key]));
  };
  numeric('min_storage_gb', 'storage', 'storage_gb', (n, v) => n >= v);
  numeric('min_ram_gb', 'ram', 'ram_gb', (n, v) => n >= v);
  numeric('max_weight_g', 'weight', 'weight_g', (n, v) => n <= v);
  numeric('screen_inches', 'screen', 'screen_inches', (n, v) => Math.abs(n - v) <= 0.6);
  numeric('case_size_mm', 'size', 'case_size_mm', (n, v) => Math.abs(n - v) <= 1);
  numeric('min_battery_hours', 'battery', 'battery_hours', (n, v) => n >= v);
  numeric('min_power_w', 'power', 'power_w', (n, v) => n >= v);
  const screen = number('screen_inches');
  const lower = category === 'smartphone' ? 6.3 : 10;
  const upper = category === 'smartphone' ? 6.7 : 12;
  add('screen_size', 'screen', screen != null, prefs.screen_size === 'compact' ? screen <= lower : prefs.screen_size === 'large' ? screen >= upper : screen > lower && screen < upper);
  const grams = number('weight_g');
  if (prefs.weight_preference !== 'performance') add('weight_preference', 'weight', grams != null, grams <= (prefs.weight_preference === 'light' ? 1300 : 1800));
  const caseSize = number('case_size_mm');
  add('size_preference', 'size', caseSize != null, prefs.size_preference === 'compact' ? caseSize <= 42 : prefs.size_preference === 'large' ? caseSize >= 46 : caseSize > 42 && caseSize < 46);
  for (const [key, specKey, axis] of [['pen', 'pen_supported', 'pen'], ['keyboard', 'keyboard_supported', 'keyboard'], ['gps', 'gps', 'gps'], ['anc', 'anc', 'anc'], ['multipoint', 'multipoint', 'connection']]) {
    add(key, axis, typeof specs[specKey] === 'boolean', specs[specKey] === prefs[key]);
  }
  const water = specs.water_resistance;
  const waterKnown = typeof water === 'boolean' || (typeof water === 'string' && /IP[\dX]|ATM|기압|방수|없음|미지원|none|no/i.test(water));
  add('water_resistance', 'water', waterKnown, prefs.water_resistance === (water === true || (typeof water === 'string' && /IP[\dX]|ATM|기압|방수/i.test(water) && !/없|미지원|아니/i.test(water))));
  const sensors = specs.sensors;
  add('health_sensors', 'health', Array.isArray(sensors), prefs.health_sensors === (Array.isArray(sensors) && sensors.some(s => /heart|심박|ECG|심전도|SpO2|산소|PPG|BIA|체성분/i.test(s))));
  const compatibleOs = specs.compatible_os;
  add('compatible_os', 'connection', Array.isArray(compatibleOs), Array.isArray(compatibleOs) && compatibleOs.includes(prefs.compatible_os));
  const cpu = options.cpu || specs.cpu || specs.chipset;
  const families = { apple_m: /Apple\s*M\d|애플\s*M\d/i, intel_core: /Intel.*Core|인텔.*코어/i, amd_ryzen: /Ryzen|라이젠/i, snapdragon: /Snapdragon|스냅드래곤/i };
  add('cpu_family', 'cpu', typeof cpu === 'string', families[prefs.cpu_family]?.test(cpu));
  const gpu = options.gpu || specs.gpu;
  const dedicated = typeof specs.discrete_gpu === 'boolean' ? specs.discrete_gpu
    : typeof gpu === 'string' && /RTX|GTX|GeForce|Radeon\s*(?:RX|PRO)|Arc\s*A\d|지포스|외장/i.test(gpu) ? true
      : typeof gpu === 'string' && /Intel.*(?:Graphics|Iris|UHD)|Radeon\s*(?:[6789]\d{2}M|Graphics)|Apple.*(?:GPU|코어)|내장|integrated|Adreno/i.test(gpu) ? false : null;
  add('gpu', 'gpu', dedicated != null, prefs.gpu === 'dedicated' ? dedicated === true : dedicated === false);
  const codecs = specs.codecs;
  const codecPatterns = { aac: /AAC/i, ldac: /LDAC/i, aptx: /aptX/i, ssc: /SSC/i, lc3: /LC3/i };
  add('codec', 'connection', Array.isArray(codecs), Array.isArray(codecs) && codecs.some(c => codecPatterns[prefs.codec]?.test(c)));
  const connectivity = candidate.connectivity;
  add('connectivity', 'connection', typeof connectivity === 'string', connectivity === prefs.connectivity);
  const supply = specs.power_supply;
  add('power_supply', 'power', typeof supply === 'string', prefs.power_supply === 'battery' ? /배터리|battery|충전식/i.test(supply) : /AC|전원|콘센트/i.test(supply) && !/배터리|battery/i.test(supply));
  const dimensions = specs.dimensions_mm;
  add('max_dimension_cm', 'size', Array.isArray(dimensions) && dimensions.length === 3 && dimensions.every(n => typeof n === 'number' && n > 0), Array.isArray(dimensions) && Math.max(...dimensions) <= prefs.max_dimension_cm * 10);
  return matches.length ? 0.025 * matches.reduce((a, b) => a + b, 0) / matches.length : 0;
}

module.exports = { schema, validatePreferences, validateDeviceMap, getPreferences, scopeProfile, withDeviceDefaults, applySavedPriorityWeights, preferenceMatchDelta };
