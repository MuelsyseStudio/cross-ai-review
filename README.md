# cross-ai-review

**Language:** English | [简体中文](./README.zh-CN.md)

**Independent multi-AI cross-review, blind peer audit, and two-round adversarial cross-examination** across US, Chinese, European, and local open-weight models—packaged as a standard zero-dependency Agent Skill (`Node.js >= 20`).

Single-AI self-review suffers from confirmation bias and shared blind spots. `cross-ai-review` orchestrates **independent model families** in parallel over the exact same frozen evidence snapshot, verifies findings against primary sources, and arbitrates agreements, single-AI catches, and disagreements without majority-vote rubber-stamping.

---

## Highlights

- **Tri-Backend Read-Only Architecture (Works With or Without `cospan`)**
  - **Agentic CLI Harnesses (`cospan`, optional)**: Antigravity (`agy` / Gemini), OpenAI Codex (`codex`), Anthropic Claude Code (`claude`), DeepSeek Harness (`dsh`), and Cursor Agent (`cursor`)—full codebase navigation under `--readonly --restricted`.
  - **Built-In ACP Stdio CLI Agents (`acp`, zero external plugins)**: Native Node 20 JSON-RPC 2.0 ACP client auto-discovering **Gemini CLI (`gemini-cli`)**, **Qwen Code (`qwen-code`)**, **Kimi Code (`kimi-code`)**, **MiniMax Code (`minimax-code`)**, **CodeBuddy (`codebuddy`)**, **DeepSeek Harness ACP (`dsh-acp`)**, **Grok Build (`grok-build`)**, **OpenCode (`opencode`)**, **Hermes (`hermes`)**, **pi (`pi-acp`)**, plus custom `acp_agents`. Defaults to smart read-only anti-write permission filtering (`acp_permission_mode: "readonly"`), with opt-in `allow-all` backed by pre/post SHA-256 snapshot drift checks, live `models` discovery, and Round-2 `session/resume` / `session/load`.
  - **OpenAI-Compatible API & Local Models (Zero Extra Installs)**: Native Node 20 `fetch` support for **DeepSeek**, **Alibaba Qwen (DashScope)**, **Zhipu GLM**, **Moonshot Kimi**, **MiniMax**, **ByteDance Doubao (Ark)**, **Mistral AI (EU)**, **OpenRouter**, **Ollama / vLLM / LM Studio (100% local)**, and any custom OpenAI-compatible endpoint. `include_git_diff: true` captures staged, unstaged, AND untracked new UTF-8 files while blocking sensitive paths/secrets and safely omitting binary/symlink entries.
  - Mix `cospan`, `acp`, and `openai-compat` reviewers inside **one unified parallel `run-batch` execution**—or use **`quick-review`** for fast, flexible single-command read-only dispatches!
- **Dual Review Modes**:
  - **Code & Engineering**: git diffs, PRs, architecture, security, concurrency, migrations, and untested failure paths.
  - **Document & Decision**: technical/product proposals, equity/research reports, business analyses, SOPs (math/consistency checks, hidden assumptions, steelman counter-arguments, and unverified external claims).
  - **Hybrid Mode**: checks Spec-vs-Code drift on top of both rubrics.
- **True Blindness & Anti-Sycophancy Two-Tier Depth**:
  - **`standard` (1-Round Blind Audit)**: Reviewers never see the host's draft verdict or each other's findings; the Chair verifies all P0/P1 and disputed claims against primary files before ruling.
  - **`deep` (2-Round Adversarial Cross-Examination)**: Feeds only contested items and P0/P1 single-AI catches back into each reviewer's own session (`cospan continue` or saved `messages.json`) requiring `CONCEDE`, `REFUTE` (with source evidence), or `REFINE`—explicitly prohibiting politeness concessions.
- **Configurable Guardrails & Optional Strict Claude Policy**:
  - Open-source defaults stay flexible (`default` preset).
  - Need strict opt-in + English-only Claude isolation? Switch to `strict-claude` preset in one command (`claude_opt_in_only: true`, `claude_english_only: true`, zero unsolicited `claude --version` probing, BOM-free allowlist validation, standalone ASCII staging directory, and automatic quarantine with `deliverable_file: null`).
- **Battle-Tested Engineering Hygiene**:
  - Zero npm dependencies; runs on Windows (PowerShell 5.1 safe, no GB2312 mojibake, Windows Job Object safe), macOS, and Linux.
  - Real pre/post `snapshot` SHA-256 verification (`GIT_OPTIONAL_LOCKS=0`, `--no-ext-diff --no-textconv`, `-z --full-name`), outbound secret guard, recursion circuit-breaker (`CROSS_AI_REVIEW_ACTIVE=1`), and automatic host session env scrubbing.
  - Fatal out-of-workspace `--out` protection, randomized nonce `<untrusted_file_<nonce>>` prompt-injection boundaries, and zero-TOCTOU `--stdin` delivery.

---

## Supported Reviewers (24+ Built-In + Custom)

| Reviewer | Backend | Region | Model Family | Setup Requirement |
| :--- | :--- | :--- | :--- | :--- |
| `codex` | `cospan` CLI | US | OpenAI GPT | `cospan` + Codex CLI |
| `agy` | `cospan` CLI | US | Google Gemini *(+ optional Claude)* | `cospan` + Antigravity CLI |
| `claude` | `cospan` CLI | US | Anthropic Claude | `cospan` + Claude Code CLI |
| `dsh` | `cospan` CLI | CN | DeepSeek | `cospan` + DeepSeek Harness |
| `cursor` | `cospan` CLI | US | Multi-family (`grok`, `composer`, etc.) | `cospan` + Cursor CLI *(non-Windows sandboxed)* |
| `gemini-cli` | Built-in ACP | US | Google Gemini | `gemini` CLI on `PATH` |
| `qwen-code` | Built-in ACP | CN | Alibaba Qwen | `qwen` CLI on `PATH` |
| `kimi-code` | Built-in ACP | CN | Moonshot Kimi | `kimi` CLI on `PATH` |
| `minimax-code` | Built-in ACP | CN | MiniMax | `mcode` CLI on `PATH` |
| `codebuddy` | Built-in ACP | CN | CodeBuddy | `codebuddy` or `cbc` CLI on `PATH` |
| `dsh-acp` | Built-in ACP | CN | DeepSeek | `dsh` CLI on `PATH` (no `cospan` needed) |
| `grok-build` | Built-in ACP | US | xAI Grok | `grok` CLI on `PATH` |
| `opencode` / `hermes` / `pi-acp` | Built-in ACP | Global | Multi-model | Respective CLI on `PATH` |
| *Custom ACP* | Built-in ACP | Any | Custom stdio ACP CLI | Add under `acp_agents` in `~/.cross-ai-review/config.json` |
| `deepseek` | OpenAI-compat API | CN | DeepSeek (`deepseek-reasoner`) | `DEEPSEEK_API_KEY` |
| `qwen` | OpenAI-compat API | CN | Alibaba Qwen (`qwen3-max`) | `DASHSCOPE_API_KEY` |
| `glm` | OpenAI-compat API | CN | Zhipu GLM (`glm-5`) | `ZHIPU_API_KEY` |
| `kimi` | OpenAI-compat API | CN | Moonshot Kimi (`kimi-k2.5`) | `MOONSHOT_API_KEY` |
| `minimax` | OpenAI-compat API | CN | MiniMax (`MiniMax-M2.5`) | `MINIMAX_API_KEY` |
| `doubao` | OpenAI-compat API | CN | ByteDance Doubao | `ARK_API_KEY` + `ARK_MODEL` |
| `mistral` | OpenAI-compat API | EU | Mistral (`mistral-large-latest`) | `MISTRAL_API_KEY` |
| `openrouter` | OpenAI-compat API | Global | 100+ models *(explicit `--model`)* | `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` |
| `ollama` | Local API | Local | Local open-weight (`qwen3:32b`, `deepseek-r1:32b`, etc.) | Local Ollama + `OLLAMA_MODEL` (no key needed) |
| *Custom* | OpenAI-compat API | Any | vLLM / LM Studio / SiliconFlow / StepFun / Gateway | Add under `providers` in `~/.cross-ai-review/config.json` |

---

## Installation

### Option 1: Install via `skills` CLI (Antigravity / Codex / Claude Code / Cursor)

```bash
npx skills add MuelsyseStudio/cross-ai-review
```

### Option 2: Clone & Run the Built-In Cross-Platform Installer

```bash
git clone https://github.com/MuelsyseStudio/cross-ai-review.git
cd cross-ai-review

# Install canonical skill into ~/.agents/skills/cross-ai-review
# and link Antigravity + Claude Code (Codex scans ~/.agents/skills natively)
node scripts/install.mjs --preset default

# Or install with strict Claude opt-in + English-only isolation:
node scripts/install.mjs --preset strict-claude

# Or prioritize Chinese + global models (DeepSeek, Qwen, GLM, Kimi, MiniMax, Doubao):
node scripts/install.mjs --preset china-models
```

---

## Quickstart

### 1. Choose or Switch a Policy Preset (Optional)

```bash
# First-time config creation (presets: default | strict-claude | china-models):
node skills/cross-ai-review/scripts/prepare_review.mjs init-config --preset default --global

# Switch policy preset anytime while preserving your custom providers:
node skills/cross-ai-review/scripts/prepare_review.mjs set-policy --preset strict-claude --global
```

### 2. Inspect Available Reviewers (CLI + API + Local)

```bash
node skills/cross-ai-review/scripts/prepare_review.mjs roster --host agy --cwd /path/to/repo
```

### 3. Trigger Naturally in Your AI Coding Agent

Once installed, ask your agent directly:
- *"Use `cross-ai-review` to cross-check my current git diff with `codex`, `deepseek`, and `qwen`."*
- *"Run a `deep` 2-round adversarial `cross-ai-review` on `docs/architecture.md` using `deepseek`, `kimi`, and `mistral`."*
- *"Audit this investment memo with `qwen`, `glm`, and `ollama` (`qwen3:32b`) and flag unverified claims."*
- **Same-host fresh-context blind review**: *"I drafted this in Antigravity with `neon`; use `cross-ai-review` to spin up a fresh blind `agy` reviewer on `carbon` (`high`)—or a fresh `neon` (`xhigh`) plus `codex`—to audit the changes with zero prior conversation bias."*

> **Same-host blind review note**: `roster --host <current-host>` skips the current host from automatic defaults to maximize cross-family diversity, while `preflight` and `run-batch` directly allow explicit same-host dispatches (a fresh headless session removes context-anchoring bias; pair with another model family for high-stakes releases to also eliminate shared model priors).

### 4. Flexible Quick Review, Live ACP Models & Hybrid Batch

```bash
# Inspect live models/efforts exposed by an installed ACP agent:
node skills/cross-ai-review/scripts/prepare_review.mjs models --to gemini-cli --cwd /path/to/repo

# One-command flexible read-only quick review (supports ACP, API, and cospan):
node skills/cross-ai-review/scripts/prepare_review.mjs quick-review \
  --to gemini-cli,deepseek --cwd /path/to/repo --include-git-diff \
  --prompt "Audit the uncommitted diff for bugs and security risks."

# Full rigorous blind batch mixing cospan, ACP, and OpenAI-compat API reviewers:
node skills/cross-ai-review/scripts/prepare_review.mjs run-batch \
  --spec examples/batch.hybrid-example.json \
  --out /tmp/cross-ai-review-out
```

---

## Configuration (`~/.cross-ai-review/config.json`)

```json
{
  "policy": {
    "claude_opt_in_only": false,
    "claude_english_only": false,
    "allow_unsandboxed_windows_cursor": false,
    "acp_permission_mode": "readonly"
  },
  "default_panel": {
    "preset": "standard",
    "preferred_order": ["codex", "deepseek", "qwen", "glm", "kimi", "agy", "claude", "mistral", "ollama"]
  },
  "providers": {
    "siliconflow": {
      "display_name": "SiliconFlow",
      "region": "CN",
      "family": "qwen",
      "base_url": "https://api.siliconflow.cn/v1",
      "api_key_env": "SILICONFLOW_API_KEY",
      "model": "Qwen/Qwen3-Coder-480B-A35B-Instruct"
    }
  }
}
```

- Never commit raw API keys into `config.json`—always store only the environment variable name (`api_key_env`).
- Workspace `.cross-ai-review/config.json` files inside reviewed repositories are treated as untrusted: they cannot override `providers` endpoints/keys, register `acp_agents`, or weaken global security policy (including relaxing `acp_permission_mode` from `readonly` to `allow-all`).
- See [`examples/`](./examples/) for ready-to-use `default`, `strict-claude`, and `china-models` templates.

---

## Testing & Verification

Run the zero-key, offline, cross-platform test suite (includes local mock OpenAI-compatible HTTP server, mock ACP JSON-RPC 2.0 agent, and standalone mock `cospan` fixture):

```bash
npm test
```

## License

[MIT](./LICENSE)
