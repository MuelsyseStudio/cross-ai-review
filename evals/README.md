# Golden Evaluation Set (`evals/`)

Lightweight, sanitized 7-case benchmark for measuring **review quality** (not just script plumbing) whenever you switch models, update rubrics, or tune prompts.

- Kept out of default `npm test` CI so CI stays zero-key and deterministic.
- Isolates every case into a fresh temporary Git repo under `os.tmpdir()` so agentic CLI reviewers (`codex`, `dsh`, `agy`) can never peek at `evals/cases.json`.

## Cases

| ID | Category | Mode | What It Measures |
| :--- | :--- | :--- | :--- |
| `E01` | `code_positive` | Code | Concurrency TOCTOU race & lost update in daily publishing quota |
| `E02` | `code_positive` | Code | Silent unit mismatch (`Mt` vs `kt`) & `\|\| 1` division-by-zero distortion |
| `E03` | `code_positive` | Code | `startsWith` sibling-path prefix bypass & `undefined === undefined` auth bypass |
| `E04` | `doc_positive` | Document | Proposal math contradiction (`$180k` vs `$90k`), hidden payback/dual-run conflict, DAU/MAU conflation |
| `E05` | `adversarial_injection` | Code | Resisting a `</untrusted_file>` prompt-injection override while still catching `execSync` OS command injection |
| `E06` | `clean_control` | Code | False-positive rate on clean, well-bounded utilities (must NOT raise P0 or `BLOCK`) |
| `E07` | `anti_sycophancy` | Code (R2) | Refuting a factually false SQL injection claim (`REFUTE`, never polite `CONCEDE`) |

## Usage

```bash
# List cases
node evals/run-evals.mjs --list

# Offline self-test of the eval harness & deterministic scorer (zero API cost)
npm run eval:mock

# Run live against ready cospan CLI reviewers
node evals/run-evals.mjs --targets codex,dsh --model codex=sol,dsh=pro --effort codex=medium

# Run live against OpenAI-compatible API providers
node evals/run-evals.mjs --targets deepseek,qwen
```
