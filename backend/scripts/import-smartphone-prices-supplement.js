'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { connect, close } = require('../db/connection');
const sync = require('../services/danawa-price-sync');

const DEFAULT_DATA_FILE = path.resolve(__dirname, '../data/smartphone-prices-supplement-2026-11-19.json');

/**
 * Parse CLI arguments without exposing secrets or allowing implicit DB writes.
 */
function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const fileArg = argv.find(arg => arg.startsWith('--file='));
  const permArg = argv.find(arg => arg.startsWith('--permission-ref='));
  return {
    apply,
    filePath: fileArg ? path.resolve(fileArg.slice('--file='.length)) : DEFAULT_DATA_FILE,
    permissionRef: permArg ? permArg.slice('--permission-ref='.length).trim() : null
  };
}

/**
 * Build validated offer payloads for persistDanawaReferenceObservations.
 */
async function buildValidatedOffers(db, records, now) {
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const offers = [];

  for (const item of records) {
    const variant = await db.models.smartphone_variants.findByPk(item.variant_id, { raw: true });
    if (!variant || String(variant.smartphone_id) !== String(item.smartphone_id)) {
      throw new Error(`Variant mismatch for smartphone_id=${item.smartphone_id}, variant_id=${item.variant_id}`);
    }
    if (!item.is_new || !item.is_unlocked) {
      throw new Error(`Policy violation (must be new & unlocked) for pcode=${item.pcode}`);
    }
    if (!Number.isInteger(item.amount_krw) || item.amount_krw <= 0) {
      throw new Error(`Invalid KRW amount for pcode=${item.pcode}`);
    }
    if (!/^https:\/\/prod\.danawa\.com\/info\/\?pcode=\d+$/.test(item.source_url)) {
      throw new Error(`Invalid Danawa canonical URL: ${item.source_url}`);
    }
    const existingCount = await db.models.price_observations.count({
      where: { variant_id: String(item.variant_id) }
    });
    if (existingCount > 0) {
      offers.push({
        skip: true,
        reason: `existing_observations:${existingCount}`,
        item
      });
      continue;
    }

    offers.push({
      skip: false,
      item,
      offer: {
        payload: {
          variant_id: String(item.variant_id),
          source_name: item.source_name || 'danawa-cli',
          source_url: item.source_url,
          seller_name: item.seller_name || '다나와 기준 최저가',
          amount_krw: item.amount_krw,
          shipping_krw: null,
          observed_at: now.toISOString(),
          expires_at: expiresAt,
          conditions_text: `다나와 검색 기준 참고 최저가 (판매조건·배송비 미확인) [pcode:${item.pcode}] [scope:${item.scope || 'capacity_common'}]`,
          unconditional: false,
          in_stock: false,
          is_new: true,
          is_unlocked: true
        }
      }
    });
  }

  return offers;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const parsed = JSON.parse(fs.readFileSync(args.filePath, 'utf8'));
  const records = Array.isArray(parsed) ? parsed : parsed.records;
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`No price supplement records in ${args.filePath}`);
  }
  if (args.apply && !args.permissionRef) {
    throw new Error('Explicit --permission-ref=... is required when using --apply');
  }

  const db = await connect();
  try {
    const now = new Date();
    const built = await buildValidatedOffers(db, records, now);
    const activeOffers = built.filter(entry => !entry.skip).map(entry => entry.offer);
    const skipped = built.filter(entry => entry.skip);

    if (!args.apply) {
      const dryRunResult = await sync.persistDanawaReferenceObservations(db, activeOffers, {
        apply: false,
        allowDbWrite: false,
        ttlHours: 24,
        now
      });
      console.log(JSON.stringify({
        mode: 'dry-run',
        file: args.filePath,
        total_records: records.length,
        ready_to_insert: activeOffers.length,
        skipped: skipped.map(s => ({ model_name: s.item.model_name, reason: s.reason })),
        preview: activeOffers.map(o => ({
          variant_id: o.payload.variant_id,
          amount_krw: o.payload.amount_krw,
          source_url: o.payload.source_url,
          conditions_text: o.payload.conditions_text
        })),
        persist_result: dryRunResult
      }, null, 2));
      return;
    }

    const applyResult = await sync.persistDanawaReferenceObservations(db, activeOffers, {
      apply: true,
      allowDbWrite: true,
      permissionRef: args.permissionRef,
      ttlHours: 24,
      now
    });
    console.log(JSON.stringify({
      mode: 'apply',
      file: args.filePath,
      total_records: records.length,
      inserted_offers: activeOffers.length,
      skipped: skipped.map(s => ({ model_name: s.item.model_name, reason: s.reason })),
      persist_result: applyResult
    }, null, 2));
  } finally {
    await close();
  }
}

main().catch(error => {
  console.error('IMPORT_SMARTPHONE_PRICES_SUPPLEMENT_ERROR:', error.code || error.message);
  process.exitCode = 1;
});
