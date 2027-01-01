# SINC architecture

SINC (Society for Innovation, Network & Collaboration) is a professional community platform.
One Supabase project serves three clients: the website, the Android app and the iOS app.
Last reviewed 12 Dec 2026.

```
                ┌──────────────────────────┐
                │  packages/shared          │  brand config, design tokens, validation,
                │  @sinc/shared             │  domain + story catalogs, generated DB types
                └─────────┬────────┬────────┘
                          │        │
         ┌────────────────▼─┐   ┌──▼─────────────────────┐
         │ Web (Next.js 16) │   │ Mobile (Expo SDK 58)    │
         │ repo root, src/  │   │ apps/mobile             │
         └──┬────────┬──────┘   └──┬──────────────────────┘
            │        │ /api/admin/* (server routes)
            │        ▼             │
            │  Node runtime on     │
            │  Vercel (service key │
            │  server-side only)   │
            ▼                      ▼
     ┌──────────────────────────────────────┐      
     │ Supabase: Postgres 17 + RLS, Auth,   │
     │ Storage, Realtime, pg_cron, Edge     │
     │ Functions delete-account,            │
     │ send-web-push                         │
     └──────────────────────────────────────┘
```

## Repository layout

| Path | What it is |
|---|---|
| `src/` | Web app (Next.js App Router). |
| `src/app/` | Routes. Most `page.tsx` files render the shared shell `MainAppContent` from `src/App.tsx`. `privacy`, `terms` and `child-safety` are standalone server pages. `api/admin/` holds the routes of the admin area, the only server code of the website. |
| `src/views/` | Screen components (Feed, Profile, Messages, Search, Settings, …). |
| `src/components/` | Shared UI. `brand/BrandLogo.tsx` is the only logo component; `moderation/` holds the report dialog and the terms gate; `legal/` serves the public pages. |
| `src/lib/` | Supabase client, services (posts, social, location, push), `serverAuth.ts` (server-only). |
| `src/messaging/`, `src/notifications/` | Feature modules: hooks plus services. |
| `src/styles/tokens.css` | Generated from `packages/shared`. Do not edit by hand. |
| `src/styles/refinements.css` | Base rendering, focus ring, empty and loading states, public-page styles. |
| `apps/mobile/` | Expo Router app for Android and iOS. |
| `packages/shared/` | Source-only TypeScript package that both apps consume. |
| `brand/source/` | Logo master (`sinc-emblem.png`) and supplied originals; `npm run brand` generates every web and mobile logo asset from it. |
| `supabase/` | CLI config (`config.jsonc`), SQL migrations (the only schema owner), Edge Functions `delete-account` and `send-web-push`. |
| `backend/api/` | Earlier NestJS + Prisma API. Not used by either client. Prisma migrations are deliberately disabled; SQL migrations own the schema. |
| `tests/` | `unit/` (CI), `db/` (RLS and query suites against local Supabase), `visual/` (Playwright route capture), `integration/` and `e2e/` (older scripts, run manually). |
| `scripts/` | `generate-tokens.mjs` (tokens → CSS with a WCAG AA gate), `generate-brand-assets.mjs` (logo assets), `seed-local.mjs`, `moderation.mjs` (reads reports), `admin-bootstrap-owner.mjs` (first owner), `local-supabase.mjs`. |

## Web app

- **Framework:** Next.js 16.5, React 19.3, TypeScript strict, Tailwind 3.4 plus CSS variables.
- **Routing:** URLs exist as App Router pages for deep links and SEO metadata. Inside the
  signed-in shell, `src/App.tsx` switches views from route state (`src/lib/routeUtils.ts`).
  This SPA-in-Next pattern predates this work. Moving each view to true route segments is
  the main web tech-debt item (see `IMPLEMENTATION-REPORT.md`).
- **Data:** the browser talks to Supabase directly with the publishable (anon) key. RLS is
  the security boundary. TanStack Query caches server state; Zustand holds UI state.
- **Server code:** the `/api/*-web-push` routes verify the caller's Supabase JWT and use
  `SUPABASE_SECRET_KEY` (server-only, never `NEXT_PUBLIC_`). `/api/link-preview` verifies the JWT too and
  reads the title and picture of a linked web page; `src/lib/linkPreviewServer.ts` only connects to public
  addresses, checked on the address really used and at every redirect.
- **Sharing into chats:** a message holds only a reference, never a copy: `{"type":"shared_post","post_id":…}` for
  a post, and a sentence with a SINC link for a story or a profile, which apps without the preview show as a link.
  `parseShared` in `packages/shared/src/messaging/model.ts` reads them. Each card in
  `src/messaging/components/shared/` loads the original as the person looking at it, so RLS decides what they see.
- **Fonts:** Plus Jakarta Sans through `next/font` (self-hosted at build time, no runtime Google request).
- **SEO:** metadata in `layout.tsx`, `robots.ts`, `sitemap.ts`, web manifest. Signed-in areas are disallowed in robots.

## Mobile app

- **Framework:** Expo SDK 58, React Native 0.88, React 19.3, New Architecture, Expo Router (file routes in `apps/mobile/src/app`).
- **Navigation:** root `Stack` with `Stack.Protected` guards. Signed-out users see `(auth)`;
  signed-in users see `(app)`, which holds a tab bar (Feed, Domains, Messages, Search, Profile)
  plus stack screens (post, user, conversation, domain channel, notifications, settings) and
  modals (compose, edit profile).
- **Session:** `@supabase/supabase-js` with a SecureStore adapter that splits the session into
  chunks under the roughly 2 KB per-item limit, and token refresh tied to AppState.
- **Server state:** TanStack Query. `onlineManager` follows NetInfo; focus follows AppState.
  Like and save are optimistic with rollback. Realtime inserts invalidate the related queries.
- **Shared code:** Metro `watchFolders` plus `extraNodeModules` resolve `@sinc/shared` from `packages/shared/src`.

## Shared package

`@sinc/shared` ships TypeScript source and has no build step. Both bundlers transpile it.

- `validation/`: auth and content schemas (password policy, length limits). Use them on both clients so the rules cannot drift.
- `brand.ts`: `BRAND` (name, full name, tagline, wordmark, logo asset paths, contact placeholders).
- `catalog/domains.ts`: the 12 domains, 3 channels, feed categories and label helpers.
- `catalog/reports.ts`, `catalog/stories.ts`: report reasons and targets; story limits, topics, media validation and path helpers.
- `tokens/`: colors (dark and light), spacing, radius, type scale, elevation, motion, breakpoints, touch target.
- `types/database.ts`: generated from the local schema with `npm run db:types`.

## Realtime

- **Supabase Realtime:** postgres change streams for messages, domain messages, notifications and `updates` (stories). Both clients use it; on mobile every subscription gets its own channel.
- **Typing and presence:** private Supabase Realtime topics; only members of a conversation may join its topic.

## Notifications

- Rows in `notifications` are written by the app and delivered in-app through Realtime.
- **Web push:** a service worker (`public/sw.js`) and the Edge Function `send-web-push`, which holds the VAPID keys and asks the
  database (`push_to_send()`) what may be sent to whom.
- **Native push:** not implemented yet. It needs `expo-notifications`, FCM and APNs credentials, and a
  `device_tokens` table. See `MOBILE-RELEASE-CHECKLIST.md`.

## Stories (Updates)

24-hour posts in `updates`, seen state in `update_views`, media in the private `updates-media` bucket. Lifetime, media ownership, caption length and terms acceptance are enforced by triggers; media is readable only through the `can_view_update_media` storage policy (signed URLs). `pg_cron` purges expired stories hourly. See [STORIES-IMPLEMENTATION.md](STORIES-IMPLEMENTATION.md).

## Safety and moderation

- Visibility in RLS (`can_view_post`, `can_view_user_content`, `is_blocked`).
- `content_reports` for posts, comments, profiles, messages, domain messages and stories. The team decides them at `/admin` ([ADMIN-CONSOLE.md](ADMIN-CONSOLE.md)); suspensions are enforced by the database on every write.
- A server-side phrase filter (`reject_blocked_terms` trigger, `moderation_blocked_terms` table) on posts, comments, stories and domain messages.
- `profiles.community_terms_accepted_at` is set by a one-time agreement before the first post or story.
- The `delete-account` Edge Function deletes a member's account, rows and files.

See [MODERATION.md](MODERATION.md) and [SECURITY-AUDIT.md](SECURITY-AUDIT.md).

## Brand

One source file (`brand/source/sinc-emblem.png`) generates all logo assets for both apps; one component per platform (`BrandLogo`) renders them; `BRAND` in `@sinc/shared` holds names and paths. See [BRAND-GUIDELINES.md](BRAND-GUIDELINES.md) and [LOGO-ASSET-GUIDE.md](LOGO-ASSET-GUIDE.md).
