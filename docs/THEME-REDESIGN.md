# Theme: Dark Black and System Default

Since January 2027 SINC has two choices under Settings → Appearance → Theme:

| Choice | Saved as | What it does |
|---|---|---|
| Dark Black | `dark` | Always black, whatever the device uses |
| System Default | `system` | Dark Black on a dark device, Light on a light one; changes live with the device. New members start here |

"Light" was a third choice before. The database still accepts `light`; it is read as System Default and no account is rewritten.

## Where things are

- **Colours:** `packages/shared/src/tokens/tokens.ts`, the only source for web and mobile. `npm run tokens` writes `src/styles/tokens.css`; `npm run tokens:check` (CI) fails on stale output or text below WCAG AA.
- **The rule and the page:** `src/lib/theme.ts`. `THEME_SCRIPT` runs in `<head>` before the first paint; `applyTheme` sets `data-theme`, `color-scheme` and the browser bar colour.
- **The choice:** `src/context/ThemeContext.tsx` on the web, `AppearanceProvider` on mobile. It belongs to the account (`profiles.appearance`); the browser keeps one copy (`sinc_theme`) for the first paint and for people who are logged out.
- **The picker:** `src/components/ThemePicker.tsx`. Its previews use `data-theme` inside the card, so they always show the real colours.

## Rules for Dark Black

- Surfaces are neutral, never blue: page `#050505`, bars `#090909`, inputs `#0D0D0D`, cards `#101010`, raised `#161616`, hover `#1A1A1A`.
- Borders separate surfaces. Shadows do not show on black.
- Blue belongs to actions, links, outlines and icons. A dark blue fill reads as navy, so `brandSurface` and `brandSurfaceStrong` are charcoal in this theme.
- Muted text is `#8C8C96`: `#71717A` does not reach 4.5 : 1 on cards.
- Pictures, video and code keep a black or near-black ground in both themes. Profile covers without a picture and text-only stories keep their SINC blue art.
- Use tokens in components; do not write a colour or a fallback colour next to `var(--…)`.

## Check

`node tests/e2e/theme.mjs` (local stack) covers both choices, live device changes, reload, a new session, logging out, and looks for navy, wrongly light or dark areas and weak contrast in both themes: the member pages at phone and desktop width, five of them (feed, chat, profile, settings, domains) at tablet width too, and the main dialogs at one width per theme. Hover states are covered by the token check, not by this scan.
