'use strict';
const connection = require('../db/connection');
function createNewsMetadata(getDb = () => connection.getDatabase()) {
  const details = require('./community-details').createDetails(getDb);
  async function decorate(rows) {
    if (!rows.length) return rows;
    const db = getDb();
    const [[state]] = await db.query("SELECT to_regclass('public.editorial_news_metadata') IS NOT NULL AS ready");
    if (!state.ready) return rows;
    const [metadata] = await db.query('SELECT * FROM public.editorial_news_metadata WHERE post_id IN (:ids)', { replacements: { ids: rows.map(r => r.id) } });
    const byId = new Map(metadata.map(r => [r.post_id, r]));
    return Promise.all(rows.map(async row => {
      const meta = byId.get(row.id);
      if (!meta) return row;
      const devices = [];
      for (const ref of meta.devices) {
        try { const device = await details.resolveDevice(ref); if (device) devices.push(device); }
        catch (error) { if (!['DEVICE_UNAVAILABLE','NOT_FOUND','INVALID_INPUT'].includes(error.code)) throw error; }
      }
      return { ...row, publisher: meta.publisher, source_title: meta.source_title,
        source_published_on: String(meta.source_published_on).slice(0,10), product_category: meta.product_category,
        connection_note: meta.connection_note, related_devices: devices, summary_kind: 'editorial' };
    }));
  }
  return { decorate };
}
module.exports = { createNewsMetadata };
