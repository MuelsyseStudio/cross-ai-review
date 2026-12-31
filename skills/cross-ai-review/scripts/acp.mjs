/**
 * Zero-dependency Agent Client Protocol (ACP) JSON-RPC 2.0 backend for cross-ai-review.
 * - Pure Node.js >= 20 standard library (zero npm packages).
 * - Built-in auto-discovery for popular ACP-compatible CLI agents plus trusted user config.
 * - Smart read-only anti-write permission policy by default (`readonly`), with explicit
 *   opt-in `allow-all` mode backed by pre/post SHA-256 snapshot drift verification.
 * - Strict client-side method isolation (declares fs/terminal disabled; rejects unexpected
 *   server-to-client RPC calls like fs/write_text_file with -32601).
 * - Versioned, integrity-hashed Round-2 session continuation (`session/resume` / `session/load`).
 */

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildChildProcessEnv } from './providers.mjs';

export const ACP_SESSION_ENVELOPE_VERSION = 1;
const ACP_PROTOCOL_VERSION = 1;
const MAX_STDERR_BYTES = 64 * 1024;
const DEFAULT_MAX_ACP_OUTPUT_BYTES = 4 * 1024 * 1024; // 4 MiB cap on ACP stdout/message stream
const MAX_PERMISSION_LOG_EVENTS = 50;

export const BUILTIN_ACP_AGENTS = Object.freeze({
  'gemini-cli': {
    id: 'gemini-cli',
    display_name: 'Gemini CLI (ACP)',
    region: 'US',
    family: 'gemini',
    find: ['gemini'],
    args: ['--acp'],
    login: ['login'],
    notes: 'Google Gemini CLI via native ACP stdio.',
  },
  'qwen-code': {
    id: 'qwen-code',
    display_name: 'Qwen Code (ACP)',
    region: 'CN',
    family: 'qwen',
    find: ['qwen'],
    args: ['--acp'],
    notes: 'Alibaba Qwen Code CLI via native ACP stdio.',
  },
  'kimi-code': {
    id: 'kimi-code',
    display_name: 'Kimi Code (ACP)',
    region: 'CN',
    family: 'kimi',
    find: ['kimi'],
    args: ['acp'],
    login: ['login'],
    notes: 'Moonshot Kimi Code CLI via native ACP stdio.',
  },
  'minimax-code': {
    id: 'minimax-code',
    display_name: 'MiniMax Code (ACP)',
    region: 'CN',
    family: 'minimax',
    find: ['mcode'],
    args: ['acp'],
    login: ['login'],
    notes: 'MiniMax Code CLI via native ACP stdio.',
  },
  codebuddy: {
    id: 'codebuddy',
    display_name: 'CodeBuddy (ACP)',
    region: 'CN',
    family: 'codebuddy',
    find: ['codebuddy', 'cbc'],
    args: ['--acp'],
    notes: 'Tencent CodeBuddy CLI via native ACP stdio.',
  },
  'dsh-acp': {
    id: 'dsh-acp',
    display_name: 'DeepSeek Harness (ACP)',
    region: 'CN',
    family: 'deepseek',
    find: ['dsh'],
    args: ['--profile', 'acp'],
    notes: 'DeepSeek Harness via native ACP stdio without requiring cospan.',
  },
  'grok-build': {
    id: 'grok-build',
    display_name: 'Grok Build (ACP)',
    region: 'US',
    family: 'xai',
    find: ['grok'],
    args: ['agent', 'stdio'],
    login: ['login'],
    notes: 'Grok Build CLI via native ACP stdio.',
  },
  opencode: {
    id: 'opencode',
    display_name: 'OpenCode (ACP)',
    region: 'Global',
    family: null,
    find: ['opencode'],
    args: ['acp'],
    notes: 'OpenCode multi-model CLI via native ACP stdio.',
  },
  hermes: {
    id: 'hermes',
    display_name: 'Hermes Agent (ACP)',
    region: 'Global',
    family: null,
    find: ['hermes'],
    args: ['acp'],
    notes: 'Hermes Agent via native ACP stdio.',
  },
  'pi-acp': {
    id: 'pi-acp',
    display_name: 'pi (ACP)',
    region: 'Global',
    family: null,
    find: ['pi-acp'],
    args: [],
    notes: 'pi coding agent via pi-acp stdio bridge.',
  },
});

const READONLY_KINDS = new Set([
  'read',
  'search',
  'think',
  'list',
  'grep',
  'glob',
  'view',
  'inspect',
]);

const MUTATING_KINDS = new Set([
  'edit',
  'write',
  'delete',
  'move',
  'create',
  'patch',
  'modify',
  'save',
  'rename',
  'apply_patch',
  'write_file',
  'delete_file',
  'edit_file',
  'remove',
]);

const NETWORK_KINDS = new Set([
  'fetch',
  'web_fetch',
  'http',
  'network',
  'browser',
]);

const EXECUTE_KINDS = new Set([
  'execute',
  'terminal',
  'shell',
  'bash',
  'command',
  'run',
]);

const MUTATING_TITLE_RE =
  /(?:^|[\s:/._-])(?:write[_-]?file|edit[_-]?file|delete[_-]?file|remove[_-]?file|create[_-]?file|move[_-]?file|replace[_-]?in[_-]?file|save[_-]?file|apply[_-]?patch|fs\/write|mkdir|rmdir|unlink|truncate)(?:$|[\s:/._-])/i;

const SAFE_READONLY_TITLE_RE =
  /^(?:read[_-]?file|view[_-]?file|list[_-]?dir|list[_-]?files|list[_-]?directory|grep[_-]?search|search[_-]?files|find[_-]?files|glob|code[_-]?outline|outline|get[_-]?file|inspect[_-]?file)(?:[\s:(].*)?$/i;

const SHELL_UNSAFE_META_RE = /[;&|><`$\r\n\0]/;

const SIMPLE_READONLY_COMMANDS = new Set([
  'cat',
  'head',
  'tail',
  'ls',
  'dir',
  'tree',
  'pwd',
  'wc',
  'file',
  'stat',
  'type',
  'grep',
  'egrep',
  'fgrep',
  'findstr',
]);

const GREP_LIKE_COMMANDS = new Set(['grep', 'egrep', 'fgrep', 'findstr']);

const SAFE_GIT_SUBCOMMANDS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'rev-parse',
  'ls-files',
  'grep',
  'blame',
  'shortlog',
  'describe',
]);

const GIT_READONLY_LIST_ONLY_SUBCOMMANDS = new Set(['branch', 'tag']);

const UNSAFE_FIND_FLAGS = new Set([
  '-delete',
  '-exec',
  '-execdir',
  '-ok',
  '-okdir',
  '-fprint',
  '-fprint0',
  '-fprintf',
  '-fls',
]);

const UNSAFE_GIT_GLOBAL_FLAGS = new Set([
  '-c',
  '--config-env',
  '--exec-path',
  '--git-dir',
  '--work-tree',
  '--upload-pack',
  '--paginate',
  '-p',
]);

const UNSAFE_GIT_SUB_FLAGS = new Set([
  '-o',
  '-O',
  '--output',
  '--open-files-in-pager',
  '--ext-diff',
  '--textconv',
  '--exec',
  '--no-index',
]);

const ALLOWED_EXECUTE_RAW_INPUT_KEYS = new Set([
  'command',
  'cmd',
  'commandLine',
  'script',
  'argv',
  'bin',
  'executable',
  'program',
  'args',
  'arguments',
  'cwd',
  'timeout',
  'timeoutMs',
  'description',
  'reason',
]);

const DISALLOWED_TITLE_TOOL_KEY_RE =
  /^(?:command|cmd|command[_-]?line|script|argv|args|arguments|bash|sh|shell|shell[_-]?command|content|new[_-]?text|replacement|patch|edits|delete|remove|overwrite|write)$/i;

function expandHome(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return s;
  if (s === '~') return os.homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    return path.join(os.homedir(), s.slice(2));
  }
  return s;
}

function isExecutableFileSync(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    if (process.platform === 'win32') return true;
    if (/\.(?:cjs|mjs|js)$/i.test(filePath)) return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveExecutableOnPath(cmd, env = process.env) {
  const expanded = expandHome(cmd);
  if (!expanded) return null;

  const isWin = process.platform === 'win32';
  const pathExts = isWin
    ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD;.PS1')
        .split(';')
        .map((e) => e.trim())
        .filter(Boolean)
    : [''];

  const probeCandidate = (basePath) => {
    if (isExecutableFileSync(basePath)) return path.resolve(basePath);
    if (isWin && !path.extname(basePath)) {
      for (const ext of pathExts) {
        const withExt = `${basePath}${ext.toLowerCase()}`;
        if (isExecutableFileSync(withExt)) return path.resolve(withExt);
        const withUpper = `${basePath}${ext.toUpperCase()}`;
        if (isExecutableFileSync(withUpper)) return path.resolve(withUpper);
      }
    }
    return null;
  };

  if (expanded.includes('/') || expanded.includes('\\') || path.isAbsolute(expanded)) {
    return probeCandidate(expanded);
  }

  const rawPath = isWin ? (env.Path || env.PATH || '') : (env.PATH || '');
  for (const dir of rawPath.split(path.delimiter)) {
    if (!dir) continue;
    const hit = probeCandidate(path.join(dir, expanded));
    if (hit) return hit;
  }
  return null;
}

export function buildEffectiveAcpAgents(userConfig, acpAgentSources = {}) {
  const catalog = {};

  for (const [id, builtin] of Object.entries(BUILTIN_ACP_AGENTS)) {
    const override = userConfig?.acp_agents?.[id] || {};
    const findList = Array.isArray(override.find) && override.find.length > 0
      ? override.find.filter((x) => typeof x === 'string' && x.trim())
      : typeof override.command === 'string' && override.command.trim()
        ? [override.command.trim()]
        : builtin.find;
    const argsList = Array.isArray(override.args)
      ? override.args.map((x) => String(x))
      : builtin.args;

    catalog[id] = {
      ...builtin,
      ...override,
      id,
      find: findList,
      args: argsList,
      default_model: override.model || override.default_model || builtin.default_model || null,
      default_effort: override.effort || override.default_effort || builtin.default_effort || null,
      config_source: acpAgentSources[id]?.source || 'builtin',
      is_custom_agent: false,
    };
  }

  for (const [id, custom] of Object.entries(userConfig?.acp_agents || {})) {
    if (Object.hasOwn(catalog, id)) continue;
    if (!custom || typeof custom !== 'object' || Array.isArray(custom)) continue;
    const findList =
      typeof custom.command === 'string' && custom.command.trim()
        ? [custom.command.trim()]
        : Array.isArray(custom.find)
          ? custom.find.filter((x) => typeof x === 'string' && x.trim())
          : [];
    if (findList.length === 0) continue;

    catalog[id] = {
      id,
      display_name: custom.display_name || `Custom ACP Agent (${id})`,
      region: custom.region || 'Custom',
      family: typeof custom.family === 'string' && custom.family.trim() ? custom.family.trim() : null,
      find: findList,
      args: Array.isArray(custom.args) ? custom.args.map((x) => String(x)) : [],
      default_model: custom.model || custom.default_model || null,
      default_effort: custom.effort || custom.default_effort || null,
      login: Array.isArray(custom.login) ? custom.login.map((x) => String(x)) : null,
      config_source: acpAgentSources[id]?.source || 'trusted_user_config',
      is_custom_agent: true,
      notes: custom.notes || 'User-configured ACP stdio agent.',
    };
  }

  return catalog;
}

export function resolveAcpAgentBinary(agentDef, env = process.env) {
  if (!agentDef || !Array.isArray(agentDef.find)) return null;
  for (const candidate of agentDef.find) {
    const resolved = resolveExecutableOnPath(candidate, env);
    if (resolved) return resolved;
  }
  return null;
}

function quoteWinCmdArg(arg) {
  const s = String(arg);
  if (/^[a-zA-Z0-9_./:\\-]+$/.test(s)) return s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function normalizeAcpLaunch(resolvedBin, args = []) {
  const low = String(resolvedBin || '').toLowerCase();
  const strArgs = Array.isArray(args) ? args.map((a) => String(a)) : [];

  if (low.endsWith('.cjs') || low.endsWith('.mjs') || low.endsWith('.js')) {
    return {
      bin: process.execPath,
      args: [resolvedBin, ...strArgs],
      spawnOpts: {},
    };
  }

  if (process.platform === 'win32') {
    if (low.endsWith('.ps1')) {
      const siblingCmd = `${resolvedBin.slice(0, -4)}.cmd`;
      if (isExecutableFileSync(siblingCmd)) {
        return normalizeAcpLaunch(siblingCmd, strArgs);
      }
      return {
        bin: 'powershell.exe',
        args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolvedBin, ...strArgs],
        spawnOpts: {},
      };
    }
    if (low.endsWith('.cmd') || low.endsWith('.bat')) {
      const comSpec = process.env.ComSpec || 'cmd.exe';
      const cmdLine = [quoteWinCmdArg(resolvedBin), ...strArgs.map(quoteWinCmdArg)].join(' ');
      return {
        bin: comSpec,
        args: ['/d', '/s', '/c', `"${cmdLine}"`],
        spawnOpts: { windowsVerbatimArguments: true },
      };
    }
  }

  return { bin: resolvedBin, args: strArgs, spawnOpts: {} };
}

function terminateProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  const pid = child.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], {
        stdio: 'ignore',
        timeout: 5000,
        windowsHide: true,
      });
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {}
    }
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {}
  }

  setTimeout(() => {
    if (child.exitCode !== null) return;
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {}
    }
  }, 500).unref();
}

function tokenizeSimpleCommand(cmdStr) {
  const tokens = [];
  let current = '';
  let quote = null;

  for (let i = 0; i < cmdStr.length; i += 1) {
    const ch = cmdStr[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && quote === '"' && i + 1 < cmdStr.length) {
        current += cmdStr[i + 1];
        i += 1;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (quote) return null; // unbalanced quote
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function extractCommandTokens(title, rawInput) {
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed || trimmed.length > 500 || SHELL_UNSAFE_META_RE.test(trimmed)) return null;
    return tokenizeSimpleCommand(trimmed);
  }

  if (rawInput && typeof rawInput === 'object') {
    if (Array.isArray(rawInput)) {
      if (rawInput.length === 0 || !rawInput.every((x) => typeof x === 'string')) return null;
      const joined = rawInput.join(' ');
      if (joined.length > 500 || SHELL_UNSAFE_META_RE.test(joined)) return null;
      return rawInput.map((x) => x.trim()).filter(Boolean);
    }

    const keys = Object.keys(rawInput);
    if (keys.length > 0) {
      // Fail-closed if rawInput contains any unrecognized key (e.g. bash, shellCommand, env)
      for (const k of keys) {
        if (!ALLOWED_EXECUTE_RAW_INPUT_KEYS.has(k)) return null;
      }

      const cmdKeys = ['command', 'cmd', 'commandLine', 'script', 'bin', 'executable', 'program'];
      const presentCmdKeys = cmdKeys.filter((k) => rawInput[k] !== undefined);
      const hasArgs = rawInput.args !== undefined;
      const hasArguments = rawInput.arguments !== undefined;

      if (rawInput.argv !== undefined) {
        if (presentCmdKeys.length > 0 || hasArgs || hasArguments) return null;
        if (!Array.isArray(rawInput.argv) || rawInput.argv.length === 0 || !rawInput.argv.every((x) => typeof x === 'string')) {
          return null;
        }
        const joined = rawInput.argv.join(' ');
        if (joined.length > 500 || SHELL_UNSAFE_META_RE.test(joined)) return null;
        return rawInput.argv.map((x) => x.trim()).filter(Boolean);
      }

      if (hasArgs && hasArguments) return null;
      const extraArgsRaw = hasArgs ? rawInput.args : rawInput.arguments;
      let extraArgs = [];
      if (extraArgsRaw !== undefined) {
        if (!Array.isArray(extraArgsRaw) || !extraArgsRaw.every((x) => typeof x === 'string')) {
          return null;
        }
        for (const a of extraArgsRaw) {
          if (SHELL_UNSAFE_META_RE.test(a)) return null;
        }
        extraArgs = extraArgsRaw;
      }

      if (presentCmdKeys.length !== 1) return null; // Reject missing or ambiguous dual command keys
      const rawCmdVal = rawInput[presentCmdKeys[0]];
      if (typeof rawCmdVal !== 'string' || !rawCmdVal.trim()) return null;
      const baseCmd = rawCmdVal.trim();
      if (baseCmd.length > 500 || SHELL_UNSAFE_META_RE.test(baseCmd)) return null;
      const baseTokens = tokenizeSimpleCommand(baseCmd);
      if (!baseTokens || baseTokens.length === 0) return null;
      const combined = [...baseTokens, ...extraArgs];
      if (combined.join(' ').length > 500) return null;
      return combined;
    }
  }

  if (typeof title === 'string' && title.trim()) {
    const cleaned = title.trim().replace(/^\$\s+/, '');
    if (!cleaned || cleaned.length > 500 || SHELL_UNSAFE_META_RE.test(cleaned)) return null;
    return tokenizeSimpleCommand(cleaned);
  }
  return null;
}

function validateReadOnlyTokens(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return false;
  for (const tok of tokens) {
    if (typeof tok !== 'string' || SHELL_UNSAFE_META_RE.test(tok)) return false;
  }

  const exe = path.basename(tokens[0]).replace(/\.exe$/i, '').toLowerCase();
  const rest = tokens.slice(1);

  if (SIMPLE_READONLY_COMMANDS.has(exe)) {
    const allowShortIO = GREP_LIKE_COMMANDS.has(exe);
    for (const tok of rest) {
      const low = tok.toLowerCase();
      if (
        low === '--output' ||
        low.startsWith('--output=') ||
        low === '--in-place' ||
        low.startsWith('--in-place=')
      ) {
        return false;
      }
      if (!allowShortIO && tok.startsWith('-') && !tok.startsWith('--')) {
        // Reject -o, -o<file>, bundled -ao, -i, -i<ext>, etc.
        if (tok === '-o' || tok.startsWith('-o') || tok === '-i' || tok.startsWith('-i') || /^-[a-zA-Z0-9]*[oO]/.test(tok)) {
          return false;
        }
      }
    }
    return true;
  }

  if (exe === 'rg') {
    for (const tok of rest) {
      const low = tok.toLowerCase();
      if (low === '--pre' || low.startsWith('--pre=') || low === '--pre-glob' || low.startsWith('--pre-glob=')) {
        return false;
      }
    }
    return true;
  }

  if (exe === 'find') {
    for (const tok of rest) {
      const low = tok.toLowerCase();
      if (UNSAFE_FIND_FLAGS.has(low) || low.startsWith('-fprint') || low.startsWith('-exec') || low.startsWith('-ok')) {
        return false;
      }
    }
    return true;
  }

  if (exe === 'git') {
    let idx = 0;
    while (idx < rest.length && rest[idx].startsWith('-')) {
      const flag = rest[idx];
      const low = flag.toLowerCase();
      if (
        UNSAFE_GIT_GLOBAL_FLAGS.has(low) ||
        flag === '-C' ||
        (flag.startsWith('-c') && !flag.startsWith('--')) ||
        (flag.startsWith('-C') && !flag.startsWith('--')) ||
        low.startsWith('--config-env=') ||
        low.startsWith('--exec-path=') ||
        low.startsWith('--git-dir=') ||
        low.startsWith('--work-tree=') ||
        low.startsWith('--upload-pack=')
      ) {
        return false;
      }
      if (low === '--no-pager' || low === '--no-optional-locks' || low === '--literal-pathspecs') {
        idx += 1;
        continue;
      }
      return false;
    }

    const sub = String(rest[idx] || '').toLowerCase();
    if (!sub) return false;
    const subArgs = rest.slice(idx + 1);

    for (const arg of subArgs) {
      const low = arg.toLowerCase();
      if (
        UNSAFE_GIT_SUB_FLAGS.has(arg) ||
        UNSAFE_GIT_SUB_FLAGS.has(low) ||
        low.startsWith('--output=') ||
        low.startsWith('--open-files-in-pager=') ||
        low.startsWith('--exec=') ||
        (arg.startsWith('-') && !arg.startsWith('--') && /^-[a-zA-Z0-9]*[oO]/.test(arg))
      ) {
        return false;
      }
    }

    if (SAFE_GIT_SUBCOMMANDS.has(sub)) return true;

    if (GIT_READONLY_LIST_ONLY_SUBCOMMANDS.has(sub)) {
      if (subArgs.length === 0) return true;
      return subArgs.every((a) =>
        ['-l', '--list', '-a', '--all', '-r', '--remotes', '-v', '-vv', '--show-current', '--contains'].includes(
          a.toLowerCase()
        )
      );
    }

    return false;
  }

  return false;
}

export function isSafeReadOnlyExecuteCommand(cmdStr) {
  const s = String(cmdStr || '').trim();
  if (!s || s.length > 500) return false;
  if (SHELL_UNSAFE_META_RE.test(s)) return false;
  const tokens = tokenizeSimpleCommand(s);
  return validateReadOnlyTokens(tokens);
}

function pickAllowOption(options, { allowOnceOnly = false } = {}) {
  const once = options.find((o) => o && o.kind === 'allow_once' && o.optionId);
  if (once) return once;
  if (allowOnceOnly) return null;
  const always = options.find((o) => o && o.kind === 'allow_always' && o.optionId);
  return always || null;
}

function pickDenyOutcome(options) {
  const reject =
    options.find((o) => o && o.kind === 'reject_once' && o.optionId) ||
    options.find((o) => o && o.kind === 'reject_always' && o.optionId) ||
    options.find((o) => o && o.kind === 'deny' && o.optionId);
  if (reject) {
    return { outcome: 'selected', optionId: reject.optionId };
  }
  return { outcome: 'cancelled' };
}

/**
 * Evaluates an ACP `session/request_permission` prompt according to `mode`:
 * - `readonly` (default): smart read-only anti-write (allows read/search/think and
 *   verified safe read-only execute commands; denies edit/delete/move/fetch/unknown
 *   and mutating or shell-chained execute commands).
 * - `allow-all`: grants permissions (preferring allow_once), relying on pre/post
 *   SHA-256 snapshot drift detection in run-batch/quick-review.
 */
export function evaluateAcpPermissionRequest(params, mode = 'readonly') {
  const effectiveMode = mode === 'allow-all' ? 'allow-all' : 'readonly';
  const toolCall = params?.toolCall && typeof params.toolCall === 'object' ? params.toolCall : {};
  const kind = String(toolCall.kind || '').trim().toLowerCase();
  const title = String(toolCall.title || toolCall.name || '').trim();
  const rawInput = toolCall.rawInput ?? toolCall.input ?? null;
  const options = Array.isArray(params?.options) ? params.options : [];
  const safeTitle = title.replace(/\s+/g, ' ').slice(0, 80);

  if (effectiveMode === 'allow-all') {
    const opt = pickAllowOption(options, { allowOnceOnly: false });
    if (opt) {
      return {
        decision: 'allow',
        reason: 'allowed_by_allow_all_policy',
        kind: kind || 'unknown',
        title: safeTitle,
        outcome: { outcome: 'selected', optionId: opt.optionId },
      };
    }
    return {
      decision: 'deny',
      reason: 'no_allow_option_offered',
      kind: kind || 'unknown',
      title: safeTitle,
      outcome: { outcome: 'cancelled' },
    };
  }

  // Strict smart read-only evaluation
  if (MUTATING_KINDS.has(kind)) {
    return {
      decision: 'deny',
      reason: 'denied_mutating_kind',
      kind,
      title: safeTitle,
      outcome: pickDenyOutcome(options),
    };
  }

  if (NETWORK_KINDS.has(kind)) {
    return {
      decision: 'deny',
      reason: 'denied_network_kind_in_readonly',
      kind,
      title: safeTitle,
      outcome: pickDenyOutcome(options),
    };
  }

  if (MUTATING_TITLE_RE.test(title)) {
    return {
      decision: 'deny',
      reason: 'denied_mutating_title',
      kind: kind || 'unknown',
      title: safeTitle,
      outcome: pickDenyOutcome(options),
    };
  }

  if (EXECUTE_KINDS.has(kind)) {
    const tokens = extractCommandTokens(title, rawInput);
    if (tokens && validateReadOnlyTokens(tokens)) {
      const opt = pickAllowOption(options, { allowOnceOnly: true });
      if (opt) {
        return {
          decision: 'allow',
          reason: 'allowed_safe_readonly_execute',
          kind,
          title: safeTitle,
          outcome: { outcome: 'selected', optionId: opt.optionId },
        };
      }
      return {
        decision: 'deny',
        reason: 'denied_execute_missing_allow_once',
        kind,
        title: safeTitle,
        outcome: pickDenyOutcome(options),
      };
    }
    return {
      decision: 'deny',
      reason: 'denied_unsafe_or_unverified_execute',
      kind,
      title: safeTitle,
      outcome: pickDenyOutcome(options),
    };
  }

  if (READONLY_KINDS.has(kind)) {
    const opt = pickAllowOption(options, { allowOnceOnly: false });
    if (opt) {
      return {
        decision: 'allow',
        reason: 'allowed_readonly_kind',
        kind,
        title: safeTitle,
        outcome: { outcome: 'selected', optionId: opt.optionId },
      };
    }
    return {
      decision: 'deny',
      reason: 'no_allow_option_offered',
      kind,
      title: safeTitle,
      outcome: pickDenyOutcome(options),
    };
  }

  if ((!kind || kind === 'other') && SAFE_READONLY_TITLE_RE.test(title) && !SHELL_UNSAFE_META_RE.test(title)) {
    const rawIsPlainAllowed =
      rawInput === null ||
      rawInput === undefined ||
      (typeof rawInput === 'object' &&
        !Array.isArray(rawInput) &&
        !Object.keys(rawInput).some((k) => DISALLOWED_TITLE_TOOL_KEY_RE.test(k)));
    if (rawIsPlainAllowed) {
      const opt = pickAllowOption(options, { allowOnceOnly: true });
      if (opt) {
        return {
          decision: 'allow',
          reason: 'allowed_readonly_title',
          kind: kind || 'other',
          title: safeTitle,
          outcome: { outcome: 'selected', optionId: opt.optionId },
        };
      }
    }
  }

  return {
    decision: 'deny',
    reason: 'denied_unknown_tool_in_readonly',
    kind: kind || 'unknown',
    title: safeTitle,
    outcome: pickDenyOutcome(options),
  };
}

function hashAcpEnvelopeCore(core) {
  return createHash('sha256')
    .update(Buffer.from(JSON.stringify(core), 'utf8'))
    .digest('hex');
}

export function buildAcpSessionEnvelope({
  target,
  sessionId,
  model,
  modelFamily,
  repoRoot,
  cwd,
  acpPermissionMode,
  englishIsolationVerified,
}) {
  const core = {
    version: ACP_SESSION_ENVELOPE_VERSION,
    backend: 'acp',
    target,
    session_id: sessionId,
    model: model || null,
    model_family: modelFamily || null,
    repo_root: repoRoot,
    cwd,
    acp_permission_mode: acpPermissionMode === 'allow-all' ? 'allow-all' : 'readonly',
    english_isolation_verified: Boolean(englishIsolationVerified),
  };
  return {
    ...core,
    envelope_sha256: hashAcpEnvelopeCore(core),
  };
}

export function validateAcpSessionEnvelope(
  rawText,
  { expectedTarget, expectedFamily = null, expectedRepoRoot = null, expectedCwd = null } = {}
) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'continue_session is not valid JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'continue_session must be a versioned ACP session object' };
  }
  if (parsed.version !== ACP_SESSION_ENVELOPE_VERSION || parsed.backend !== 'acp') {
    return {
      ok: false,
      error: `unsupported ACP continue_session envelope (version=${String(parsed.version)}, backend=${String(parsed.backend)})`,
    };
  }
  if (typeof parsed.session_id !== 'string' || !parsed.session_id.trim()) {
    return { ok: false, error: 'ACP continue_session is missing a valid session_id' };
  }
  if (expectedTarget && parsed.target !== expectedTarget) {
    return {
      ok: false,
      error: `ACP continue_session target "${parsed.target}" does not match "${expectedTarget}"`,
    };
  }
  if (expectedFamily && parsed.model_family && parsed.model_family !== expectedFamily) {
    return {
      ok: false,
      error: `ACP continue_session model_family "${parsed.model_family}" does not match "${expectedFamily}"`,
    };
  }

  const normPath = (p) => (process.platform === 'win32' ? String(p || '').toLowerCase() : String(p || ''));
  if (expectedRepoRoot && normPath(parsed.repo_root) !== normPath(expectedRepoRoot)) {
    return { ok: false, error: 'ACP continue_session belongs to a different repo_root (cross-repo replay rejected)' };
  }
  if (expectedCwd && normPath(parsed.cwd) !== normPath(expectedCwd)) {
    return { ok: false, error: 'ACP continue_session belongs to a different cwd/worktree (cross-worktree replay rejected)' };
  }

  const core = {
    version: parsed.version,
    backend: parsed.backend,
    target: parsed.target,
    session_id: parsed.session_id,
    model: parsed.model ?? null,
    model_family: parsed.model_family ?? null,
    repo_root: parsed.repo_root,
    cwd: parsed.cwd,
    acp_permission_mode: parsed.acp_permission_mode,
    english_isolation_verified: parsed.english_isolation_verified,
  };
  const expectedHash = hashAcpEnvelopeCore(core);
  if (parsed.envelope_sha256 !== expectedHash) {
    return { ok: false, error: 'ACP continue_session envelope_sha256 integrity check failed' };
  }

  return { ok: true, envelope: parsed };
}

function flattenConfigChoices(option) {
  const flat = [];
  for (const item of option?.options || []) {
    if (Array.isArray(item?.options)) {
      for (const sub of item.options) flat.push(sub);
    } else if (item && typeof item === 'object') {
      flat.push(item);
    }
  }
  return flat;
}

function formatAcpRpcError(errObj) {
  if (!errObj || typeof errObj !== 'object') return String(errObj || 'unknown ACP error');
  const parts = [];
  if (typeof errObj.message === 'string' && errObj.message.trim()) parts.push(errObj.message.trim());
  if (typeof errObj.data === 'string' && errObj.data.trim() && !parts.includes(errObj.data.trim())) {
    parts.push(errObj.data.trim());
  } else if (errObj.data && typeof errObj.data === 'object') {
    const detail = errObj.data.details || errObj.data.detail || errObj.data.reason;
    if (typeof detail === 'string' && detail.trim()) parts.push(detail.trim());
  }
  return parts.join('; ') || `ACP error code=${String(errObj.code ?? 'unknown')}`;
}

function extractAcpSessionOptions(opened) {
  const configOptions = Array.isArray(opened?.configOptions) ? opened.configOptions : [];
  const keyAliases = {
    mode: ['mode'],
    model: ['model'],
    effort: ['thought_level', 'effort', 'reasoning_effort'],
  };
  const legacy = {
    mode: {
      method: 'session/set_mode',
      paramKey: 'modeId',
      values: (opened?.modes?.availableModes || []).map((m) => ({ value: m?.id, name: m?.name || m?.id })).filter((c) => c.value),
      current: opened?.modes?.currentModeId || null,
    },
    model: {
      method: 'session/set_model',
      paramKey: 'modelId',
      values: (opened?.models?.availableModels || []).map((m) => ({ value: m?.modelId, name: m?.name || m?.modelId })).filter((c) => c.value),
      current: opened?.models?.currentModelId || null,
    },
    effort: {
      method: '',
      paramKey: '',
      values: [],
      current: null,
    },
  };

  const getCategory = (cat) => {
    const opt = configOptions.find(
      (o) => keyAliases[cat].includes(o?.category) || keyAliases[cat].includes(o?.id)
    );
    if (opt) {
      return {
        configOption: opt,
        choices: flattenConfigChoices(opt),
        current: opt.currentValue ?? null,
        legacyMethod: null,
        legacyParamKey: null,
      };
    }
    return {
      configOption: null,
      choices: legacy[cat].values,
      current: legacy[cat].current,
      legacyMethod: legacy[cat].method,
      legacyParamKey: legacy[cat].paramKey,
    };
  };

  const modelInfo = getCategory('model');
  const effortInfo = getCategory('effort');
  const modeInfo = getCategory('mode');

  return {
    categories: { model: modelInfo, effort: effortInfo, mode: modeInfo },
    info: {
      models: modelInfo.choices.map((c) => c.value).filter(Boolean),
      efforts: effortInfo.choices.map((c) => c.value).filter(Boolean),
      modes: modeInfo.choices.map((c) => c.value).filter(Boolean),
      current_model: modelInfo.current,
      current_effort: effortInfo.current,
      current_mode: modeInfo.current,
    },
  };
}

function matchAcpOptionChoice(choices, requested) {
  const val = String(requested || '').trim();
  const low = val.toLowerCase();
  const exact = choices.filter((c) => c.value === val || c.name === val);
  if (exact.length === 1) return exact[0];
  const ciExact = choices.filter(
    (c) => String(c.value || '').toLowerCase() === low || String(c.name || '').toLowerCase() === low
  );
  if (ciExact.length === 1) return ciExact[0];
  const sub = choices.filter((c) => String(c.value || '').toLowerCase().includes(low));
  if (sub.length === 1) return sub[0];
  return null;
}

/**
 * Executes a single ACP turn (or model discovery query when promptText === null)
 * over newline-delimited JSON-RPC 2.0 stdio.
 */
export async function runAcpTurn({
  resolvedBin,
  agentArgs = [],
  cwd,
  promptText = null,
  model = null,
  effort = null,
  resumeSessionId = null,
  permissionMode = 'readonly',
  timeoutMs = 15 * 60 * 1000,
  maxOutputBytes = DEFAULT_MAX_ACP_OUTPUT_BYTES,
  beforePromptCheck = null,
}) {
  const launch = normalizeAcpLaunch(resolvedBin, agentArgs);
  const env = buildChildProcessEnv({ markActive: true });

  const child = spawn(launch.bin, launch.args, {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
    ...launch.spawnOpts,
  });

  const stderrChunks = [];
  let stderrBytes = 0;
  let stdoutBuffer = '';
  let stdoutTotalBytes = 0;
  let outputOverflowError = null;
  let nextRpcId = 0;
  let exited = false;
  let exitCode = null;
  let spawnError = null;
  let muteUpdates = false;
  const parts = [''];
  let partsBytes = 0;
  const permissionSummary = {
    mode: permissionMode === 'allow-all' ? 'allow-all' : 'readonly',
    allowed_count: 0,
    denied_count: 0,
    events: [],
  };

  const pendingRequests = new Map();

  const rejectAllPending = (err) => {
    for (const [id, entry] of pendingRequests.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      pendingRequests.delete(id);
    }
  };

  const stderrTail = () =>
    Buffer.concat(stderrChunks)
      .toString('utf8')
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .trim()
      .slice(-300);

  const sendMessage = (payload) => {
    if (exited || !child.stdin || child.stdin.destroyed) {
      throw new Error(`ACP process exited prematurely${stderrTail() ? `: ${stderrTail()}` : ''}`);
    }
    const line = `${JSON.stringify({ jsonrpc: '2.0', ...payload })}\n`;
    child.stdin.write(line, 'utf8');
  };

  const handleIncomingMessage = (msg) => {
    if (!msg || typeof msg !== 'object') return;

    // Response to one of our outgoing requests
    if (Object.hasOwn(msg, 'id') && !Object.hasOwn(msg, 'method')) {
      const entry = pendingRequests.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pendingRequests.delete(msg.id);
      if (msg.error) {
        entry.reject(new Error(`ACP ${entry.method} failed: ${formatAcpRpcError(msg.error)}`));
      } else {
        entry.resolve(msg.result || {});
      }
      return;
    }

    const method = msg.method;
    const params = msg.params || {};

    if (method === 'session/update' && !muteUpdates) {
      const update = params.update || {};
      if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        const piece = String(update.content.text || '');
        partsBytes += Buffer.byteLength(piece, 'utf8');
        if (partsBytes > maxOutputBytes) {
          outputOverflowError = new Error(`ACP message output exceeded ${maxOutputBytes} byte limit`);
          terminateProcessTree(child);
          rejectAllPending(outputOverflowError);
          return;
        }
        parts[parts.length - 1] += piece;
      } else if (update.sessionUpdate === 'tool_call') {
        parts.push('');
      }
      return;
    }

    if (method === 'session/request_permission' && Object.hasOwn(msg, 'id')) {
      const verdict = evaluateAcpPermissionRequest(params, permissionMode);
      if (verdict.decision === 'allow') permissionSummary.allowed_count += 1;
      else permissionSummary.denied_count += 1;
      if (permissionSummary.events.length < MAX_PERMISSION_LOG_EVENTS) {
        permissionSummary.events.push({
          decision: verdict.decision,
          reason: verdict.reason,
          kind: verdict.kind,
          title: verdict.title,
        });
      }
      try {
        sendMessage({ id: msg.id, result: { outcome: verdict.outcome } });
      } catch {}
      return;
    }

    // Fail-closed: reject any unexpected server-to-client RPC calls (e.g. fs/write_text_file, terminal/create)
    if (typeof method === 'string' && Object.hasOwn(msg, 'id')) {
      permissionSummary.denied_count += 1;
      if (permissionSummary.events.length < MAX_PERMISSION_LOG_EVENTS) {
        permissionSummary.events.push({
          decision: 'deny',
          reason: 'unsupported_client_rpc_method',
          kind: 'rpc',
          title: method.slice(0, 80),
        });
      }
      try {
        sendMessage({
          id: msg.id,
          error: { code: -32601, message: `Method "${method}" is not offered by this read-only ACP client` },
        });
      } catch {}
    }
  };

  if (child.stdin) child.stdin.on('error', () => {});

  child.stderr.on('data', (chunk) => {
    if (stderrBytes < MAX_STDERR_BYTES) {
      stderrChunks.push(chunk);
      stderrBytes += chunk.length;
    }
  });

  child.stdout.on('data', (chunk) => {
    if (outputOverflowError) return;
    stdoutTotalBytes += chunk.length;
    if (stdoutTotalBytes > maxOutputBytes * 2) {
      outputOverflowError = new Error(`ACP stdout stream exceeded ${maxOutputBytes * 2} byte limit`);
      stdoutBuffer = '';
      terminateProcessTree(child);
      rejectAllPending(outputOverflowError);
      return;
    }
    stdoutBuffer += chunk.toString('utf8');
    if (Buffer.byteLength(stdoutBuffer, 'utf8') > maxOutputBytes) {
      outputOverflowError = new Error(`ACP stdout line exceeded ${maxOutputBytes} byte limit`);
      stdoutBuffer = '';
      terminateProcessTree(child);
      rejectAllPending(outputOverflowError);
      return;
    }
    let nlIdx;
    while ((nlIdx = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, nlIdx).trim();
      stdoutBuffer = stdoutBuffer.slice(nlIdx + 1);
      if (!line) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      handleIncomingMessage(parsed);
      if (outputOverflowError) return;
    }
  });

  child.on('error', (err) => {
    spawnError = err;
    exited = true;
    rejectAllPending(new Error(`failed to spawn ACP agent: ${err.message}`));
  });

  child.on('close', (code) => {
    exited = true;
    exitCode = code;
    if (pendingRequests.size > 0) {
      const tail = stderrTail();
      rejectAllPending(
        new Error(`ACP agent exited prematurely (code=${String(code)})${tail ? `: ${tail}` : ''}`)
      );
    }
  });

  const deadlineMs = Date.now() + Math.max(2000, timeoutMs);

  const sendRequest = (method, params) => {
    if (outputOverflowError) return Promise.reject(outputOverflowError);
    if (spawnError) return Promise.reject(spawnError);
    if (exited) return Promise.reject(new Error(`ACP agent already exited (code=${String(exitCode)})`));
    const remaining = deadlineMs - Date.now();
    if (remaining <= 100) return Promise.reject(new Error(`ACP ${method} timed out before dispatch`));

    nextRpcId += 1;
    const id = nextRpcId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error(`ACP ${method} timed out after ${timeoutMs}ms`));
      }, remaining);
      pendingRequests.set(id, { method, resolve, reject, timer });
      try {
        sendMessage({ id, method, params });
      } catch (err) {
        clearTimeout(timer);
        pendingRequests.delete(id);
        reject(err);
      }
    });
  };

  try {
    const hello = await sendRequest('initialize', {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
      clientInfo: { name: 'cross-ai-review', version: '1.1.0' },
    });

    const where = { cwd, mcpServers: [] };
    let opened;
    let sessionId = '';
    if (resumeSessionId) {
      const caps = hello?.agentCapabilities || {};
      if (caps?.sessionCapabilities?.resume && typeof caps.sessionCapabilities.resume === 'object') {
        opened = await sendRequest('session/resume', { ...where, sessionId: resumeSessionId });
      } else if (caps?.loadSession) {
        muteUpdates = true;
        opened = await sendRequest('session/load', { ...where, sessionId: resumeSessionId });
        muteUpdates = false;
        parts.length = 0;
        parts.push('');
      } else {
        throw new Error('ACP agent does not advertise session/resume or loadSession capability');
      }
      sessionId = opened?.sessionId || resumeSessionId;
    } else {
      opened = await sendRequest('session/new', where);
      sessionId = String(opened?.sessionId || '').trim();
    }

    const extracted = extractAcpSessionOptions(opened);
    if (promptText === null) {
      return {
        content: '',
        session_id: sessionId,
        stop_reason: null,
        reported_model: extracted.info.current_model,
        info: extracted.info,
        permission_summary: permissionSummary,
      };
    }

    let effectiveModel = extracted.info.current_model || model || null;

    const applyOption = async (cat, label, requestedVal) => {
      const entry = extracted.categories[cat];
      if (!entry || entry.choices.length === 0) {
        if (resumeSessionId) return null;
        throw new Error(`ACP agent does not expose selectable ${label} options (requested "${requestedVal}")`);
      }
      const matched = matchAcpOptionChoice(entry.choices, requestedVal);
      if (!matched) {
        const available = entry.choices.map((c) => c.value).join(', ') || 'none';
        throw new Error(`ACP ${label} "${requestedVal}" not matched (available: ${available})`);
      }
      if (entry.configOption) {
        await sendRequest('session/set_config_option', {
          sessionId,
          configId: entry.configOption.id,
          value: matched.value,
        });
      } else if (entry.legacyMethod) {
        await sendRequest(entry.legacyMethod, {
          sessionId,
          [entry.legacyParamKey]: matched.value,
        });
      } else {
        throw new Error(`ACP agent has no setter method for ${label}`);
      }
      return matched.value;
    };

    if (model) {
      const applied = await applyOption('model', 'model', model);
      if (applied) effectiveModel = applied;
    }
    if (effort) {
      if (extracted.categories.effort.choices.length > 0) {
        await applyOption('effort', 'effort', effort);
      }
    }

    if (typeof beforePromptCheck === 'function') {
      await beforePromptCheck({
        requestedModel: model,
        activeModel: effectiveModel,
        availableModels: extracted.info.models,
      });
    }

    const finished = await sendRequest('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: promptText }],
    });

    const stopReason = typeof finished?.stopReason === 'string' ? finished.stopReason : null;
    const trimmedParts = parts.map((p) => p.trim());
    const content = trimmedParts[trimmedParts.length - 1] || [...trimmedParts].reverse().find(Boolean) || '';

    return {
      content,
      session_id: sessionId,
      stop_reason: stopReason,
      reported_model: effectiveModel,
      info: extracted.info,
      permission_summary: permissionSummary,
    };
  } finally {
    try {
      if (child.stdin && !child.stdin.destroyed) child.stdin.end();
    } catch {}
    terminateProcessTree(child);
  }
}

export function evaluateAcpFinishCompleteness(turn) {
  const sr = typeof turn?.stop_reason === 'string' ? turn.stop_reason.trim().toLowerCase() : null;
  if (sr === 'end_turn') {
    return { complete: true, reason: null };
  }
  const safeReason = sr ? sr.replace(/[^a-z0-9_]+/g, '_') : 'null';
  return { complete: false, reason: `incomplete_acp_stop_reason_${safeReason}` };
}
