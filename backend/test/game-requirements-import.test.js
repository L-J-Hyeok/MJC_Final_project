'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateAndPrepareDataset } = require('../scripts/import-game-requirements');

const DATASET_PATH = path.resolve(__dirname, '../data/game-requirements-2026-11-19.json');

test('game requirements JSON passes full Phase 2 validation and deferral rules', () => {
  const raw = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf8'));
  const prepared = validateAndPrepareDataset(raw);

  assert.equal(prepared.summary.games_total, 25);
  assert.equal(prepared.summary.platforms_total, 43);
  assert.equal(prepared.summary.eligible_requirements_total, 65);
  assert.equal(prepared.summary.deferred_count, 4);

  const gta = prepared.games.find((g) => g.slug === 'grand-theft-auto-vi');
  assert.ok(gta);
  assert.equal(gta.verification_status, 'unpublished');
  assert.equal(gta.platforms.length, 0);
  assert.equal(gta.requirements.length, 0);

  for (const slug of ['block-blast', 'brawl-stars', 'royal-match']) {
    const g = prepared.games.find((x) => x.slug === slug);
    assert.ok(g);
    const androidReq = g.requirements.find((r) => r.platform === 'android');
    assert.equal(androidReq, undefined, `${slug} unverified android row must be deferred`);
    const iosReq = g.requirements.find((r) => r.platform === 'ios');
    assert.ok(iosReq);
    assert.equal(iosReq.storage_mb, null, `${slug} App Store download size must not be saved as storage_mb`);
  }
});

test('validateAndPrepareDataset rejects unverified records containing fabricated specs', () => {
  assert.throws(
    () =>
      validateAndPrepareDataset({
        games: [
          {
            slug: 'fake-game',
            requested_list_group: 'mobile',
            official_title: 'Fake Game',
            title_ko: '가짜 게임',
            release_status: 'released',
            released_on: '2026-01-01',
            platforms_supported: ['android'],
            official_site_url: 'https://example.com/game',
            verification_status: 'partial',
            requirements: [
              {
                platform: 'android',
                os_family: 'android',
                tier: 'minimum',
                verification_status: 'unverified',
                source_priority: 4,
                source_name: 'Google Play',
                source_url: 'https://play.google.com/store/apps/details?id=fake',
                checked_on: '2026-11-19',
                ram_mb: 4096
              }
            ]
          }
        ]
      }),
    /UNVERIFIED_ROW_CONTAINS_SPECS/
  );
});
