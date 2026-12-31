# cross-ai-review

**语言：** [English](./README.md) | 简体中文

面向多模型生态的 **跨 AI 独立交叉审核、盲审复核与两轮对抗质证 Skill**——同时支持 **中 / 欧 / 美及本地开源模型**，零第三方 npm 依赖（仅需 `Node.js >= 20`），遵循 `skills.sh` 标准结构，可跨 Antigravity、Codex、Claude Code、Cursor 开箱即用。

单一 AI 自查容易产生确认偏误与共同盲区。`cross-ai-review` 在同一份冻结的证据快照上并行调度**不同模型家族**进行独立盲审，由主持 AI 对一手源码/原文逐条核验，再按「多方共识 / 核实后的单方盲点 / 分歧仲裁 / 待外部核实主张 / 驳回误报」输出可执行裁决。

---

## 核心特性

- **三后端混合编排（装或不装 `cospan` 都能用，全程严守只读定位）**
  - **CLI Agent 后端（通过 `cospan`，可选）**：Antigravity（`agy` / Gemini）、OpenAI Codex（`codex`）、Anthropic Claude Code（`claude`）、DeepSeek Harness（`dsh`）、Cursor Agent（`cursor`），在 `--readonly --restricted` 下自主浏览全仓代码与调用链。
  - **内置零依赖 ACP 协议后端（`acp`，无需任何外部插件）**：内置纯 Node 20 JSON-RPC 2.0 ACP 客户端，自动发现本机 **Gemini CLI（`gemini-cli`）、Qwen Code（`qwen-code`）、Kimi Code（`kimi-code`）、MiniMax Code（`minimax-code`）、CodeBuddy（`codebuddy`）、DeepSeek Harness ACP（`dsh-acp`）、Grok Build（`grok-build`）、OpenCode（`opencode`）、Hermes（`hermes`）、pi（`pi-acp`）** 及自定义 `acp_agents`。默认启用「**智能只读防写**」（放行读/搜与只读查看命令，拦截文件写入/删除/危险命令与 `fetch`），并支持按需切换 `allow-all` + 前后 SHA-256 快照漂移强告警；支持 `models` 动态查模型与 Round-2 会话续接（`session/resume` / `session/load`）。
  - **OpenAI 兼容直连 API & 本地模型后端（零额外 CLI 安装，Node 20 原生 `fetch`）**：原生内置 **DeepSeek、阿里通义千问 Qwen、智谱 GLM、月之暗面 Kimi、MiniMax、字节豆包 Doubao、欧洲 Mistral、OpenRouter、本地 Ollama / vLLM / LM Studio**，并支持自定义兼容端点。开启 `include_git_diff: true` 时完整覆盖已暂存、未暂存与**未跟踪的新建文件**，同时自动拦截敏感路径/密钥并安全跳过二进制与软链。
  - 既支持 **`run-batch` 严谨盲审**（三后端同批并发 + 独立先审 + 两轮对抗质证），也支持 **`quick-review` 灵活快审**（一条命令点名任意 ACP / API / CLI 模型快速只读审查，完整复用所有安全护栏）。
- **双模式 + 混合审查**：
  - **代码与架构模式**：Git Diff、PR、Bug 与并发边界、安全与数据完整性、性能与未测高危分支。
  - **文档与决策模式**：技术/产品方案、投研报告、商业分析、SOP（数字计算核验、内部矛盾、隐含假设、最强反方 Steelman 与待外部核实主张清单）。
  - **混合模式**：同时核查设计文档与实现代码的漂移（Spec-vs-Code Drift）。
- **真盲审 + 反迎合两档深度**：
  - **`standard`（默认 1 轮盲审 + 仲裁）**：各外部模型互不可见、不透传宿主预判，收卷后由宿主查一手源码/原文核验裁决。
  - **`deep`（2 轮交叉质证辩论）**：仅将存在分歧、单方 P0/P1 发现和冲突改法喂回原会话，要求逐条给出 `CONCEDE`（认错修改）、`REFUTE`（贴一手证据反驳）或 `REFINE`（修正范围），明确禁止礼貌性退让。
- **可自由选择的策略配置（含一键开启严格 Claude 隔离）**：
  - 开源默认预设（`default`）保持开放通用，不锁死任何模型；
  - 需要防止误调用 Claude 或要求 Claude 严格全英文隔离的用户，可一键切换 `strict-claude` 预设（开启 `claude_opt_in_only` + `claude_english_only`：零进程探测 `claude --version`、拒绝间接经由 `agy`/`cursor`/`openrouter` 路由 Claude、BOM-free 英文白名单零回显校验、独立 ASCII staging 目录 + `--raw`、异常中文输出自动隔离且 `deliverable_file: null`）；
  - 也提供 `china-models` 预设，优先调度国内多家族模型协同审核。
- **工程级可靠性**：
  - 零 npm 依赖，原生兼容 Windows（PowerShell 5.1 无 GB2312 中文乱码、规避 Windows Job Object 提前杀进程）、macOS 与 Linux。
  - 派发前与收卷后双快照 SHA-256 核验、出站密钥拦截、防递归派单熔断（`CROSS_AI_REVIEW_ACTIVE=1`）与自动清理宿主会话环境变量。
  - 致命 `--out` 工作区外守卫（不污染被审仓库）、每次随机化 `<untrusted_file_<nonce>>` 防提示注入围栏、内存单次校验 `--stdin` 零 TOCTOU 派发。

---

## 内置模型与后端矩阵（24+ 内置 + 任意自定义）

| 目标 ID | 后端类型 | 地区 | 模型家族 | 启用方式 |
| :--- | :--- | :--- | :--- | :--- |
| `codex` | `cospan` CLI | 美 | OpenAI GPT | 安装 `cospan` + Codex CLI |
| `agy` | `cospan` CLI | 美 | Google Gemini *(可选 Claude)* | 安装 `cospan` + Antigravity CLI |
| `claude` | `cospan` CLI | 美 | Anthropic Claude | 安装 `cospan` + Claude Code CLI |
| `dsh` | `cospan` CLI | 中 | DeepSeek | 安装 `cospan` + DeepSeek Harness |
| `cursor` | `cospan` CLI | 美 | 多家族（`grok`、`composer` 等） | 安装 `cospan` + Cursor CLI |
| `gemini-cli` | 内置 ACP | 美 | Google Gemini | `PATH` 中已装 `gemini` |
| `qwen-code` | 内置 ACP | 中 | 通义千问 | `PATH` 中已装 `qwen` |
| `kimi-code` | 内置 ACP | 中 | 月之暗面 Kimi | `PATH` 中已装 `kimi` |
| `minimax-code` | 内置 ACP | 中 | MiniMax | `PATH` 中已装 `mcode` |
| `codebuddy` | 内置 ACP | 中 | 腾讯 CodeBuddy | `PATH` 中已装 `codebuddy` / `cbc` |
| `dsh-acp` | 内置 ACP | 中 | DeepSeek | `PATH` 中已装 `dsh`（免 `cospan`） |
| `grok-build` | 内置 ACP | 美 | xAI Grok | `PATH` 中已装 `grok` |
| `opencode` / `hermes` / `pi-acp` | 内置 ACP | 全球 | 多模型 | `PATH` 中已装对应 CLI |
| *自定义 ACP* | 内置 ACP | 任意 | 自定义 ACP stdio 工具 | 在 `~/.cross-ai-review/config.json` 的 `acp_agents` 中声明 |
| `deepseek` | OpenAI 兼容 API | 中 | DeepSeek（`deepseek-reasoner`） | 环境变量 `DEEPSEEK_API_KEY` |
| `qwen` | OpenAI 兼容 API | 中 | 通义千问（`qwen3-max`） | 环境变量 `DASHSCOPE_API_KEY` |
| `glm` | OpenAI 兼容 API | 中 | 智谱 GLM（`glm-5`） | 环境变量 `ZHIPU_API_KEY` |
| `kimi` | OpenAI 兼容 API | 中 | 月之暗面 Kimi（`kimi-k2.5`） | 环境变量 `MOONSHOT_API_KEY` |
| `minimax` | OpenAI 兼容 API | 中 | MiniMax（`MiniMax-M2.5`） | 环境变量 `MINIMAX_API_KEY` |
| `doubao` | OpenAI 兼容 API | 中 | 字节豆包（火山方舟 Ark） | `ARK_API_KEY` + `ARK_MODEL` |
| `mistral` | OpenAI 兼容 API | 欧 | Mistral（`mistral-large-latest`） | 环境变量 `MISTRAL_API_KEY` |
| `openrouter` | OpenAI 兼容 API | 全球 | 100+ 模型（需显式指定模型） | `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` |
| `ollama` | 本地 API | 本地 | 本地开源模型（`qwen3:32b`、`deepseek-r1:32b` 等） | 本地运行 Ollama + `OLLAMA_MODEL`（免 Key） |
| *自定义* | OpenAI 兼容 API | 任意 | vLLM / LM Studio / 硅基流动 / 阶跃 / 企业网关 | 在 `~/.cross-ai-review/config.json` 的 `providers` 中声明 |

---

## 安装方式

### 方式 1：通过 `skills` CLI 安装

```bash
npx skills add MuelsyseStudio/cross-ai-review
```

### 方式 2：克隆仓库并运行跨平台安装脚本

```bash
git clone https://github.com/MuelsyseStudio/cross-ai-review.git
cd cross-ai-review

# 通用默认配置（开放所有已就绪模型，Windows 用 Junction、macOS/Linux 用软链）：
node scripts/install.mjs --preset default

# 开启严格 Claude 策略（未明确指定不调 Claude + Claude 严格全英文隔离）：
node scripts/install.mjs --preset strict-claude

# 国内多家族模型优先配置（DeepSeek / Qwen / GLM / Kimi / MiniMax / 豆包）：
node scripts/install.mjs --preset china-models
```

---

## 快速上手

### 1. 初始化或随时切换策略预设（保留自定义供应商）

```bash
# 首次初始化（可选预设：default | strict-claude | china-models）：
node skills/cross-ai-review/scripts/prepare_review.mjs init-config --preset default --global

# 已有配置时切换策略（自动保留你已配好的 custom providers）：
node skills/cross-ai-review/scripts/prepare_review.mjs set-policy --preset strict-claude --global
```

### 2. 查看本机已就绪的审核模型（零探测 Claude、零外网请求）

```bash
node skills/cross-ai-review/scripts/prepare_review.mjs roster --host agy --cwd /path/to/repo
```

### 3. 在 AI 编程工具中直接口头调用

- **中美欧混搭代码交叉审**：“用 `cross-ai-review` 调度 `codex`、`deepseek`、`qwen` 和 `mistral` 交叉审核当前分支的改动。”
- **两轮对抗辩论审方案**：“用 `cross-ai-review` 深度模式（2 轮质证），让 `deepseek`、`kimi` 和 `glm` 盲审这份架构/投研方案并互查分歧。”
- **纯本地保密审计**：“用 `cross-ai-review` 只走本地 `ollama`（`qwen3:32b` 与 `deepseek-r1:32b`）审核这份内部文档，不外发任何云端 API。”
- **同宿主全新会话盲审**（例如在 Antigravity 里用 `Neon` 干完活，拉全新无历史上下文的 `Carbon` 或另一个 `Neon` 来审）：“用 `cross-ai-review` 派一个全新上下文的 `agy`（`carbon / high` 或另一个 `neon / xhigh`）盲审我刚才的改动；关键改动也可以同批再加一个 `codex`。”

> **同宿主盲审说明**：`roster --host <当前宿主>` 的自动默认名单会跳过当前宿主以优先保证跨家族多样性，但只要你在口头指令或 `batch.json` 中显式指定（如 `to: "agy", model: "carbon", effort: "high"` 或 `model: "neon", effort: "xhigh"`），`preflight` 与 `run-batch` 会直接放行并拉起零历史上下文的独立无头会话（可有效消除上下文锚定偏见；重要发版建议再搭配不同家族模型以消除同家族先验盲区）。

### 4. 自定义第三方兼容模型示例（`~/.cross-ai-review/config.json`）

```json
{
  "policy": {
    "claude_opt_in_only": false,
    "claude_english_only": false,
    "allow_unsandboxed_windows_cursor": false,
    "acp_permission_mode": "readonly"
  },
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

> 安全提醒：切勿在 `config.json` 中写入明文 API Key，只需配置环境变量名（`api_key_env`）。待审项目目录内的 `.cross-ai-review/config.json` 默认视为不可信，无法改写 `providers` 端点/密钥、无法注册 `acp_agents` 可执行命令，也无法放宽你的全局安全策略（包括将 `acp_permission_mode` 从 `readonly` 放宽为 `allow-all`）。更多模板见 [`examples/`](./examples/)。

---

## 运行离线测试

项目自带零 Key、全平台离线回归测试（内置本地回环 Mock OpenAI 兼容服务端、Mock ACP JSON-RPC 2.0 代理与独立 Mock `cospan` 环境），无需真实 API 额度即可在 Windows / macOS / Linux 上一键验证：

```bash
npm test
```

## 开源协议

[MIT](./LICENSE)
