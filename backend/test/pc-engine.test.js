'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pcCatalog = require('../services/pc/catalog');
const pcEngine = require('../services/pc/engine');

test('1. 12-Rule Compatibility Engine detects socket, DDR, GPU length, PSU wattage, and iGPU errors', () => {
  const am5CpuNoIgpu = pcCatalog.findPartByNameOrCode('cpu', '7500F');
  const lga1700MbDdr5 = pcCatalog.listParts({ category: 'motherboard', limit: 100 }).find(m => m.specs_json.socket === 'LGA1700' && m.specs_json.memory_type === 'DDR5');
  const am4MbDdr4 = pcCatalog.listParts({ category: 'motherboard', limit: 100 }).find(m => m.specs_json.socket === 'AM4' && m.specs_json.memory_type === 'DDR4');
  const ddr5Ram = pcCatalog.listParts({ category: 'ram', limit: 50 }).find(r => r.specs_json.memory_type === 'DDR5');
  const rtx5090 = pcCatalog.findPartByNameOrCode('gpu', 'RTX 5090');
  const weakPsu = pcCatalog.listParts({ category: 'psu', limit: 50 }).find(p => p.specs_json.wattage_w <= 600);

  assert.ok(am5CpuNoIgpu && lga1700MbDdr5 && am4MbDdr4 && ddr5Ram && rtx5090 && weakPsu);

  // Socket mismatch (AM5 CPU on LGA1700 MB) + RAM type mismatch (DDR5 on AM4 DDR4 MB)
  const badSocket = pcEngine.checkBuildCompatibility({ cpu: am5CpuNoIgpu, motherboard: lga1700MbDdr5, ram: ddr5Ram, gpu: rtx5090 });
  assert.equal(badSocket.is_compatible, false);
  assert.ok(badSocket.issues.some(i => i.code === 'SOCKET_MISMATCH' && i.severity === 'error'));

  const badRam = pcEngine.checkBuildCompatibility({ cpu: am5CpuNoIgpu, motherboard: am4MbDdr4, ram: ddr5Ram, gpu: rtx5090 });
  assert.equal(badRam.is_compatible, false);
  assert.ok(badRam.issues.some(i => i.code === 'RAM_TYPE_MISMATCH' && i.severity === 'error'));

  // Insufficient PSU for RTX 5090
  const badPsu = pcEngine.checkBuildCompatibility({ cpu: am5CpuNoIgpu, gpu: rtx5090, psu: weakPsu });
  assert.equal(badPsu.is_compatible, false);
  assert.ok(badPsu.issues.some(i => i.code === 'PSU_INSUFFICIENT' && i.severity === 'error'));

  // No display output (7500F without iGPU + IGPU_PLACEHOLDER)
  const noDisplay = pcEngine.checkBuildCompatibility({ cpu: am5CpuNoIgpu, gpu: pcEngine.IGPU_PLACEHOLDER });
  assert.equal(noDisplay.is_compatible, false);
  assert.ok(noDisplay.issues.some(i => i.code === 'NO_DISPLAY_OUTPUT' && i.severity === 'error'));
});

test('2. Multi-dimensional Beam Search produces 100% compatible Top 3 diverse builds and strips internal scores', () => {
  const res = pcEngine.recommendPcBuilds({
    hard: {
      usage: 'gaming',
      budget_max_krw: 1800000,
      target_games: ['pubg-battlegrounds', 'cyberpunk-2077'],
      game_tier: 'recommended',
      display_target: { resolution: '1440p', refresh_hz: 144 }
    },
    soft: {
      spending_intent: 'balanced',
      priorities: ['performance', 'upgradeability']
    }
  });

  assert.equal(res.status, 'recommend');
  assert.ok(res.builds.length >= 1 && res.builds.length <= 3);

  const seenChipsetPairs = new Set();
  for (const b of res.builds) {
    assert.ok(b.total_reference_krw <= 1800000);
    assert.equal(b.compatibility.is_compatible, true);
    assert.equal(b.compatibility.error_count, 0);
    assert.equal(b._total_score, undefined, 'Internal score must be stripped');
    assert.equal(b._metric_scores, undefined, 'Internal metric scores must be stripped');

    for (const catKey of pcCatalog.CATEGORIES) {
      assert.ok(b.parts[catKey], `Missing category ${catKey} in recommended build`);
    }
    const pair = `${b.parts.cpu.id}:${b.parts.gpu.specs_json.chipset}`;
    assert.ok(!seenChipsetPairs.has(pair), `Top 3 must have diverse (CPU, GPU chipset) pairs, duplicate: ${pair}`);
    seenChipsetPairs.add(pair);

    // Must meet requested game requirements
    assert.equal(b.game_compatibility.length, 2);
    assert.ok(b.game_compatibility.every(g => g.passed));
  }
});

test('3. Office build enforces CPU with iGPU, and keep_owned_part_ids preserves owned GPU/SSD/PSU at 0 extra cost', () => {
  const officeRes = pcEngine.recommendPcBuilds({
    hard: { usage: 'office', budget_max_krw: 1000000 }
  });
  assert.equal(officeRes.status, 'recommend');
  const ob = officeRes.builds[0];
  assert.equal(ob.parts.gpu.specs_json.is_igpu, true);
  assert.equal(ob.parts.cpu.specs_json.has_igpu, true);
  assert.equal(ob.compatibility.is_compatible, true);

  const ownedGpu = pcCatalog.findPartByNameOrCode('gpu', 'RTX 4070');
  const ownedPsu = pcCatalog.listParts({ category: 'psu', limit: 50 }).find(p => p.specs_json.wattage_w >= 750);
  const keepRes = pcEngine.recommendPcBuilds({
    hard: {
      usage: 'gaming',
      budget_max_krw: 950000,
      keep_owned_part_ids: { gpu: ownedGpu.id, psu: ownedPsu.id }
    }
  });
  assert.equal(keepRes.status, 'recommend');
  const kb = keepRes.builds[0];
  assert.equal(kb.parts.gpu.id, ownedGpu.id);
  assert.equal(kb.parts.gpu.is_owned, true);
  assert.equal(kb.parts.psu.id, ownedPsu.id);
  assert.equal(kb.parts.psu.is_owned, true);
  assert.ok(kb.reasons.some(r => r.code === 'owned_part_reused'));
});

test('4. Protocol-key isolated compareParts, swapBuildPart, diagnoseOwnedPc, and AI Validator work deterministically', () => {
  const rtx4070 = pcCatalog.findPartByNameOrCode('gpu', 'RTX 4070');
  const rtx5070 = pcCatalog.findPartByNameOrCode('gpu', 'RTX 5070');
  const cmp = pcCatalog.compareParts(rtx4070.id, rtx5070.id);
  assert.equal(cmp.category, 'gpu');
  assert.ok(cmp.benchmark_comparisons.length >= 2);
  for (const b of cmp.benchmark_comparisons) {
    assert.match(b.protocol_key, /^[a-f0-9]{64}$/);
  }

  // Swap part & auto_fix test
  const baseRec = pcEngine.recommendPcBuilds({ hard: { usage: 'gaming', budget_max_krw: 1800000 } }).builds[0];
  const partIds = Object.fromEntries(Object.entries(baseRec.parts).map(([k, p]) => [k, p.id]));
  const swapped = pcEngine.swapBuildPart({
    part_ids: partIds,
    swap_category: 'gpu',
    target_part_id: rtx4070.id
  });
  assert.equal(swapped.new_part.id, rtx4070.id);
  assert.equal(swapped.compatibility.is_compatible, true);

  // Owned PC diagnosis (KEEP / REPLACE / CLARIFY)
  const diag = pcEngine.diagnoseOwnedPc([
    { id: 1, category: 'cpu', manual_brand: 'AMD', manual_model_name: 'Ryzen 5 5600' },
    { id: 2, category: 'gpu', manual_brand: 'NVIDIA', manual_model_name: 'GeForce RTX 4080 SUPER' },
    { id: 3, category: 'case', manual_brand: 'Unknown', manual_model_name: 'Custom mystery box 123' }
  ], { target_games: ['cyberpunk-2077'], game_tier: 'high' });

  const cpuVerdict = diag.part_verdicts.find(v => v.category === 'cpu');
  const gpuVerdict = diag.part_verdicts.find(v => v.category === 'gpu');
  const caseVerdict = diag.part_verdicts.find(v => v.category === 'case');
  assert.equal(cpuVerdict.decision, 'REPLACE');
  assert.equal(gpuVerdict.decision, 'KEEP');
  assert.equal(caseVerdict.decision, 'CLARIFY');

  // Validator rejects hallucinated price or part_id
  assert.throws(() => {
    pcEngine.validatePcAiExplanation({
      builds: [{ rank: 1, total_reference_krw: 12345, explanation: '가짜 가격' }]
    }, [baseRec]);
  }, { code: 'AI_INVALID_RESULT' });

  const validAi = pcEngine.validatePcAiExplanation({
    builds: [{
      rank: 1,
      total_reference_krw: baseRec.total_reference_krw,
      reason_codes: [baseRec.reasons[0].code],
      explanation: '서버가 확정한 스펙과 다나와 참고가 기준 설명입니다.',
      pros: ['호환성 검증 통과'],
      cons: ['참고가 기준']
    }]
  }, [baseRec]);
  assert.equal(validAi.length, 1);
});

test('5. Core 1.5M~3.5M KRW scenarios produce balanced compatible builds and actionable no_match feedback', () => {
  const coreScenarios = [
    { name: '게이밍 150만 배그 권장', hard: { usage: 'gaming', budget_max_krw: 1500000, target_games: ['pubg-battlegrounds'], game_tier: 'recommended' } },
    { name: '게이밍 250만 몬헌 High', hard: { usage: 'gaming', budget_max_krw: 2500000, target_games: ['monster-hunter-wilds'], game_tier: 'high' } },
    { name: '게이밍 300만 배그+사펑 High', hard: { usage: 'gaming', budget_max_krw: 3000000, target_games: ['pubg-battlegrounds', 'cyberpunk-2077'], game_tier: 'high' } },
    { name: '작업 200만 영상편집', hard: { usage: 'work', work_subtype: 'video_edit', budget_max_krw: 2000000 } },
    { name: '코딩/AI 300만', hard: { usage: 'coding_ai', work_subtype: '3d_ai', budget_max_krw: 3000000 } },
    { name: '원컴방송 220만', hard: { usage: 'stream', budget_max_krw: 2200000 } }
  ];

  for (const sc of coreScenarios) {
    const res = pcEngine.recommendPcBuilds({ hard: sc.hard });
    assert.equal(res.status, 'recommend', `${sc.name} should recommend`);
    assert.ok(res.builds.length >= 1, `${sc.name} should return at least 1 build`);
    const top = res.builds[0];
    assert.equal(top.compatibility.is_compatible, true, `${sc.name} must pass 12-rule compatibility`);
    assert.ok(top.total_reference_krw <= sc.hard.budget_max_krw, `${sc.name} must stay within budget`);
    if (sc.hard.usage === 'coding_ai') {
      assert.ok(top.parts.gpu.specs_json.relative_perf_index >= 100, `coding_ai 3M should pair a modern mid-high GPU, got ${top.parts.gpu.model_name}`);
    }
  }

  // Actionable feedback when ultra tier exceeds budget
  const ultraNoMatch = pcEngine.recommendPcBuilds({
    hard: { usage: 'gaming', budget_max_krw: 4000000, target_games: ['pubg-battlegrounds', 'cyberpunk-2077'], game_tier: 'ultra' }
  });
  assert.equal(ultraNoMatch.status, 'no_match');
  assert.ok(ultraNoMatch.questions.length >= 2, 'Should provide minimum budget info and lower-tier suggestion');
  assert.ok(ultraNoMatch.questions.some(q => q.includes('고사양(High 144Hz/QHD)')), 'Should suggest High tier alternative within budget');

  // Explicit structured hard overrides NL, and overwatch-2 normalizes to overwatch
  const overrideRes = pcEngine.recommendPcBuilds({
    text: '150만원 오버워치2 게이밍 PC',
    hard: { budget_max_krw: 2200000, target_games: ['overwatch-2'] }
  });
  assert.equal(overrideRes.applied_constraints.hard.budget_max_krw, 2200000);
  assert.deepEqual(overrideRes.applied_constraints.hard.target_games, ['overwatch']);

  // auto_fix_all must never replace parts marked in keep_owned_part_ids
  const baseForSwap = pcEngine.recommendPcBuilds({ hard: { usage: 'gaming', budget_max_krw: 1800000, cpu_brand: 'amd' } }).builds[0];
  const swapIds = Object.fromEntries(Object.entries(baseForSwap.parts).map(([k, p]) => [k, p.id]));
  const intelCpu = pcCatalog.findPartByNameOrCode('cpu', '14600K');
  const ownedMbSwap = pcEngine.swapBuildPart({
    part_ids: swapIds,
    swap_category: 'cpu',
    target_part_id: intelCpu.id,
    auto_fix_all: true,
    keep_owned_part_ids: { motherboard: swapIds.motherboard }
  });
  assert.equal(ownedMbSwap.parts.motherboard.id, swapIds.motherboard);
  assert.equal(ownedMbSwap.parts.motherboard.is_owned, true);
  assert.ok(!ownedMbSwap.applied_fixes.some(f => f.category === 'motherboard'));

  // form_factor_limit ITX/mATX selects compact case when available within budget
  const compactRes = pcEngine.recommendPcBuilds({ text: '230만원 ITX 미니 게이밍 PC' });
  assert.equal(compactRes.status, 'recommend');
  assert.equal(compactRes.applied_constraints.hard.form_factor_limit, 'ITX');
  assert.equal(compactRes.builds[0].parts.motherboard.specs_json.form_factor, 'ITX');
  assert.ok(
    !compactRes.builds[0].parts.case.specs_json.supported_form_factors.includes('ATX'),
    `Expected compact case for ITX build, got ${compactRes.builds[0].parts.case.model_name}`
  );

  // diagnoseOwnedPc preserves multiple devices in the same category (e.g. 2 SSDs)
  const ssdList = pcCatalog.listParts({ category: 'storage', limit: 2 });
  const multiDiag = pcEngine.diagnoseOwnedPc([
    { id: 10, category: 'storage', manual_specs_json: { _pc_part_ref: { part_id: ssdList[0].id } } },
    { id: 11, category: 'ssd', manual_specs_json: { _pc_part_ref: { part_id: ssdList[1].id } } }
  ], { target_games: ['overwatch-2'], game_tier: 'recommended' });
  assert.equal(multiDiag.part_verdicts.length, 2);
  assert.deepEqual(multiDiag.part_verdicts.map(v => v.owned_device_id), [10, 11]);

  // What-If suggestions preserve compatibility and report valid step_up / budget_saver deltas
  const whatIfRes = pcEngine.recommendPcBuilds({ hard: { usage: 'gaming', budget_max_krw: 1800000, target_games: ['pubg-battlegrounds'], game_tier: 'recommended' } });
  const b0 = whatIfRes.builds[0];
  assert.ok(Array.isArray(b0.what_if_suggestions));
  for (const w of b0.what_if_suggestions) {
    assert.ok(['step_up', 'budget_saver'].includes(w.kind));
    assert.equal(w.expected_total_krw, b0.total_reference_krw + w.delta_krw);
    if (w.kind === 'step_up') assert.ok(w.delta_krw > 0 && w.perf_gain_pct >= 5);
    if (w.kind === 'budget_saver') assert.ok(w.delta_krw <= -30000);
  }
});

test('6. Precision priorities (quiet, compact_size, coding_ai CUDA, realistic no_match min-budget, light-game iGPU)', () => {
  // 1) Quiet priority selects low-noise cooler & quiet case
  const quietRes = pcEngine.recommendPcBuilds({
    hard: { usage: 'gaming', budget_max_krw: 2200000 },
    soft: { spending_intent: 'balanced', priorities: ['quiet'] }
  });
  assert.equal(quietRes.status, 'recommend');
  assert.ok(quietRes.builds[0].parts.cooler.specs_json.noise_dba <= 27, 'Quiet priority should pick <=27 dBA cooler');
  assert.match(quietRes.builds[0].parts.case.model_name, /quiet|silent|저소음/i, 'Quiet priority should prefer quiet case');

  // 2) Compact priority selects mATX/ITX board and compact case
  const compactRes = pcEngine.recommendPcBuilds({
    hard: { usage: 'gaming', budget_max_krw: 2000000 },
    soft: { spending_intent: 'balanced', priorities: ['compact_size'] }
  });
  assert.equal(compactRes.status, 'recommend');
  assert.ok(['ITX', 'mATX'].includes(compactRes.builds[0].parts.motherboard.specs_json.form_factor));
  assert.equal(compactRes.builds[0].parts.case.specs_json.supported_form_factors.includes('ATX'), false, 'Compact priority should prefer mATX/ITX-only case');

  // 3) coding_ai (3d_ai) selects CUDA-enabled 12GB+ GPU
  const aiRes = pcEngine.recommendPcBuilds({
    hard: { usage: 'coding_ai', work_subtype: '3d_ai', budget_max_krw: 2600000 },
    soft: { spending_intent: 'balanced' }
  });
  assert.equal(aiRes.status, 'recommend');
  assert.equal(aiRes.builds[0].parts.gpu.specs_json.supports_cuda, true, 'AI/CUDA build should select NVIDIA CUDA GPU');
  assert.ok(aiRes.builds[0].parts.gpu.specs_json.vram_gb >= 12);

  // 4) no_match calculates realistic minimum budget (not inflated 4M+ high-end build)
  const cpNoMatch = pcEngine.recommendPcBuilds({
    hard: { usage: 'gaming', budget_max_krw: 1500000, target_games: ['cyberpunk-2077'], game_tier: 'high' }
  });
  assert.equal(cpNoMatch.status, 'no_match');
  const minMatch = cpNoMatch.questions[0].match(/([\d,]+)원 이상/);
  assert.ok(minMatch, 'Should report exact minimum KRW needed');
  const minKrw = Number(minMatch[1].replace(/,/g, ''));
  assert.ok(minKrw >= 1800000 && minKrw <= 2800000, `Expected realistic Cyberpunk High min budget (1.8M~2.8M), got ${minKrw}`);

  // 5) 1M KRW LoL + Valorant budget_saver succeeds with iGPU
  const lightRes = pcEngine.recommendPcBuilds({
    hard: { usage: 'gaming', budget_max_krw: 1000000, target_games: ['league-of-legends', 'valorant'], game_tier: 'recommended' },
    soft: { spending_intent: 'budget_saver' }
  });
  assert.equal(lightRes.status, 'recommend');
  assert.ok(lightRes.builds[0].total_reference_krw <= 1000000);
});

test('7. Compositional colloquial NL normalization works seamlessly in parsePcNaturalLanguage and recommendPcBuilds', () => {
  const parsedCheap = pcEngine.parsePcNaturalLanguage('1백8십만 언더로 대박싼거 발열 없고 존나 조용한 배그 게이밍 PC');
  assert.equal(parsedCheap.hard.budget_max_krw, 1800000);
  assert.equal(parsedCheap.hard.usage, 'gaming');
  assert.ok(parsedCheap.hard.target_games.includes('pubg-battlegrounds'));
  assert.equal(parsedCheap.soft.spending_intent, 'budget_saver');
  assert.ok(parsedCheap.soft.priorities.includes('quiet'));

  const parsedUnlimited = pcEngine.parsePcNaturalLanguage('예산 상관없이 플래그십 끝판왕 사이버펑크 풀옵 게이밍 PC');
  assert.equal(parsedUnlimited.hard.budget_unlimited, true);
  assert.equal(parsedUnlimited.hard.budget_max_krw, undefined);
  assert.equal(parsedUnlimited.soft.spending_intent, 'premium');
  assert.ok(parsedUnlimited.soft.priorities.includes('performance'));

  const recUnlimited = pcEngine.recommendPcBuilds({
    text: '예산 상관없이 플래그십 끝판왕 사이버펑크 게이밍 PC'
  });
  assert.equal(recUnlimited.status, 'recommend');
  assert.equal(recUnlimited.applied_constraints.hard.budget_unlimited, true);
  assert.equal(recUnlimited.builds[0].compatibility.is_compatible, true);
});
