# Theme: Default, Light and Dark

Settings → Appearance → Theme offers exactly three choices:

| Choice | In the code | In `profiles.appearance` | What it does |
|---|---|---|---|
| Default | `default` | `system` | Dark on a dark device, Light on a light one; changes live with the device. New members start here |
| Light | `light` | `light` | Always white, whatever the device uses |
| Dark | `dark` | `dark` | Always black, whatever the device uses |

The choice and what is on screen are two things: `theme` is what the member picked, `effectiveTheme` is what shows now. `appearanceFrom` and `appearanceToSave` (`packages/shared/src/appearance.ts`) are the only places that know the database says `system`.

## Where things are

- **Colours:** `packages/shared/src/tokens/tokens.ts`, the only source for web and mobile. `npm run tokens` writes `src/styles/tokens.css`; `npm run tokens:check` (CI) fails on stale output or text below WCAG AA.
- **The rule and the page:** `src/lib/theme.ts`. `THEME_SCRIPT` runs in `<head>` before the first paint; `applyTheme` sets `data-theme`, `color-scheme` and the browser bar colour.
- **The choice:** `src/context/ThemeContext.tsx` on the web, `AppearanceProvider` on mobile. It belongs to the account (`profiles.appearance`); the browser keeps one copy (`sinc_theme`) for the first paint and for people who are logged out.
- **The picker:** `src/components/ThemePicker.tsx`. Its previews use `data-theme` inside the card, so they always show the real colours.

## Rules for Dark

- Surfaces are neutral, never blue: page `#050505`, bars `#090909`, inputs `#0D0D0D`, cards `#101010`, raised `#161616`, hover `#1A1A1A`.
- Borders separate surfaces. Shadows do not show on black.
- Blue belongs to actions, links, outlines and icons. A dark blue fill reads as navy, so `brandSurface` and `brandSurfaceStrong` are charcoal in this theme.
- Muted text is `#8C8C96`: `#71717A` does not reach 4.5 : 1 on cards.
- Pictures, video and code keep a black or near-black ground in both themes. Profile covers without a picture and text-only stories keep their SINC blue art.
- Use tokens in components; do not write a colour or a fallback colour next to `var(--…)`.

## Rules for Light

- Light is the white theme SINC had before January 2027. Its palette never changed. Where Dark replaced a fixed colour, Light keeps the old one through a variable in the `[data-theme="light"]` block of `src/index.css` or the short list above `.theme-picker`.
- Not brought back on purpose: fixed navy fills (toasts, domain banners, default profile covers, code blocks, the ground behind stories and video) and green, red or amber text too pale to read on white.
- The blue gradient on "Create post" and on initials is kept as it is at the owner's wish; white on its lightest end is 3.72 : 1, below AA.

## Check

`node tests/e2e/theme.mjs` (local stack) covers the three choices, live device changes, reload, a new session, logging out and in, and looks for navy, wrongly light or dark areas and weak contrast in both themes: the member pages at phone and desktop width, five of them (feed, chat, profile, settings, domains) at tablet width too, and the main dialogs at one width per theme, each with the theme chosen by hand on a device set to the opposite. Hover states are not covered.
