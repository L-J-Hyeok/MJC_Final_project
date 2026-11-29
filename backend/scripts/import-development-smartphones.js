'use strict';

const { Op } = require('sequelize');
const connection = require('../db/connection');
const { readConfig } = require('../config/database');
const { planUpsert, validateBundle } = require('./prepare-smartphone-upsert');
const bundle = require('../data/smartphone-official-specs-2026-11-16.json');

const modelFields = [
  'brand', 'model_name', 'domestic_model_number', 'released_on_kr', 'os', 'chipset',
  'screen_inches', 'refresh_hz', 'battery_mah', 'weight_g', 'supports_5g', 'wireless_charging'
];
const detailFields = [
  'cpu_cores', 'gpu_cores', 'main_camera_mp', 'ultrawide_camera_mp', 'telephoto_cameras',
  'optical_quality_zoom', 'front_camera_mp', 'wireless_charging_w'
];
const pick = (object, fields) => Object.fromEntries(fields
  .filter(field => Object.hasOwn(object, field)).map(field => [field, object[field]]));
const missingValues = (old, values) => Object.fromEntries(Object.entries(values)
  .filter(([field, value]) => old[field] == null && value != null));
const verifiedAt = new Date(bundle.checked_at + 'T00:00:00+09:00');

function verificationValues(existing, sourceName, source, metadata) {
  if (['held', 'rejected'].includes(existing.review_status) || existing.is_test) {
    throw new Error('REVIEW_STATUS_CONFLICT');
  }
  if (existing.verified && ['legacy', 'approved'].includes(existing.review_status)) return {};
  return {
    verified: true,
    verified_at: verifiedAt,
    source_name: sourceName,
    source_url: source.url,
    review_status: 'approved',
    review_metadata_json: { ...existing.review_metadata_json, ...metadata, development_only: true }
  };
}

async function importBundle(db, apply) {
  return db.transaction(async transaction => {
    const { smartphones, smartphone_variants: variants } = db.models;
    const transactionOptions = { transaction };
    const readOptions = apply ? { transaction, lock: transaction.LOCK.UPDATE } : transactionOptions;
    const phones = await smartphones.findAll({
      where: { [Op.or]: bundle.models.map(model => ({
        brand: model.brand,
        [Op.or]: [{ domestic_model_number: model.domestic_model_number }, { model_name: model.model_name }]
      })) },
      order: [['id', 'ASC']],
      ...readOptions
    });
    const options = phones.length ? await variants.findAll({
      where: { smartphone_id: phones.map(phone => phone.id) },
      order: [['id', 'ASC']],
      ...readOptions
    }) : [];
    const modelById = new Map(phones.map(row => [String(row.id), row]));
    const optionById = new Map(options.map(row => [String(row.id), row]));
    const inventory = {
      models: phones.map(row => ({
        ...row.get({ plain: true }), key: String(row.id),
        screen_inches: row.screen_inches == null ? null : Number(row.screen_inches),
        weight_g: row.weight_g == null ? null : Number(row.weight_g)
      })),
      variants: options.map(row => ({
        ...row.get({ plain: true }), model_key: String(row.smartphone_id),
        official_sku: row.review_metadata_json?.official_sku || null
      }))
    };
    const plan = planUpsert(bundle, inventory);
    if (plan.conflicts.length) throw new Error('CATALOG_CONFLICT ' +
      plan.conflicts.map(conflict => conflict.key + '/' + conflict.reason).join(', '));

    const modelIds = new Map(plan.preserve_models.map(row => [row.key, row.existing_id]));
    const optionIds = new Map(plan.preserve_variants.map(row => [row.model_key, row.existing_id]));
    const result = {
      mode: apply ? 'DEVELOPMENT_APPLY' : 'DEVELOPMENT_DRY_RUN',
      models: { inserted: 0, updated: 0, unchanged: 0 },
      variants: { inserted: 0, updated: 0, unchanged: 0 }
    };

    async function persist(table, existing, values, summary) {
      if (!existing) {
        summary.inserted++;
        return apply ? table.create(values, transactionOptions) : null;
      }
      if (!Object.keys(values).length) {
        summary.unchanged++;
        return existing;
      }
      summary.updated++;
      return apply ? existing.update(values, transactionOptions) : existing;
    }

    for (const model of bundle.models) {
      const existing = modelById.get(String(modelIds.get(model.key)));
      const old = existing?.get({ plain: true }) || {};
      const facts = pick(model, modelFields);
      const details = missingValues(old.details_json || {}, pick(model.details_json, detailFields));
      const sourceName = model.brand === 'apple' ? 'Apple Korea' : 'Samsung Korea';
      const saved = await persist(smartphones, existing, {
        ...(existing ? missingValues(old, facts) : { ...facts, is_test: false }),
        ...missingValues(old, { official_product_url: model.links.official_product.url }),
        ...(Object.keys(details).length ? { details_json: { ...old.details_json, ...details } } : {}),
        ...verificationValues(old, sourceName, model.source_refs.specs, { source_refs: model.source_refs })
      }, result.models);

      const option = bundle.variants.find(row => row.model_key === model.key);
      const existingOption = optionById.get(String(optionIds.get(model.key)));
      const oldOption = existingOption?.get({ plain: true }) || {};
      const launch = option.launch_price.amount_krw;
      if (oldOption.launch_price_krw != null && Number(oldOption.launch_price_krw) !== launch) {
        throw new Error('LAUNCH_PRICE_CONFLICT ' + model.key);
      }
      const launchSource = model.source_refs[option.launch_price.source_ids[0]];
      await persist(variants, existingOption, {
        ...(existingOption ? missingValues(oldOption, { ram_gb: option.ram_gb }) : {
          smartphone_id: saved?.id, ...pick(option, ['storage_gb', 'ram_gb', 'color'])
        }),
        ...missingValues(oldOption, { launch_price_krw: launch }),
        ...(oldOption.launch_price_metadata_json?.status === 'approved' ? {} : {
          launch_price_metadata_json: {
            ...oldOption.launch_price_metadata_json, status: 'approved',
            source_url: launchSource.url, checked_at: launchSource.checked_at
          }
        }),
        ...verificationValues(oldOption, sourceName, model.source_refs.store, {
          official_sku: option.official_sku, sku_verification_source: option.sku_verification_source || null
        })
      }, result.variants);
    }
    return result;
  });
}

async function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== '--apply')) throw Error('INVALID_ARGUMENT');
  const config = readConfig(process.env);
  if (process.env.NODE_ENV !== 'development' ||
      !['127.0.0.1', '::1'].includes(config.options.host) ||
      !/^final_project_(dev|test_[a-z0-9_]+)$/.test(config.database)) {
    throw Error('LOCAL_DEVELOPMENT_DATABASE_REQUIRED');
  }
  validateBundle(bundle);
  try {
    const db = await connection.connect();
    console.log(JSON.stringify(await importBundle(db, args[0] === '--apply'), null, 2));
  } finally {
    await connection.close();
  }
}

main(process.argv.slice(2)).catch(error => {
  const message = error.message || '';
  const safe = /^(INVALID_ARGUMENT|LOCAL_DEVELOPMENT_DATABASE_REQUIRED|REVIEW_STATUS_CONFLICT|CATALOG_CONFLICT [\w:/ ,.-]+|LAUNCH_PRICE_CONFLICT [\w-]+)$/.test(message);
  console.error(safe ? message : (error.code || error.original?.code || 'DEVELOPMENT_IMPORT_FAILED'));
  process.exitCode = 1;
});
