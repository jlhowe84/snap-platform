-- The name on the team photo and the sponsor: one value, two places.
--
-- Josh, 2026-12-08: the league's coordinator should be able to say, on the
-- picture day schedule in the portal, how each team's name is to appear on
-- its composite, and that name and the sponsor must be the same thing the
-- Teams board shows whoever builds the composite.
--
-- The schedule's teams (public.teams) and the board's teams
-- (public.job_comp_teams) are filed by different names: the schedule keeps
-- "Team 1" in division "8U", Captura and the folders say "8U - Team 1". So a
-- board team is linked to its schedule team once, by name, and from then on
-- the two columns are kept the same by triggers, whoever saves, and whatever
-- path the save came by (portal, board, roster import, the office).

alter table public.teams
  add column graphic_name    text check (char_length(graphic_name) <= 200),
  -- Set while the team's composite is marked done: the coordinator may no
  -- longer change the name or the sponsor; the office still may.
  add column names_locked_at timestamptz;

alter table public.job_comp_teams
  add column team_id uuid references public.teams(id) on delete set null;
create unique index job_comp_teams_team_key on public.job_comp_teams (team_id) where team_id is not null;

-- "8U - Team 1", "8u team 1" and "8U-Team 1" are one name.
create or replace function private.team_key(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '', 'g')
$$;
revoke all on function private.team_key(text) from public;

/**
 * The schedule team a board team is named after, or null. The full name
 * ("Division - Team", with or without the coach behind it) is tried first; a
 * bare team name counts only when exactly one team of the job has it, so
 * "AA" in three divisions is never guessed at. A schedule team already
 * linked to another board team is not offered again.
 */
create or replace function private.schedule_team_for(p_job uuid, p_name text, p_self uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  with free as (
    select t.id, t.name, t.division, t.coach_name
    from public.teams t
    where t.job_id = p_job
      and private.team_key(p_name) <> ''
      and not exists (select 1 from public.job_comp_teams c where c.team_id = t.id and c.id is distinct from p_self)
  ),
  full_name as (
    select id from free
    where division is not null and private.team_key(p_name) in (
      private.team_key(division || name),
      private.team_key(division || name || coalesce(coach_name, '')),
      private.team_key(division || name || regexp_replace(coalesce(coach_name, ''), '^\s*coach\s+', '', 'i'))
    )
  ),
  bare as (
    select id from free where private.team_key(name) = private.team_key(p_name)
  )
  select case
    when (select count(*) from full_name) = 1 then (select id from full_name)
    when (select count(*) from full_name) = 0 and (select count(*) from bare) = 1 then (select id from bare)
  end
$$;
revoke all on function private.schedule_team_for(uuid, text, uuid) from public;

-- Board side, before the row is written: link it if it is not linked, and at
-- the moment of linking take what the schedule already says.
create or replace function private.comp_team_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams%rowtype;
begin
  if new.team_id is null then
    new.team_id := private.schedule_team_for(new.job_id, new.name, new.id);
  end if;
  if new.team_id is not null and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) then
    select * into v_team from public.teams where id = new.team_id and job_id = new.job_id;
    if not found then
      new.team_id := null;
    else
      new.graphic_name := coalesce(nullif(btrim(v_team.graphic_name), ''), new.graphic_name);
      new.sponsors     := coalesce(nullif(btrim(v_team.sponsor), ''), new.sponsors);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.comp_team_link() from public;
create trigger job_comp_teams_link before insert or update on public.job_comp_teams
  for each row execute function private.comp_team_link();

-- Board side, after: the schedule team carries the same name and sponsor, and
-- is locked for the coordinator while the composite is marked done.
create or replace function private.comp_team_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.team_id is not null and (tg_op = 'DELETE' or old.team_id is distinct from new.team_id) then
    update public.teams set names_locked_at = null where id = old.team_id and names_locked_at is not null;
  end if;
  if tg_op <> 'DELETE' and new.team_id is not null then
    update public.teams
       set graphic_name = new.graphic_name, sponsor = new.sponsors, names_locked_at = new.done_at
     where id = new.team_id
       and (graphic_name, sponsor, names_locked_at) is distinct from (new.graphic_name, new.sponsors, new.done_at);
  end if;
  return null;
end;
$$;
revoke all on function private.comp_team_push() from public;
create trigger job_comp_teams_push after insert or update or delete on public.job_comp_teams
  for each row execute function private.comp_team_push();

-- Schedule side, after: the board team carries the same name and sponsor. A
-- team that is new, renamed or moved to another division may now be the one
-- a board team was waiting for.
create or replace function private.schedule_team_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.job_comp_teams
     set graphic_name = new.graphic_name, sponsors = new.sponsor
   where team_id = new.id
     and (graphic_name, sponsors) is distinct from (new.graphic_name, new.sponsor);
  if tg_op = 'INSERT' or (old.name, old.division, old.coach_name) is distinct from (new.name, new.division, new.coach_name) then
    if not exists (select 1 from public.job_comp_teams where team_id = new.id) then
      -- Touching the unlinked rows lets each look for its team again.
      update public.job_comp_teams set team_id = null where job_id = new.job_id and team_id is null;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.schedule_team_push() from public;
create trigger teams_names_push after insert or update on public.teams
  for each row execute function private.schedule_team_push();

-- What a coordinator may change on a team. As before, only the named columns
-- (now with the name on the team photo); and neither that name nor the
-- sponsor once the composite is done. The office and the server are not
-- limited, and neither is a change the triggers above make on someone's
-- behalf (a desk person ticking a team done sets the lock).
create or replace function private.limit_team_update()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_allowed text[] := array['name', 'division', 'sport', 'coach_name', 'sponsor', 'graphic_name', 'player_count'];
begin
  if auth.uid() is null or private.can_edit_ops() or pg_trigger_depth() > 1 then
    return new;
  end if;
  if (to_jsonb(new) - v_allowed - 'updated_at') is distinct from (to_jsonb(old) - v_allowed - 'updated_at') then
    raise exception 'coordinators may change only: %', array_to_string(v_allowed, ', ');
  end if;
  if old.names_locked_at is not null and (new.graphic_name, new.sponsor) is distinct from (old.graphic_name, old.sponsor) then
    raise exception 'team photo names are locked: the composite for this team is finished';
  end if;
  return new;
end;
$$;
revoke all on function private.limit_team_update() from public;
drop trigger teams_coord_limit on public.teams;
create trigger teams_coord_limit before update on public.teams
  for each row execute function private.limit_team_update();

-- A coordinator adding a team cannot hand it a lock.
drop policy teams_insert_coord on public.teams;
create policy teams_insert_coord on public.teams for insert to authenticated
  with check ((select private.is_job_coordinator(job_id)) and company_id = (select private.current_company_id())
              and source = 'coordinator' and names_locked_at is null);

-- Boards that exist already: link each team, which carries the names across
-- and sets the lock on the ones already done.
update public.job_comp_teams set team_id = null where team_id is null;
