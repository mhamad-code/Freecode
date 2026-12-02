# S1 — UI polish verification

Session S1 of `docs/FREECODE-NEXT-PROMPT.md`. Checked in the cloud Chromium against the
production build served by `scripts/serve-dist.mjs` on this workspace's preview host
(`crossOriginIsolated === true`, COOP/COEP as in production).

## What was checked in the browser

| Screen | Problem (reference) | Fix | After |
|--------|---------------------|-----|-------|
| Home (390 px, EN) | I2: “Use suggestion” with no real suggestion; mixed-language keyboard hint; model name cut mid-word | Button removed; hint hidden on touch and translated on fine pointers; effort label hidden on narrow widths so the full model name shows (`No working model` now reads in full) | `docs/verification/s1/home-390-en.png` |
| Drawer (390 px, EN) | I7: full-screen, translucent drawer over the rail and tab row, glued footer | Opens inside the chat panel (absolute inside `<main>`, 260 px at 390), opaque `--popover` surface, panel radius kept, rail and session tabs visible and untouched, title/search/collapse row, projects with nested chats, dashed empty-project row, Recent grouped by day, fixed footer with share + streak + day initials and today highlighted; scrim / Esc / swipe-left / collapse close it; focus trap and focus restore | `docs/verification/s1/drawer-in-panel-390-en.png` |
| Settings > General (390 px, AR) | I3: headings glued to cards, English leftovers (`Volume`, `Never`, “Show the model picker…”, “Shift+Enter inserts a newline.”, “Archive chats that have been idle.”), unequal feedback buttons | Shared `Row`/`SettingCard`/`settings-page` layout with 18 px section rhythm and 8 px header→card gap; container query stacks the control under the text below 340 px; every string above now goes through i18n (EN + AR); Share/Privacy/About use an equal `btn-grid`; new **Interface size** control (Compact/Comfortable) | `docs/verification/s1/settings-general-390-ar.png` |
| Chats (390 px, AR) | — (new page) | Search by title/project, filters All/Pinned/Archived/Needs attention, multi-select with bulk Archive/Export/Delete (confirm dialog), empty state, locale-aware relative time | `docs/verification/s1/chats-390-ar.png` |
| Notifications (390 px, EN) | — (new centre) | Bell in the rail with unread badge; opaque popover, Today/Earlier groups, All/Needs attention filters, resolved state, per-item action, dismiss, Mark all read, Clear all, empty state | Checked by reading the opened panel: `Notifications | All | Needs attention | Nothing here yet | … | Mark all read | Clear all` |

Measurements taken with Playwright in the same browser session:

- 390 × 844: `document.documentElement.scrollWidth === 390` on Home, Chats and Settings (no horizontal overflow).
- 320 × 780: `scrollWidth === 320` on Home and Chats, and on `/settings/general`; Arabic renders RTL (`documentElement.lang === "ar"`).
- Drawer geometry: `width 260`, `height 778`, `left/right` inside `main` (panel `336` wide) → the drawer is clipped by the panel, not the viewport.
- `document.documentElement.dataset.density === "compact"` after load and `"comfortable"` when selected in Appearance.
- Console after the runs: no application errors. The only entries are the report-only CSP notice for the Cloudflare beacon, a deprecated `apple-mobile-web-app-capable` meta warning, and a manifest fetch that retried (`200`).

## Implemented in this session (code)

- **Scale tokens** in `src/styles/index.css`: `--fs-display 22`, `--fs-h2 15.5`, `--fs-body 14.5`, `--fs-ui 14`, `--fs-chat 15.5`, `--fs-small 12.5`, `--fs-micro 11.5`; control heights 32/28/40, input 36, row 40, rail 48, radii 7/10/14/16/18, page padding 14, section gap 18. `html[data-density="comfortable"]` scales them ×1.1 from **Settings → Appearance → Interface size**.
- **Depth and interaction**: `--depth-rest/hover/press/selected` per mode (dark and light), hover only under `(hover: hover) and (pointer: fine)`, `:active` translate + inset press, focus-visible ring kept, disabled 45 % with no depth, 44 × 44 touch target on icon buttons via a pseudo-element, press overlay on primary/inverse/danger.
- **Motion**: route fade + 6 px slide (`route-in`), list stagger up to 8, drawer slide, popover/toast animations from the existing tokens; everything collapses under `prefers-reduced-motion` and the in-app switch.
- **One tooltip** (`Tip` in `src/components/ui.tsx`): portal + fixed positioning with collision flip/clamp; hover after 400 ms with a fine pointer, long-press 500 ms on touch with a 1.5 s auto-hide; never on a plain tap; hides on scroll, resize, blur, Escape, history change or an outside pointer; focus shows it for keyboard users.
- **Settings components**: `SettingsPage`, `SettingsSection`, `SettingsCard`, `SettingsRow`; `Row`/`SettingCard`/`SectionTitle` were rewired to them, so every existing tab picks up the layout. `btn-grid` gives equal-size button groups.
- **Drawer, bell, Chats page and session menu** are described in the table; session menu items are Rename, Duplicate, Pin, Move to project, Archive, Export chat (Markdown download) and Delete.
- **Default model** (`pickDefaultModel`) now only accepts a model the owner tested `ok`, keeps `kilo-auto/free` first when tested, then prefers tools and the families gpt-oss, llama, qwen, deepseek, gemma, mistral before context size.
- **Language hygiene**: every new string is in `src/lib/i18n.ts` (EN + AR); developer-phase wording was replaced with “not set up yet / available after sign-in / not available in this build” in EN and AR; `src/lib/__tests__/arTextHygiene.test.ts` fails on a Latin word of 4+ letters in an Arabic string outside a reviewed allowlist of product names, code identifiers and keyboard keys, and fails on phase wording.
- **Notifications** are stored in IndexedDB (`notifications` store, schema v2, cap 100), feed `document.title` `(n)` and `navigator.setAppBadge`, and are pushed for permission-needed, finished and error runs. Browser notifications remain opt-in (permission requested only when the switch is turned on).

## Not verified / still missing

- **The S1 Playwright matrix was not run.** The downloaded Chromium on this runner still cannot load `libglib-2.0.so.0` (no root, empty apt lists), so the tooltip tap/long-press test, computed hover/`:active` styles, reduced-motion assertion, contrast checks and the 13-theme × screen × width screenshot matrix are **not executed**. The checks above were done by driving the cloud browser directly.
- **Screenshots are four screens**, not the full matrix (no Light/Alpine/Ember themes, no desktop width, no Files/Terminal/Overview/Integrations/Skills/Project settings).
- **Tilt** is applied to Sites template cards and theme preset cards only, not integration cards.
- **Tab-content cross-fade / segmented indicator sliding** are not added; route transitions and list stagger are.
- **Settings tabs** were improved through the shared card/row components and CSS; Providers, MCP and Data were not re-read screen by screen after the pass.
- **Share & support safe-area** for its own sheet was not reworked (the drawer footer uses `env(safe-area-inset-bottom)`).
- **Contrast** for all 13 themes was not recomputed after the token changes.
