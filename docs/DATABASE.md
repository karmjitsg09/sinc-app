# Database

Supabase Postgres 17. The SQL files in `supabase/migrations/` are the **only** owner of the
schema. Prisma (`backend/api/prisma`) may read the schema but must never migrate it; its
migrate and push scripts are deliberately disabled.

## Migrations

| File | What it does |
|---|---|
| `00000000000000_baseline_from_production.sql` | Snapshot of the production schema: tables, FKs, base functions. |
| `20261026000001_missing_persistence_tables.sql` | Tables the app used but the baseline lacked. |
| `20261026000002_intended_access_rules.sql` | First RLS policy set. |
| `20261026000003_schema_fixes_and_performance_rules.sql` | `is_blocked`, `can_view_user_content`, `can_view_post`; policies rewritten with `(select auth.uid())`. |
| `20261026000004_auth_signup_trigger.sql` | `handle_new_user()` trigger: profile row plus private-details row on sign-up. |
| `20261026000005_storage_buckets_and_policies.sql` | `avatars`, `post-media`, `updates-media` buckets and object policies. |
| `20261026000006_blocked_users_security_definer.sql` | Block helpers. |
| `20261026000007_rls_insert_returning_fix.sql` | Notification event validation; INSERT…RETURNING fixes. |
| `20261211000001_fix_signup_username.sql` | **New.** Username lowercasing and collision retry; reads `full_name`. |
| `20261211000002_secure_conversation_membership.sql` | **New, security.** DM creation RPC; removes self-join policies. |
| `20261211000003_follow_request_status_integrity.sql` | **New, security.** Only the profile owner can accept follow requests. |
| `20261211000004_content_reports_and_account_deletion.sql` | **New.** `content_reports` table, validation trigger and RLS; `storage_objects_for_user()` for account deletion. |
| `20261211000005_realtime_publication.sql` | **New.** Adds the 10 tables the apps subscribe to to the `supabase_realtime` publication. |
| `20261211000006_trigger_function_search_path.sql` | **New.** Pins `search_path` on `update_posts_updated_at()` and `set_follow_request_accepted_at()`. |
| `20261223000011_signup_terms.sql` | Applied to the hosted project on 27 December 2026. `user_private_details.terms_accepted_at` / `terms_required`, set by `handle_new_user()`; `confirm_signup_terms()` for Google sign-ups. |
| `20261226000001_notification_preferences.sql` | Notification switches stored on the account (`user_private_details.notification_preferences`). |
| `20261226000002_private_profile_fields.sql` | Date of birth, gender, exact address and privacy choices in `user_private_details` (owner-only). |
| `20261226000003_location_visibility.sql` | **Privacy.** Location is held in `user_private_details`; `profiles` has a copy only when it is shown to everyone. `get_profile_location()` for owners and followers. |
| `20261226000004_profile_form_fields.sql` | Everything Edit Profile collects is stored. Name parts, languages, skill groups and professional photo in `profiles`; profession details and work preferences in `user_private_details` (owner-only). |
| `20261227000001_messaging_v2.sql` | Messaging: unread counts, delivery and read receipts, replies, edits, deletes, reactions, attachments, groups, per-member settings (`conversation_settings`), presence, search, private realtime topics and the private `chat-attachments` bucket. Adds to existing data; removes none. |
| `20261227000002_push_idempotency_columns.sql` | Adds `push_idempotency_keys.result`, which the web push fallback stores its outcome in. |
| `20261227000003_signup_username.sql` | Applied to the hosted project on 27 December 2026. `username_available()` and `suggest_username()` for the sign-up form; `handle_new_user()` keeps the chosen username and birth date; usernames are unique whatever their capitals. |
| `20261228000001_protect_verification_fields.sql` | **Security.** Applied to the hosted project on 28 December 2026. Members can no longer set the verified badge on their own profile. |
| `20261228000002_admin_team.sql` | Applied to the hosted project on 28 December 2026. SINC team, permissions, activity log, notices. See `ADMIN-CONSOLE.md`. |
| `20261228000003_admin_moderation.sql` | Applied to the hosted project on 28 December 2026. Suspensions checked on every write, report decisions, removals, blocked words. |
| `20261228000004_admin_members.sql` | Applied to the hosted project on 28 December 2026. Member search and pages for the team, support emails, overview figures; `pg_trgm` indexes on `profiles`. |
| `20261229000000_post_media_private.sql` | Applied to the hosted project on 28 December 2026. **Privacy.** The `post-media` bucket becomes private; a picture can be read by whoever can see its post. |
| `20261229000001_indexes_for_lists.sql` | Applied to the hosted project on 28 December 2026. Indexes only: lists sorted by date (notifications, posts, comments, likes, saves, shares, follow requests, stories) and links between tables. |
| `20261229000002_privacy_and_integrity.sql` | Applied to the hosted project on 28 December 2026. **Security.** Who may ask what about whom, public location as city and state, progress updates only for own items, posts and stories only after the Community Guidelines. |
| `20261229000003_messaging_and_push_checks.sql` | Applied to the hosted project on 28 December 2026. **Security.** Attachment checks, private typing topics, `push_to_send()`. Deploy the Edge Function `send-web-push` right after it. |
| `20261229000004_post_links_code_and_verification.sql` | Applied to the hosted project on 28 December 2026. `posts.link_url`, `code_snippet`, `code_language`; the team sees files of reported stories; one waiting request per member for the verified badge. |
| `20261229000005_admin_statistics_and_verification.sql` | Applied to the hosted project on 28 December 2026. Overview figures over time; `admin_set_verified()`. |
| `20261229000006_hub_membership.sql` | Applied to the hosted project on 28 December 2026. Only members of a hub (`profiles.domains`) write in its channels. |
| `20261230000001_verification_system.sql` | Applied to the hosted project on 28 December 2026. Verified badge: statuses, add-only history, automatic sending, role `verification_team`. See [ADMIN-CONSOLE.md](ADMIN-CONSOLE.md#verified-badge). |
| `20270101000001_comment_threads.sql` | Applied to the hosted project on 1 January 2027. Replies (`post_comments.parent_id`, one level), `comment_likes`, `edited_at` on posts and comments, notifications for replies. Adds only. |
| `20270102000001_update_photos.sql` | Applied to the hosted project on 1 January 2027. `updates.more_media`: up to nine more photos in one update. Adds only. |
| `20270102000002_search_queue.sql` | Applied to the hosted project on 1 January 2027. The list of changes the search index still has to be told. Adds only. See [SEARCH.md](SEARCH.md). |
| `20270102000003_activity_status_privacy.sql` | Applied to the hosted project on 2 January 2027. `user_private_details.show_online_status`, `show_last_seen`; presence hides what a member switched off. Adds two columns. |
| `20270103000001_admin_website_only.sql` | Applied to the hosted project on 2 January 2027. **Security.** The admin area opens only through the website. See [ADMIN-CONSOLE.md](ADMIN-CONSOLE.md#only-on-the-website). |
| `20270103000002_admin_live.sql` | Applied to the hosted project on 2 January 2027. The team's lists refresh when something changed. Adds only. |
| `20270104000001_post_settings.sql` | Applied to the hosted project on 2 January 2027. What an author decides about a post (only me, who may comment, hidden like count, sharing, downloads, place, picture descriptions, video cover), @mentions, and notifications that know their comment. Adds only; existing posts stay as they are. |
| `20270105000001_post_media_hash.sql` | Applied to the hosted project on 2 January 2027. `posts.media_hash`: one very small blurred version per photo (ThumbHash), shown until the photo is there. Adds one column; older posts keep the plain placeholder. |
| `20270106000001_updates_go_with_entry.sql` | Applied to the hosted project on 2 January 2027. Deleting a project, job, education, certificate or achievement deletes its progress updates (`profile_item_updates`) as well. Changes no existing row. |
| `20270106000002_update_status.sql` | Applied to the hosted project on 2 January 2027. `profile_item_updates.status` (Planned, In Progress, Completed or Updated) and `updated_at`. The website always sent both, so without them no progress update can be saved. Changes no existing value. |
| `20270102000004_instagram_follow_system.sql` | Applied to the hosted project on 2 January 2027, after `20270106000002`. Following a public member is accepted at once, a private one answers the request; the follow notifications are written in the same step. Settled the requests to public members that were still waiting. |

## Hosted project

SINC uses Supabase project **`kxwggglfcjkkvrlcgvya`** (since 11 December 2026; it replaces
`vctwzlsatqsuinmosnzo`). The project was empty, and all 14 migrations above were applied to it
with `supabase db push` on 11 December 2026. Checked afterwards (read-only):

- 14 rows in `supabase_migrations.schema_migrations`.
- 30 public tables, all with `rowsecurity = true`, every one with at least one policy.
- No `INSERT` policy on `conversations` / `conversation_members` (DMs go through `get_or_create_direct_conversation`).
- Buckets `avatars`, `post-media`, `updates-media` with 12 object policies; `on_auth_user_created` trigger present.
- Generated types from the hosted schema are identical to `packages/shared/src/types/database.ts`.

### Advisors (`supabase db advisors`, 11 December 2026)

- **Security:** clean after `20261211000006` (the only findings were the two mutable `search_path` warnings).
- **Performance:** 65 warnings remain, all from overlapping policies. The baseline (production
  snapshot) and `20261026000002` policies still exist next to the `20261026000003` rewrites, so
  22 policies call `auth.uid()` per row and 43 table/action pairs have more than one permissive policy.
  Clearing them means dropping and recreating policies, which needs the owner's approval.
  **Caution:** several `20261026000003` policies call `is_member_of((select auth.uid()), conversation_id)`
  with the arguments swapped (the signature is `is_member_of(_conversation_id, _user_id)`), so they never
  match. Messaging works only through the older, correctly ordered policies. Any consolidation must keep
  the correct argument order, or direct messages stop working.
- Auth-level checks (leaked-password protection, OTP expiry) come from the platform API and were not run.

## Tables (all with RLS enabled)

| Area | Tables |
|---|---|
| Identity | `profiles` (public profile, `is_private`), `user_private_details` (owner-only: email, DOB, gender, location), `user_domains`, `verification_requests`, `verification_events`, `verification_preferences` |
| Profile sections | `profile_experience`, `profile_education`, `profile_projects`, `profile_certifications`, `profile_achievements`, `profile_item_updates` |
| Content | `posts` (`domain`, `post_type`, `image_url` legacy JSON array, `video_url`), `post_media`, `post_comments` (`parent_id` for replies), `comment_likes`, `post_likes`, `post_saves`, `post_shares` |
| Stories | `updates` (expiring), `update_views` |
| Social graph | `follow_requests` (`pending` / `accepted` / `rejected`), `blocked_users` |
| Messaging | `conversations` (`last_message_id`), `conversation_members`, `messages`, `message_status` |
| Communities | `domains`, `domain_messages` (`domain_id`, `channel_id`: general / doubt / work_job) |
| Notifications | `notifications` (`recipient_id`, `actor_id`, `type`, `entity_type`, `entity_id`, `is_read`), `push_subscriptions`, `push_idempotency_keys` |
| Moderation | `content_reports` (`target_type`, `target_id`, `target_user_id`, `reason`, `details`, `status`), `member_suspensions`, `member_notices`, `removed_content` (90 days); see `MODERATION.md` |
| SINC team | `team_members`, `admin_log` (cannot be changed or deleted), `admin_operations`; only through `admin_*` functions, see `ADMIN-CONSOLE.md` |

**Foreign-key names used by client embeds** (renaming one breaks queries):
- `posts_user_id_fkey`
- `post_comments_user_id_fkey`
- `conversation_members_user_id_fkey`
- `messages_sender_id_fkey`
- `domain_messages_user_fkey`

## Functions

| Function | Kind | Purpose |
|---|---|---|
| `handle_new_user()` | trigger, SECURITY DEFINER | Creates the profile and private-details rows on sign-up. |
| `is_member_of(_conversation_id, _user_id)` | SECURITY DEFINER | Membership check used by messaging policies. **Argument order matters.** |
| `is_blocked(a, b)` | SECURITY DEFINER | True if either user blocked the other. |
| `can_view_user_content(viewer, author)` | SECURITY DEFINER | Author, or not blocked and (public profile or accepted follower). |
| `can_view_post(viewer, post)` | SECURITY DEFINER | Post visibility. |
| `is_valid_notification_event(...)` | SECURITY DEFINER | A notification must reference a real event by the actor. |
| `get_my_blocked_users()` | SECURITY DEFINER | Blocks list for the caller. |
| `get_or_create_direct_conversation(other)` | SECURITY DEFINER RPC | The only way to create a DM. |
| `content_reports_before_insert()` | trigger, SECURITY DEFINER | Forces reporter and status, resolves the owner, checks visibility, self-report and rate limit. |
| `storage_objects_for_user(user)` | SECURITY DEFINER, service role only | Lists a user's Storage objects for the `delete-account` function. |
| `set_follow_request_accepted_at()`, `update_posts_updated_at()` | triggers | Timestamps. |

All SECURITY DEFINER functions set `search_path`. Execute rights are revoked from `PUBLIC` and granted to `authenticated` / `service_role` as needed.

## Access model, in brief

- **Profiles:** visible to signed-in users unless blocked. Content of private profiles is visible only to accepted followers.
- **Posts and comments:** gated by `can_view_post`. Writes are bound to `auth.uid()`.
- **Safe retries:** the website makes the id of a post, comment, 24-hour update, profile entry and item update before the first try and keeps it when the same form is sent again. The primary key refuses the second copy (`23505`) and the stored row is used (`src/lib/saveOnce.ts`). Chat messages do the same with `client_id`.
- **Post settings:** `posts.only_me` hides a post from everyone but its author and wins over `is_private` (followers only). `can_comment_on_post`, `can_see_post_likes` and `can_share_post` hold the other rules inside the policies of `post_comments`, `post_likes` and `post_shares`; a trigger refuses a chat message with the link of a post whose author turned sharing off. `allow_download` only decides whether the app offers a download: whoever can watch a file can also keep it.
- **Messages:** visible only to conversation members, hiding senders the viewer blocked.
- **Notifications:** visible to and updatable by the recipient only. Inserts require a valid event.
- **Push tables:** owner rows for subscriptions; idempotency keys are service-role only.

Details and open items: `SECURITY-AUDIT.md`.

## Local workflow

```bash
npm run db:start        # applies all migrations
npm run db:seed         # local sample accounts and posts (random password -> .env.local)
npm run db:reset        # rebuild the local DB from scratch (local data only)
npm run db:types        # regenerate packages/shared/src/types/database.ts
npm run test:db         # RLS tests (conversations, follows, reports), mobile query check, account deletion end-to-end
```

Seed accounts (local only): `ada@sinc.test`, `grace@sinc.test` and `linus@sinc.test`. `npm run db:seed`
sets a new random password on every run and writes it to the gitignored `.env.local` as
`SINC_SEED_PASSWORD`. Test scripts create their own accounts with random passwords through the
local admin API (`scripts/local-supabase.mjs`), so no credential is stored in the repository.

## Writing a migration

1. Name it `supabase/migrations/<UTC timestamp>_<what>.sql`. Never edit an applied migration.
2. Make it idempotent where possible (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS` then `CREATE POLICY`).
3. New tables: `ALTER TABLE … ENABLE ROW LEVEL SECURITY` plus explicit policies in the same file.
4. Remember that permissive policies are OR-ed. One loose policy defeats every strict one for that command.
5. Add an assertion to `tests/db/*.sql` for every access rule you add or change.
6. `npm run db:reset && npm run test:db && npm run db:types`.
