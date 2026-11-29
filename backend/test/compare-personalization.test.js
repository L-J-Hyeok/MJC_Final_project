'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createComparePersonalizationRouter } = require('../routes/compare-personalization');

function makeMockDb() {
  return {
    models: {
      users: {
        async findByPk(id) {
          return String(id) === '42' ? { id: 42 } : null;
        }
      },
      profiles: {
        async findByPk(id) {
          if (String(id) !== '42') return null;
          return {
            common_json: {
              spending_style: 'value',
              mobility: 'high',
              usages: ['gaming', 'video'],
              ecosystem: 'samsung'
            },
            smartphone_json: {}
          };
        }
      },
      owned_devices: {
        async findAll() {
          return [{
            id: 7,
            category: 'smartphone',
            manual_brand: 'samsung',
            manual_model_name: 'Galaxy S23',
            manual_storage_gb: 256
          }];
        }
      }
    },
    async query(sql) {
      if (sql.includes('information_schema.COLUMNS')) return [];
      if (sql.includes('FROM smartphone_variants v')) {
        return [
          {
            variant_id: 101,
            smartphone_id: 10,
            storage_gb: 256,
            ram_gb: 12,
            color: 'Black',
            variant_verified: true,
            brand: 'samsung',
            model_name: 'Galaxy S25',
            domestic_model_number: 'SM-S931N',
            released_on_kr: '2025-02-01',
            os: 'android',
            chipset: 'Snapdragon 8 Elite',
            screen_inches: 6.2,
            refresh_hz: 120,
            battery_mah: 4000,
            weight_g: 162,
            supports_5g: true,
            wireless_charging: true,
            phone_verified: true,
            details_json: {}
          },
          {
            variant_id: 102,
            smartphone_id: 11,
            storage_gb: 512,
            ram_gb: 12,
            color: 'Gray',
            variant_verified: true,
            brand: 'samsung',
            model_name: 'Galaxy S25 Ultra',
            domestic_model_number: 'SM-S938N',
            released_on_kr: '2025-02-01',
            os: 'android',
            chipset: 'Snapdragon 8 Elite',
            screen_inches: 6.9,
            refresh_hz: 120,
            battery_mah: 5000,
            weight_g: 218,
            supports_5g: true,
            wireless_charging: true,
            phone_verified: true,
            details_json: {}
          }
        ];
      }
      if (sql.includes('FROM price_observations')) {
        return [
          {
            variant_id: 101,
            id: 1,
            seller_name: '다나와 기준 최저가',
            amount_krw: 1050000,
            shipping_krw: 0,
            observed_at: new Date(),
            expires_at: new Date(Date.now() + 86400000),
            conditions_text: '[scope:capacity_common]',
            unconditional: true,
            in_stock: true,
            is_new: true,
            is_unlocked: true
          },
          {
            variant_id: 102,
            id: 2,
            seller_name: '다나와 기준 최저가',
            amount_krw: 1590000,
            shipping_krw: 0,
            observed_at: new Date(),
            expires_at: new Date(Date.now() + 86400000),
            conditions_text: '[scope:capacity_common]',
            unconditional: true,
            in_stock: true,
            is_new: true,
            is_unlocked: true
          }
        ];
      }
      return [];
    }
  };
}

test('compare-personalization enforces 401 for guest/deleted user and returns deterministic insights & report without internal scores', async (t) => {
  const db = makeMockDb();
  const app = express();
  app.use(express.json());
  let currentUser = null;
  app.use((req, _res, next) => {
    req.session = currentUser ? { user_id: currentUser, destroy: () => {} } : {};
    next();
  });
  app.use('/api/compare', createComparePersonalizationRouter({ db }));
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ error: { code: err.code || 'ERR' } });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/compare`;

  // 1. Guest -> 401
  const guestRes = await fetch(`${base}/personalized-insights`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'smartphone', items: ['101', '102'] })
  });
  assert.equal(guestRes.status, 401);

  // 2. Deleted user -> 401
  currentUser = '999';
  const delRes = await fetch(`${base}/personalized-insights`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'smartphone', items: ['101', '102'] })
  });
  assert.equal(delRes.status, 401);

  // 3. Valid user insights
  currentUser = '42';
  const insRes = await fetch(`${base}/personalized-insights`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'smartphone', items: ['101', '102'] })
  });
  assert.equal(insRes.status, 200);
  const ins = (await insRes.json()).data;
  assert.equal(ins.profile_summary.has_profile, true);
  assert.equal(ins.profile_summary.has_owned_device, true);
  assert.equal(ins.profile_summary.owned_device_name, 'samsung Galaxy S23');
  assert.ok(['101', '102'].includes(ins.preferred_item_id));
  assert.ok(ins.important_fields.length >= 2);
  assert.ok(!JSON.stringify(ins).includes('_internal_score'));

  // 4. Valid user report
  const repRes = await fetch(`${base}/personalized-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'smartphone', items: ['101', '102'] })
  });
  assert.equal(repRes.status, 200);
  const rep = (await repRes.json()).data;
  assert.equal(rep.recommended_item_id, ins.preferred_item_id);
  assert.ok(rep.headline.length > 0);
  assert.ok(rep.profile_reasons.length >= 1);
  assert.equal(rep.source, 'fallback');
});

test('buildOwnedDeviceComparisonText produces category-accurate deltas without fabricating storage on earbuds/speakers/watches', () => {
  const { buildOwnedDeviceComparisonText } = require('../services/compare-personalization');

  const laptopText = buildOwnedDeviceComparisonText(
    'laptop',
    { manual_storage_gb: 256, manual_specs_json: { ram_gb: 8, weight_g: 1650 } },
    'Old Laptop',
    { model_name: 'LG 그램 14', storage_gb: 512, ram_gb: 16, weight_g: 1120, specifications: {} },
    ['가성비 중심', '휴대성 중시']
  );
  assert.ok(laptopText.includes('저장 용량 256GB → 512GB'));
  assert.ok(laptopText.includes('RAM 8GB → 16GB'));
  assert.ok(laptopText.includes('530g 경량화'));

  const budsText = buildOwnedDeviceComparisonText(
    'earbuds',
    { manual_storage_gb: null, manual_specs_json: { anc: false } },
    'AirPods 2',
    { model_name: 'Sony WF-1000XM5', specifications: { anc: true } },
    ['균형형']
  );
  assert.equal(budsText.includes('미상GB'), false, '이어폰에 저장 미상GB 표시 금지');
  assert.ok(budsText.includes('액티브 노이즈 캔슬링(ANC) 지원 추가'));

  const speakerText = buildOwnedDeviceComparisonText(
    'speaker',
    { manual_storage_gb: null, manual_specs_json: { power_w: 20 } },
    'JBL Flip 5',
    { model_name: 'JBL Charge 5', power_w: 40, specifications: {} },
    ['균형형']
  );
  assert.equal(speakerText.includes('미상GB'), false, '스피커에 저장 미상GB 표시 금지');
  assert.ok(speakerText.includes('정격 출력 20W → 40W'));
});
