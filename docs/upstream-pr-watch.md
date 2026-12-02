# Upstream pull request watch (MiniMax Code)

This fork tracks public upstream at `https://github.com/MiniMax-AI/minimax-code`. Integration uses the selective three-way process in [source-sync.md](source-sync.md), not direct merges of upstream PRs.

## Review cadence

| Activity | Suggested interval | Owner |
| --- | --- | --- |
| Scan open upstream PRs (titles + draft state) | **Every 2 weeks** before a Talos npm release, or when planning selective sync | Maintainer |
| Full selective sync (`prepare-source-sync` + review) | **Quarterly**, or when a reviewed upstream revision bundles multiple fixes you need | Maintainer |
| Emergency intake | **Ad hoc** only when a fix is security-critical, data-loss, or blocks a promised Talos release | Maintainer + explicit scope |

Upstream merges **10+ open PRs** in bursts (example: 2026-10-09 morning UTC had several new drafts). A **2-week** pre-release scan catches new work without reacting to every draft. **Quarterly** full sync matches typical fork drift when Talos-specific changes stay small.

Do **not** merge upstream during a Talos feature slice unless the pre-release scan finds a **blocking** issue (see below).

## Pre-release gate (before `pnpm release:cli`)

1. Run `gh pr list --repo MiniMax-AI/minimax-code --state open --limit 30`.
2. Classify each open PR: `draft`, `fix`, `feat`, `deps`, age.
3. Record the snapshot in **Review log** below (date, reviewer, decision).
4. **Merge upstream into this fork only if** a PR is merged upstream *and* classified **P0** for Talos (security, corruption, auth bypass, or regression you already ship). Otherwise **record only**; port via selective sync on a separate branch.
5. Proceed with Talos release only after the log entry says `release: proceed` or `release: proceed after upstream port <ref>`.

## P0 vs record-only

| Tier | Examples | Action |
| --- | --- | --- |
| **P0** | RCE, credential leak, session DB corruption, ACP protocol break affecting Desktop | Stop release; selective sync or cherry-pick reviewed files; re-verify |
| **P1** | Provider outage fix, Linux install break, compaction 413 loop | Schedule selective sync within 2 weeks; optional patch release |
| **Record** | Draft PRs, TUI polish, sandbox modes, dependabot minors | Note in log; no merge before npm |

## Review log

| Date | Talos release line | Upstream snapshot | P0 found? | Decision |
| --- | --- | --- | --- | --- |
| 2026-10-09 | 0.1.3 (ACP `session/delete`) | Open: #462–#460 drafts (413/retry, effort, body limit), #459 draft (reminders perf), #364 Linux/XDG, #319 SQLite contention, #317 model persist, #307 BYOK env, #255 sandbox modes, #186 endpoint query, dependabot #146/#145 | **No** | **release: proceed** — no merged upstream emergency; drafts not intake. Re-check before next npm. |
| 2026-10-10 | 0.1.4 (`talos studio` v2) | Open: #471 OSC status, #468 dependabot tooling, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps | **No** | **release: proceed** — no P0 merged upstream; record-only. |
| 2026-10-19 | 0.1.5 (welcome notes + selective ports) | Same open set as the 2026-10-19 issue #3 review: #500 #499 #493 #364 #319 #317 #307 #255 #186 #146 #145. Merged since 10-12: #492 #487 #484 #471. | **No** | **release: proceed** — ports are selective; no upstream main merge. |
| 2026-10-21 | 0.1.6 (Auto LLM permission judge) | Open: #500 #499 tooling/actions deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. No new merged P0 since 0.1.5. | **No** | **release: proceed** — record-only; Talos judge work is local. |
| 2026-10-22 | 0.1.7 (optional Collapsal TUI skin) | Open: #500 #499 tooling/actions deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. No new merged P0 since 0.1.6. | **No** | **release: proceed** — record-only; Collapsal is local TUI. |
| 2026-10-23 | 0.1.8 (TUI boot sound) | Same open set as 0.1.7. No new merged P0. | **No** | **release: proceed** — record-only; local TUI audio. |
| 2026-10-23 | 0.1.9 (Collapsal permission footer) | Open: #500 #499 tooling/actions deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. Same open set as 0.1.8. No new merged P0. | **No** | **release: proceed** — record-only; local TUI footer. |
| 2026-10-23 | 0.1.10 (pluggable web_search) | Open: #500 #499 tooling/actions deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. Same open set as 0.1.9. No new merged P0. | **No** | **release: proceed** — record-only; local search backends. |
| 2026-10-28 | 0.1.11 (Collapsal notes + TUI session wipe) | Open: #550 autocompact, #538 execution-budget reminder, #528/#499 deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. No merged P0. | **No** | **release: proceed** — record-only; TUI-only. |
| 2026-10-30 | 0.1.12 (welcome note order, /rules, deny guidance) | Open: #550 autocompact, #538 execution-budget reminder, #528/#499 deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. Merged since 0.1.11: #553 code-sdk. No merged P0. | **No** | **release: proceed** — record-only; local TUI and permission reply. |
| 2026-10-31 | 0.1.13 (custom model image input) | Not re-scanned. Last snapshot is the 2026-10-30 row. | **Not checked** | **release: proceed** — maintainer ordered an emergency npm ship. Upstream scan skipped. |
| 2026-11-01 | 0.1.14 (outbound image body bound) | Open: #550 autocompact, #538 execution-budget reminder, #528/#499 deps, #364 Linux/XDG, #319 SQLite, #317 model persist, #307 BYOK env, #255 sandbox, #186 endpoint query, #146/#145 deps. Same open set as 0.1.12. No merged P0. | **No** | **release: proceed** — record-only; local request-copy image bound. |
| 2026-11-14 | 0.1.14 (current; no new ship) | Upstream main **0.7.2** (`3c21163`) plus Python SDK 0.1.1. Merged since 2026-11-01: #566 (0.7.2 sync; image-budget parts already ported in 0.1.13/0.1.14), #568, #579, #584, #571/#586 (Python SDK). Open: #594 #550 #538 #528 #364 #319 #317 #307 #255 #186 #146 #145. | **No** | **release: proceed** — record-only. Candidates: #568 stack-trace exposure, OAuth refresh fence in #566, #584 `exec` errors. #579 requires a coordinated `desktop_*` → `computer_*` catalog rename; Python SDK is out of scope. |
| 2026-11-16 | 1.0.0 (Session-scoped behaviour doctrine) | Upstream main unchanged at **`3c21163`** (2026-11-04, Python SDK 0.1.1). No pull request merged since 2026-11-04. Open set unchanged: #594 #550 #538 #528 #364 #319 #317 #307 #255 #186 #146 #145. | **No** | **release: proceed** — record-only; the doctrine layer is local prompt composition over already-injected runtime rules. Earlier candidates still open: #568 stack-trace exposure, #584 `exec` errors, #579 coordinated `computer_*` rename. |
| 2026-11-16 | 1.0.1 (doctrine choice before the Session) | Upstream main unchanged at **`3c21163`** (2026-11-04, Python SDK 0.1.1). No pull request merged since 2026-11-04. Open set unchanged: #594 #550 #538 #528 #364 #319 #317 #307 #255 #186 #146 #145. | **No** | **release: proceed** — record-only; the change only moves when the existing local doctrine choice is made. Candidates still open: #568 stack-trace exposure, #584 `exec` errors, #579 coordinated `computer_*` rename. |

| 2026-11-17 | 1.0.1 (no new ship; permission reply assertions repaired) | Upstream main unchanged at **`3c21163`** (2026-11-04, Python SDK 0.1.1). No pull request merged since 2026-11-04. Open set unchanged: #594 #550 #538 #528 #364 #319 #317 #307 #255 #186 #146 #145. | **No** | **release: proceed** — record-only. Carried forward: the [v1 / v2 runtime-layout observation](status.md#runtime-layout-v1--v2) has to be re-checked at every scan; trigger is an upstream version line that still ships `@mavis/local-runtime`, or 2027-01-17. |

| 2026-12-02 | 1.0.1 (no new ship; 0.8.0 subset review) | Upstream main **0.8.0** (`009354d`, 2026-11-28, PR #631) plus Python SDK 0.1.1. Tree delta against 0.7.2 (`3c21163`): 325 added, 6 deleted, 673 modified. Carried-over candidates unchanged: #568, #584, #579. | **No** | **no wholesale merge** �� reviewed subset only; `release/extraction.json` keeps its pinned `sourceRevision`. Scope in [MiniMax Code 0.8.0](#minimax-code-080). |

## MiniMax Code 0.8.0

Reviewed 2026-12-02 against `MiniMax-AI/minimax-code@009354d`. The release is **not** merged wholesale: the pinned `sourceRevision` in `release/extraction.json` is unchanged, and items are ported one at a time with their own review and tests.

**Selected** (each is its own change; sizes are the upstream delta, not the Talos diff):

| Item | Upstream evidence | Size |
| --- | --- | --- |
| Waiting/polling reminder wording | `packages/agent-modules/runaway-guard/src/reminder.ts` one line; `signals.ts` | +24/−4 |
| Preamble speaks at phase boundaries | `_default/prompt-base-all.{md,md.hbs}` and the `_v2` system prompts | part of +1592/−617 across 45 assets |
| Delegation criteria (search first, no duplicate scope, review to `verifier`) | `mavis/features/delegation.md.hbs` | same asset batch |
| Unified retry budget across agent/compaction/title | `llm-retry.ts` plus four new modules | +2046/−595 and 1270 new lines |
| `write` read-before-overwrite guard | new `agent-tools/src/shared/file-read-ledger.ts` | 158 new lines, +72/−22 in `write-capture.ts` |
| Paste-to-attachment and 10 �� 20 attachment cap | `tui/src/application/attachment-policy.ts`, `tui/features/composer/draft.ts` | +56/−4 |
| Sectioned `config.yaml` fallback | new `config-section-fallback.ts` / `config-section-parsers.ts` | +360/−602 in `config.ts` |
| PTC behind a **default-off** switch | new `ptc` / `ptc-script` trees, `ptc-tool-executor.ts`, `ptc-default-config.ts` | ~4064 new lines |
| Advisor behind a **default-on** switch | 11 advisor modules across config/shared/runtime/tui | ~2109 new lines |

Both switches land in `/settings` as a "Beta features" page; no new slash command. The PTC port drops the upstream Apollo rollout plumbing (`ptc-remote-apply`, device marking, rollout hashing) because this repository has no Apollo.

**Skipped**, with the reason to keep on record:

- `memory` �� `memory-manage` — the upstream rename derives from `AGENT_CAPABILITY_OWNED_SKILL_IDS`, which lists 7 entries here versus the full `*-manage` set upstream. Renaming the prompt alone would silently fail.
- Multi-key rotation — the harness is not meant to become a second gateway.
- ACP cold start (`agent.ts` +500/−151 and five new modules) — the Desktop surface is not the priority.
- `desktop_*` �� `computer_*` tool namespace — same reason; the browser `SKILL.md` rewrite (+364/−130 and three references) is skipped with it.
- v1 / v2 layout collapse — see [the recorded decision](status.md#runtime-layout-v1--v2).

## References

- Pinned baseline: `release/extraction.json` → `sourceRevision`
- Selective intake example: [source-sync-0.5.5.md](source-sync-0.5.5.md)
- Talos npm ships: [`release/talos-release.json`](../release/talos-release.json)
