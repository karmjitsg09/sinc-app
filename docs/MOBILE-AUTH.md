# Sign-up and login in the mobile app

## Screens (`apps/mobile/src/app/(auth)`)

| Screen | What it does |
|---|---|
| `welcome` | Logo, one line about SINC, **Create new account**, **Log in** |
| `sign-up` → `email` → `name` → `birthday` → `username` → `password` → `terms` | One question per screen. Answers live in memory (`providers/SignUpDraft.tsx`); the password is never stored or put in a route |
| `verify` | Confirms the email with a link or a 6-digit code |
| `sign-in` | Email and password, plus Google when it is switched on |
| `forgot-password` | Link: finishes on the website. Code: new password in the app, then back to login |
| `/onboarding` | After the first login: profile photo and a finish screen. Google members first agree to the terms and choose a username |

The parts are in `components/auth/`, their sizes in `authTokens` (`theme/index.ts`), and all calls to Supabase Auth in `providers/AuthProvider.tsx`.

Usernames are checked in the database (`username_available`, `suggest_username`), the same functions the website uses. The unique index decides if two people want one name at the same moment; the loser is taken back to the username screen.

Login uses the email address only. Finding an account by username or phone would need a public lookup that reveals which accounts exist.

## Links in emails

The confirmation link of a new account ends at `/confirmed` on the website (`src/app/confirmed/route.ts`), which opens the app again with `sinc://confirmed`. The app then logs the member in by itself. On a computer, or when the browser wants a tap first, the page says what to do. Put the website live before an app that uses this page.

Links are opened in a browser and finished by the website, so the app asks for them with the `implicit` flow. With PKCE only the app that asked could finish them: in version 1.0.0 a password reset started in the app ended in an error on the website. Google comes back to the app itself and does use PKCE (`createUnsavedClient` in `lib/supabase.ts`).

## Two switches

Both are off by default because they need a change on the hosted Supabase project first. Set them when building, then rebuild.

| Build variable | Turns on | First, in the Supabase dashboard |
|---|---|---|
| `EXPO_PUBLIC_GOOGLE_SIGN_IN=1` | Continue with Google | Authentication → URL Configuration → add `sinc://**` to the redirect URLs |
| `EXPO_PUBLIC_EMAIL_CODES=1` | 6-digit codes instead of links | Authentication → Email Templates → use `supabase/templates/confirmation.html` (Confirm signup) and `recovery.html` (Reset password). Both keep the link, so the website goes on working |

Without the first setting, Supabase sends people back to the website instead of the app. Without the second, the email has no code in it.
