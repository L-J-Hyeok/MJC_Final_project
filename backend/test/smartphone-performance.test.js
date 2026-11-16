'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const performance = require('../services/smartphone-performance');

const sample = {
  smartphone_id: '1', domestic_model_number: 'FIXTURE-A', metric: 'cpu', unit: 'score',
  method_name: 'Synthetic protocol only', method_version: '1.0', test_conditions: 'Isolated test',
  device_settings: 'Fixed fixture settings', source_name: 'Synthetic fixture only',
  source_url: 'https://example.invalid/synthetic', measured_value: 123,
  measured_on: '2025-01-01', checked_on: '2025-01-02'
};

test('performance validation rejects malformed sources, dates, values and units', () => {
  for (const changes of [
    { source_url: 'http://example.invalid/' }, { source_url: 'https://u:p@example.invalid/' },
    { method_version: '' }, { device_settings: '' }, { measured_on: '2025-02-30' },
    { checked_on: '2024-12-31' }, { unit: 'fps' }, { measured_value: '123' },
    { measured_value: Infinity }, { measured_value: -1 }, { measured_value: 1000000001 }
  ]) assert.throws(() => performance.normalizeMeasurement({ ...sample, ...changes }), /INVALID_PERFORMANCE/);
});

test('missing optional measurement table leaves existing engines with no evidence', async () => {
  const noTable = { models: { [performance.TABLE]: { findAll: async () => {
    throw Object.assign(new Error('missing'), { original: { code: 'ER_NO_SUCH_TABLE' } });
  } } } };
  assert.deepEqual(await performance.loadVerified(noTable, [{ smartphone_id: '1' }]), []);
  assert.equal(performance.compareMeasurements([], { smartphone_id: '1' }, { smartphone_id: '2' }).status, 'insufficient_data');
});

test('summarizeMeasurements and compareMeasurements handle verified rows and protocol mismatches', () => {
  const owned = { smartphone_id: '1', variant_id: '1' };
  const candidate = { smartphone_id: '2', variant_id: '2' };
  const mk = extra => performance.normalizeMeasurement({ ...sample, ...extra, verification_status: 'verified' });
  const rows = [
    mk({}),
    mk({ variant_id: '1', metric: 'gpu', unit: 'score' }),
    mk({ variant_id: '1', metric: 'sustained', unit: 'fps' }),
    mk({ variant_id: '1', metric: 'camera_photo', unit: 'score' }),
    mk({ variant_id: '1', metric: 'camera_video', unit: 'score' }),
    mk({ variant_id: '1', metric: 'battery_runtime', unit: 'minutes' }),
    mk({ smartphone_id: '2', variant_id: '2', domestic_model_number: 'FIXTURE-B' }),
    mk({ smartphone_id: '2', variant_id: '2', domestic_model_number: 'FIXTURE-B', metric: 'gpu', unit: 'score', method_version: '2.0' })
  ];

  const summary = performance.summarizeMeasurements(rows, owned);
  assert.deepEqual([summary.game, summary.camera, summary.battery], [true, true, true]);
  assert.equal(summary.measurements.length, 6);
  assert.equal(performance.summarizeMeasurements(rows, { smartphone_id: '1' }).measurements.length, 1);

  const comparison = performance.compareMeasurements(rows, owned, candidate);
  assert.equal(comparison.status, 'comparable');
  assert.deepEqual(comparison.comparisons.map(pair => pair.metric), ['cpu']);
  assert.deepEqual(comparison.unmatched_candidate.map(row => row.metric), ['gpu']);
  assert.equal(performance.compareMeasurements(rows.filter(row => row.metric === 'gpu'), owned, candidate).status, 'different_protocol');
});
