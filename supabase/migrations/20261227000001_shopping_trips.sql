-- Shopping stays open after it is confirmed. Items can be checked, unchecked, or marked unavailable at any
-- time, and each confirmation is kept as an append-only shopping-trip record. Records also remember who
-- last changed them, so that a conflict can name that person.
alter table public.household_records
  drop constraint household_records_kind_check,
  drop constraint household_records_check,
  add constraint household_records_kind_check check (kind in ('settings', 'meal', 'recipe', 'plan', 'slot', 'shopping-item', 'shopping-trip', 'repair', 'outcome', 'leftover-lot')),
  add constraint household_records_check check ((kind in ('slot', 'shopping-item', 'shopping-trip', 'repair')) = (plan_id is not null and position is not null));
alter table public.household_restore_records
  drop constraint household_restore_records_kind_check,
  drop constraint household_restore_records_check,
  add constraint household_restore_records_kind_check check (kind in ('settings', 'meal', 'recipe', 'plan', 'slot', 'shopping-item', 'shopping-trip', 'repair', 'outcome', 'leftover-lot')),
  add constraint household_restore_records_check check ((kind in ('slot', 'shopping-item', 'shopping-trip', 'repair')) = (plan_id is not null and position is not null));
alter table public.household_records add column changed_by uuid references auth.users(id) on delete set null;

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

  select coalesce(jsonb_agg(jsonb_build_object(
    'seq', seq, 'kind', kind, 'id', record_id, 'planId', plan_id, 'position', position, 'value', value,
    'changedBy', case when changed_name is not null then jsonb_build_object('name', changed_name, 'self', changed_by = p_user_id) end
  ) order by seq), '[]'::jsonb), max(seq)
  into page, next_cursor
  from (
    select record.seq, record.kind, record.record_id, record.plan_id, record.position, record.value, record.changed_by,
      coalesce(member.member_name, member.email) as changed_name
    from public.household_records record
    left join public.household_memberships member on member.household_id = record.household_id and member.user_id = record.changed_by
    where record.household_id = p_household_id and record.kind = p_kind and record.seq > p_after
    order by record.seq limit p_limit
  ) selected;
  if next_cursor is not null and not exists (
    select 1 from public.household_records where household_id = p_household_id and kind = p_kind and seq > next_cursor
  ) then next_cursor := null; end if;
  return jsonb_build_object('status', 200, 'revision', current_revision, 'records', page, 'nextCursor', next_cursor);
end;
$$;

create or replace function public.read_household_effort(
  p_household_id uuid, p_user_id uuid, p_revision bigint, p_pairs jsonb, p_corrections jsonb, p_changes jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_revision bigint;
  totals jsonb;
  prior jsonb;
begin
  if jsonb_typeof(p_pairs) is distinct from 'array' or jsonb_typeof(p_corrections) is distinct from 'array' or jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_pairs) > 100 or jsonb_array_length(p_corrections) > 100 then
    return jsonb_build_object('status', 400);
  end if;
  select revision into current_revision from public.households where id = p_household_id for share;
  if not found then return jsonb_build_object('status', 403); end if;
  perform 1 from public.household_memberships where household_id = p_household_id and user_id = p_user_id for share;
  if not found then return jsonb_build_object('status', 403); end if;
  if p_revision <> current_revision then return jsonb_build_object('status', 409); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'planId', requested->>'planId', 'mealId', requested->>'mealId', 'recipeId', requested->>'recipeId',
    'count', coalesce(total.effort_count, 0)::text, 'sum', coalesce(total.effort_sum, 0)::text,
    'hasRecipe', exists (select 1 from public.household_record_refs ref
      where ref.household_id = p_household_id and ref.source_kind = 'recipe'
        and ref.target_kind = 'meal' and ref.target_id = requested->>'mealId'
        and not exists (select 1 from jsonb_array_elements(p_changes) changed
          where changed->>'kind' = 'recipe' and changed->>'id' = ref.source_id))
      or exists (select 1 from jsonb_array_elements(p_changes) changed
        where changed->>'kind' = 'recipe' and changed->'value'->>'mealId' = requested->>'mealId'),
    'unavailable', exists (select 1 from jsonb_array_elements_text(coalesce(requested->'ingredientLines', '[]'::jsonb)) ingredient
      join public.household_unavailable_lines line on line.household_id = p_household_id
        and line.plan_id = requested->>'planId' and line.normalized_line = ingredient
        and not exists (select 1 from jsonb_array_elements(p_changes) changed
          where changed->>'kind' = 'shopping-item' and changed->>'id' = line.item_id))
      or exists (select 1 from jsonb_array_elements(p_changes) changed
        cross join lateral jsonb_array_elements_text(coalesce(changed->'value'->'sourceLines', '[]'::jsonb)) source_line
        join jsonb_array_elements_text(coalesce(requested->'ingredientLines', '[]'::jsonb)) ingredient
          on public.normalized_ingredient_line(source_line) = ingredient
        where changed->>'kind' = 'shopping-item' and changed->>'planId' = requested->>'planId'
          and changed->'value'->>'availability' = 'unavailable')
  )), '[]'::jsonb) into totals
  from jsonb_array_elements(p_pairs) requested
  left join public.household_effort_totals total on total.household_id = p_household_id
    and total.meal_id = requested->>'mealId' and total.recipe_id = coalesce(requested->>'recipeId', '');
  select coalesce(jsonb_agg(jsonb_build_object(
    'outcomeId', contribution.outcome_id, 'mealId', contribution.meal_id,
    'recipeId', nullif(contribution.recipe_id, ''), 'minutes', contribution.minutes,
    'active', contribution.active
  )), '[]'::jsonb) into prior
  from jsonb_array_elements_text(p_corrections) requested
  join public.household_effort_contributions contribution on contribution.household_id = p_household_id
    and contribution.outcome_id = requested;
  return jsonb_build_object('status', 200, 'totals', totals, 'contributions', prior);
end;
$$;

create or replace function public.write_household_records(
  p_household_id uuid, p_user_id uuid, p_expected_revision bigint,
  p_key text, p_digest text, p_changes jsonb, p_refs jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  current_revision bigint;
  replay record;
  changed jsonb;
  reference jsonb;
  previous_value jsonb;
  previous_plan_id text;
  previous_position integer;
  prior_effort record;
  selected_slot jsonb;
  guard_result jsonb;
begin
  select revision into current_revision from public.households where id = p_household_id for update;
  if not found then return jsonb_build_object('status', 403); end if;
  perform 1 from public.household_memberships where household_id = p_household_id and user_id = p_user_id for share;
  if not found then return jsonb_build_object('status', 403); end if;
  select payload_digest, revision into replay from public.household_record_requests
  where household_id = p_household_id and actor_id = p_user_id and operation = 'upsert' and request_key = p_key;
  if found then
    if replay.payload_digest = p_digest then return jsonb_build_object('status', 200, 'revision', replay.revision); end if;
    return jsonb_build_object('status', 409);
  end if;
  if p_expected_revision is null or current_revision <> p_expected_revision then return jsonb_build_object('status', 409); end if;
  if p_key is null or length(p_key) not between 1 and 128 or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(p_changes) is distinct from 'array' then
    return jsonb_build_object('status', 400);
  end if;
  if jsonb_array_length(p_changes) not between 1 and 100 then
    return jsonb_build_object('status', 400);
  end if;
  if octet_length(p_changes::text) > 262144 then return jsonb_build_object('status', 413); end if;
  if jsonb_typeof(p_refs) is distinct from 'array' then return jsonb_build_object('status', 400); end if;
  if exists (
    select 1 from jsonb_array_elements(p_changes) entry
    group by entry->>'kind', entry->>'id' having count(*) > 1
  ) then return jsonb_build_object('status', 400); end if;

  for changed in select value from jsonb_array_elements(p_changes) with ordinality as entry(value, ordinal) order by ordinal loop
    if changed->>'kind' is null or changed->>'kind' not in ('settings', 'meal', 'recipe', 'plan', 'slot', 'shopping-item', 'shopping-trip', 'repair', 'outcome', 'leftover-lot')
      or changed->>'id' is null or changed->>'id' !~ '^[A-Za-z0-9_-]{1,128}$'
      or jsonb_typeof(changed->'value') is distinct from 'object'
      or changed->'value'->>'id' is distinct from changed->>'id' and changed->>'kind' <> 'settings'
      or (changed->>'kind' in ('slot', 'shopping-item', 'shopping-trip', 'repair')) <> (changed ? 'planId' and changed ? 'position') then
      return jsonb_build_object('status', 400);
    end if;
    if octet_length((changed->'value')::text) > 32768 then return jsonb_build_object('status', 413); end if;
    if changed->>'kind' in ('slot', 'shopping-item', 'shopping-trip', 'repair') then
      if changed->>'planId' !~ '^[A-Za-z0-9_-]{1,128}$'
        or jsonb_typeof(changed->'position') is distinct from 'number'
        or changed->>'position' !~ '^[0-9]{1,10}$' then return jsonb_build_object('status', 400); end if;
      if (changed->>'position')::bigint > 2147483647 then return jsonb_build_object('status', 400); end if;
    end if;
    -- A list confirmed before trips existed is itself the record of that confirmation. Keep a copy before changing it.
    if changed->>'kind' = 'shopping-item' and exists (
      select 1 from public.household_records parent where parent.household_id = p_household_id
        and parent.kind = 'plan' and parent.record_id = changed->>'planId' and parent.value->'shopping' ? 'confirmedAt'
    ) and not exists (
      select 1 from public.household_records trip where trip.household_id = p_household_id
        and trip.kind = 'shopping-trip' and trip.plan_id = changed->>'planId'
    ) and not exists (
      select 1 from jsonb_array_elements(p_changes) trip
      where trip->>'kind' = 'shopping-trip' and trip->>'planId' = changed->>'planId'
    ) then return jsonb_build_object('status', 409); end if;
    select value, plan_id, position into previous_value, previous_plan_id, previous_position from public.household_records
    where household_id = p_household_id and kind = changed->>'kind' and record_id = changed->>'id';
    if found then
      if changed->>'kind' in ('outcome', 'repair', 'shopping-trip')
        or (changed->>'kind' = 'shopping-item'
          and (previous_value - 'availability' - 'perishable') is distinct from ((changed->'value') - 'availability' - 'perishable'))
        or (changed->>'kind' = 'plan' and previous_value ? 'shopping'
          and previous_value->'shopping' is distinct from changed->'value'->'shopping')
        or (changed->>'kind' = 'plan' and previous_value->>'confirmed' = 'true'
          and (changed->'value'->>'confirmed' is distinct from 'true'
            or (previous_value - 'shopping') is distinct from ((changed->'value') - 'shopping')))
        or (changed->>'kind' in ('slot', 'shopping-item', 'shopping-trip', 'repair')
          and (previous_plan_id is distinct from changed->>'planId'
            or previous_position is distinct from (changed->>'position')::integer))
        or (changed->>'kind' = 'slot' and previous_value ? 'dinnerReadyAt'
          and previous_value->>'dinnerReadyAt' is distinct from changed->'value'->>'dinnerReadyAt')
        or (changed->>'kind' = 'slot' and previous_value->>'date' is distinct from changed->'value'->>'date'
          and exists (select 1 from public.household_records parent
            where parent.household_id = p_household_id and parent.kind = 'plan'
              and parent.record_id = previous_plan_id and parent.value->>'confirmed' = 'true')) then
        return jsonb_build_object('status', 409);
      end if;
    end if;
  end loop;

  guard_result := public.check_household_record_changes(p_household_id, p_user_id, current_revision, p_changes);
  if guard_result->>'status' <> '200' then return guard_result; end if;

  for changed in select value from jsonb_array_elements(p_changes) with ordinality as entry(value, ordinal) order by ordinal loop
    insert into public.household_records (household_id, kind, record_id, plan_id, position, value, changed_by)
    values (p_household_id, changed->>'kind', changed->>'id', changed->>'planId', (changed->>'position')::integer, changed->'value', p_user_id)
    on conflict (household_id, kind, record_id) do update
      set plan_id = excluded.plan_id, position = excluded.position, value = excluded.value, changed_by = excluded.changed_by;
    delete from public.household_record_refs
    where household_id = p_household_id and source_kind = changed->>'kind' and source_id = changed->>'id';
  end loop;
  for reference in select value from jsonb_array_elements(p_refs) with ordinality as entry(value, ordinal) order by ordinal loop
    insert into public.household_record_refs (household_id, source_kind, source_id, target_kind, target_id)
    values (p_household_id, reference->>'sourceKind', reference->>'sourceId', reference->>'targetKind', reference->>'targetId')
    on conflict do nothing;
  end loop;
  for changed in select value from jsonb_array_elements(p_changes) as entry(value) where value->>'kind' = 'meal' loop
    insert into public.household_record_refs (household_id, source_kind, source_id, target_kind, target_id)
    select p_household_id, 'meal', changed->>'id', 'recipe', recipe_id
    from jsonb_array_elements_text(coalesce(changed->'value'->'recipeIds', '[]'::jsonb)) recipe_id
    on conflict do nothing;
  end loop;
  for changed in select value from jsonb_array_elements(p_changes) as entry(value) where value->>'kind' = 'slot' loop
    if changed->'value' ? 'leftoverFromSlotId' then
      insert into public.household_record_refs (household_id, source_kind, source_id, target_kind, target_id)
      values (p_household_id, 'slot', changed->>'id', 'slot', changed->'value'->>'leftoverFromSlotId')
      on conflict do nothing;
    end if;
    insert into public.household_record_refs (household_id, source_kind, source_id, target_kind, target_id)
    select p_household_id, 'slot', changed->>'id', 'leftover-lot', lot_id
    from jsonb_array_elements_text(coalesce(changed->'value'->'leftoverLotIds', '[]'::jsonb)) lot_id
    on conflict do nothing;
  end loop;

  for changed in select value from jsonb_array_elements(p_changes) with ordinality as entry(value, ordinal) order by ordinal loop
    if changed->>'kind' <> 'shopping-item' then continue; end if;
    delete from public.household_unavailable_lines
    where household_id = p_household_id and plan_id = changed->>'planId' and item_id = changed->>'id';
    if changed->'value'->>'availability' = 'unavailable' then
      insert into public.household_unavailable_lines (household_id, plan_id, item_id, normalized_line)
      select p_household_id, changed->>'planId', changed->>'id', public.normalized_ingredient_line(source_line)
      from jsonb_array_elements_text(changed->'value'->'sourceLines') source_line
      on conflict do nothing;
    end if;
  end loop;

  for changed in select value from jsonb_array_elements(p_changes) with ordinality as entry(value, ordinal) order by ordinal loop
    if changed->>'kind' <> 'outcome' then continue; end if;
    if changed->'value' ? 'correctionOfOutcomeId' then
      update public.household_effort_contributions set active = false
      where household_id = p_household_id and outcome_id = changed->'value'->>'correctionOfOutcomeId' and active
      returning meal_id, recipe_id, minutes into prior_effort;
      if found then
        update public.household_effort_totals
        set effort_count = effort_count - 1, effort_sum = effort_sum - prior_effort.minutes
        where household_id = p_household_id and meal_id = prior_effort.meal_id and recipe_id = prior_effort.recipe_id;
      end if;
    end if;
    select value into selected_slot from public.household_records
    where household_id = p_household_id and kind = 'slot' and record_id = changed->'value'->>'planSlotId';
    if changed->'value' ? 'mealId' and changed->'value' ? 'activeEffortMinutes'
      and coalesce(changed->'value'->>'leftoverServing', 'false') <> 'true'
      and not (coalesce(selected_slot ? 'leftoverFromSlotId', false)
        or coalesce(jsonb_array_length(coalesce(selected_slot->'leftoverLotIds', '[]'::jsonb)), 0) > 0) then
      insert into public.household_effort_contributions (household_id, outcome_id, meal_id, recipe_id, minutes)
      values (p_household_id, changed->>'id', changed->'value'->>'mealId', coalesce(changed->'value'->>'recipeId', ''), (changed->'value'->>'activeEffortMinutes')::integer);
      insert into public.household_effort_totals (household_id, meal_id, recipe_id, effort_count, effort_sum)
      values (p_household_id, changed->'value'->>'mealId', coalesce(changed->'value'->>'recipeId', ''), 1, (changed->'value'->>'activeEffortMinutes')::integer)
      on conflict (household_id, meal_id, recipe_id) do update
        set effort_count = public.household_effort_totals.effort_count + 1,
            effort_sum = public.household_effort_totals.effort_sum + excluded.effort_sum;
    end if;
  end loop;

  update public.households set revision = revision + 1 where id = p_household_id returning revision into current_revision;
  insert into public.household_record_requests (household_id, actor_id, operation, request_key, payload_digest, revision)
  values (p_household_id, p_user_id, 'upsert', p_key, p_digest, current_revision);
  return jsonb_build_object('status', 200, 'revision', current_revision);
end;
$$;
