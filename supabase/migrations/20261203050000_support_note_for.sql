-- A note on a support conversation can be for a teammate: a question, a
-- comment or a request. The person gets a notice, the conversation shows who
-- it is waiting on, and the note can carry a task on that person's task list.
-- It is answered when the person adds a note of their own on the conversation,
-- when the task is done, or when either person marks it answered.

alter table public.support_messages
  add column for_profile_id uuid references public.profiles(id) on delete set null,
  add column task_id        uuid references public.tasks(id) on delete set null,
  add column answered_at    timestamptz,
  add column answered_by    uuid references public.profiles(id) on delete set null;
alter table public.support_messages add constraint support_messages_for_note_only
  check (direction = 'note' or (for_profile_id is null and task_id is null and answered_at is null and answered_by is null));
create index support_messages_waiting_idx on public.support_messages (company_id, conversation_id)
  where for_profile_id is not null and answered_at is null;
create index support_messages_for_idx on public.support_messages (for_profile_id) where for_profile_id is not null;
create index support_messages_task_idx on public.support_messages (task_id) where task_id is not null;
create index support_messages_answered_by_idx on public.support_messages (answered_by) where answered_by is not null;

-- A task can point back at the conversation it came from.
alter table public.tasks add column support_conversation_id uuid references public.support_conversations(id) on delete set null;
create index tasks_support_conversation_idx on public.tasks (support_conversation_id) where support_conversation_id is not null;

-- Two more kinds of notice.
alter table public.notices drop constraint notices_kind_check;
alter table public.notices add constraint notices_kind_check
  check (kind in ('task.assigned', 'date.changed', 'queue.at_risk', 'makeup.booked', 'makeup.upcoming', 'support.note', 'support.answered'));
alter table public.notice_mutes drop constraint notice_mutes_kind_check;
alter table public.notice_mutes add constraint notice_mutes_kind_check
  check (kind in ('task.assigned', 'date.changed', 'queue.at_risk', 'makeup.booked', 'makeup.upcoming', 'support.note', 'support.answered'));

-- A plain note written by hand names nobody: naming a person goes through
-- support_note_for, which checks who can be named.
drop policy support_messages_insert on public.support_messages;
create policy support_messages_insert on public.support_messages for insert to authenticated
  with check (
    company_id = (select private.current_company_id()) and (select private.is_staff())
    and direction = 'note' and author_id = (select auth.uid())
    and for_profile_id is null and task_id is null and answered_at is null and answered_by is null
    and exists (select 1 from public.support_conversations c
                where c.id = conversation_id and c.company_id = support_messages.company_id)
  );

-- A task that came from a conversation opens the conversation from its notice.
create or replace function private.notice_task_assigned()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and new.status not in ('done', 'cancelled')
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id) then
    perform private.notify(new.company_id, new.assignee_id, 'task.assigned', new.title,
      case when new.due_on is not null then 'Due ' || to_char(new.due_on, 'Dy Mon DD') end,
      case when new.support_conversation_id is not null then '/support/' || new.support_conversation_id
           when new.job_id is not null then '/jobs/' || new.job_id else '/tasks' end);
  end if;
  return new;
end;
$$;

-- Writes a note for a teammate, with a task when asked. The person named must
-- be an active member of the desk (owner, admin, office or support).
create or replace function public.support_note_for(
  p_conversation uuid, p_for uuid, p_body text, p_task boolean default false, p_due date default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := private.current_company_id();
  v_me      uuid := auth.uid();
  v_subject text;
  v_name    text;
  v_task    uuid;
  v_note    uuid;
  v_body    text := btrim(coalesce(p_body, ''));
begin
  if v_me is null or not private.is_staff() then
    raise exception 'only the desk writes notes';
  end if;
  select c.subject into v_subject from public.support_conversations c
  where c.id = p_conversation and c.company_id = v_company;
  if not found then
    raise exception 'that conversation was not found';
  end if;
  if length(v_body) < 1 or length(v_body) > 5000 then
    raise exception 'a note is 1 to 5000 characters';
  end if;
  if not exists (
    select 1 from public.profiles p
    join public.profile_roles r on r.profile_id = p.id and r.company_id = p.company_id
    where p.id = p_for and p.company_id = v_company and p.active
      and r.role in ('owner', 'admin', 'office', 'support')
  ) then
    raise exception 'that person cannot be named on a note';
  end if;
  select coalesce(nullif(btrim(p.full_name), ''), 'A teammate') into v_name from public.profiles p where p.id = v_me;

  if p_task then
    insert into public.tasks (company_id, title, notes, assignee_id, due_on, created_by, support_conversation_id)
    values (v_company, left(regexp_replace(v_body, '\s+', ' ', 'g'), 200),
            left('From a support conversation: ' || coalesce(nullif(btrim(v_subject), ''), '(no subject)'), 2000),
            p_for, p_due, v_me, p_conversation)
    returning id into v_task;
  end if;

  insert into public.support_messages (company_id, conversation_id, direction, author_id, body_text, for_profile_id, task_id)
  values (v_company, p_conversation, 'note', v_me, v_body, p_for, v_task)
  returning id into v_note;

  -- With a task, the task's own notice tells the person.
  if v_task is null then
    perform private.notify(v_company, p_for, 'support.note',
      v_name || ' left you a note on "' || coalesce(nullif(btrim(v_subject), ''), '(no subject)') || '"',
      regexp_replace(v_body, '\s+', ' ', 'g'), '/support/' || p_conversation);
  end if;
  return v_note;
end;
$$;
revoke all on function public.support_note_for(uuid, uuid, text, boolean, date) from public, anon;
grant execute on function public.support_note_for(uuid, uuid, text, boolean, date) to authenticated;

-- Marks waiting notes answered and tells the people who asked.
create or replace function private.support_notes_answered(p_ids uuid[], p_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r      record;
  v_name text;
begin
  select coalesce(nullif(btrim(p.full_name), ''), 'A teammate') into v_name from public.profiles p where p.id = p_by;
  for r in
    update public.support_messages m set answered_at = now(), answered_by = p_by
    where m.id = any (p_ids) and m.for_profile_id is not null and m.answered_at is null
    returning m.company_id, m.conversation_id, m.author_id
  loop
    perform private.notify(r.company_id, r.author_id, 'support.answered',
      coalesce(v_name, 'A teammate') || ' answered your note on "' ||
        coalesce((select nullif(btrim(c.subject), '') from public.support_conversations c where c.id = r.conversation_id), '(no subject)') || '"',
      null, '/support/' || r.conversation_id);
  end loop;
end;
$$;
revoke all on function private.support_notes_answered(uuid[], uuid) from public;

-- 1. The person named adds a note of their own on the conversation.
create or replace function private.support_note_answers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'note' and new.author_id is not null then
    perform private.support_notes_answered(
      (select array_agg(m.id) from public.support_messages m
       where m.conversation_id = new.conversation_id and m.id <> new.id
         and m.for_profile_id = new.author_id and m.answered_at is null),
      new.author_id);
  end if;
  return new;
end;
$$;
revoke all on function private.support_note_answers() from public;
create trigger support_messages_answers after insert on public.support_messages
  for each row execute function private.support_note_answers();

-- 2. The task that came with the note is done.
create or replace function private.support_task_answers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.support_conversation_id is not null then
    perform private.support_notes_answered(
      (select array_agg(m.id) from public.support_messages m where m.task_id = new.id and m.answered_at is null),
      coalesce(new.completed_by, auth.uid(), new.assignee_id));
  end if;
  return new;
end;
$$;
revoke all on function private.support_task_answers() from public;
create trigger tasks_support_answers after update of status on public.tasks
  for each row execute function private.support_task_answers();

-- 3. Anyone on the desk marks it answered by hand.
create or replace function public.support_note_answered(p_message uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_staff() or not exists (
    select 1 from public.support_messages m
    where m.id = p_message and m.company_id = private.current_company_id() and m.for_profile_id is not null
  ) then
    raise exception 'that note was not found';
  end if;
  perform private.support_notes_answered(array[p_message], auth.uid());
end;
$$;
revoke all on function public.support_note_answered(uuid) from public, anon;
grant execute on function public.support_note_answered(uuid) to authenticated;
