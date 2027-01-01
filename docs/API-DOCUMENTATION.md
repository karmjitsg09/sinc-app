# SINC API

Most reads and writes go straight from the clients to Supabase (PostgREST, Storage,
Realtime), protected by Row Level Security. The project owns only a few server
endpoints of its own, documented below.

## 1. Supabase data access

- **Base:** `${SUPABASE_URL}/rest/v1/<table>` through `@supabase/supabase-js`.
- **Auth:** the signed-in user's access token. Anonymous requests see only what policies allow
  for the `anon` role, which is almost nothing.
- **Tables:** see `DATABASE.md`.
- **Embeds use explicit FK names**, for example
  `author:profiles!posts_user_id_fkey(id,name,username,avatar_url,role)`. Renaming a foreign key breaks these queries.
- **Mobile data functions** live in `apps/mobile/src/features/api.ts` and `messaging.ts`:
  - fetchFeed: cursor pagination on `created_at`, page size 20.
  - setLike and setSaved: idempotent, so a duplicate `23505` counts as success.
  - createPost, fetchPost, fetchComments, addComment, searchProfiles, fetchProfile,
    fetchUserPosts, fetchFollowCounts, updateProfileBasics.
  - Conversations, messages, domain channel messages and notifications.

Validation for user input is in `@sinc/shared` (`postSchema`, `commentSchema`,
`messageSchema`, `profileBasicsSchema`, `signUpSchema`, …). Database constraints and RLS remain the final authority.

## 2. Web push

The website and the app have no push route of their own. A browser saves its subscription in `push_subscriptions`
(its own rows only) and the Edge Function `send-web-push` delivers. The function reads what happened from the database
with the function `push_to_send()`: the caller must have caused the event, the receiver must want it, and nobody may be blocked.
Covered by `tests/unit/batching.test.mjs` and `tests/db/review_messaging_push.sql`.

## 3. Edge Function `send-web-push`

`supabase/functions/send-web-push/index.ts` (Deno). It uses `SUPABASE_SERVICE_ROLE_KEY`,
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` from function secrets, and is an
alternative to the Next.js route for dispatch. Set the secrets with
`supabase secrets set …`. Never put them in client env files.

## 4. Edge Function `delete-account`

`POST ${SUPABASE_URL}/functions/v1/delete-account`. Clients call it with
`supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } })`.

- **Auth:** the caller's access token. The account deleted is always the token's subject.
- **Body:** `{ "confirm": "DELETE" }`. Anything else returns 400.
- **Effect:** removes the caller's Storage files and `message_status` rows, then deletes the auth
  user. All other rows cascade. `content_reports` keeps reports with `reporter_id = NULL`.

| Status | Body |
|---|---|
| 200 | `{ "deleted": true, "filesRemoved": n }` |
| 400 | Missing confirmation |
| 401 | Missing or invalid token |
| 409 | The caller is the last SINC owner and has to add another one first |
| 500 | Deletion failed. Nothing is reported as deleted. Retry is safe. |

## 5. Content reports (PostgREST)

`insert` into `content_reports` with `{ target_type, target_id, reason, details? }`.

- `target_type`: post | comment | profile | message | domain_message.
- `reason`: spam | harassment | hate | violence | sexual | self_harm | misinformation | impersonation | intellectual_property | other.
- **Errors:**
  - `23505`: already reported.
  - `P0002`: not available.
  - `22023`: own content.
  - `54000`: rate limited.

  `reportErrorMessage()` in `@sinc/shared` maps these to plain language.
- Members can `select` their own reports. No update or delete.

## 6. Search

`POST /api/search` with a member's token and `{ type, q, topic?, limit?, cursor? }` answers `{ items, next, engine }`.
`type`: profile | post | update. `next` is the `cursor` of the following page, or null. Only what the member may see is returned.
400: not valid; 401: not signed in; 429: more than 150 a minute; 503: try again. See [SEARCH.md](SEARCH.md).

## 7. Admin area

`POST /api/admin/<call>` and `POST /api/admin/file`, for the SINC team only. The calls and their input are in
`src/admin/calls.ts`; who may use them is in the database. See [ADMIN-CONSOLE.md](ADMIN-CONSOLE.md).
A refused request answers `{ ok: false, code, message }`; anyone outside the team gets 404 for every call.

Members read their own notices with the functions `my_suspension()`, `my_notices()` and `confirm_notice(p_id)`.
A write refused because of a suspension has the error code `P0001` and the hint `suspended`; its message can be shown as it is.
