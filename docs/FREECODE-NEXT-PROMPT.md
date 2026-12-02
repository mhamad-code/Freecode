# FREECODE — NEXT PROMPT (4 sessions: UI polish → F8 part 2 → Auth → Final QA)

Freecode is a browser-based coding agent (local-first, no server of ours, Cloudflare Pages). The core already works and was verified by the owner on a phone: files, terminal, npm, browser tab, GitHub, local git, agent loop, skills, instructions, slash commands, usage page. What remains: a **full UI polish pass**, the rest of the extensions, authentication, and final QA.

---

## 0. HOW TO WORK (read first)

1. Read `AGENTS.md`, `docs/PROGRESS.md`, `docs/KNOWN_LIMITS.md`, `docs/verification/ui-audit.md`. Also read `docs/freecode-ui-prompt.md`, `docs/freecode-engine-prompt.md`, `docs/freecode-final-prompt.md` **if they exist**. If any is missing, say so in your first message and continue with the rules in this file; do not invent their contents.
2. **Run ONE session per run** (S1, S2, S3, S4 in order). At the end of a session: update `docs/PROGRESS.md`, commit, push to `origin main` **once**, write the report, and **stop**. The owner will say "continue". Never start the next session on your own.
3. Verification is **in a real browser** against the production build served by `scripts/serve-dist.mjs`. Do not claim a fix without testing it. Anything you cannot verify goes to PROGRESS.md as "needs manual verification" with a short phone checklist.
4. **Never deploy** and never call a hosting API. Never print, store or commit tokens. Do not use the owner's tokens beyond `git push`.
5. Keep what works. Do not regress: run the existing unit tests, the 9 Playwright tests and the bundle guard before every commit.
6. All strings in i18n (EN + AR) with parity test. No hard-coded colors (theme variables only). Respect `prefers-reduced-motion`.
7. **Final report in simple Arabic**: what changed, what you verified, table (works verified / needs manual check / blocked), owner's manual steps.

---

## 1. REFERENCE IMAGES (in `references/`)

| ID | File | What it is |
|----|------|------------|
| R18 | `references/R18-drawer-in-panel.png` | **Target** drawer design (opens inside the chat panel, projects with nested chats, status dots, footer) |
| I1 | `references/issues/I1-share-sheet-and-stuck-tooltip.png` | Share & support sheet touching the bottom edge; a tooltip stuck over settings text |
| I2 | `references/issues/I2-home-empty-chat.png` | Home: tooltip covering the drawer icon, "Use suggestion" with no suggestion, mixed-language shortcut hint, odd default model |
| I3 | `references/issues/I3-settings-general.png` | Settings > General: headings glued to cards, English text in Arabic UI, unequal buttons |
| I4 | `references/issues/I4-settings-account.png` | Account: clipped title, wrapped label, mixed-direction text, developer-phase wording |
| I5 | `references/issues/I5-project-settings.png` | Project settings: clipped first card, crowded buttons, misplaced project picker, narrow secret fields, button overflowing the card |
| I6 | `references/issues/I6-skills.png` | Skills: clipped names, cramped rows, English "project" badge, wrapped buttons |
| I7 | `references/issues/I7-drawer-current.png` | Current drawer (wrong): full-screen, translucent, mixed alignment, glued footer |

---

# SESSION 1 — UI POLISH PASS (the big one)

Goal: the whole app looks tidy, **smaller and denser**, consistent, with **real hover/press feedback, depth and motion**, in every theme, in Arabic and English, on a 390 px phone and on desktop. Implement through **shared tokens and shared components** (not per-screen hacks) so every screen improves at once.

## 1.1 Global scale (smaller type and controls) — implement as CSS variables
| Token | Old | New |
|-------|-----|-----|
| `--fs-display` (page titles) | 28 | **22** / 1.2 / 700 |
| `--fs-h2` (section headers) | 17 | **15.5** / 600 |
| `--fs-body` | 16 | **14.5** / 1.5 |
| `--fs-ui` (rows, tabs, activity rows) | 15.5 | **14** |
| assistant text in chat | 17 | **15.5** / 1.6 |
| user bubble, inputs | 16 | **14.5** |
| `--fs-small` | 13.5 | **12.5** |
| `--fs-micro` | 12 | **11.5** |
| button height | 36 | **32** (small 28, large 40) |
| icon button | 36 | **32**, icons 18–20 |
| input / select height | 40 | **36** |
| list row height | 44–48 | **40** |
| card padding | 16 | **12–14** |
| section gap | 24 | **18** |
| page padding | 16 | **14** |
| radius md / lg / panel / composer | 12 / 16 / 18 / 22 | **10 / 14 / 16 / 18** |
| rail width | 52 | **48** |
Touch targets stay ≥ 44×44 using an expanded hit area (pseudo-element), not visible size. Add **Settings > Appearance > Interface size**: *Compact* (default, the values above) and *Comfortable* (×1.1). Check the composer, drawer, tabs, popovers, dialogs and every settings page after rescaling.

## 1.2 Interaction and depth system (shared `pressable` behavior for buttons, chips, cards, rows, tabs, icon buttons, segments)
- **Depth tokens** per theme mode: `--depth-rest`, `--depth-hover`, `--depth-press`. Dark: top inner highlight `inset 0 1px 0 rgba(255,255,255,.07)` + bottom edge `0 2px 0 var(--edge)` + soft drop `0 4px 10px rgba(0,0,0,.22)`; hover raises to `0 3px 0` and `0 8px 18px rgba(0,0,0,.28)`; press = inset shadow and no edge. Light/glass-light use softer, warmer values. Primary buttons get a subtle top-to-bottom gradient (accent lighter at the top).
- **Hover** (only under `@media (hover: hover) and (pointer: fine)`): lift `translateY(-1px)`, brighter border, `--depth-hover`, 120 ms. Rows: background `--hover`. Icon buttons: background + icon color shift. Cards: lift 2px.
- **Press** (all pointers, `:active`): `translateY(2px)`, `--depth-press`, 80 ms. This is the visible feedback on phones. Add a faint press overlay (radial ripple from the touch point, 250 ms) on primary and inverse buttons.
- **Focus-visible**: 2px ring in `--focus`, offset 2px; never remove outlines.
- **Disabled**: 45% opacity, no depth, `cursor: not-allowed`, plus a tooltip/hint reason (long-press on touch).
- **Pointer tilt** (fine pointers only, off with reduced motion): Sites template cards, theme preset cards and integration cards tilt up to 3° (`perspective(700px) rotateX/Y`) following the pointer with a light glare; reset smoothly on leave.
- Selected states (tabs, segments, chips, rail) get the raised "selected" depth. Switch thumbs stretch while pressed.

## 1.3 Motion (all via shared tokens: 120 / 180 / 260 ms, `--ease-out`)
Route/page change: fade + 6 px slide (use the View Transitions API when available, CSS fallback). Tab content switch: cross-fade + 8 px slide in the direction of travel. Lists and cards enter with a 30 ms stagger (max 8). Accordions and collapsibles animate with the `grid-template-rows` technique. Segmented control indicator slides. Drawer, sheets and popovers: translate + fade (sheet with slight spring). Toasts slide up. Numbers count up. Loading buttons keep width. Skeleton shimmer. **Everything off under reduced motion** (also the new in-app "Reduce motion" switch).

## 1.4 Tooltips (fix the stuck tooltips in I1/I2)
Tooltips appear only on **hover with a fine pointer (after 400 ms)** or **long-press (500 ms) on touch**; a plain tap never opens one. They auto-hide after 1.5 s on touch, hide on scroll/blur/Escape/route change, never stay after the pointer leaves, never cover the control that opened them, and never appear for the rail on touch devices. Use one shared Tooltip component with collision handling and an opaque `--popover` surface.

## 1.5 Layout consistency (the "messy" look in I3–I6)
Create shared `SettingsPage`, `SettingsSection`, `SettingsCard`, `SettingsRow` components and migrate **every** settings tab (General, Account, Appearance, Usage, Providers, Project settings, Skills, MCP, Keyboard, Data) to them:
- Title has 14 px clear space below the tab row and is never clipped (scroll padding for the sticky tab row).
- Section header: icon + title, 18 px above it, 8 px gap to its card; card never touches the header.
- Row: text block (`flex:1; min-width:0`, wraps instead of truncating) + control (`flex:none`). Container query: below ~340 px the control drops under the text, full width. Min row height 44, hairline dividers.
- Button groups: CSS grid `repeat(auto-fit, minmax(110px, 1fr))` so buttons are equal size and wrap evenly (fixes "Discover / Create / Upload / Install from GitHub", and Share/Privacy/About).
- Cards never overflow horizontally (fix the Add button leaving the card in I5). Inputs have sensible min widths (secret name field ≥ 120 px).
- Consistent vertical rhythm; no glued text; no clipped first card under sticky headers.

## 1.6 Language hygiene
- **No untranslated English in the Arabic UI** (examples seen: "Volume", "Never", "Show the model picker...", "Shift+Enter inserts a newline", "Archive chats that have been idle", "project" badge). Proper nouns and code stay Latin (Freecode, GitHub, Google, AGENTS.md, npm, file names).
- Wrap mixed-script fragments in `<bdi>`/`dir="auto"` so word order is correct (e.g. "يُربط GitHub من التكاملات…"). Short Latin tokens inside Arabic sentences are isolated.
- Remove **developer-phase wording** ("يأتي مع مرحلة المصادقة", "بعد مرحلة Git", "تأتي مع مرحلة…"). Replace with user-facing states: **Not set up yet** (with a "How to set up" link), **Coming soon**, or hide the control.
- Add a test: render every page in AR and fail if a text node contains a Latin word of ≥ 4 letters outside an allowlist (brand/product/code names), and an i18n parity test.

## 1.7 Per-screen fixes (from I1–I7)
- **Home (I2):** remove "Use suggestion" unless there is a real suggestion (then show it as a chip above the field); hide the keyboard-hint line on touch devices and translate it elsewhere (no mixed Arabic/English); composer min-height smaller (2 lines, auto-grow); the model button shows a middle-ellipsis name with a clear provider prefix; rail tooltip bug fixed (1.4).
- **Settings > General (I3):** apply 1.5 and 1.6. Share/Privacy/About become an equal-size grid (3 columns on desktop, 1–3 rows on phone) with consistent button size.
- **Account (I4):** title not clipped, display-name label on one line (input beneath on narrow widths), clean "Local profile" card, GitHub and Google rows say *Not set up yet* with a setup link (no phase wording), 2FA/Devices/Danger zone cards show "Available after sign-in is set up" in a tidy empty style.
- **Project settings (I5):** project picker at the **top**, directly under the page title; AGENTS.md block: buttons in an equal grid, character counter beneath; startup script helper text; secrets: empty state text ("No secrets yet"), name field ≥ 120 px, Value field flexible, Add button inside the card (wraps below on narrow widths); instructions editor with a visible label.
- **Skills (I6):** name and description get the **full row width** (name wraps or ellipsizes with a tooltip on long-press; description 2 lines); actions (Edit, switch, "Make global" inside a ⋯ menu) sit in a second line; replace the English badge with translated **Built-in / Global / Project** badges (bundled skills are *Built-in*, not "project"); the four top buttons become an equal 2×2 grid.
- **Share & Support sheet (I1):** respect the bottom safe-area; items 40 px; the streak line gets padding and the 7-day squares are properly labelled (day initials, today highlighted).
- **Default model (I2):** the default must come from **tested-ok** models, preferring well-known chat families that support tools (order of preference configurable: gpt-oss, llama, qwen, deepseek, gemma, mistral…), not alphabetical/first. Never default to an obscure or truncated model name; show the full name in the picker.

## 1.8 Drawer redesign (target: R18; current wrong: I7)
- Opens **inside the chat panel**, not over the whole screen. The rail and the session-tab row stay visible and untouched. The drawer slides from the panel's left edge (clipped by the panel), full panel height, width ≈ 60% of the panel (min 260, max 340), panel corner radius preserved, right edge hairline. Content behind dims but stays visible on the right. **Opaque** background slightly darker than the panel (`--popover`-class opaque token).
- Close by tapping the dimmed area, swiping left, the collapse button, or Esc. Focus trap; restore focus.
- Header: logo + name, search and collapse icon buttons. Actions: New chat, New project (40 px rows, icon + label).
- **Projects**: header with add-project icon and collapse chevron. Project row: folder icon, name (ellipsis), "⋯" menu and edit icon. **Chats are nested under their project** (indented), each: chat icon, title with a fade at the end (not a hard cut), trailing status dot (green = running, amber = waiting for permission, red = error) or an archive icon on hover/long-press. Active chat has a raised outlined state. Unassigned chats sit in a **Recent** group (Today / Yesterday / Earlier). Empty projects state is a dashed row with an action.
- **Footer** (fixed, inside the panel with safe-area padding): Share Freecode row, streak row (flame with the number + 7 day squares with initials, today highlighted).
- Titles follow their own language (`dir="auto"`); section labels follow UI language; icons and layout do not mirror.
- Only the projects/chats area scrolls. Row hover/press and entry stagger per 1.2/1.3.
- Do **not** add "Daily hours" or "Get 7x usage" (not part of Freecode).

## 1.9 Rail and top bar additions
- **Bell (notification center)** at the bottom of the rail above Help, with an unread badge (see 1.10).
- **Chats** (layers icon) page: all chats and projects in one list with search, filters (All / Pinned / Archived / Needs attention), multi-select with bulk Archive / Export / Delete (confirm), and empty state. Rail order: Home, Chats, Sites, Integrations, Share & support, Settings.
- **Session menu**: a chevron next to the active tab title opening Rename, Duplicate, Pin, Move to project, Archive, Export chat, Delete.

## 1.10 Notification center (bell)
- Store in IndexedDB `notifications` (cap 100, newest first). Types: agent finished, **permission needed** (stays until resolved, then marked resolved), agent error, provider cooldown ended, update available, backup reminder, import/export finished, runtime problem. No hours/quotas/promotions.
- Bell badge = unread count (99+ cap). Opening shows a popover (bottom sheet under 640 px, **opaque**): grouped Today/Earlier, each item with semantic-color icon, title, one-line detail, relative time, unread dot, primary action ("Open chat", "Review request", "Open settings"). Swipe to dismiss, **Mark all read**, **Clear all**, filter chips (All / Needs attention). Empty state.
- Also: browser notifications (opt-in via the existing setting, permission requested on first enable), sound (existing setting), document title prefix `(n)`, and `navigator.setAppBadge` when installed as PWA. Clicking a notification focuses the app and opens the relevant chat/page.

## 1.11 Verification and exit (Session 1)
- Playwright screenshot matrix: main screens (home, chat with messages, drawer open, settings tabs, files, terminal, sites, integrations, skills, project settings, notification popover) × themes (Dark, Light, one glass such as Alpine, Ember) × widths (390, 320, 1280) × EN/AR. Save under `docs/verification/s1/`.
- Tests: no horizontal overflow at 320; no clipped titles; tooltip behavior (tap never opens; long-press opens and auto-hides); hover/press states exist (compute styles after `hover()` and during `:active`); reduced-motion disables animations; AR text-hygiene test; contrast checks still pass; keyboard navigation.
- `docs/verification/ui-polish.md`: table Screen | Problem | Fix | After.
- Exit: all above green; push once; report; **stop**.

---

# SESSION 2 — F8 PART 2 (extensions)
1. **MCP (remote)**: Streamable HTTP/SSE client, per-server and per-tool policies (Ask / Allow / Block), Test connection with latency, manual token header, import of `mcpServers` JSON (stdio entries shown as "Not supported in the browser"), tools exposed as `mcp__server__tool` inside the agent loop with permissions, results treated as untrusted data. Test with a fake MCP server.
2. **Integrations**: data-driven registry, real **simple-icons** logos (verify F3 truly shipped; fix gaps with colored monogram fallbacks; include the license in About), connectivity test on connect (never assume CORS), states **Ready / Needs a proxy / Soon / Needs reconnect**.
3. **Templates**: 5 real templates (landing page, dashboard, static store, portfolio, docs site) that install and run in the container; verify each by actually running it.
4. **Misc**: CSP in Report-Only, provider request log (off by default, no secrets), Privacy and About & licenses pages complete.
5. **Skills storage**: move skills from `localStorage` to IndexedDB and include them in the `.freecode` export/import.
Exit: unit tests with fake servers, E2E for MCP tool call with permission, each template verified, PROGRESS updated, push once, report, **stop**.

# SESSION 3 — F9 AUTHENTICATION (build everything; owner configures later)
Build per the engine prompt PART 3.4 and 4 (if the doc is missing, follow this): `auth-bridge.html` page (no isolation headers; keep COOP/COEP off it via `_headers` rules), Firebase Auth with Google and GitHub using `signInWithRedirect`, nonce + `BroadcastChannel` + `localStorage` handoff, guest mode as default, profiles with per-profile data namespaces, guest→account adoption dialog, Vault passphrase lock screen, GitHub token capture (scope upgrade) feeding the existing GitHub service, Google token via Google Identity Services with Reconnect cards, sign-out token wipe, Login and Onboarding screens, "Not set up yet" when env vars are missing. Write `SETUP.md` for a non-expert on a phone (Firebase project, GitHub OAuth app, Google client ID, Cloudflare env vars, authorized domains). Cloudflare Pages cannot proxy `/__/auth/*` to another domain: document the real options honestly after verifying against current docs. Test with a stubbed Firebase/auth emulator; real sign-in goes to the owner's manual checklist.
Exit: unit tests (handoff, vault, profiles), E2E with stubs, checklist, push once, report, **stop**.

# SESSION 4 — F10 FINAL QA
i18n parity and RTL review of every screen; axe accessibility pass (dark, light, one glass theme); contrast for all 13 themes; no horizontal overflow at 320; no console errors on the happy path; performance budgets (initial JS ≤ 250 KB gzip, heavy libs lazy); full E2E suite via `npm run test:e2e`; finalize `README.md`, `SETUP.md`, `docs/KNOWN_LIMITS.md`, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`. Final Arabic report with the verified / manual-check / blocked table and the owner's manual steps.

---

## DEFINITION OF DONE (whole project)
- Every screen is compact, aligned, consistent; hover, press, depth and motion work in all themes, EN and AR, at 320/390/1280.
- Drawer matches R18; bell and notification center work; no stuck tooltips.
- No English leftovers or developer-phase wording in the Arabic UI.
- MCP, integrations (honest states), templates, privacy and About complete; skills persisted and exported.
- Auth code complete and clearly "Not set up yet" until configured; guest mode works with zero setup.
- All checks green; `docs/PROGRESS.md` shows each session done or blocked with a reason.

**Start with section 0, then SESSION 1 only.**
