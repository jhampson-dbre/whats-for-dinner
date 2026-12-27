-- A named member signs in only with tablet codes, through a hidden account with an undeliverable email.
alter table public.household_memberships add column member_name text
  check (member_name is null or (role = 'member' and member_name = btrim(member_name) and char_length(member_name) between 1 and 40));

create or replace function public.list_household_members(p_household_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', member.user_id, 'email', member.email, 'role', member.role, 'member_name', member.member_name
    ) order by member.joined_at, member.user_id), '[]'::jsonb)
    from public.household_memberships member
    where member.household_id = p_household_id
  )
  where exists (
    select 1 from public.household_memberships requester
    where requester.household_id = p_household_id and requester.user_id = p_user_id
  );
$$;

create function public.redeem_tablet_code(p_token_hash text)
returns table (user_id uuid, email text)
language sql
security definer
set search_path = ''
as $$
  update public.household_invitations invitation
  set used_at = now()
  from public.household_memberships member
  where invitation.token_hash = p_token_hash
    and invitation.role = 'member'
    and invitation.expires_at > now()
    and invitation.used_at is null
    and invitation.revoked_at is null
    and member.household_id = invitation.household_id
    and member.email = invitation.email
    and member.role = 'member'
    and member.member_name is not null
  returning member.user_id, member.email;
$$;

revoke all on function public.redeem_tablet_code(text) from public, anon, authenticated;
grant execute on function public.redeem_tablet_code(text) to service_role;
