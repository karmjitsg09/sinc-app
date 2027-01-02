# Admin access, web-only administration and speed: engineering report

2 January 2027. Branch `feat/web-only-admin`, based on `main` `ac63953`.

**State: tested on the local stack. The database changes went live on 2 January 2027, after a backup; the website follows with the merge of this branch.** The admin panel has not been tested with the real owner account, because that needs the owner's own authenticator code.

## 1. Root cause of the admin problem

The account was never broken. In the live database it is one person with one login, an active team role and a working authenticator.

What kept the owner out was the way in:

1. **Wrong address.** `https://www.sincommunity.in/admin` and `/login` answer 404. That address is a separate landing site. The website with the admin area is **https://web.sincommunity.in/admin**.
2. **Logged out meant "page not found".** `/admin` showed the same screen as an unknown page instead of the login.
3. **Google always led to the home page,** never back to `/admin`.
4. **Nothing linked to `/admin`.**
5. **Every new login needs the authenticator code.** The live logs show `/admin` opened after a login and then no code entered.

Causes 1 to 4 were confirmed in the code or by opening the addresses. What the owner saw on the screen is concluded from the logs, not observed.

**A second, more serious problem:** a login from the phone app with a correct code could run every admin function, directly at the database and through the website. This was reproduced on the old version. The live database refuses it since 2 January 2027.

## 2. How the account was repaired

No repair was needed and none was made. No role, account or login was changed, and no email address gives any rights in the code.

## 3. Authentication changes

- `/admin` without a login leads to the login page and back to the page asked for, also with Google.
- A logged-in person without access sees "You do not have access" instead of "page not found".
- Team members find the area under Settings → Account → Admin area.
- Website and app already shared one account per person; the owner's email has exactly one. That did not change.

## 4. Admin authorization changes

- The role still comes only from the table `team_members`, and the code from the authenticator is still required.
- The API answers 401 without a login and 403 without access. Before, both were 404.
- Confirming a code now always requires one less than 5 minutes old. Before, an active team member skipped that check.

## 5. Web-only enforcement

A login token does not say whether it comes from the website or the app, so the website's server now has to open each team login:

1. After a correct code the server creates a random secret. The database keeps only its SHA-256.
2. The browser gets the secret in a cookie that no script can read and that is sent only to this website (HttpOnly, Secure, SameSite=Strict, 7 days).
3. `admin_private.caller_role()`, which every admin function asks, refuses without it.

| Who | Result in the tests |
|---|---|
| Visitor on `/admin` | Login page, then back |
| Member on any admin page | No access; API 403 |
| Team member on the website, with code | Admin area opens |
| Same account in the app | Normal member |
| Same account in the app, with a correct code | Refused by the database and by the website |
| Token without the cookie, cookie with another login, request from another site | 403 |
| After 7 days, or after logging out | 403 |

**Limits.** SINC opened in a phone's *browser* counts as the website. Someone who has both the account and its authenticator can always use a browser.

## 6. Mobile restrictions

- The app has no admin screens, calls or keys. A test reads the app's source and fails if that changes.
- The real protection is in the database (section 5), so a changed app gets nothing either.
- No new app release is needed for this.

## 7. Frontend optimizations

- Each screen's code loads when needed; the other main screens follow when the browser is idle.
- Home starts loading its posts while the login is still being checked.
- The profile page no longer jumps while loading.
- Verified badges come with the posts and profiles instead of as extra requests.
- Widgets of the right column load only where that column is shown.

## 8. Backend optimizations

- Fewer requests per screen, see section 14.
- `vercel.json` moves the server code from Washington to Singapore, next to the database. **Its effect is not measured:** it only works once published.
- No indexes were added. The live database has few members and its queries are fast, so nothing justified one.

## 9. Database changes

| Migration | What it does | Live |
|---|---|---|
| `20270103000001_admin_website_only.sql` | Table `admin_private.website_logins`, the website check, two replaced functions | 2 January 2027 |
| `20270103000002_admin_live.sql` | Live signal for the team's lists: two functions, one policy, three triggers | 2 January 2027 |
| `20270102000003_activity_status_privacy.sql` | From pull request 34, not part of this work | 2 January 2027, a day after its website code |

None of them deletes or changes existing rows. How to undo them is in [ADMIN-CONSOLE.md](ADMIN-CONSOLE.md#going-live).

## 10. Realtime

Tested with two people in two browsers:

| Live | Tested |
|---|---|
| New and deleted posts, likes, updates, follow requests and answers, hub messages | Yes |
| All of these after a lost connection | Yes. **New:** before, missed posts, updates and hub messages did not appear |
| Direct messages | Yes, `messaging.mjs` |
| New report in the admin area | Yes. **New:** before, up to a minute late |
| Badge requests and open work in the admin area | Same signal, not tested separately |
| New comments | Same mechanism as likes, not tested separately |

**Not live:** un-likes, deleted comments and un-follows. They show at the next change or reload. Supabase sends deletions without checking who may see them, so sending more would leak private data.

## 11. Security

- The app hole from section 1 is closed.
- A separate review of all changes found no high or medium weakness.
- The live secret key is not in the files sent to browsers.
- A private post does not reach the browser of someone who does not follow; tested on the live connection itself.
- The admin signal is empty. Members and app logins cannot listen to it.
- The cookie policy now names the team's cookie. The owner should read that sentence (`src/components/legal/docs/DeviceStorageContent.tsx`).

## 12. Files

- **Admin:** `src/admin/` (`AdminGate`, `AdminShell`, `Authenticator`, `api`, `server`, `words`), `src/components/settings/AccountSection.tsx`
- **Loading and live data:** `src/App.tsx`, `src/context/AuthContext.tsx`, `src/views/` (`Feed`, `Profile`, `DomainChat`), `src/lib/` (new: `lazyView`, `onReconnect`; changed: `cachedRead`, `postService`, `postInteractionService`, `socialService`, `updatesService`, `usePostSummaries`), the message and notification services, `src/styles/system.css`
- **Database:** the two new migrations, `packages/shared/src/types/database.ts`
- **Other:** `vercel.json`, `DeviceStorageContent.tsx`, `scripts/local-supabase.mjs`, `docs/ADMIN-CONSOLE.md`, `docs/DATABASE.md`, `tests/README.md`
- **Tests:** new `admin-access.mjs` and `realtime.mjs`; eleven changed, because the team now logs in through the website. In `activity_status_privacy.sql` two wrong checks were corrected.

## 13. Tests

All on 1 and 2 January 2027, on the local stack.

| Area | Result |
|---|---|
| Types, design tokens, unit tests, production build | Pass |
| ESLint | 0 errors, 686 warnings |
| Database rules, `tests/db/*.sql` | 26 of 26 files |
| Database scripts (app queries, account deletion, people lists, authenticator, profiles) | 5 of 5 |
| Who gets into the admin area, `admin-access.mjs` | 12 of 12 |
| The other admin suites (matrix, members, overview, reports, team, screens) | 63 of 63 |
| Verified badge | 16 of 16 |
| Live data and lost connections, `realtime.mjs` | 12 of 12 |
| Login and sign-up 19, feed 29, posts 8, messages 43, sharing 24, updates 21, settings 18, themes 14, instant updates 11 | 187 of 187 |
| Search with the database (as on the live site) / with Elasticsearch | 13 of 13 / 16 of 16 |
| Phone app in a browser: messages 20, hubs 4, badge 6, topics 3 | 33 of 33 |
| Phone app: types, lint, own tests | Pass |
| 13 pages at six widths (360 to 1920 px): nothing too wide, no errors | 78 of 78 |

The website suites ran on the final build. The phone app and Elasticsearch suites, the database tests and the app's types and lint ran just before the last change, which only moved the login form back into the main file.

**Failures on the way, all explained.** The overview totals failed once while other suites added people; alone they pass. Account deletion failed once because the local function server was off after a restart. One photo in the updates suite timed out once under load; alone the suite passed three times in a row. The speed comparison showed that loading the login form separately made that page about 0.4 s slower, so this was undone.

**Not tested**

- The real owner account and the live site.
- A real phone, Safari and Firefox. Widths were tested in Chromium, the app in a browser.
- A production build of the phone app. Its code did not change.
- Real push messages (`push-delivery.mjs` needs a pair of push keys).

## 14. Before and after

Old and new version in turn on the same computer, five loads each, middle value. Simulated phone: 390 px wide, processor slowed 4 times, 150 ms delay, 9 Mbit/s. Local production builds, so the live site will have other numbers.

| Screen | Content visible | JavaScript | Database requests | Layout shift |
|---|---|---|---|---|
| Login | 1733 → 1737 ms | 462 → 319 KB | 0 → 0 | 0 → 0 |
| Home | 3083 → 2655 ms (−14 %) | 462 → 376 KB | 44 → 30 | 0.001 → 0.001 |
| Profile | 2975 → 2791 ms (−6 %) | 463 → 420 KB | 36 → 34 | 0.156 → 0 |
| Messages | 2839 → 2410 ms (−15 %) | 463 → 357 KB | 24 → 22 | 0 → 0 |
| Settings | 2739 → 2368 ms (−14 %) | 473 → 335 KB | 22 → 22 | 0 → 0 |

Database requests include the browser's permission requests. Counted without them by `request_counts.mjs`: home 22 → 19, profile 18 → 17, saved 16 → 15, chat 17 → 16.

**Not better:** the login page is as fast as before, and home keeps the processor as busy as before (576 → 580 ms blocked). Most of that is drawing the first 15 posts.

## 15. What remains

**Needs the owner's decision**

1. **`SUPABASE_SECRET_KEY` in Vercel.** It is set, but nothing shows yet that its value works. Without it nobody can open `/admin`. The owner's next login there shows it.
2. **The authenticator.** If the owner no longer has it: Supabase dashboard → Authentication → Users → remove the factor, then set it up again at `/admin`.
3. **A second owner,** as described in [ADMIN-CONSOLE.md](ADMIN-CONSOLE.md#set-up-the-first-owner).
4. **The landing site.** `www.sincommunity.in/admin` and `/login` should lead to `web.sincommunity.in`. That site is not in this repository.

**Known limits**

- Entering the authenticator code logs the same person out of their other logins without a code, including the app. Supabase does this and it cannot be switched off.
- Un-likes, deleted comments and un-follows are not live (section 10).
