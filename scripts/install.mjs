#!/usr/bin/env node
/**
 * Cross-platform installer for cross-ai-review skill.
 *
 * Validates ALL arguments, presets, paths, and replacement safety BEFORE
 * mutating any file on disk (zero partial deletion on invalid args).
 *
 * Usage:
 *   node scripts/install.mjs [--hosts all|agents,antigravity,claude,codex,cursor]
 *                            [--preset default|strict-claude|china-models]
 *                            [--copy] [--force] [--dry-run]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_PRESETS, globalUserConfigPath } from '../skills/cross-ai-review/scripts/providers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SOURCE_SKILL_DIR = path.join(REPO_ROOT, 'skills', 'cross-ai-review');
const SKILL_NAME = 'cross-ai-review';

function hostTargetPaths(home) {
  return {
    agents: path.join(home, '.agents', 'skills', SKILL_NAME),
    antigravity: path.join(home, '.gemini', 'config', 'skills', SKILL_NAME),
    claude: path.join(home, '.claude', 'skills', SKILL_NAME),
    codex: path.join(home, '.codex', 'skills', SKILL_NAME),
    cursor: path.join(home, '.cursor', 'skills', SKILL_NAME),
  };
}

function parseStrictInstallerArgs(argv) {
  const booleans = new Set(['copy', 'force', 'dry-run', 'help']);
  const values = new Set(['hosts', 'preset', 'home']);
  const seen = new Set();
  const opts = {
    hosts: 'agents,antigravity,claude',
    preset: null,
    copy: false,
    force: false,
    dryRun: false,
    home: os.homedir(),
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h') {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith('--')) {
      throw new Error(`unexpected positional argument: ${arg}`);
    }

    const eqIdx = arg.indexOf('=');
    const key = eqIdx === -1 ? arg.slice(2) : arg.slice(2, eqIdx);
    const inlineVal = eqIdx === -1 ? undefined : arg.slice(eqIdx + 1);

    if (seen.has(key)) throw new Error(`duplicate flag "--${key}"`);
    seen.add(key);

    if (booleans.has(key)) {
      if (inlineVal !== undefined) {
        throw new Error(`boolean flag "--${key}" does not accept a value`);
      }
      if (key === 'dry-run') opts.dryRun = true;
      else opts[key] = true;
      continue;
    }

    if (values.has(key)) {
      let val = inlineVal;
      if (val === undefined) {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          throw new Error(`flag "--${key}" requires a non-flag value`);
        }
        val = next;
        i += 1;
      }
      if (!val || val.startsWith('--')) {
        throw new Error(`flag "--${key}" received invalid value "${val}"`);
      }
      if (key === 'home') opts.home = path.resolve(val);
      else opts[key] = val;
      continue;
    }

    throw new Error(`unknown flag "--${key}"`);
  }

  return opts;
}

function pathExistsOrSymlink(p) {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function isManagedSkillDir(dirPath) {
  try {
    const lst = fs.lstatSync(dirPath);
    if (lst.isSymbolicLink()) return true;
    if (!lst.isDirectory()) return false;
    const skillMd = path.join(dirPath, 'SKILL.md');
    if (!fs.existsSync(skillMd)) return false;
    const head = fs.readFileSync(skillMd, 'utf8').slice(0, 512);
    return /^---[\r\n]+[\s\S]*?\bname:\s*cross-ai-review\b/m.test(head);
  } catch {
    return false;
  }
}

function normalizeKey(p) {
  try {
    const real = (fs.realpathSync.native || fs.realpathSync)(p);
    return process.platform === 'win32' ? real.toLowerCase() : real;
  } catch {
    const res = path.resolve(p);
    return process.platform === 'win32' ? res.toLowerCase() : res;
  }
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDirRecursive(from, to);
    else if (ent.isFile()) fs.copyFileSync(from, to);
  }
}

function removeManagedTarget(targetPath) {
  const lst = fs.lstatSync(targetPath);
  if (lst.isSymbolicLink()) fs.unlinkSync(targetPath);
  else fs.rmSync(targetPath, { recursive: true, force: true });
}

function policiesEqual(a, b) {
  if (!a || !b) return false;
  return (
    Boolean(a.claude_opt_in_only) === Boolean(b.claude_opt_in_only) &&
    Boolean(a.claude_english_only) === Boolean(b.claude_english_only) &&
    Boolean(a.allow_unsandboxed_windows_cursor) === Boolean(b.allow_unsandboxed_windows_cursor) &&
    String(a.acp_permission_mode || 'readonly') === String(b.acp_permission_mode || 'readonly')
  );
}

function main() {
  const opts = parseStrictInstallerArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        'cross-ai-review installer',
        'Usage:',
        '  node scripts/install.mjs [--hosts all|agents,antigravity,claude,codex,cursor]',
        '                           [--preset default|strict-claude|china-models]',
        '                           [--copy] [--force] [--dry-run]',
        '',
        'Notes:',
        '  - Validates all flags, presets, and managed-directory safety BEFORE touching disk.',
        '  - Default hosts: agents,antigravity,claude (Codex scans ~/.agents/skills natively).',
        '  - To switch policy on an existing config while keeping custom providers, run:',
        '    node skills/cross-ai-review/scripts/prepare_review.mjs set-policy --preset <name>',
      ].join('\n')
    );
    return;
  }

  if (!fs.existsSync(path.join(SOURCE_SKILL_DIR, 'SKILL.md'))) {
    throw new Error(`SKILL.md not found at ${SOURCE_SKILL_DIR}`);
  }

  // Phase 1: Complete upfront validation BEFORE any filesystem writes (F4 + F13).
  const map = hostTargetPaths(opts.home);
  const requestedHosts =
    opts.hosts.toLowerCase() === 'all'
      ? Object.keys(map)
      : opts.hosts
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

  if (requestedHosts.length === 0) throw new Error('--hosts cannot be empty');
  for (const h of requestedHosts) {
    if (!Object.hasOwn(map, h)) {
      throw new Error(`unknown host "${h}" (expected: all, ${Object.keys(map).join(', ')})`);
    }
  }

  let presetKey = null;
  if (opts.preset !== null) {
    presetKey = opts.preset.toLowerCase();
    if (!Object.hasOwn(CONFIG_PRESETS, presetKey)) {
      throw new Error(
        `unknown --preset "${presetKey}" (expected: ${Object.keys(CONFIG_PRESETS).join(', ')})`
      );
    }
  }

  const canonicalDir = map.agents;
  const canonicalKey = normalizeKey(canonicalDir);

  // Guard against --force deleting an unmanaged directory or conflicting symlink alias.
  const allTargetsToCheck = ['agents', ...requestedHosts.filter((h) => h !== 'agents')];
  for (const h of allTargetsToCheck) {
    const targetPath = map[h];
    if (h !== 'agents' && pathExistsOrSymlink(targetPath)) {
      const lst = fs.lstatSync(targetPath);
      if (!lst.isSymbolicLink() && normalizeKey(targetPath) === canonicalKey) {
        throw new Error(`host "${h}" path aliases canonical dir ${canonicalDir}; refusing ambiguous overwrite`);
      }
    }
    if (opts.force && pathExistsOrSymlink(targetPath) && !isManagedSkillDir(targetPath)) {
      throw new Error(
        `refusing --force on "${targetPath}": existing path is not a managed cross-ai-review skill directory or symlink`
      );
    }
  }

  // F13: Check existing config mismatch BEFORE mutating anything!
  const cfgPath =
    opts.home === os.homedir()
      ? globalUserConfigPath()
      : path.join(opts.home, '.cross-ai-review', 'config.json');

  let existingPolicyMatches = false;
  if (presetKey && fs.existsSync(cfgPath)) {
    let existingCfg = null;
    try {
      existingCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    } catch {
      if (!opts.force) {
        throw new Error(`existing config at ${cfgPath} is unreadable JSON; pass --force to overwrite`);
      }
    }
    if (existingCfg && policiesEqual(existingCfg.policy, CONFIG_PRESETS[presetKey].policy)) {
      existingPolicyMatches = true;
    } else if (!opts.force) {
      throw new Error(
        `existing config at ${cfgPath} has a different policy than requested --preset "${presetKey}". ` +
          `Use "node skills/cross-ai-review/scripts/prepare_review.mjs set-policy --preset ${presetKey}" to update policy while preserving custom providers, or pass --force to overwrite.`
      );
    }
  }

  // Phase 2: Execute validated install plan (or dry-run report).
  const actions = [];
  if (opts.dryRun) {
    actions.push({
      host: 'agents',
      path: canonicalDir,
      action: pathExistsOrSymlink(canonicalDir)
        ? opts.force
          ? 'would replace canonical skill'
          : 'would keep existing canonical dir'
        : 'would copy canonical skill',
    });
  } else if (pathExistsOrSymlink(canonicalDir)) {
    if (opts.force) {
      // Atomic-ish staged replacement: copy to sibling tmp, swap, remove old backup.
      const stageDir = `${canonicalDir}.stage-${process.pid}`;
      const bakDir = `${canonicalDir}.bak-${process.pid}`;
      fs.mkdirSync(path.dirname(canonicalDir), { recursive: true });
      copyDirRecursive(SOURCE_SKILL_DIR, stageDir);
      try {
        if (fs.lstatSync(canonicalDir).isSymbolicLink()) {
          fs.unlinkSync(canonicalDir);
        } else {
          fs.renameSync(canonicalDir, bakDir);
        }
        fs.renameSync(stageDir, canonicalDir);
        if (pathExistsOrSymlink(bakDir)) fs.rmSync(bakDir, { recursive: true, force: true });
      } catch (err) {
        if (!pathExistsOrSymlink(canonicalDir) && pathExistsOrSymlink(bakDir)) {
          fs.renameSync(bakDir, canonicalDir);
        }
        if (pathExistsOrSymlink(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
        throw err;
      }
      actions.push({ host: 'agents', path: canonicalDir, action: 'replaced canonical skill (staged)' });
    } else {
      actions.push({ host: 'agents', path: canonicalDir, action: 'kept existing canonical dir' });
    }
  } else {
    copyDirRecursive(SOURCE_SKILL_DIR, canonicalDir);
    actions.push({ host: 'agents', path: canonicalDir, action: 'copied canonical skill' });
  }

  for (const host of requestedHosts) {
    if (host === 'agents') continue;
    const dst = map[host];
    if (pathExistsOrSymlink(dst)) {
      if (!opts.force) {
        actions.push({ host, path: dst, action: 'skipped (already exists; pass --force to replace)' });
        continue;
      }
      if (!opts.dryRun) removeManagedTarget(dst);
    }
    if (opts.dryRun) {
      actions.push({
        host,
        path: dst,
        action: opts.copy ? 'would copy' : `would link -> ${canonicalDir}`,
      });
    } else {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (opts.copy) {
        copyDirRecursive(canonicalDir, dst);
        actions.push({ host, path: dst, action: 'copied' });
      } else {
        const linkType = process.platform === 'win32' ? 'junction' : 'dir';
        fs.symlinkSync(canonicalDir, dst, linkType);
        actions.push({ host, path: dst, action: `linked (${linkType}) -> ${canonicalDir}` });
      }
    }
  }

  let configAction = null;
  if (presetKey) {
    if (existingPolicyMatches && !opts.force) {
      configAction = {
        path: cfgPath,
        preset: presetKey,
        action: 'already matches requested preset policy',
      };
    } else if (opts.dryRun) {
      configAction = { path: cfgPath, preset: presetKey, action: `would write preset "${presetKey}"` };
    } else {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      fs.writeFileSync(cfgPath, `${JSON.stringify(CONFIG_PRESETS[presetKey], null, 2)}\n`, 'utf8');
      configAction = {
        path: cfgPath,
        preset: presetKey,
        effective_policy: CONFIG_PRESETS[presetKey].policy,
        action: `wrote preset "${presetKey}"`,
      };
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        dry_run: opts.dryRun,
        source: SOURCE_SKILL_DIR,
        actions,
        ...(configAction ? { config: configAction } : {}),
      },
      null,
      2
    )
  );
}

try {
  main();
} catch (err) {
  console.error(`error: ${err?.message || String(err)}`);
  process.exit(1);
}
