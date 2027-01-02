-- The progress updates of a profile entry: their status, and that they go with the entry, however it is deleted.
begin;
--include admin_setup.inc
create function pg_temp.left_of(p_id text) returns bigint language sql as $$ select count(*) from public.profile_item_updates where item_id = p_id $$;
set local role authenticated;
do $$
declare
  kind text[];
  kinds text[][] := array[
    ['project', 'profile_projects', 'title', '''A'''], ['experience', 'profile_experience', 'company, role', '''A'', ''B'''],
    ['education', 'profile_education', 'institution', '''A'''], ['certification', 'profile_certifications', 'issuer, name', '''A'', ''B'''],
    ['achievement', 'profile_achievements', 'title', '''A''']];
  gone uuid; kept uuid;
begin
  perform pg_temp.login('member');
  foreach kind slice 1 in array kinds loop
    gone := gen_random_uuid(); kept := gen_random_uuid();
    execute format('insert into public.%I (id, user_id, %s) select id, auth.uid(), %s from unnest(array[$1, $2]) id', kind[2], kind[3], kind[4]) using gone, kept;
    insert into public.profile_item_updates (user_id, item_type, item_id, content)
      values (auth.uid(), kind[1], gone, 'One'), (auth.uid(), kind[1], gone, 'Two'), (auth.uid(), kind[1], kept, 'Other entry');
    execute format('delete from public.%I where id = $1', kind[2]) using gone;
    assert pg_temp.left_of(gone::text) = 0, kind[1] || ': its updates are gone';
    assert pg_temp.left_of(kept::text) = 1, kind[1] || ': those of another entry stay';
    -- Changing an entry is not deleting it.
    execute format('update public.%I set user_id = user_id where id = $1', kind[2]) using kept;
    assert pg_temp.left_of(kept::text) = 1, kind[1] || ': an edit keeps them';
  end loop;

  -- The status is one of four.
  begin
    insert into public.profile_item_updates (user_id, item_type, item_id, content, status) values (auth.uid(), 'achievement', kept, 'x', 'Anything');
    raise exception 'an unknown status was stored';
  exception when check_violation then null; end;
  assert (select status = 'In Progress' and updated_at is not null from public.profile_item_updates where item_id = kept::text), 'without a status';

  -- Someone else cannot take an entry or its updates away.
  insert into public.profile_projects (id, user_id, title) values ('66666666-6666-6666-6666-666666666601', auth.uid(), 'Mine');
  insert into public.profile_item_updates (user_id, item_type, item_id, content) values (auth.uid(), 'project', '66666666-6666-6666-6666-666666666601', 'Mine');
end $$;
do $$ begin
  perform pg_temp.login('member2');
  delete from public.profile_projects where id = '66666666-6666-6666-6666-666666666601';
end $$;
reset role;
do $$ begin
  assert pg_temp.left_of('66666666-6666-6666-6666-666666666601') = 1, 'another member changes nothing';
  -- The server and the database itself, for example when an account is deleted.
  delete from public.profile_projects where id = '66666666-6666-6666-6666-666666666601';
  assert pg_temp.left_of('66666666-6666-6666-6666-666666666601') = 0, 'deleted by the server';
end $$;
rollback;
