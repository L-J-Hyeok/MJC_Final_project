'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BACKEND_ROOT = path.resolve(__dirname, '..');
const TEST_DIRS = ['test', 'services', 'scripts'];
const SYNTAX_FILES = ['app.js', path.join('bin', 'www')];
const SYNTAX_DIRS = ['auth', 'config', 'db', 'http', 'routes', 'services', 'scripts'];

function collectFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, predicate, out);
    } else if (entry.isFile() && predicate(entry.name, full)) {
      out.push(full);
    }
  }
  return out;
}

function runSyntaxCheck() {
  const files = [];
  for (const rel of SYNTAX_FILES) {
    const full = path.join(BACKEND_ROOT, rel);
    if (fs.existsSync(full)) files.push(full);
  }
  for (const dir of SYNTAX_DIRS) {
    collectFiles(path.join(BACKEND_ROOT, dir), name => name.endsWith('.js'), files);
  }
  const unique = [...new Set(files)].sort();
  let failed = 0;
  for (const file of unique) {
    const res = spawnSync(process.execPath, ['--check', file], {
      cwd: BACKEND_ROOT,
      stdio: 'inherit'
    });
    if (res.status !== 0) failed += 1;
  }
  if (failed > 0) {
    console.error(`[check:syntax] ${failed} file(s) failed syntax verification.`);
    process.exit(1);
  }
  console.log(`[check:syntax] Verified ${unique.length} backend JS files with 0 syntax errors.`);
}

function runTests(filter) {
  const files = [];
  for (const dir of TEST_DIRS) {
    collectFiles(path.join(BACKEND_ROOT, dir), name => name.endsWith('.test.js'), files);
  }
  let targets = [...new Set(files)].sort();
  if (filter) {
    const needle = String(filter).toLowerCase();
    targets = targets.filter(f => path.relative(BACKEND_ROOT, f).toLowerCase().includes(needle));
  }
  if (!targets.length) {
    console.error(`[test] No test files matched${filter ? ` filter "${filter}"` : ''}.`);
    process.exit(1);
  }
  const env = {
    ...process.env,
    AI_PROVIDER: process.env.AI_PROVIDER || 'mock',
    NODE_ENV: process.env.NODE_ENV || 'test'
  };
  const relTargets = targets.map(f => path.relative(BACKEND_ROOT, f));
  const res = spawnSync(process.execPath, ['--test', ...relTargets], {
    cwd: BACKEND_ROOT,
    env,
    stdio: 'inherit'
  });
  process.exit(res.status === null ? 1 : res.status);
}

const args = process.argv.slice(2);
if (args.includes('--syntax')) {
  runSyntaxCheck();
} else {
  const filterIdx = args.indexOf('--filter');
  const filter = filterIdx >= 0 ? args[filterIdx + 1] : null;
  runTests(filter);
}
