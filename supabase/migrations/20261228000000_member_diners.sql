-- Everyone who signs in has a name that the whole household recognizes, so a clash can say who made the other change.
-- An account can be linked to one of the household's diners, and is then shown by that diner's name. Every adult is.
-- Someone who joined with a tablet code already has a member_name, and may be linked too.
-- Email addresses are no longer sent to anyone who joined with a tablet code.
-- Diners live inside the settings record, so a link to one that no longer exists is simply ignored. An adult's
-- display_name keeps the name they were linked with, so that they still have one then.
alter table public.household_memberships
  add column diner_id text check (diner_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  add column display_name text
    check (display_name is null or (member_name is null and display_name = btrim(display_name) and char_length(display_name) between 1 and 160));
create unique index one_member_per_diner on public.household_memberships (household_id, diner_id);

create function public.household_diner_name(p_household_id uuid, p_diner_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_path_query_first(value, '$.diners[*] ? (@.id == $id).name', jsonb_build_object('id', p_diner_id)) #>> '{}'
  from public.household_records
  where household_id = p_household_id and kind = 'settings' and record_id = 'settings' and p_diner_id is not null;
$$;

-- What one member may see the others called. Names can still come to match, such as when a diner is renamed, so a
-- repeated one is numbered in joining order: "Sam", "Sam (2)". src/session/SharedAccess.tsx follows the same rule. Empty when the viewer is not a member.
create function public.household_member_names(p_household_id uuid, p_viewer_id uuid)
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select base.user_id, case when base.place = 1 then base.name else base.name || ' (' || base.place || ')' end
  from (select plain.user_id, plain.name, row_number() over (partition by lower(btrim(plain.name)) order by plain.joined_at, plain.user_id) as place
  from (select member.user_id, member.joined_at, coalesce(
    public.household_diner_name(p_household_id, member.diner_id),
    member.member_name,
    member.display_name,
    -- Only until that adult next opens the app, which asks for their name first.
    case when viewer.member_name is null then member.email
      when member.role = 'creator' then 'the person who set up this household'
      else 'an adult who hasn’t added their name yet' end
  ) as name
  from public.household_memberships member
  join public.household_memberships viewer on viewer.household_id = member.household_id and viewer.user_id = p_viewer_id
  where member.household_id = p_household_id) plain) base;
$$;

create or replace function public.list_household_members(p_household_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', member.user_id,
      'email', case when requester.member_name is null then member.email end,
      'role', member.role, 'member_name', member.member_name, 'diner_id', member.diner_id,
      'display_name', member.display_name, 'name', named.name
    ) order by member.joined_at, member.user_id), '[]'::jsonb)
    from public.household_memberships member
    join public.household_member_names(p_household_id, p_user_id) named on named.user_id = member.user_id
    where member.household_id = p_household_id
  )
  from public.household_memberships requester
  where requester.household_id = p_household_id and requester.user_id = p_user_id;
$$;

-- Names a member after a diner. Null takes the link away, for someone who has a member_name to go back to.
-- The creator can name anyone. An adult invited by email can name only themselves. Returns an HTTP status.
create function public.name_household_member(p_household_id uuid, p_actor_id uuid, p_user_id uuid, p_diner_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_member_name text;
  chosen text;
begin
  -- One at a time, so that two people cannot take the same name at once.
  perform 1 from public.households where id = p_household_id for update;
  perform 1 from public.household_memberships
  where household_id = p_household_id and user_id = p_actor_id
    and (role = 'creator' or (member_name is null and p_actor_id = p_user_id));
  if not found then return 403; end if;
  select member_name into target_member_name from public.household_memberships
  where household_id = p_household_id and user_id = p_user_id;
  if not found then return 404; end if;
  if p_diner_id is not null then
    chosen := btrim(public.household_diner_name(p_household_id, p_diner_id));
    if chosen is null then return 404; end if;
  else
    chosen := target_member_name;
    if chosen is null then return 400; end if;
  end if;
  if exists (
    select 1 from public.household_memberships other
    join public.household_member_names(p_household_id, p_actor_id) named on named.user_id = other.user_id
    where other.household_id = p_household_id and other.user_id <> p_user_id
      and (other.diner_id = p_diner_id or lower(btrim(named.name)) = lower(chosen))
  ) then return 409; end if;
  update public.household_memberships
  set diner_id = p_diner_id, display_name = case when target_member_name is null then chosen end
  where household_id = p_household_id and user_id = p_user_id;
  return 200;
end;
$$;

revoke all on function public.household_diner_name(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.household_member_names(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.name_household_member(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.name_household_member(uuid, uuid, uuid, text) to service_role;

create or replace function public.read_household_records(
  p_household_id uuid, p_user_id uuid, p_kind text, p_revision bigint default null,
  p_after bigint default 0, p_limit integer default 100
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_revision bigint;
  page jsonb;
  next_cursor bigint;
begin
  if p_kind not in ('settings', 'meal', 'recipe', 'plan', 'slot', 'shopping-item', 'shopping-trip', 'repair', 'outcome', 'leftover-lot') or p_limit < 1 or p_limit > 100 or p_after < 0 then
    return jsonb_build_object('status', 400);
  end if;
  select revision into current_revision from public.households where id = p_household_id for share;
  if not found then return jsonb_build_object('status', 403); end if;
  perform 1 from public.household_memberships where household_id = p_household_id and user_id = p_user_id for share;
  if not found then return jsonb_build_object('status', 403); end if;
  if p_revision is not null and p_revision <> current_revision then return jsonb_build_object('status', 409); end if;

  with people as materialized (select * from public.household_member_names(p_household_id, p_user_id))
  select coalesce(jsonb_agg(jsonb_build_object(
    'seq', seq, 'kind', kind, 'id', record_id, 'planId', plan_id, 'position', position, 'value', value,
    'changedBy', case when changed_name is not null then jsonb_build_object('name', changed_name, 'self', changed_by = p_user_id) end
  ) order by seq), '[]'::jsonb), max(seq)
  into page, next_cursor
  from (
    select record.seq, record.kind, record.record_id, record.plan_id, record.position, record.value, record.changed_by,
      member.name as changed_name
    from public.household_records record
    left join people member on member.user_id = record.changed_by
    where record.household_id = p_household_id and record.kind = p_kind and record.seq > p_after
    order by record.seq limit p_limit
  ) selected;
  if next_cursor is not null and not exists (
    select 1 from public.household_records where household_id = p_household_id and kind = p_kind and seq > next_cursor
  ) then next_cursor := null; end if;
  return jsonb_build_object('status', 200, 'revision', current_revision, 'records', page, 'nextCursor', next_cursor);
end;
$$;
