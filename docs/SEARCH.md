# Search

People, posts and updates are found through **Elasticsearch** when it is connected, and through the database when it is not
or when it does not answer. Members see the same page either way. Domains and the code languages are short fixed lists; the
browser filters those itself.

| | With Elasticsearch | From the database only |
|---|---|---|
| Beginnings and parts of words, any capitals | yes | yes |
| Typing mistakes, missing accents | yes | no |
| Words in any order, or spread over text, author, topic and code language | yes | no |
| Order | best fit, then newer | newest (people: by name) |

## Connecting it

1. Create a deployment or a serverless project at a provider (Elastic Cloud, or a server of your own with **https**). Use version 9.
2. Make an API key that can only use the search index (Kibana → Dev Tools):

   ```json
   POST /_security/api_key
   { "name": "sinc-web", "role_descriptors": { "sinc_search": { "indices": [
     { "names": ["sinc-search*"], "privileges": ["manage", "read", "write"] } ] } } }
   ```

   Keep the value `encoded` from the answer.
3. Apply the migration `20270102000002_search_queue.sql` (see [DATABASE.md](DATABASE.md)).
4. Set these for Production in Vercel, as **server** variables, and redeploy:

   | Name | Value |
   |---|---|
   | `ELASTICSEARCH_URL` | The address, starting with `https://` |
   | `ELASTICSEARCH_API_KEY` | The `encoded` key |
   | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Needed to read the queue. |
   | `CRON_SECRET` | A long random text. Only needed for the check below and for a timer. |
   | `ELASTICSEARCH_INDEX` | Optional, `sinc-search` if left out. Give a test site another name. |

5. Nothing else to run: the first search makes the index, fills it from the database and only then starts using it. To watch:

   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/search/sync
   ```

   `queue.waiting` goes to 0. Each call works for up to 20 seconds, so call it again for a large database.

Before connecting, add the provider to the Privacy Policy: posts, updates, names, usernames, roles, bios and skills are copied there.

## How it works

- **Queue** (`app_private.search_queue`): triggers on `posts`, `updates` and `profiles` note what changed. Without an index the
  rows wait; there is at most one per item. Only the service role can read it, through `search_queue_take()` and
  `search_queue_finish()`.
- **Sync** (`src/lib/searchIndex.ts`): takes up to 200 changes at a time and sends them in one bulk request. Each carries the time
  of its change as its version, so an older text cannot replace a newer one. A refused change is tried again after 1, 2, 4 … minutes
  (at most 6 hours) and its reason is kept in `last_error`. Runs after every search, and when the website creates, edits or deletes
  something (`src/lib/searchSync.ts`). What the phone app changes is picked up by the next search or change on the website. For a
  fixed rhythm, let a timer call `GET /api/search/sync`; Vercel's Hobby plan allows one call a day.
- **Search** (`src/lib/searchServer.ts`, `POST /api/search`): the index only names candidates. Their rows are then read **as the
  member who asked**, so the database's own rules decide. Private, blocked, ended and deleted content does not come back even if the
  index has not heard about it yet, and nothing tells the member that something was left out.
- **Failure**: after an error or 3 seconds without an answer the database answers instead, and the index is left alone for 30 seconds.
  Look for `[Search]` in the server log. What members type is never logged.
- **Updates** that ended are left out at once and deleted from the index within about an hour of use.

## Changing what is searched

Raise `VERSION` in `src/lib/searchIndex.ts` when the mapping changes. The new index is made and filled beside the old one, and the
database answers until it is complete. Delete the old index by hand.

## Testing

`tests/db/search_queue.sql` checks the queue. `tests/e2e/search.mjs` checks the rest against a local Elasticsearch (security on, bound
to 127.0.0.1); run it once with the index and once with `ENGINE=database` and an address that does not answer. Its first lines say how.
