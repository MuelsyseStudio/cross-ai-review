/**
 * Standalone portable mock cospan environment so CI tests run cleanly
 * on Windows, macOS, and Linux without requiring real cospan installed.
 * Supports simulated exit-2 wait retries and non-idempotent mapping checks.
 */

import fs from 'node:fs';
import path from 'node:path';

export function createMockCospanEnv(rootDir) {
  const cospanHome = path.join(rootDir, 'mock-cospan-home');
  const repoDir = path.join(cospanHome, 'repo');
  const binDir = path.join(repoDir, 'bin');
  const srcDir = path.join(repoDir, 'src');
  const driversDir = path.join(srcDir, 'drivers');
  const fakeBinsDir = path.join(rootDir, 'fake-bins');

  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(driversDir, { recursive: true });
  fs.mkdirSync(fakeBinsDir, { recursive: true });

  const claudeMarker = path.join(rootDir, 'claude-probed.marker');
  for (const name of ['agy', 'codex', 'claude', 'dsh', 'cursor']) {
    const ext = process.platform === 'win32' ? '.cmd' : '.sh';
    const file = path.join(fakeBinsDir, `${name}${ext}`);
    const body =
      name === 'claude'
        ? process.platform === 'win32'
          ? `@echo probed > "${claudeMarker}"\r\n@echo 1.0.0\r\n`
          : `#!/bin/sh\necho probed > "${claudeMarker}"\necho 1.0.0\n`
        : process.platform === 'win32'
          ? `@echo 1.0.0\r\n`
          : `#!/bin/sh\necho 1.0.0\n`;
    fs.writeFileSync(file, body, 'utf8');
    if (process.platform !== 'win32') fs.chmodSync(file, 0o755);
  }

  fs.writeFileSync(
    path.join(srcDir, 'targets.mjs'),
    `import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FAKE_BINS = ${JSON.stringify(fakeBinsDir)};
const EXT = process.platform === 'win32' ? '.cmd' : '.sh';

export function loadEffectiveConfig({ workspaceRoot } = {}) {
  const config = {
    permissions: 'restricted',
    defaults: {
      agy: { model: 'gemini-4-neon-high', effort: 'high' },
      codex: { model: 'gpt-6.2-sol', effort: 'high' },
      claude: { model: 'sonnet', effort: 'high' },
      dsh: { model: 'inherit', effort: 'inherit' },
      cursor: { model: 'inherit', effort: 'inherit' },
    },
    mappings: {
      agy: { neon: 'gemini-4-neon-high', opus: 'claude-opus-5-5-high' },
      codex: { sol: 'gpt-6.2-sol', astra: 'gpt-6.3-astra', chain1: 'chain2', chain2: 'gpt-6.2-sol' },
      claude: { sonnet: 'sonnet', opus: 'opus' },
      dsh: { pro: 'deepseek-v4-pro', flash: 'deepseek-flash' },
      cursor: { grok: 'grok-4.7-high', auto: 'auto' },
    },
  };
  const loadedFiles = [];
  if (workspaceRoot) {
    const wsCfg = path.join(workspaceRoot, '.cospan', 'config.json');
    if (fs.existsSync(wsCfg)) {
      const parsed = JSON.parse(fs.readFileSync(wsCfg, 'utf8'));
      loadedFiles.push(wsCfg);
      for (const sec of ['defaults', 'mappings']) {
        if (parsed[sec]) {
          for (const [k, v] of Object.entries(parsed[sec])) {
            config[sec][k] = { ...(config[sec][k] || {}), ...v };
          }
        }
      }
    }
  }
  return { config, loadedFiles };
}

export function resolveTargetBinary(id) {
  const envMap = { agy: 'AGY_BIN', codex: 'CODEX_BIN', claude: 'CLAUDE_BIN', dsh: 'DSH_BIN', cursor: 'CURSOR_BIN' };
  if (envMap[id] && process.env[envMap[id]]) return process.env[envMap[id]];
  const p = path.join(FAKE_BINS, id + EXT);
  return fs.existsSync(p) ? p : null;
}

export function workspaceTrajectoryDir(root) {
  const h = createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 12);
  return path.join(process.env.COSPAN_HOME || ${JSON.stringify(cospanHome)}, 'trajectories', 'ws-' + h);
}

export function resolveJobModelAndEffort({ driver, model, effort, config, prior }) {
  if (!prior) return driver.resolveConfig({ kind: 'send', model, effort, config });
  if (!model && !effort) return { model: prior.model ?? null, effort: prior.effort ?? null };
  return driver.resolveConfig({ kind: 'send', model: model || prior.model, effort: effort || prior.effort, config });
}
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(driversDir, 'index.mjs'),
    `function makeDriver(id) {
  return {
    id,
    resolveConfig({ model, effort, config }) {
      const defs = config?.defaults?.[id] || {};
      const maps = config?.mappings?.[id] || {};
      const raw = model || defs.model || 'inherit';
      const resolved = raw === 'inherit' ? null : (Object.hasOwn(maps, raw) ? maps[raw] : raw);
      const eff = effort || (defs.effort === 'inherit' ? null : defs.effort) || null;
      return { model: resolved, effort: eff };
    },
  };
}
export const DRIVERS = {
  agy: makeDriver('agy'),
  codex: makeDriver('codex'),
  claude: makeDriver('claude'),
  dsh: makeDriver('dsh'),
  cursor: makeDriver('cursor'),
};
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(driversDir, 'dsh-protocol.mjs'),
    `import os from 'node:os';
import path from 'node:path';
export function dshHomeDir() { return process.env.DSH_HOME || path.join(os.homedir(), '.dsh'); }
export function extractDshAgentDefaultModelFromText() { return null; }
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(srcDir, 'job-store.mjs'),
    `import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { workspaceTrajectoryDir } from './targets.mjs';

export function repoRoot(cwd = process.cwd()) {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (out) return path.normalize(out);
  } catch {}
  return path.resolve(cwd);
}

export function lookupJob(id, root = repoRoot()) {
  const dir = workspaceTrajectoryDir(root);
  const statePath = path.join(dir, 'state.json');
  if (!fs.existsSync(statePath)) return null;
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const job = (state.jobs || []).find((j) => j.id === id) || null;
  return job ? { job, root } : null;
}

export function liveJobStatus(job) { return job?.status || 'missing'; }
`,
    'utf8'
  );

  const cospanBin = path.join(binDir, 'cospan.mjs');
  fs.writeFileSync(
    cospanBin,
    `#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadEffectiveConfig, workspaceTrajectoryDir } from '../src/targets.mjs';
import { DRIVERS } from '../src/drivers/index.mjs';
import { repoRoot } from '../src/job-store.mjs';

const args = process.argv.slice(2);
const cmd = args[0];

function getFlag(name) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
}
function hasFlag(name) { return args.includes(name); }

const cwd = process.cwd();
const root = repoRoot(cwd);
const trajDir = workspaceTrajectoryDir(root);
const jobsDir = path.join(trajDir, 'jobs');
const statePath = path.join(trajDir, 'state.json');
const waitCounterPath = path.join(trajDir, 'wait-calls.txt');
fs.mkdirSync(jobsDir, { recursive: true });

function readState() {
  if (!fs.existsSync(statePath)) return { jobs: [] };
  return JSON.parse(fs.readFileSync(statePath, 'utf8'));
}
function writeState(s) { fs.writeFileSync(statePath, JSON.stringify(s, null, 2)); }

if (cmd === 'send' || cmd === 'continue') {
  const prompt = hasFlag('--stdin') ? fs.readFileSync(0, 'utf8') : (getFlag('--prompt') || '');
  const state = readState();
  let target = getFlag('--to');
  let prior = null;
  if (cmd === 'continue') {
    const pid = getFlag('--id');
    prior = state.jobs.find((j) => j.id === pid);
    if (!prior) { process.stderr.write('prior not found\\n'); process.exit(1); }
    target = prior.target;
  }
  const { config } = loadEffectiveConfig({ workspaceRoot: root });
  const driver = DRIVERS[target];
  const resolved = driver.resolveConfig({
    model: getFlag('--model') || prior?.model,
    effort: getFlag('--effort') || prior?.effort,
    config,
  });
  const id = target + '-mock-' + randomBytes(3).toString('hex');
  const resultFile = path.join(jobsDir, id + '.result.md');
  const body = '### 1. Verdict\\nAPPROVE\\n\\n### 2. Findings\\nMock cospan review target=' + target + ' model=' + resolved.model + ' promptLen=' + prompt.length + '\\n';
  fs.writeFileSync(resultFile, body, 'utf8');
  fs.writeFileSync(resultFile + '.status.json', JSON.stringify({ status: 'done', warnings: false }), 'utf8');

  const record = {
    id,
    target,
    cwd,
    status: 'done',
    readonly: process.env.MOCK_MISMATCH_READONLY === '1' ? false : (cmd === 'continue' ? Boolean(prior.readonly) : hasFlag('--readonly')),
    permissions: hasFlag('--restricted') ? 'restricted' : 'unrestricted',
    raw: cmd === 'continue' ? Boolean(prior.raw) : hasFlag('--raw'),
    model: resolved.model,
    effort: resolved.effort,
    conversation_id: prior?.conversation_id || ('conv-' + id),
    result_file: resultFile,
  };
  state.jobs.push(record);
  writeState(state);
  process.stdout.write(JSON.stringify({
    job_id: record.id,
    target: record.target,
    status: 'running',
    readonly: record.readonly,
    permissions: record.permissions,
    model: record.model,
    effort: record.effort,
  }) + '\\n');
  process.exit(0);
}

if (cmd === 'wait') {
  const prev = fs.existsSync(waitCounterPath) ? Number(fs.readFileSync(waitCounterPath, 'utf8').trim()) : 0;
  fs.writeFileSync(waitCounterPath, String(prev + 1), 'utf8');
  // Simulate exit 2 once when MOCK_WAIT_RETRY_ONCE=1 to test run-batch in-process retry loop!
  if (process.env.MOCK_WAIT_RETRY_ONCE === '1' && prev === 0) {
    process.stdout.write(JSON.stringify({ status: 'running', pending_ids: [args[1]] }) + '\\n');
    process.exit(2);
  }
  process.stdout.write('WAIT_OK\\n');
  process.exit(0);
}

if (cmd === 'result') {
  const id = args[1];
  const job = readState().jobs.find((j) => j.id === id);
  if (!job || !fs.existsSync(job.result_file)) process.exit(1);
  process.stdout.write(fs.readFileSync(job.result_file, 'utf8'));
  process.exit(0);
}

if (cmd === 'cancel') {
  fs.appendFileSync(path.join(trajDir, 'cancelled.log'), String(args[1] || '') + '\\n', 'utf8');
  process.exit(0);
}
process.exit(1);
`,
    'utf8'
  );

  return { cospanHome, cospanBin, claudeMarker };
}
