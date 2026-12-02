# FREECODE — FINAL COMPLETION PROMPT

You are finishing **Freecode**, a browser-based coding agent. The UI exists and is deployed on Cloudflare Pages (the owner confirmed `Runtime status = full`, so cross-origin isolation works there). Providers with a user key already work. Much of the rest is still demo/placeholder. **Your job: complete everything below so the product is ready for real use.**

The detailed specs already live in the repo. Do not re-invent them:
- `AGENTS.md` (rules), `docs/freecode-engine-prompt.md` (logic, providers, storage, runtime, security, UI delta), `docs/freecode-ui-prompt.md` (visual spec), `references/` (screenshots R01–R17), `assets/brand/`, `docs/KNOWN_LIMITS.md`.
This file adds: the **final decisions**, the **cleanup**, the **fixes**, the **phase order**, and the **definition of done**. Where this file and the older docs disagree, **this file wins**.

---

## 0. WORKING PROTOCOL (follow exactly)

1. **Start by reading** all files listed above, then create/update `docs/PROGRESS.md`: a checklist of phases F0–F10 with status (todo / in progress / done / blocked), date, commit hash, what was **verified for real**, what was **not** verified, and any owner action needed. Update it after every phase.
2. **Resumable:** if your session ends mid-way, the next session must be able to continue by reading `docs/PROGRESS.md` only. Keep it accurate. If you are running low on context: finish the current step, update `PROGRESS.md`, commit, and stop with a short summary.
3. **Phase loop:** implement → unit tests → **verify in a real browser** (Playwright/Chromium against the production build) → update docs → commit. Never mark a phase done without verification. If something cannot be verified in your environment (no network, no real key, no device), implement it, test it against fakes, and mark it **"needs manual verification"** in `PROGRESS.md` with a short checklist the owner can run on a phone.
4. **Isolation in tests:** `vite preview` does not apply `public/_headers`. Add `scripts/serve-dist.mjs` (tiny static server that serves `dist/`, applies `_headers` and the SPA fallback) and use it for all browser tests, so `crossOriginIsolated === true` like production.
5. **Git:** one commit per task, **push to `origin main` once at the end of each phase** (Cloudflare builds automatically from GitHub; pushing every commit wastes builds). **Never run any deploy command or call any hosting API.** Use only the git credentials needed to push; never print, log, store or commit any token, and never add secrets to the repo.
6. **Honesty:** no fake data in production paths, no "should work" claims, no claims about the network without testing. Record real observations in `docs/KNOWN_LIMITS.md`.
7. **Be gentle with free services:** automated tests use a **fake OpenAI-compatible server** (route interception or a local server). Real-provider checks: at most ~10 requests in total, spaced out, only for the phases that say so.
8. Do not change the visual design or tokens except where a phase says so. All strings in i18n (EN + AR, parity test). No hard-coded colors.
9. **Final report to the owner must be written in simple Arabic**, plus a table: *Works (verified)* / *Works (needs manual check)* / *Not working or blocked*, and a short list of manual owner steps.

---

## 1. FINAL DECISIONS (override older docs)

| Topic | Decision |
|-------|----------|
| Code editor | **CodeMirror 6** (lazy-loaded), not Monaco. Diff via `@codemirror/merge`. Terminal: xterm.js (lazy). Update all docs that say Monaco. |
| Service logos | Local SVGs from **`simple-icons`** (tree-shaken, brand colors) with a colored monogram tile fallback. No remote images. |
| Free keyless providers | Best-effort. Use **Lite agent mode** (F1). Hide any provider that does not work from the browser. Never present a broken provider as usable. |
| Demo data | **All removed** from production. Fixtures only under `?mock=1` and in tests. |
| Auth | Built fully (F9) but **optional**: guest mode is the default and works with no configuration. Without Firebase env vars the Google/GitHub buttons show "Not configured" with a how-to link. |
| Hosting | Cloudflare Pages (`_headers`, `_redirects`, `.node-version` already present). |
| Everything else | As in the engine prompt (local-first, no server, no telemetry, no hours/quotas). |

---

## 2. PHASES (in this order; each has an exit criterion)

### F0. Remove all demo data; real empty states
Remove from production code paths: the demo sessions and tabs ("Clone Website Request", "Design System Extractor", ...), the scripted agent run, the fake file tree (`AndroidHarness`, `VEXORA-*`, `rename_package.sh`...), the fake Git state and branches, fake usage numbers (140 messages, 24.7M tokens), the fake streak, mock skills, mock MCP servers, "connected" integrations (Figma), mock templates, mock models, any hard-coded user name/initial, mock Overview/Plan/Changes content.
Replace each with a proper **empty state** (icon, one-line explanation, primary action) in EN and AR: no chats (the "What should we build?" screen), no projects, no files, no changes ("Nothing to commit"), usage with zeros and an honest note, no skills installed (Discover prompt), no MCP servers, no integrations connected, empty Overview.
A brand-new profile must start with: no tabs except one empty new chat, no projects, free providers listed but untested.
Keep fixtures only in `src/lib/mock/` loaded under `?mock=1` and in tests.
**Exit:** a test greps the production bundle and fails if it contains known fixture strings (`VEXORA`, `AndroidHarness`, `Clone Website Request`, `Design System Extractor`, `24.7M`, `mohammed-hamra`, `feature/activity-ui`). A fresh-profile Playwright run shows empty states on every main screen (screenshots saved to `docs/verification/`).

### F1. Free keyless providers: Lite mode and stability
Problems seen: 429s on the full agent request, Kilo "Failed to fetch", OVH 403, only one LLM7 model usable.
1. **Lite agent mode**, automatic for keyless providers (toggle "Compact agent mode" per provider): system prompt ≤ 1 200 tokens; tool subset `read_file, write_file, edit_file, list_files, grep, shell, todo_write, ask_user` with short descriptions; skip the repository map and skills index; project instructions only if ≤ 2 KB; history window of the last N turns with older ones summarized locally; tool-output cap 6 000 chars.
2. **Request discipline:** no background tests at startup. Model tests only on first selection of a model and on the Test button; cache results 24 h. One in-flight request per keyless provider (queue the rest). Honor `Retry-After`. On 429: UI countdown, at most 2 automatic retries with backoff + jitter, then stop and show the Limit dialog. Never retry-loop.
3. **Kilo:** find the real cause with a real browser test. Probe `GET /models` first, then a minimal chat completion; distinguish *CORS block* (opaque/`no-cors` succeeds), *HTTP error without CORS headers* (e.g. 429 shown by the browser as a CORS failure), and *network*. Record evidence in `KNOWN_LIMITS.md`. If chat completions are truly CORS-blocked, mark `blocked`, hide from the default list, and explain in the card. If only rate-limited, show the cooldown and the counter.
4. **OVH:** if the catalog returns 403 with `Authorization: Bearer anonymous`, retry the catalog **without** `Authorization`; keep it under "More free options" labelled "Chat only".
5. **Provider status card** at the top of Providers: each free provider with last-tested time, state (Ready / Limited + countdown / Blocked by browser / Unreachable / Needs key), and a Test button. Default model is chosen **only** from `tested ok` models; if none: "No working free model right now" + Add my key + Retry.
6. Keep existing: chat-model-only filtering, `needs-key`/`no-tools` classification, reply-only fallback banner, Copy diagnostics.
**Exit:** unit tests with the fake server for Lite mode, queueing, 429 backoff, classification. Real-browser checks (≤ 10 requests): one real streamed reply from a keyless model **or** documented evidence that every keyless provider is blocked/limited right now, with the UI showing that honestly.

### F2. Code editor (CodeMirror 6) and terminal UI
Replace the light editor. Lazy-load. Syntax highlighting with language packages for js/jsx/ts/tsx, json, html, css, markdown, python, yaml, xml, sql, shell (legacy modes); line numbers, active line, bracket matching, search/replace, folding, word-wrap toggle, tab size setting, indentation guides optional, touch-friendly selection, read-only mode when the agent is editing that file ("Agent is editing…"), unsaved-draft detection used by the write guard. **Theme from CSS variables** (a function that builds the CM theme and highlight style from the active theme tokens and re-applies on theme change; make syntax colors readable in every theme: contrast ≥ 4.5 against the editor background). Tabs with dirty dot, Ctrl/Cmd+S, breadcrumb. Diff viewer with `@codemirror/merge` (unified + split ≥ 640 px) used later by Changes. xterm.js integrated (not yet wired to a process).
**Exit:** opening `.tsx`, `.json`, `.md`, `.css` shows colored syntax in Dark, Light, Alpine, Dune, Ember (screenshots in `docs/verification/`); contrast test for syntax colors in all 13 themes; editor chunk is lazy (bundle check).

### F3. Real service logos
`ServiceLogo` component (`id`, `size`) with a mapping for every integration, provider and MCP preset: `simple-icons` path + brand hex, drawn inline as SVG inside the white rounded tile (52 px, per the design); fallback = monogram tile in a deterministic brand-ish color. No `<img>` to remote URLs. Used on the Integrations page, Connect page (R7 header tiles), Providers, MCP, Sites. Check the license text of `simple-icons` and include it in "About & licenses".
**Exit:** test that every id in the registries resolves to an icon or an explicit fallback; screenshots of Integrations, Providers and Connect pages show logos (no bare letters except explicit fallbacks).

### F4. Runtime: WebContainers, workspace FS, terminal, preview
Implement engine prompt PART 9 and 5.2–5.3: `getRuntime()`, boot with `coep: "credentialless"` (+ optional client id from env), workspace FS facade with OPFS persistence and up/down sync (ignore `node_modules`, `dist`, caches), startup script (`npm install` default) with auto-install, status chip and logs, xterm bound to `jsh`, Agent terminal tab, shell execution API (timeout, kill, background processes, output cap, redaction), `server-ready` → Preview tab (iframe sandbox, device frames, reload on writes), runtime crash recovery ("Restart runtime"), project create/open/switch (empty project + from template), persistence across reloads.
**Exit (browser test with `serve-dist.mjs`):** create a project from a Vite template → `npm install` → dev server → preview renders → edit a file → preview updates → reload page → project and files persist. If your environment has no outbound network for npm, test with a mocked registry where possible and mark the rest **needs manual verification** with a phone checklist.

### F5. Agent engine: loop, tools, permissions, checkpoints
Implement engine prompt PART 8 against real providers and the runtime: run loop with limits and loop guard, prompt assembly (Lite variant from F1), all tools of 8.3 that depend only on FS/shell/todo/ask (git/MCP/web come later), write guard, edit semantics, risk classifier, permission engine with remembered rules and the untrusted-content escalation, checkpoints (content-addressed blobs) with Restore (3 scopes) and "Files changed", steering queue, stop, history repair, recovery card after reload, auto-continue setting, usage accounting, activity events feeding the UI exactly as the existing `AgentEvent` contract, Plan / Build / Mission modes, follow-ups and placeholder suggestions per 8.10.
**Exit:** deterministic Playwright scenarios with the fake server: (1) tool call writes a file → permission card → file in editor and FS → checkpoint created → Restore reverts it; (2) reload mid-run → Recovery card → Resume without re-running finished tools; (3) denied permission is reported to the model; (4) Stop kills a running command. Plus one real run with a keyed or tested keyless model if available.

### F6. Data: persistence, export/import, backup
Engine prompt PARTS 5 and 6 in full: IndexedDB repositories and migrations, sessions/messages/projects/settings persisted, `.freecode` export (streaming zip with `fflate`, options, optional encrypted secrets), single-chat JSON/MD export, project ZIP, import with hardening, preview, conflict policies and rollback, drag-and-drop import, storage meter, `navigator.storage.persist()`, backup reminders, auto-backup folder (desktop Chromium only), **Delete all data**, PWA (manifest, icons from `assets/brand`, service worker precaching the shell only, update toast).
**Exit:** round-trip test (export → wipe → import → deep-equal on stores and file hashes), zip-slip/bomb rejection tests, reload persistence test, fresh-profile onboarding still shows empty states.

### F7. Git and GitHub
Engine prompt PART 10: isomorphic-git local (init/baseline commit/status/diff/add/commit/branch/checkout/log), real **Changes panel** (staged/unstaged, `@codemirror/merge` diff, hunk accept/reject for agent edits, commit area with Generate message, history, branches), GitHub REST: import (zipball/trees fallback), commit & push via the Git Data API, branches, PR creation with generated draft, "Update from remote" (fast-forward + conflict list). **GitHub connection works without Firebase** via a Personal Access Token on the Connect page (validated with `GET /user`, stored in the Vault); sign-in-based tokens plug into the same service in F9.
**Exit:** unit tests with a fake GitHub API; browser test of commit/diff/hunk-reject; manual checklist for a real push/PR with the owner's PAT (**needs manual verification** unless a token is supplied by the owner).

### F8. Extensions: MCP, skills, instructions, memory, integrations, templates
Engine prompt PARTS 11, 12, 13: remote MCP client (Streamable HTTP/SSE) with per-tool policies, Test connection, OAuth discovery/PKCE via the bridge page **(bridge built in F9; here prepare the interface and token-header fallback)**; skills (10 bundled, Discover/Create/Upload/Edit, install from GitHub URL, project/global scope, `use_skill`); AGENTS.md + global instructions; memory; slash commands (`/compact`, `/context`, `/review`, ...); context compaction + context breakdown popover; real Usage page from stored records; integrations registry with connectivity tests and "Needs a proxy" states; Google/Gmail/Drive/Calendar tools when a token exists; token-paste services; **5 working templates** that build under WebContainers; Share & support popover; Privacy and About & licenses pages; CSP in Report-Only; provider request log.
**Exit:** unit tests with fake MCP/HTTP servers; a bundled skill changes behavior in a fake-server E2E; each template passes `npm install && npm run build` (in-browser if possible, otherwise in your Node environment, noting the difference).

### F9. Authentication (build everything; owner configures later)
Engine prompt PARTS 3.4, 4: `auth-bridge.html` (+ entry), Firebase Auth with Google and GitHub via `signInWithRedirect` (authDomain from env), nonce + `BroadcastChannel` + `localStorage` handoff, profiles and guest mode, guest→account adoption dialog, Vault passphrase lock screen, token capture for GitHub (scopes upgrade) and Google (GIS token client), Reconnect cards, sign-out token wipe, Account tab, Login + Onboarding screens, "Not configured" state when env vars are missing, `SETUP.md` with every manual step (Firebase, GitHub OAuth app, Google client ID, Cloudflare env vars, authorized domains) written for a non-expert on a phone. The Cloudflare Pages proxying limitation for `/__/auth/*` must be addressed in `SETUP.md` (document the options honestly: Firebase Hosting for the app, or a custom auth domain approach; verify claims against current docs before writing them).
**Exit:** unit tests for the handoff and vault; Playwright run of the bridge flow against a **fake** auth emulator or stubbed Firebase; clear "needs manual verification" checklist for the real Google/GitHub sign-in.

### F10. Final QA and polish
- i18n parity test green; AR RTL review of every new screen; axe accessibility pass on key screens in dark, light and one glass theme; contrast tests for all 13 themes; no horizontal overflow at 320 px; no console errors in the happy path; performance budgets (initial JS ≤ 250 KB gzip, heavy libs lazy).
- Full Playwright suite runs with `npm run test:e2e` against `serve-dist.mjs`.
- Docs finalized: `README.md`, `SETUP.md`, `docs/KNOWN_LIMITS.md`, `docs/ARCHITECTURE.md` (module map, `AgentClient` contract, `.freecode` format), `docs/PROGRESS.md`.
- **Final report** (Arabic) with the verified / needs-manual-check / blocked table and the owner's manual steps.

---

## 3. DEFINITION OF DONE (the product is "ready for use" only if all are true)

- [ ] Fresh profile: no demo data anywhere; every screen has a proper empty state.
- [ ] A user with a key can chat with streaming replies; tool calls, permissions, checkpoints and Restore work.
- [ ] Free keyless providers are shown honestly (working / limited / blocked); the app never picks an untested model by default; replies work in Lite mode where the provider allows.
- [ ] CodeMirror editor shows colored syntax in every theme; diff view works; xterm terminal runs real commands.
- [ ] A project can be created from a template, installed, run, previewed, edited, and survives a page reload.
- [ ] Export `.freecode` → delete all → import restores chats, projects (hashes equal), settings, skills; secrets only with the encrypted opt-in.
- [ ] Git local works; GitHub import/commit/push/PR work with a PAT (verified or listed for manual verification).
- [ ] MCP (remote), skills, instructions, memory, compaction work; integrations show real logos and honest states (Ready / Needs a proxy / Soon / Needs reconnect).
- [ ] Guest mode works with zero configuration; Google/GitHub sign-in code is complete and clearly marked "Not configured" until the owner follows `SETUP.md`.
- [ ] Safari/unsupported browsers get a clear limited mode; offline opens the app with readable history.
- [ ] No secrets in exports (default), logs, request log or model context; redaction tests pass.
- [ ] `tsc`, lint, unit tests, E2E and production build all pass; `docs/PROGRESS.md` shows every phase done or explicitly blocked with a reason.

Start with the working protocol (section 0), then F0.
