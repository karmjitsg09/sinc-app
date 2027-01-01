-- The search queue: every change of a post, update or profile is queued once, taken with its text, and only the server
-- can reach it. Also the photos of an update after the first.
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','alice@example.test','{}',now(),now());
update public.profiles set community_terms_accepted_at = now(), name = 'Alice Search' where id = '00000000-0000-0000-0000-0000000000a1';
delete from app_private.search_queue;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}',true);
insert into public.posts (id, user_id, content, domain, code_snippet, code_language, post_type) values
 ('66666666-6666-6666-6666-666666666661','00000000-0000-0000-0000-0000000000a1','first words','tech','let a = 1','rust','code'),
 ('66666666-6666-6666-6666-666666666662','00000000-0000-0000-0000-0000000000a1','short life','tech',null,null,'text');
update public.posts set content = 'second words' where id = '66666666-6666-6666-6666-666666666661';
delete from public.posts where id = '66666666-6666-6666-6666-666666666662';

do $$
declare denied boolean; v_sql text;
begin
  foreach v_sql in array array['select * from public.search_queue_take(1)', 'select public.search_queue_finish(''[]'')', 'select public.search_queue_everything()', 'select * from public.search_queue_state()', 'select * from app_private.search_queue'] loop
    denied := false;
    begin execute v_sql; exception when insufficient_privilege then denied := true; end;
    assert denied, 'a member cannot run: ' || v_sql;
  end loop;

  -- Photos: up to nine more, in the folder of this update, and only for pictures.
  insert into public.updates (id, user_id, category_id, media_url, more_media, media_type) values ('77777777-7777-7777-7777-777777777771','00000000-0000-0000-0000-0000000000a1','tech',
    'updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777771/1.jpg', array['updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777771/2.jpg'], 'image');
  update public.updates set more_media = '{}' where id = '77777777-7777-7777-7777-777777777771';
  assert (select cardinality(more_media) = 1 from public.updates where id = '77777777-7777-7777-7777-777777777771'), 'the photos of a published update stay as they are';
  denied := false;
  begin
    insert into public.updates (id, user_id, category_id, media_url, more_media, media_type) values ('77777777-7777-7777-7777-777777777772','00000000-0000-0000-0000-0000000000a1','tech',
      'updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777772/1.jpg', array['updates/00000000-0000-0000-0000-0000000000b2/77777777-7777-7777-7777-777777777772/2.jpg'], 'image');
  exception when insufficient_privilege then denied := true; end;
  assert denied, 'a later photo cannot be somebody else''s';
  denied := false;
  begin
    insert into public.updates (id, user_id, category_id, content, more_media, media_type) values ('77777777-7777-7777-7777-777777777773','00000000-0000-0000-0000-0000000000a1','tech','words',
      array['updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777773/2.jpg'], 'none');
  exception when check_violation then denied := true; end;
  assert denied, 'more photos need a first one';
  denied := false;
  begin
    insert into public.updates (id, user_id, category_id, media_url, more_media, media_type) select '77777777-7777-7777-7777-777777777774','00000000-0000-0000-0000-0000000000a1','tech',
      'updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777774/1.jpg', array_agg('updates/00000000-0000-0000-0000-0000000000a1/77777777-7777-7777-7777-777777777774/' || n || '.jpg'), 'image' from generate_series(2, 11) n;
  exception when check_violation then denied := true; end;
  assert denied, 'ten photos at most';
end $$;

reset role;
do $$
declare v_items jsonb; v_item jsonb;
begin
  select jsonb_object_agg(item_type || ':' || item_id, to_jsonb(t)) into v_items from public.search_queue_take(200) t;
  v_item := v_items -> 'post:66666666-6666-6666-6666-666666666661';
  assert v_item -> 'document' ->> 'text' = 'second words' and v_item -> 'document' ->> 'code_language' = 'rust' and v_item -> 'document' ->> 'author_name' = 'Alice Search', 'a change carries the text of now: ' || v_item::text;
  assert v_items ? 'post:66666666-6666-6666-6666-666666666662' and v_items -> 'post:66666666-6666-6666-6666-666666666662' ->> 'document' is null, 'what was deleted comes without a text';
  assert v_items ? 'update:77777777-7777-7777-7777-777777777771', 'updates are queued';
  assert (select count(*) = 0 from public.search_queue_take(200)), 'what was taken is not handed out again at once';

  -- Done, failed, and changed again while it was being sent.
  perform public.search_queue_finish(jsonb_build_array(v_items -> 'update:77777777-7777-7777-7777-777777777771', (v_items -> 'post:66666666-6666-6666-6666-666666666662') || '{"error":"the index said no"}'));
  assert not exists (select 1 from app_private.search_queue where item_type = 'update'), 'what is done leaves the queue';
  assert (select waiting = 2 and failing = 1 and last_error = 'the index said no' from public.search_queue_state()), 'what failed stays, with the reason';
  update public.posts set content = 'third words' where id = '66666666-6666-6666-6666-666666666661';
  perform public.search_queue_finish(jsonb_build_array(v_item));
  assert exists (select 1 from app_private.search_queue where item_id = '66666666-6666-6666-6666-666666666661'), 'a newer change is not lost when the older one is done';
  assert (select document ->> 'text' = 'third words' from public.search_queue_take(200) where item_id = '66666666-6666-6666-6666-666666666661'), 'and is handed out at once';

  -- Counting a view or a like changes nothing that is searched; a new name does, for everything the person wrote.
  delete from app_private.search_queue;
  update public.profiles set updated_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
  assert not exists (select 1 from app_private.search_queue), 'only what is searched is queued';
  update public.profiles set name = 'Alice Renamed' where id = '00000000-0000-0000-0000-0000000000a1';
  assert (select count(*) = 3 from app_private.search_queue), 'a new name queues the person, their posts and their updates';
  delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
  assert (select count(*) = 3 and count(document) = 0 from public.search_queue_take(200)), 'a deleted account leaves nothing in the index';
  assert public.search_queue_everything() >= 0;
end $$;
rollback;
