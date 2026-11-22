'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const channels = {
  community: ['buying', 'usage', 'compare'],
  news: ['release', 'software', 'industry'],
};
const maxPerChannel = 200;

function failure(status, code) {
  return Object.assign(new Error(code), { status, code });
}

function validateChannel(channel) {
  if (!Object.hasOwn(channels, channel)) throw failure(404, 'NOT_FOUND');
}

function validatePost(channel, input = {}) {
  const title = typeof input?.title === 'string' ? input.title.trim() : '';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  const { category, active } = input || {};
  if (!title || title.length > 100 || !body || body.length > 2500 ||
      !channels[channel].includes(category) || typeof active !== 'boolean') {
    throw failure(422, 'INVALID_INPUT');
  }
  let source_url = null;
  if (channel === 'news') {
    try {
      if (typeof input.source_url !== 'string' || input.source_url.length > 500) throw new Error();
      const url = new URL(input.source_url);
      if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 500) throw new Error();
      source_url = url.href;
    } catch {
      throw failure(422, 'INVALID_INPUT');
    }
  }
  return { title, body, category, active, source_url };
}

function publicSummary({ id, title, body, category, source_url, published_at }) {
  const excerpt = body.replace(/\s+/g, ' ');
  return { id, title, category, source_url, published_at, excerpt: excerpt.length > 150 ? excerpt.slice(0, 150) + '…' : excerpt };
}

function createEditorialStore(file = path.resolve(__dirname, '../data/editorial.local.json')) {
  if (arguments.length === 0) return require('./editorial-postgres').createStore();
  let queue = Promise.resolve();
  async function read() {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return { community: [], news: [] };
      throw error;
    }
  }

  function change(channel, apply) {
    validateChannel(channel);
    const result = queue.then(async () => {
      const data = await read();
      const value = apply(data[channel]);
      const temp = file + '.' + randomUUID();
      try {
        await fs.writeFile(temp, JSON.stringify(data), { flag: 'wx' });
        await fs.rename(temp, file);
      } finally {
        await fs.rm(temp, { force: true });
      }
      return value;
    });
    queue = result.catch(() => {});
    return result;
  }

  return {
    async list(channel, { admin = false } = {}) {
      validateChannel(channel);
      const rows = (await read())[channel];
      if (admin) return rows;
      return rows.filter(row => row.active)
        .sort((a, b) => b.published_at.localeCompare(a.published_at))
        .map(publicSummary);
    },
    async detail(channel, id) {
      validateChannel(channel);
      const row = (await read())[channel].find(entry => entry.id === id && entry.active);
      if (!row) throw failure(404, 'NOT_FOUND');
      return { ...publicSummary(row), body: row.body };
    },
    save(channel, input, id) {
      validateChannel(channel);
      const fields = validatePost(channel, input);
      return change(channel, rows => {
        const index = id ? rows.findIndex(row => row.id === id) : -1;
        if (id && index < 0) throw failure(404, 'NOT_FOUND');
        if (!id && rows.length >= maxPerChannel) throw failure(409, 'EDITORIAL_LIMIT');
        const prev = rows[index];
        const now = new Date().toISOString();
        const row = {
          ...fields,
          id: prev?.id || randomUUID(),
          created_at: prev?.created_at || now,
          updated_at: now,
          published_at: fields.active ? prev?.published_at || now : null,
        };
        if (prev) rows.splice(index, 1);
        rows.unshift(row);
        return row;
      });
    },
    remove(channel, id) {
      return change(channel, rows => {
        const index = rows.findIndex(row => row.id === id);
        if (index < 0) throw failure(404, 'NOT_FOUND');
        rows.splice(index, 1);
        return { id, deleted: true };
      });
    },
  };
}

module.exports = { createEditorialStore, validatePost, publicSummary, channels };
