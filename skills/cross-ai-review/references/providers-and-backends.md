# Providers, Backends, Policy Configuration & `run-batch` Reference

Requirements: **Node.js >= 20** (zero npm dependencies). Works **with or without
`cospan`** installed:
- Install **`cospan`** if you want full agentic CLI reviewers (`agy`, `codex`,
  `claude`, `dsh`, `cursor`) that autonomously browse files and call tools.
- Use **OpenAI-compatible API / local providers** (`deepseek`, `qwen`, `glm`,
  `kimi`, `minimax`, `doubao`, `mistral`, `openrouter`, `ollama`, or any custom
  endpoint) with zero extra CLI installations—just set an API key env var (or
  run local Ollama)!

Discover all ready reviewers on your machine without spawning Claude or making
network calls:

```bash
node "<skill-dir>/scripts/prepare_review.mjs" roster --host <current-host> --cwd "<workspace-root>"
```

---

## 1. Backend A — Agentic CLI Harnesses via `cospan` (Optional)

| Target (`to`) | Region / Family | Shortcuts | Valid CLI `--effort` | Read-Only Sandbox | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `agy` | US / Google Gemini *(can also route Claude `opus`/`sonnet`)* | `flash`, `neon`, `carbon`, `argon`, `hydrogen`, `opus`, `sonnet` | `low`, `medium`, `high`, `xhigh` | `--readonly --restricted` (`--mode plan`) | Default is `flash`; pass `--model neon --effort high` (or `carbon`) for deep reviews. |
| `codex` | US / OpenAI GPT | `sol`, `terra`, `astra`, `luna`, `spark` | `none`, `minimal`, `low`, `medium`, `high`, `xhigh` | `--readonly --restricted` (`-s read-only`) | Uses your configured `cospan` default unless overridden. |
| `claude` | US / Anthropic Claude | `sonnet`, `opus`, `haiku`, `fable` | `low`, `medium`, `high`, `xhigh`, `max` | `--readonly --restricted` *(+ `--raw` under strict English mode)* | Respects `policy.claude_opt_in_only` and `policy.claude_english_only`. |
| `dsh` | CN / DeepSeek Harness | `flash`, `pro`, `v4.1-flash`, `v4-pro` | `off`, `low`, `high`, `max` | `--readonly --restricted` | Pin `--model pro` or `--model v4-pro` if `~/.dsh` has no static default model. |
| `cursor` | US / Multi-Family | `auto`, `composer`, `composer-fast`, `sonnet`, `opus`, `sol`, `grok` | `low`, `medium`, `high`, `xhigh`, `max` | `--readonly --restricted` *(Windows: allowlist-only + `--trust`, NO OS sandbox)* | Excluded by default on Windows (`--allow-unsandboxed-cursor` required); always pin a verified model (e.g. `grok` or `composer`). |

---

## 2. Backend B — OpenAI-Compatible API & Local Providers (Zero Extra Installs)

All `openai-compat` reviewers are **inherently read-only** (stateless
`/chat/completions` calls with zero filesystem/shell write tools) and support
both **Round 1** and **Round 2 multi-turn debate** (via saved `messages.json`).

| Provider (`to`) | Region | Model Family | Default Base URL | API Key Env | Default Model |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `deepseek` | CN | `deepseek` | `https://api.deepseek.com/v1` | `DEEPSEEK_API_KEY` | `deepseek-reasoner` |
| `qwen` | CN | `qwen` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` | `qwen3-max` |
| `glm` | CN | `glm` | `https://open.bigmodel.cn/api/paas/v4` | `ZHIPU_API_KEY` | `glm-5` |
| `kimi` | CN | `kimi` | `https://api.moonshot.cn/v1` | `MOONSHOT_API_KEY` | `kimi-k2.5` |
| `minimax` | CN | `minimax` | `https://api.minimaxi.com/v1` | `MINIMAX_API_KEY` | `MiniMax-M2.5` |
| `doubao` | CN | `doubao` | `https://ark.cn-beijing.volces.com/api/v3` | `ARK_API_KEY` | *(set `ARK_MODEL` or config, e.g. `doubao-seed-1-6-thinking`)* |
| `mistral` | EU | `mistral` | `https://api.mistral.ai/v1` | `MISTRAL_API_KEY` | `mistral-large-latest` |
| `openrouter` | Global | *(inferred from model)* | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | *(set `OPENROUTER_MODEL` or `--model`, e.g. `qwen/qwen3-235b-a22b`)* |
| `ollama` | Local | `local` *(or inferred)* | `http://127.0.0.1:11434/v1` (`OLLAMA_BASE_URL`) | *(none required)* | *(set `OLLAMA_MODEL` or `--model`, e.g. `qwen3:32b`, `deepseek-r1:32b`)* |

### Custom Providers (vLLM, LM Studio, SiliconFlow, StepFun, Enterprise Gateways)

Add any OpenAI-compatible provider under `providers` in
`~/.cross-ai-review/config.json` (never store raw keys—only env var names!):

```json
{
  "providers": {
    "siliconflow": {
      "display_name": "SiliconFlow",
      "region": "CN",
      "family": "qwen",
      "base_url": "https://api.siliconflow.cn/v1",
      "api_key_env": "SILICONFLOW_API_KEY",
      "model": "Qwen/Qwen3-Coder-480B-A35B-Instruct"
    },
    "local-vllm": {
      "display_name": "Local vLLM",
      "region": "Local",
      "family": "local",
      "base_url": "http://127.0.0.1:8000/v1",
      "api_key_required": false,
      "model": "deepseek-r1-distill-qwen-32b"
    }
  }
}
```

> **URL & Trust Security**:
> - Remote endpoints MUST use `https://` with no embedded credentials, query
>   strings, or fragments, and HTTP redirects are rejected (`redirect: 'error'`).
>   Plain `http://` is permitted only for loopback hosts unless
>   `"allow_insecure_http": true` (strict boolean) is configured in trusted user config.
> - `<workspace>/.cross-ai-review/config.json` inside a reviewed repo is untrusted:
>   its `providers` entries are ignored and its `policy` can only tighten global rules.
> - **Outbound Secret Guard & Nonce Fences**: Remote API jobs automatically block
>   sensitive file paths (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials.json`,
>   `service-account*.json`, etc.) and high-confidence secret tokens (private key
>   headers, `AKIA...`, `ghp_...`, `sk-...`, `AIza...`, `xox...`, Bearer JWTs)
>   with zero secret echo unless `--allow-sensitive` is explicitly passed (local
>   loopback providers with `region: "Local"` such as `ollama` are exempt). Attached
>   files and diffs are delimited by per-payload randomized nonce tags
>   (`<untrusted_file_<nonce>>`, `<untrusted_git_diff_<nonce>>`) bound in the
>   trusted system prompt.

---

## 3. Configurable Policy Presets (`~/.cross-ai-review/config.json`)

Users choose or switch guardrails cleanly:

```bash
# First-time setup (choose default | strict-claude | china-models):
node "<skill-dir>/scripts/prepare_review.mjs" init-config --preset default --global

# Switch policy preset anytime WITHOUT losing your custom providers:
node "<skill-dir>/scripts/prepare_review.mjs" set-policy --preset strict-claude --global
```

Config trust order: **built-in defaults < trusted `~/.cross-ai-review/config.json` < untrusted `<workspace>/.cross-ai-review/config.json` (tighten-only policy + panel prefs; `providers` ignored) < trusted `CROSS_AI_REVIEW_CONFIG` < CLI flags**.

### When `claude_opt_in_only` / `claude_english_only` Are Enabled

- **`claude_opt_in_only: true`**: Blocks `claude` and any Claude-family model
  routed through `agy`, `cursor`, `openrouter` (`anthropic/claude-*`), or custom
  providers unless `--include-claude` is explicitly passed.
- **`claude_english_only: true`**:
  - Prompt & deliverable validated with BOM-free UTF-8 + printable-ASCII
    allowlist (zero raw text echo; quarantined outputs have `deliverable_file: null`).
  - Claude CLI jobs require `--raw` + standalone non-Git ASCII staging directory
    frozen with `staging_manifest_digest` (re-verified pre-dispatch and
    post-collection); Round 2 requires `--prior-summary <r1-batch-summary.json>`.
  - Claude-family hosts pass `--strict-english` on all helper commands and
    `run-batch --strict-english-output` (never raw MCP `cospan_wait`).

---

## 4. Unified `run-batch` Execution Recipe (Mixed CLI + API + Local Panels)

Write `<scratch>/r1-batch.json` (strict BOM-free UTF-8, strictly outside the
reviewed workspace):

```json
{
  "send_timeout": "20m",
  "jobs": [
    {
      "label": "codex",
      "backend": "cospan",
      "to": "codex",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-codex.md"
    },
    {
      "label": "deepseek",
      "backend": "openai-compat",
      "to": "deepseek",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-api.md",
      "model": "deepseek-reasoner",
      "context_files": ["src/index.ts", "src/auth.ts"],
      "include_git_diff": true
    },
    {
      "label": "qwen",
      "backend": "openai-compat",
      "to": "qwen",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-api.md",
      "model": "qwen3-max",
      "context_files": ["src/index.ts", "src/auth.ts"],
      "include_git_diff": true
    }
  ]
}
```

### Same-Host Fresh-Context Blind Review Example

`roster --host <current-host>` excludes the current host from automatic defaults
to favor cross-family diversity, but `preflight` and `run-batch` fully allow
explicitly dispatching a brand-new headless session on the **same host harness**
(zero conversation history, eliminating context-anchoring bias).

For example, while working in Antigravity (`agy`) with `neon`, you can dispatch
a fresh `carbon` (`high`; note `carbon` caps at `high` while `neon`/`hydrogen`
support `xhigh`) or a fresh `neon` (`xhigh`) reviewer—alone or mixed with
another model family in the same `r1-batch.json`:

```json
{
  "send_timeout": "20m",
  "jobs": [
    {
      "label": "agy-carbon-blind",
      "backend": "cospan",
      "to": "agy",
      "model": "carbon",
      "effort": "high",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-blind.md"
    },
    {
      "label": "agy-neon-fresh",
      "backend": "cospan",
      "to": "agy",
      "model": "neon",
      "effort": "xhigh",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-blind.md"
    },
    {
      "label": "codex",
      "backend": "cospan",
      "to": "codex",
      "cwd": "<validated absolute workspaceRoot>",
      "prompt_file": "<scratch>/r1-blind.md"
    }
  ]
}
```

### Launch Command (Background + Log Redirection)

- **Windows PowerShell 5.1 / Antigravity** (`WaitMsBeforeAsync: 500`, `NotificationTimeoutSeconds: 1440`):
  ```powershell
  & node "<skill-dir>/scripts/prepare_review.mjs" run-batch --spec "<scratch>/r1-batch.json" --out "<scratch>/r1-results" *> "<scratch>/r1-batch.log"
  ```
- **macOS / Linux (bash/zsh)**:
  ```bash
  node "<skill-dir>/scripts/prepare_review.mjs" run-batch --spec "<scratch>/r1-batch.json" --out "<scratch>/r1-results" > "<scratch>/r1-batch.log" 2>&1
  ```

> **Why `run-batch` is strongly recommended over shell glue**:
> - Keeps Windows Job Objects alive across `cospan` `send` + `wait` exit-`2` retries;
> - Avoids PowerShell 5.1 GB2312/ASCII mojibake on UTF-8 Chinese deliverables;
> - Runs `cospan` CLI harnesses and `openai-compat` API calls in parallel inside
>   one process, grouping `cospan` waits cleanly by `repo_root`;
> - Enforces fatal out-of-workspace `--out` protection before creating any file;
> - Automatically verifies pre/post workspace `snapshot_digest` (plus optional
>   `expected_snapshot_digest` / `snapshot_files`) and flags mid-run drift;
> - Caps batch size (`<= 20`) and API concurrency (`max_concurrency`, default 6),
>   retries transient HTTP 429/502/503 within deadline, rolls up `total_usage`
>   (with optional `max_total_tokens`), and flags off-format responses via
>   `structure_warning`;
> - Saves `sessions/<label>-<job_id>.session.json` (disable per job with
>   `"save_session": false`) for seamless Round-2 API debates.

### Round-2 Continuation (`deep` Mode)

- For `cospan` jobs: set `"continue_id": "<r1-job-id>"` (plus `"prior_summary": "<scratch>/r1-results/batch-summary.json"` when `claude_english_only` is active).
- For `openai-compat` jobs: set `"continue_session": "<scratch>/r1-results/sessions/<label>-<job_id>.session.json"` (versioned session envelope verified for provider, model family, `repo_root`, and hash integrity).

After completion, read `<scratch>/r1-results/batch-summary.json`, then open ONLY
entries where `status === "done" && deliverable_valid === true && !quarantined_non_english && deliverable_file !== null`.
