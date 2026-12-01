import type { Skill } from './types';

/**
 * The ten skills Freecode ships with. They are real instructions, not
 * placeholders: each one is loaded into the model's context when the agent
 * calls `use_skill`, and enabled skills are advertised in the system prompt.
 */
const RAW: { name: string; description: string; body: string }[] = [
  {
    name: 'frontend-design',
    description:
      'Design and build distinctive UI with the project tokens, real states and no template look.',
    body: `# Frontend design

Use this when building or reshaping a screen.

1. Read the design tokens and two existing screens before writing markup; match their density and spacing.
2. Pick one clear visual idea (type scale, a single accent, a border language) and apply it consistently. Do not mix three styles.
3. Use only theme variables for colour. Never hard-code hex values in components.
4. Every interactive element needs hover, focus-visible, active, disabled and loading states.
5. Design the empty, loading and error states before the happy path.
6. Check the smallest supported width first; no horizontal overflow at 320 px.
7. Text must stay readable in both LTR and RTL; do not put layout direction on app chrome.
8. Respect prefers-reduced-motion for every animation.
9. Avoid emoji in the UI; use the icon set the project already depends on.
10. Compare your result against the reference at the end and fix spacing before you report done.`,
  },
  {
    name: 'web-design-review',
    description: 'Review a page against layout, hierarchy, spacing and interaction-quality rules.',
    body: `# Web design review

Use this to critique an existing page, not to redesign it from scratch.

Check, in order:
1. Hierarchy: one primary action per view; headings form a single outline (h1 → h2 → h3).
2. Spacing: related items closer than unrelated ones; consistent 4/8 px rhythm.
3. Type: body at least 14 px, line height 1.4–1.6, max measure ~70 characters.
4. Contrast: body text ≥ 4.5:1, large text ≥ 3:1, focus rings visible on every surface.
5. States: hover, focus, active, disabled, loading, empty, error, success.
6. Density: no dead space larger than the content block it follows.
7. Mobile: tap targets ≥ 44 px, no hover-only affordances.
8. Motion: purpose only, under 300 ms, reduced-motion safe.

Report findings as a short list: location, problem, fix. No praise padding.`,
  },
  {
    name: 'accessibility-audit',
    description: 'Audit markup and interactions for keyboard, screen-reader and contrast problems.',
    body: `# Accessibility audit

Run this on changed components and their containers.

1. Keyboard: every action reachable by Tab, activatable by Enter/Space, Escape closes overlays, focus returns to the trigger.
2. Focus: no focus traps; visible focus style that is not colour-only.
3. Semantics: buttons for actions, links for navigation, one h1, lists for lists, real table headers.
4. Names: every icon-only control has an accessible name; images have alt text (decorative → empty alt).
5. Forms: label tied to input, errors announced (role="alert" or aria-live), no placeholder-as-label.
6. Live regions: async status uses aria-live="polite"; errors assertive.
7. Contrast and zoom: 200% zoom without clipping; text contrast 4.5:1.
8. Motion: prefers-reduced-motion honoured.

Fix what you find and list anything you could not verify.`,
  },
  {
    name: 'debugging',
    description: 'Find a bug systematically: reproduce, isolate, fix the cause, prove it with a check.',
    body: `# Debugging

1. Reproduce first. Write down the exact steps, expected result and actual result.
2. Read the error and the stack before changing code; find the first frame in this project.
3. Shrink the reproduction: remove inputs and code until the smallest failing case remains.
4. Form one hypothesis at a time and test it with a log, a breakpoint or a focused test.
5. Fix the cause, not the symptom. Do not swallow errors, widen types or disable checks.
6. Add or run the smallest check that would have caught it; run the affected suite again.
7. Report: cause, fix, evidence (command + output), and anything still unverified.`,
  },
  {
    name: 'write-tests',
    description: 'Add focused tests that fail before the fix and pass after it, without brittle selectors.',
    body: `# Write tests

1. Test behaviour through the public surface, not private helpers.
2. One reason to fail per test; name it after the behaviour ("rejects expired tokens").
3. Arrange only what the test needs; no shared mutable state between tests.
4. Assert the observable result (return value, rendered text, stored state), not call counts, unless the call is the contract.
5. Cover the edges the bug touched: empty, missing, malformed, duplicated, very long, error path.
6. For UI, prefer role/label queries over CSS classes; assert what the user sees.
7. Run the new tests before the fix (they must fail) and after (they must pass).
8. Never weaken an assertion to make a suite green; fix the code or report the gap.`,
  },
  {
    name: 'refactor-safely',
    description: 'Restructure code in small, verified steps without changing behaviour.',
    body: `# Refactor safely

1. State the behaviour that must not change and the check that proves it.
2. Get that check green before touching anything.
3. Move in small commits: rename, then extract, then inline — never all at once.
4. Keep the public interface stable until every caller is migrated.
5. Delete the old path in the same change that migrates the last caller.
6. Run the check after each step; if it goes red, revert that step only.
7. Do not mix formatting, renames and behaviour changes in one diff.`,
  },
  {
    name: 'git-workflow',
    description: 'Stage only what belongs, write a useful commit, branch and push without surprises.',
    body: `# Git workflow

1. Run git_status and git_diff before staging; read every changed path.
2. Stage specific files (git_stage path) rather than everything when unrelated edits exist.
3. Never commit secrets, build output, node_modules or editor files.
4. Message: imperative subject under 72 characters, blank line, then why (not what).
5. Branch from the current head for work that is not a direct fix; switch only with a clean tree.
6. Push the files that changed only; never force-push a shared branch.
7. After pushing, verify the remote head and report the commit SHA.`,
  },
  {
    name: 'readme-writer',
    description: 'Write a README that lets someone run and understand the project in five minutes.',
    body: `# README writer

1. First line: what the project is, in one sentence.
2. Then: who it is for and what problem it solves.
3. Quick start: prerequisites, install, run, open — exact commands, copy-pasteable.
4. Configuration: every environment variable, its purpose and default. Never include real values.
5. Scripts: a table of the commands that exist.
6. Architecture: a short map of the folders that matter, not every file.
7. Limitations: what does not work yet, stated plainly.
8. Keep it in sync with the code; delete sections that no longer apply.`,
  },
  {
    name: 'performance-audit',
    description: 'Measure before changing: find the real bottleneck and prove the improvement.',
    body: `# Performance audit

1. Define the metric and the scenario (load time, interaction latency, bundle size, query time).
2. Measure a baseline with a command or a profiler; write the number down.
3. Find the dominant cost before optimising anything else.
4. Change one thing, measure again, keep the change only if the number improved.
5. Prefer removing work (fewer requests, less JS, earlier exit) over micro-optimising.
6. Guard the result: keep the measurement reproducible and note it in the report.
7. Never claim a speedup without before/after numbers.`,
  },
  {
    name: 'enable-preview-bridge',
    description:
      'Wire a safe preview bridge so an in-browser server can be reached from the preview frame.',
    body: `# Enable preview bridge

Use this when the preview cannot reach a service running in the sandbox.

1. Confirm the runtime is booted and cross-origin isolated; without both, stop and explain.
2. Start the server on a fixed port (default 5173) and wait for its ready event, not a timeout.
3. Serve only files inside the project root; reject '..' and absolute paths before reading.
4. Answer with correct content types and never expose secrets or environment values.
5. Fall back to index.html only for navigation requests; missing assets stay 404.
6. Put the URL in the preview state only after the readiness event fires.
7. If the bridge cannot start, show the real error and keep the panel honest.`,
  },
];

export function builtinSkills(): Skill[] {
  return RAW.map((skill) => ({
    id: skill.name,
    name: skill.name,
    description: skill.description,
    enabled: false,
    scope: 'project',
    used: 0,
    body: skill.body,
    source: 'builtin' as const,
  }));
}
