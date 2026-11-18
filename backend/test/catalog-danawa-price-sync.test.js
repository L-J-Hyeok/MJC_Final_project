'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const catalogSync = require('../services/catalog-danawa-price-sync');
const phoneMatcher = require('../services/danawa-price-matcher');

test('catalog Danawa matcher strictly matches valid SKUs across all 5 categories', () => {
  const laptopSku = {
    sku_id: 78, model_id: 65, category_code: 'laptop', brand: 'Apple',
    model_name: 'MacBook Air 13 (M4)', model_number: 'A3240',
    sku_code: 'A3240-256-16-WIFI', manufacturer_part_number: 'MW123KH/A',
    storage_gb: 256, ram_gb: 16, color: '미드나이트', connectivity: 'wifi', options_json: { cpu: 'Apple M4' }
  };
  const okLaptop = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '77378090',
    productName: 'APPLE 맥북에어13 M4 10코어 CPU, 8코어 GPU 미드나이트(램16GB, SSD 256GB)',
    minPrice: 1490000,
    category: '860|869|12735|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=77378090',
  }, laptopSku, { matchedQuery: 'MW123KH/A' });
  assert.equal(okLaptop.matched, true);

  // Color-agnostic policy: identical hardware configuration (M4 10C/8G, 16GB/256GB) matches regardless of title color
  const diffColorSameHwLaptop = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '77378090',
    productName: 'APPLE 맥북에어13 M4 10코어 CPU, 8코어 GPU 블루(램16GB, SSD 256GB)',
    minPrice: 2470000,
    category: '860|869|12735|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=77378090',
  }, laptopSku, { matchedQuery: 'MW123KH/A' });
  assert.equal(diffColorSameHwLaptop.matched, true);

  // Reject GPU core count hardware mismatch (8코어 GPU vs 10코어 GPU)
  const laptopSku8Gpu = {
    ...laptopSku,
    options_json: { cpu: 'Apple M4 (10코어 CPU)', gpu: 'Apple M4 (8코어 GPU)' }
  };
  const gpuCoreMismatch = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '77378204',
    productName: 'APPLE 맥북에어13 M4 10코어 CPU, 10코어 GPU 블루(램16GB, SSD 256GB)',
    minPrice: 1790000,
    category: '860|869|12735|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=77378204',
  }, laptopSku8Gpu);
  assert.equal(gpuCoreMismatch.matched, false);
  assert.equal(gpuCoreMismatch.exclusionCategory, 'gpu_core_mismatch');

  // Reject CTO RAM/SSD mismatch on laptop
  const badLaptopRam = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '77378091',
    productName: 'APPLE 맥북에어13 M4 (램24GB, SSD 512GB)',
    minPrice: 1890000,
    category: '860|869|12735|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=77378091',
  }, laptopSku, { matchedQuery: 'MW123KH/A' });
  assert.equal(badLaptopRam.matched, false);
  assert.equal(badLaptopRam.exclusionCategory, 'ram_mismatch');

  const tabletSku = {
    sku_id: 91, model_id: 77, category_code: 'tablet', brand: 'Samsung',
    model_name: 'Galaxy Tab S11', model_number: 'SM-X730',
    sku_code: 'SM-X730-128-WIFI', manufacturer_part_number: 'SM-X730NZAAKOO',
    storage_gb: 128, ram_gb: 12, connectivity: 'wifi', options_json: {}
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '96985325',
    productName: '삼성전자 갤럭시탭S11( 128GB )',
    minPrice: 1091980,
    category: '224|38768|38783|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=96985325',
  }, tabletSku).matched, true);

  // Reject bundle (+북커버) and cellular (LTE/5G) on Wi-Fi tablet
  const bundleTablet = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '98545064',
    productName: '삼성전자 갤럭시탭S11+북커버( 128GB )',
    minPrice: 1299970,
    category: '224|38768|38783|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=98545064',
  }, tabletSku);
  assert.equal(bundleTablet.matched, false);
  assert.equal(bundleTablet.exclusionCategory, 'accessory_or_bundle');

  const watchSku = {
    sku_id: 99, model_id: 82, category_code: 'smartwatch', brand: 'Samsung',
    model_name: 'Galaxy Watch8 40mm', model_number: 'SM-L320',
    sku_code: 'SM-L320-40-BT', manufacturer_part_number: 'SM-L320NZGAKOO',
    storage_gb: null, ram_gb: null, connectivity: 'bluetooth', options_json: { case_size_mm: 40 }
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '93383579',
    productName: '삼성전자 갤럭시워치8 40mm 블루투스(정품)',
    minPrice: 356150,
    category: '224|223027|223030|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=93383579',
  }, watchSku).matched, true);

  // Reject wrong category (luggage) and wrong case size (44mm)
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '123693374',
    productName: '스위스밀리터리 피칼리 SM-O320 (20인치)',
    minPrice: 105574,
    category: '1824|228109|228796|231538',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=123693374',
  }, watchSku).matched, false);

  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '93383580',
    productName: '삼성전자 갤럭시워치8 44mm 블루투스(정품)',
    minPrice: 389000,
    category: '224|223027|223030|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=93383580',
  }, watchSku).matched, false);

  const speakerSku = {
    sku_id: 136, model_id: 112, category_code: 'speaker', brand: 'JBL',
    model_name: 'JBL Go 4', model_number: 'JBLGO4',
    sku_code: 'JBLGO4BLKAS', manufacturer_part_number: 'JBLGO4BLKAS',
    storage_gb: null, ram_gb: null, connectivity: 'bluetooth', options_json: {}
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '59927300',
    productName: 'JBL GO 4 (정품)',
    minPrice: 41000,
    category: '224|49727|49734|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=59927300',
  }, speakerSku).matched, true);

  // Reject DUO 2-pack and PartyBox
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '122629658',
    productName: 'JBL GO 4 DUO(정품)',
    minPrice: 69960,
    category: '224|49727|49734|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=122629658',
  }, speakerSku).matched, false);

  const earbudsSku = {
    sku_id: 118, model_id: 97, category_code: 'earbuds', brand: 'Apple',
    model_name: 'AirPods Pro 3', model_number: 'A3063',
    sku_code: 'MFHP4KH/A', manufacturer_part_number: 'MFHP4KH/A',
    storage_gb: null, ram_gb: null, connectivity: 'bluetooth', options_json: {}
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '97405013',
    productName: 'APPLE 에어팟 프로3 MFHP4KH/A (정품)',
    minPrice: 278060,
    category: '224|49729|49740|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=97405013',
  }, earbudsSku).matched, true);

  // Reject single-ear unit
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '97405099',
    productName: 'APPLE 에어팟 프로3 오른쪽 단품 유닛',
    minPrice: 120000,
    category: '224|49729|49740|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=97405099',
  }, earbudsSku).matched, false);

  // Regression: MacBook Pro 14 must NOT match MacBook Pro 16 with "14 코어 CPU"
  const mbp14Max = {
    sku_id: 82, model_id: 69, category_code: 'laptop', brand: 'Apple',
    model_name: 'MacBook Pro 14 (M4 Max)', model_number: 'A3185',
    sku_code: 'A3185-1024-36-WIFI', manufacturer_part_number: 'MX2K3KH/A',
    storage_gb: 1024, ram_gb: 36, connectivity: 'wifi', options_json: { cpu: 'Apple M4 Max' }
  };
  const wrong16Inch = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '70251578',
    productName: 'APPLE 맥북프로16 M4 맥스 14 코어 CPU, 32코어 GPU 실버(램 36GB , SSD 1TB )',
    minPrice: 7190620,
    category: '860|869|12735|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=70251578',
  }, mbp14Max, { matchedQuery: 'MX2K3KH/A' });
  assert.equal(wrong16Inch.matched, false);
  assert.equal(wrong16Inch.exclusionCategory, 'screen_size_mismatch');

  // Regression: LG xboom Buds must NOT match LG xboom Buds Lite
  const xboomBuds = {
    sku_id: 162, model_id: 138, category_code: 'earbuds', brand: 'LG',
    model_name: 'LG xboom Buds', model_number: 'xboom Buds',
    sku_code: 'BUDS.AKORBK', manufacturer_part_number: 'BUDS.AKORBK',
    storage_gb: null, ram_gb: null, connectivity: 'bluetooth', options_json: {}
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '97705973',
    productName: 'LG전자 엑스붐 버즈 라이트(정품)',
    minPrice: 82760,
    category: '224|49729|49740|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=97705973',
  }, xboomBuds).matched, false);

  // Regression: Lenovo Tab Plus (11.5") must NOT match Lenovo Idea Tab Plus or Tab Plus 12.1 Studio
  const tabPlus = {
    sku_id: 157, model_id: 133, category_code: 'tablet', brand: 'Lenovo',
    model_name: 'Lenovo Tab Plus', model_number: 'TB351FU',
    sku_code: 'ZADX0092KR', manufacturer_part_number: 'ZADX0092KR',
    storage_gb: 256, ram_gb: 8, color: '루나 그레이', connectivity: 'wifi',
    options_json: {}, specs_json: { screen_inches: 11.5 }
  };
  assert.equal(catalogSync.matchDanawaItemToCatalogSku({
    productCode: '98074646',
    productName: '레노버 아이디어 탭 플러스 12.1( 256GB )',
    minPrice: 515310,
    category: '224|38768|38783|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=98074646',
  }, tabPlus).matched, false);

  const studioMismatch = catalogSync.matchDanawaItemToCatalogSku({
    productCode: '124198872',
    productName: '레노버 탭 플러스 12.1 스튜디오( 256GB )',
    minPrice: 672800,
    category: '224|38768|38783|0',
    danawaProductUrl: 'https://prod.danawa.com/info/?pcode=124198872',
  }, tabPlus);
  assert.equal(studioMismatch.matched, false);
  assert.equal(studioMismatch.exclusionCategory, 'qualifier_mismatch');
});

test('runCatalogDanawaDryRun classifies shared-color reference SKUs, holds >150% price distortions, and handles empty-products', async () => {
  const skus = [
    // Shared-color pair: iPad Pro 11 (M5) 256GB Space Black & Silver
    {
      sku_id: 124, model_id: 103, category_code: 'tablet', brand: 'Apple',
      model_name: 'iPad Pro 11 (M5)', model_number: 'A3357',
      sku_code: 'MDWK4KH/A', manufacturer_part_number: 'MDWK4KH/A',
      storage_gb: 256, ram_gb: 12, color: '스페이스 블랙', connectivity: 'wifi',
      options_json: {}, specs_json: { screen_inches: 11 }
    },
    {
      sku_id: 125, model_id: 103, category_code: 'tablet', brand: 'Apple',
      model_name: 'iPad Pro 11 (M5)', model_number: 'A3357',
      sku_code: 'MDWL4KH/A', manufacturer_part_number: 'MDWL4KH/A',
      storage_gb: 256, ram_gb: 12, color: '실버', connectivity: 'wifi',
      options_json: {}, specs_json: { screen_inches: 11 }
    },
    // High-price placeholder (>150% of 2,990,000 launch price): MacBook Pro 14 (M4 Pro)
    {
      sku_id: 81, model_id: 68, category_code: 'laptop', brand: 'Apple',
      model_name: 'MacBook Pro 14 (M4 Pro)', model_number: 'A3401',
      sku_code: 'A3401-512-24-WIFI', manufacturer_part_number: 'MX2H3KH/A',
      storage_gb: 512, ram_gb: 24, color: '스페이스 블랙', connectivity: 'wifi',
      options_json: { cpu: 'Apple M4 Pro' }, specs_json: { screen_inches: 14.2 }
    },
    // Empty-products after overseas rejection: JBL Xtreme 4
    {
      sku_id: 104, model_id: 85, category_code: 'speaker', brand: 'JBL',
      model_name: 'JBL Xtreme 4', model_number: 'JBLXTREME4BLKAS',
      sku_code: 'JBLXTREME4BLKAS', manufacturer_part_number: 'JBLXTREME4BLKAS',
      storage_gb: null, ram_gb: null, color: '블랙', connectivity: 'bluetooth',
      options_json: {}, specs_json: {}
    }
  ];

  const mockTransport = async (req) => {
    if (req.query === 'MDWK4KH/A' || req.query === 'MDWL4KH/A') {
      return {
        items: [{
          productCode: '99051092',
          productName: 'APPLE 2025 iPad Pro 11 M5(256GB)',
          minPrice: 1725910,
          category: '224|38768|53984|0',
        }]
      };
    }
    if (req.query === 'MX2H3KH/A') {
      return {
        items: [{
          productCode: '70250585',
          productName: 'APPLE 맥북프로14 M4프로 12코어 CPU, 16코어 GPU 블랙(램24GB, SSD 512GB)',
          minPrice: 6998830,
          category: '860|869|12735|0',
        }]
      };
    }
    if (req.query === 'JBL Xtreme 4' || req.query === 'JBL 익스트림 4') {
      return {
        items: [{
          productCode: '54817142',
          productName: 'JBL XTREME 4 (해외구매)',
          minPrice: 305050,
          category: '224|49727|49734|0',
        }]
      };
    }
    const err = new Error('Danawa search failed: empty-products');
    err.code = 'DANAWA_UPSTREAM_FAILED';
    err.upstreamResult = { ok: false, errorCode: 'empty-products', httpStatus: 200 };
    throw err;
  };

  const report = await catalogSync.runCatalogDanawaDryRun({
    skus,
    transport: mockTransport,
    sleepMs: 0,
    now: new Date('2026-11-18T17:00:00.000Z'),
  });

  assert.equal(report.summary.totalSkusChecked, 4);
  assert.equal(report.summary.matchedSkus, 3);
  assert.equal(report.summary.readyForStorageSkus, 2);
  assert.equal(report.summary.multiColorHardwareCommonReadyCount, 2);
  assert.equal(report.summary.heldPriceVerificationSkus, 1);
  assert.equal(report.summary.unmatchedSkus, 1);

  const ipadBlack = report.skuReports.find(r => r.sku_id === '124');
  const ipadSilver = report.skuReports.find(r => r.sku_id === '125');
  assert.equal(ipadBlack.price_verification_status, 'verified_reference');
  assert.equal(ipadBlack.color_scope, 'hardware_config_common');
  assert.equal(ipadBlack.observation_payload.seller_name, '다나와 기준 최저가');
  assert.equal(ipadBlack.amount_krw, ipadSilver.amount_krw);

  const mbp14Pro = report.skuReports.find(r => r.sku_id === '81');
  assert.equal(mbp14Pro.matched, true);
  assert.equal(mbp14Pro.ready_for_storage, false);
  assert.equal(mbp14Pro.price_verification_status, 'hold_abnormal_premium');
  assert.equal(mbp14Pro.observation_payload, null);

  const xtreme4 = report.skuReports.find(r => r.sku_id === '104');
  assert.equal(xtreme4.matched, false);
  assert.equal(xtreme4.failure_reason, 'OVERSEAS_KEYWORD:해외구매');
});

test('smartphone matcher handles Galaxy Z Fold Special Edition, Galaxy Z TriFold, and >150% scalper ceiling', () => {
  const foldSe = {
    variant_id: '90001655',
    brand: 'samsung',
    model_name: 'Galaxy Z Fold Special Edition',
    domestic_model_number: 'SM-F958N',
    storage_gb: 512,
    ram_gb: 16,
    color: '블랙 쉐도우',
    launch_price_krw: 2789600,
  };
  const okSe = phoneMatcher.matchDanawaItemToVariant({
    productCode: '69465377',
    productName: '삼성전자 갤럭시Z 폴드 스페셜 에디션 512GB, 자급제(정품)',
    minPrice: 3990000,
  }, foldSe, { requireDomesticModelNumber: false });
  assert.equal(okSe.matched, true);

  const trifold = {
    variant_id: '90001656',
    brand: 'samsung',
    model_name: 'Galaxy Z TriFold',
    domestic_model_number: 'SM-F968N',
    storage_gb: 512,
    ram_gb: 16,
    color: '크래프티드 블랙',
    launch_price_krw: 3590400,
  };
  const scalperTrifold = phoneMatcher.matchDanawaItemToVariant({
    productCode: '101628548',
    productName: '삼성전자 갤럭시Z 트라이폴드 512GB, 자급제(정품)',
    minPrice: 8192780,
  }, trifold, { requireDomesticModelNumber: false });
  assert.equal(scalperTrifold.matched, false);
  assert.equal(scalperTrifold.exclusionCategory, 'abnormal_price');
  assert.ok(scalperTrifold.reasons.includes('ABNORMAL_ABOVE_LAUNCH_RATIO'));
});

test('persistCatalogDanawaObservations blocks DB write without explicit apply, allowDbWrite, and permissionRef', async () => {
  const dryRes = await catalogSync.persistCatalogDanawaObservations(null, [], { apply: false });
  assert.equal(dryRes.applied, false);
  assert.equal(dryRes.reason, 'DRY_RUN_ONLY');

  await assert.rejects(
    () => catalogSync.persistCatalogDanawaObservations(null, [], { apply: true, allowDbWrite: true }),
    err => err.code === 'WRITE_PERMISSION_REF_REQUIRED'
  );
});
