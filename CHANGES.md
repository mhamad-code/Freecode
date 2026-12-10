# CHANGES — agent improvements (phases 1–9)

All checks were run after each phase: `npm run typecheck` (`tsc -b`) and `npm test` (vitest).
Final state: `tsc -b` exits 0; 44 test files / 301 tests pass.

Baseline note: before this work `npm run typecheck` was already failing on
`src/lib/__tests__/mcp.live.test.ts(31): Cannot find module 'node:child_process'`
(this project has no `@types/node` by design). That line now resolves the Node
built-in through a runtime specifier, so the type checker stays clean without
adding a Node type dependency.

---

## Phase 1 — Foundation fixes

**1.1 `plan_propose` / `mission_update`** — both are real tools now (risk `low`,
mounted in `src/lib/agentClient.local.ts`). `plan_propose { plan }` stores the
text in the store (`agentPlan`) and returns `Plan recorded.`; the Plan panel
renders it instead of the empty state. `mission_update { status, progress? }`
stores `missionState` and returns `Mission updated.` The Plan-mode message in
`loop.ts` ("Propose the change with plan_propose instead.") now points at a tool
that exists.
Files: `src/lib/agentClient.local.ts`, `src/store.ts`, `src/components/ToolPane.tsx`,
`src/lib/types.ts`.

**1.2 Runtime line** — the system prompt no longer hard-codes `runtime: 'limited'`
and `projectRoot: ''`. It uses `runtimeSupport()`: `full` → WebContainers with
`projectRoot: 'project'` (the container's workdir), otherwise `limited` and `/`.
Files: `src/lib/agentClient.local.ts`.

**1.3 History across turns** — `plainHistory` now keeps, per turn, the final
answer plus a compact tool log (`tool target [ok|error]: result`, result cut to
300 chars, at most 20 entries and 900 chars per turn). The whole added tool log
is capped at 12,000 chars. Everything stays in one assistant message per turn so
no provider sees two assistant messages in a row. `historyForModel` /
compaction behaviour is unchanged.
Files: `src/store.ts`.

**1.4 "Allow always"** — `respondPermission('allow-always')` now stores a real
rule key `tool:path-or-command` for the chat session (`src/lib/agentRules.ts`)
and `runLive` passes that set as `allowedRules` to `runAgent`, so the next
identical call is not asked again. High-risk actions are never remembered.
Tests: `src/lib/__tests__/agentRules.test.ts` and the "allow-always rules in the
loop" block in `src/engine/agent/__tests__/verify.test.ts`.
Files: `src/lib/agentRules.ts` (new), `src/store.ts`, `src/lib/types.ts`,
`src/lib/agentClient.local.ts`.

**1.5 `read_file` line numbers** — output is `N<TAB>line`, numbered from the
requested offset, honouring `offset`/`limit`. The WriteGuard still hashes the
real file bytes (`sha256` of the raw content), so edit/write after a read works;
only the text handed to the model is numbered.
Tests: `src/engine/agent/__tests__/tools.test.ts` ("read_file line numbers").
Files: `src/engine/agent/tools/fs.ts`.

**1.6 Mission / Skills modes** — loop behaviour is intentionally unchanged:
both still run as ordinary builds (`mode: 'build'`), only the system prompt
differs (`MODE_BLOCK`). Mission mode can now record progress with
`mission_update`; Skills mode still relies on `use_skill` and the mandatory
skill body. No autonomous scheduling was added.

---

## Phase 2 — Edit tools

**2.1 `multi_edit`** ({ path, edits: [{old_str,new_str}] }, risk `medium`) —
applies the edits sequentially in memory with the existing `applyEdit`, then
writes once. A failing edit throws `Edit N of M failed: … Nothing was written`,
so the file is never left half-edited. WriteGuard is checked before any edit.
Files: `src/engine/agent/tools/fs.ts`, `src/lib/agentClient.local.ts`.

**2.2 `apply_patch`** (unified diff, risk `medium`) — new strict applier:
`parsePatch` reads `---/+++` sections and `@@ -a,b +c,d @@` hunks, `applyFilePatch`
validates every context and deletion line against the real content, and
`applyPatchTool` stages all files in memory and writes only if every hunk of
every file matched (all-or-nothing). Existing `src/lib/diff.ts` produces the
diffs but is not a parser, so the applier is new code.
Files: `src/engine/agent/tools/patch.ts` (new), `src/lib/agentClient.local.ts`.

**2.3 Tests** — `src/engine/agent/__tests__/tools.test.ts` covers line numbers,
multi-edit success/failure, patch parse/apply, context mismatch and the
all-or-nothing write.

---

## Phase 3 — Automatic verification loop

**3.1/3.2** `RunOptions` gained `verify?: (messages) => Promise<string | null>`,
`onFileWrite` and `maxVerifyRounds` (default 2). When the model returns no tool
calls, the loop verifies only if a write tool (`write_file`, `edit_file`,
`multi_edit`, `apply_patch`) succeeded this turn and fewer than 2 rounds ran.
A non-null result is pushed back as `Verification failed:\n<problem>\nFix it.`
and the loop continues; `notice` events announce the run and the failure. A
verifier that throws is treated as "unavailable", not as a failed change.
Files: `src/engine/agent/loop.ts`.

**3.3 Verifier** (`src/lib/agentClient.local.ts`, in this order):
1. `package.json` with a `typecheck`, `build` or `test` script **and** a booted
   WebContainer (`runtimeSupport() === 'full'` + `peekRuntime()`): the project is
   mounted and `npm run <script>` runs in the foreground with a 120 s timeout;
   a non-zero exit (or the timeout) returns the trimmed last ~2000 chars.
2. A running preview: it is reloaded, 1.5 s pass, then the agent reads
   `GET <previewUrl>/__errors`. To make that possible the static preview server
   now injects a tiny error-capture script into HTML responses and exposes
   `/__errors` (GET/POST, CORS open) — the preview keeps running on its own
   origin, so cross-origin isolation is untouched.
3. Otherwise it returns `null` silently (no isolation, no container, no server,
   or nothing to check).
Files: `src/lib/agentClient.local.ts`, `src/runtime/previewServer.ts`.

**3.4 Limits** — two verification rounds per turn, per-check timeout, and the
step limit still bounds the whole turn. Tests: `verify.test.ts` (failure fed
back twice, no verify when nothing was written, clean verify, throwing verifier,
allow-always rule).

---

## Phase 4 — Sub-agents (read-only)

**4.1/4.2/4.3** `src/engine/agent/subagents.ts` exports `makeSubagentTools` and
`runSubagent`. Roles: `finder` (list_files, grep, read_file, find_symbol; 12
steps), `planner` (same tools; 15 steps), `reviewer` (+ git_diff; 15 steps). The
two tools are `spawn_agent { role, task }` and `spawn_agents { tasks }` (max 4,
`Promise.all`), both risk `low`. Each sub-agent runs `runAgent` with its own
prompt, a filtered tool list (write tools and the spawn tools are never
included, so no recursion), `permissionMode: 'read-only'`, the parent's signal
and provider registry. Only the final text is returned, capped at 4000 chars.
Events are forwarded with `sub: <role>`, and sub-agent messages are never passed
to `onMessages`, so they cannot enter the resume snapshot.
**4.4** One line added to the RULES block: use `spawn_agent` (finder) before
editing a large task and (reviewer) after.
**4.5** In the store, a sub-agent event is appended as an action of the parent
tool's group (label `finder · grep`, `sub` kept on the action) instead of
opening a new group; text streamed by a sub-agent is not mixed into the main
answer. Stopping the turn aborts sub-agents through the shared AbortSignal.
Files: `src/engine/agent/subagents.ts` (new), `src/engine/agent/loop.ts`,
`src/engine/agent/prompt.ts`, `src/lib/agentClient.local.ts`, `src/store.ts`,
`src/lib/types.ts`.
**4.6** Tests in `src/engine/agent/__tests__/tools.test.ts` ("sub-agents"):
filtered tools, no write/spawn tools, `sub` tagging, 4000-char cap.

Partial: the nested actions are stored and labelled, but the chat UI still
renders them inside the parent's existing collapsed detail list — there is no
separate collapsible sub-panel per sub-agent.

---

## Phase 5 — Real parallelism

`src/engine/providers/queue.ts` is now a per-key concurrent queue instead of a
single serial chain: `setLimit(key, n)` / `limitFor(key)`, default **1** (free
providers keep strict serial execution and FIFO order), configurable to 2–3 for
a provider the user trusts. Abort/rejection behaviour is unchanged (a rejected
task does not poison the key). `ProviderRegistry.setConcurrency(id, n)` and
`concurrencyFor(id)` expose it; `chat()` and `refreshCatalog()` both go through
the same queue.
Tests: two new cases in `src/engine/providers/__tests__/queueBackoff.test.ts`
(default 1 stays serial; limit 2 runs in first-in order with max 2 active).
Files: `src/engine/providers/queue.ts`, `src/engine/providers/registry.ts`.

Partial: no settings UI toggle yet — the limit is set through
`registry.setConcurrency()`.

---

## Phase 6 — Smarter context

**6.1 Project index + `find_symbol`** — new `src/lib/projectIndex.ts`:
regex-based paths, declarations (`const/let/var/function/class/interface/type/enum`)
with line numbers and imports; `buildIndex`, `updateIndex` (one file),
`removeFromIndex`, `findSymbols` (exact → prefix → substring), `importersOf`.
It is updated incrementally from `writeProjectFile` and persisted (debounced
1 s) in the existing IndexedDB `meta` store — no schema change. The new
`find_symbol` tool (risk `low`) queries it, and the finder/planner/reviewer
roles may use it.
Tests: `src/lib/__tests__/projectIndex.test.ts`.
Files: `src/lib/projectIndex.ts` (new), `src/lib/agentClient.local.ts`,
`src/store.ts`, `src/engine/agent/subagents.ts`.

**6.2 Model-written compaction** — `compactSession` first builds the
deterministic `buildSummary`; if the last turn's context estimate is ≥ 70 % of
the window and a live provider is available, `summarizeConversation()` makes one
extra request and its text replaces the summary. Any failure (no model, network,
empty text) keeps the deterministic summary. Mock mode never makes the call.
Files: `src/lib/agentClient.local.ts`, `src/lib/contextWindow.ts`, `src/store.ts`.

**6.3 Token counting** — `AgentSnapshot.lastUsage` stores the provider-reported
`inTok/outTok` of the last request; `contextBreakdown` uses `inTok` for the
conversation part when present and falls back to the 4-chars/token estimate
otherwise (`reported` is exposed on the breakdown).
Files: `src/lib/types.ts`, `src/lib/contextWindow.ts`, `src/lib/agentClient.local.ts`.

UNCLEAR/skipped: the index only covers symbol declarations matched by regex
(no re-exports, JSX components, or destructured exports), and it is keyed by
session id rather than project id.

---

## Phase 7 — Model routing

`Settings.roleModels` (default `{}`) holds an optional model per sub-agent role
(`finder` / `planner` / `reviewer`); `runLive` passes it to `makeSubagentTools`,
and `runSubagent` uses `deps.models?.[role] ?? parentModelId` while still
routing every request through the parent's provider registry — a key is never
sent to another provider. Missing entries mean "use the composer model", which
is the default for all roles.
Files: `src/store.ts`, `src/lib/agentClient.local.ts`, `src/engine/agent/subagents.ts`.

Partial: no settings UI for choosing the per-role model yet (the typed field and
the engine path exist).

---

## Phase 8 — Checkpoints and undo

A checkpoint was already captured at the start of every agent turn
(`captureCheckpoint` in `store.send`); that is unchanged. The checkpoint marker
in the chat now offers an explicit **Undo** action (`chat.undo`, en + ar) next to
the existing Restore dialog, which reverts the files to that checkpoint.
`src/engine/agent/checkpoints.ts` is unused at runtime and is now marked as such
in its header (its `diffManifest` helper is still used by a unit test, so it was
not deleted).
Files: `src/components/Chat.tsx`, `src/lib/i18n.ts`, `src/engine/agent/checkpoints.ts`.

---

## Phase 9 — Evals

`evals/tasks.json` has 20 small tasks: prompt, starting files and a programmatic
check (`equals` / `contains` / `matches` on a path, plus `absent`).
`evals/run.ts` runs the **real** `runAgent` loop and the real file tools over an
in-memory project against an OpenAI-compatible endpoint and prints one line per
task plus: pass rate, steps, tokens (when the endpoint reports usage) and total
time.

How to run:

```bash
# CI / offline: starts scripts/fake-openai.mjs on port 3210
npx vite-node evals/run.ts --fake

# A real endpoint
EVAL_BASE_URL=http://127.0.0.1:11434/v1 OPENAI_API_KEY=… EVAL_MODEL=llama3 \
  npx vite-node evals/run.ts
```

Options: `--task=<id>` (one task), `--base=<url>`, `--model=<id>`,
`EVAL_TIMEOUT_MS` (per task, default 120000). The process exits non-zero when
not every task passes.

Verified locally: `npx vite-node evals/run.ts --fake` runs all 20 tasks end to
end in ~100 ms and reports **4/20** — `scripts/fake-openai.mjs` is a fixed
scenario server that only ever writes `notes.txt`, so only the three notes tasks
and the explain-only task can pass against it. The other 16 need a real model;
they were not run here (no key, no endpoint), so their pass rate is unknown.

---

## Known gaps carried over (unchanged by this work)

- `engine/agent/checkpoints.ts` is dead code kept for one helper test.
- lite mode still disables tools, so sub-agents and verification are inert there.
- Sub-agent requests do not get the lite/reduced-output retry shaping; they use
  the provider registry directly.
