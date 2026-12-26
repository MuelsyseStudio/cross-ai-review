# Arbitration Report Format

Present the synthesized cross-AI review in this structure.

- **Language Rule**:
  - Match the user's conversation language by default.
  - When `policy.claude_english_only` is enabled AND the host's actual model
    family is Claude, keep the entire workflow and report strictly in English
    and collect external results through `run-batch --strict-english-output`.
- **Unified Verdict Enum**: `APPROVE` | `APPROVE WITH CHANGES` | `REVISE` | `BLOCK`.
- **Evidence Preservation**: Preserve each finding's original Evidence Basis
  (`Verified Fact` / `Verified Error` / `Unverified Claim` / `Inference` /
  `Analytical Judgment`) alongside Chair Verification Status (`Verified`,
  `Needs Runtime/External Check`, `Disputed`, `False Positive`).

---

## Template

```markdown
## Cross-AI Review Summary

- **Target / Scope**: `<files / branch / commit / document>`
- **Snapshot Digest**: `<pre-run snapshot_digest>` -> Post-Collection Check: `<MATCH | DRIFTED (non-mergeable)>`
- **Mode & Depth**: `<Code | Document | Hybrid>` / `<Standard (1-Round Blind) | Deep (2-Round Cross-Exam)>`
- **Panel Status**:
  - `<target-1>` (`<backend>`, `<reported / inferred model>`, `<region/family>`): Completed (`<job_id>`, `<N>` findings)
  - `<target-2>` (`<backend>`, `<reported / inferred model>`, `<region/family>`): Completed (`<job_id>`, `<N>` findings)
  - `<host>` (Chair / Independent Audit `[host-author if applicable]`): Completed
  - *(Explicitly note any failed, empty, timed-out, or quarantined reviewers, or targets omitted by user policy.)*
- **Overall Verdict**: `<APPROVE | APPROVE WITH CHANGES | REVISE | BLOCK>` — <1-2 sentence synthesis>

---

### 1. Consensus Findings (2+ AIs Independently Flagged)

| ID | Sev | Location | Issue Summary | Sources | Evidence Basis | Chair Check |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `C1` | P0 | `path:line` or section | Short description | `codex`, `deepseek`, `qwen` | Verified Fact | Verified |

*(For each P0/P1 item, follow the table with a concise block containing Trigger/Impact and Minimal Concrete Fix.)*

---

### 2. Verified Single-AI Catches (Blind Spots Caught by 1 AI)

- **`C2` [P1 | Caught by `<target>` | Evidence: Verified Fact | Chair: Verified]** — `path:line`
  - **Issue**: ...
  - **Why others missed it / Evidence**: ...
  - **Minimal Fix**: ...

---

### 3. Disagreements & Chair Arbitration

- **`C3` [Disputed | `<target-1>` vs `<target-2>`]** — `path:line`
  - **Position A (`<target-1>`)**: ...
  - **Position B (`<target-2>`)**: ...
  - **Round-2 Cross-Exam Outcome** *(omit in Standard mode)*: `<target-2>` -> `REFINE` / `<target-1>` -> `CONCEDE` (brief evidence)
  - **Chair Ruling**: `<Adopt A | Adopt B | Compromise | Defer to User>` + evidence basis

---

### 4. Unverified Claims & External Verification Required

*(Mandatory for Document/Hybrid reviews; include whenever code reviews depend on
unverified runtime/production assumptions.)*

- **`U1` [Location]** — `<claim requiring external source, live check, or runtime test>` -> `<how to verify>`

---

### 5. Dismissed / False Positives (Audit Trail)

- **`D1` [Raised by `<target>`]** — `path:line`: Dismissed because `<exact verified counter-evidence>`.

---

### 6. Coverage Gaps & Operational Notes

- **Uninspected / Inaccessible Scope**: `<files, branches, runtime behaviors, or degraded panel targets>`
- **Sandbox & Data Boundaries**: Note which remote APIs received bundled context, whether `cospan` persisted prompts in `~/.cospan/trajectories/`, and any OS sandbox caveats (e.g. Windows Cursor).

---

### 7. Recommended Action Plan

1. **[P0]** ...
2. **[P1]** ...
3. **[P2 / Optional]** ...

### Next Step
- If in `Standard` mode and unresolved P0/P1 conflicts remain, offer: *"Want me to run Round-2 cross-examination on `C3`?"*
- Ask whether the user wants you to apply the approved fixes (never auto-edit during a read-only review).
```
