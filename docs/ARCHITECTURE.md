# Architecture (Phase 0)

## Stack

Next.js 16 (App Router) on Vercel, Supabase Postgres (project `snap-platform`,
us-east-1), Supabase Auth (Google for the office, email for crew), Tailwind v4.

## Tenancy and access

Every business table carries `company_id`. A person's profile belongs to one
company and holds one or more roles in `profile_roles`:

| Role | Sees |
| --- | --- |
| owner | everything, and is the only role that can grant owner or admin |
| admin | everything; invites staff; changes settings |
| office | leagues, jobs, crew, tasks |
| support | leagues and jobs, for answering customers |
| crew | jobs and their own assignments |
| coordinator | only the jobs they are linked to (portal, Phase 1+) |

Access starts with a row in `staff_invites`. When a person first signs in, a
trigger on `auth.users` creates the profile and applies a matching invite. A
person with no invite signs in to a "waiting for access" page and sees no
data. The RLS policies use helpers in the `private` schema
(`current_company_id()`, `has_role()`, `is_staff()`), which the Data API never
exposes. `supabase/tests/permissions.sql` checks the full read matrix and the
write rules for every role; run it with `npm run test:db`.

### Crew sign-in by email

The office signs in with Google Workspace. Photo crew have their own email
addresses, so they sign in on the same page with an email and password, or a
one-time code emailed to them (`lib/crew-signin/`, `app/login`, `app/welcome`).

- Only people on the crew list get in. The office presses Send sign-in invite
  on a crew member (or ticks several on `/crew/sign-in`). That writes a staff
  invite with the crew role and emails a link to `/welcome/<token>`, where the
  crew member chooses a password. The link works for 7 days, is stored only
  as a hash in `crew_signin_mail` (service role only), and is used when the
  password is saved, not when the page is opened.
- The sign-in page emails a code or a Forgot password link only to an active
  crew member who was invited or has signed in, and says the same words
  whether or not the address is known. Codes and resets are held to one a
  minute and five an hour per person.
- The platform writes and sends these three emails itself
  (`crew.signin_invite`, `crew.signin_code`, `crew.password_reset` in the
  message catalog), so they pass the mail guard. In test mode the invite is
  held to the test address; a code or a reset is the one exception and goes
  to the crew member's own address (`guardSigninMail`). Nothing depends on
  Supabase's own mailer or email templates. The code is the one Supabase Auth
  makes for a magic link (`generateLink`), checked with `verifyOtp`.
- Supabase Auth needs the Email provider on with "Confirm email" on. The
  server never calls sign-up: accounts are made with the admin API for crew on
  the list. An account someone opened in a crew member's name and never
  confirmed has its password replaced before any code or link goes out.

Hardening on top of Supabase defaults: anon has no table, sequence or function
grants; TRUNCATE, TRIGGER and REFERENCES are revoked from authenticated (they
bypass RLS).

Two rules for every policy, learned in Wave A:

- Postgres ORs the `WITH CHECK` clauses of all update policies on a table. When
  a table has an office policy and a coordinator policy, the office policy's
  check must repeat its role test (`can_edit_ops()`), or a coordinator's update
  passes the office check and slips past their own limits.
- RLS cannot see which columns changed. Where coordinators may update a row,
  `private.limit_coordinator_update(cols...)` (a BEFORE UPDATE trigger) names
  the columns they may change.

## Action layer

Every change the app or the agent makes is a registered action type
(`action_types`, `lib/actions/define.ts`) with a kind:

- **read**: no side effects.
- **draft**: writes something only a person can send.
- **propose**: a person approves first, until the action earns autonomy
  through a clean streak of approvals with no edits.
- **never**: can be flagged for a person, never executed by the agent.

The never list is enforced in Postgres: those keys cannot be moved off the
list, earn autonomy, be deleted, proposed or executed. `agent_pauses` is the
pause switch; `agent_actions` records every proposal and run;
`activity_log` is append-only and written by triggers.

## Mail

`lib/mail/guard.ts` rewrites every recipient to `mail.test_recipient` while
`mail.test_mode` is true. Both are company settings, not code. The one
exception is `guardSigninMail`: a sign-in code or password reset that an
invited crew member asked for goes to their own address.

`lib/mail/send.ts` is the only place a message leaves. It sends an approved
row of `agent_actions` through Gmail from an allowed mailbox
(`mail.send_from`, else the first of `mail.mailboxes`):

1. It refuses before touching the action when test mode is on with no test
   recipient, when no mailbox is allowed, or when no Workspace key is stored.
2. `action_send_begin()` (service role only) claims the action. It refuses a
   draft nobody approved, a sent one, one claimed in the last two minutes,
   and any action type the pause switch covers.
3. The portal link placeholder becomes a fresh link for the job contact in
   the To line. The token goes into the email only; the row keeps its hash.
4. The recipients pass the guard, the message goes out as plain text
   (`lib/mail/mime.ts`), and `action_send_finish()` records `sent` with the
   Gmail message id, who it went to and who it was meant for, or `failed`
   with the reason. A failed send can be tried again.

`mail.test_mode` and `mail.test_recipient` are not editable in the app.

`lib/mail/system.ts` is the third place that may call Gmail's send (after
`send.ts` and the support desk's `reply.ts`). It carries the platform's own
receipts and alerts, which a person caused by doing something and which do
not wait in the approval queue: today the makeup scheduler's confirmation to
the parent, the day-before reminder to the parent, its alert to the office
and the office's morning list. It passes
the guard like every send and never throws, so a message that cannot go out
does not undo the booking behind it.

### Message wording

`lib/messages/catalog.ts` lists every email the platform writes: who it goes
to, when, the fill-in fields it may use (`{player}`, `{when}`, ...) and the
starting subject and body. Every email is written with `renderMessage`, which
takes the company's own wording when one is saved and the starting text
otherwise. A company's wording is one settings row per message
(`message.<key>`; the makeup offer keeps its older `prepay.makeup_offer` row),
edited by owner and admin in Settings, Messages, with a live preview and a way
back to the original. A save is refused when it names a field the message
does not have, or drops a link the message needs.

Each paragraph is filled on its own, and a paragraph whose fields are all
empty is left out. A new email is added to the catalog first; a test fills
every entry with its sample values. The wording says nothing about who a
message goes to or whether it waits for approval: that stays in code and in
the mail guard.

## Integrations

Credentials are stored in Supabase Vault, mapped per company in
`private.integration_secrets`, and read only by the service role through
`public.integration_secret()`. Status for the settings screen is in
`integration_status`. The Captura client is read-only by construction.

## Notion import

`private.notion_staging` holds raw rows; `private.import_notion(company)` loads
them into organizations, contacts, crew, playbooks and jobs with photo days.
It is idempotent (matched on `notion_page_id`). The loader that fills staging
converts Notion's UTC datetimes to the company time zone first, as
`YYYY-MM-DD HH24:MI:SS`, because `import_notion` reads the local date and time
from that text.

## Notion sync (until cutover)

The team still adds jobs to the Notion Jobs database, one row per photo day.
`lib/notion/sync.ts` reads that database (read-only key in Vault, integration
`notion`) on a schedule (`/api/cron/notion`) and from the Sync now button on
`/jobs/notion`. It runs only while setting `notion.sync_enabled` is true; the
database id is setting `notion.jobs_database_id`.

- `notion_job_rows` ties every Notion row to the photo day it became. A row
  listed there never comes in twice, so combining jobs or deleting a photo
  day here is not undone by the next sync. Do not re-run
  `private.import_notion` for jobs: combined jobs lost their own Notion id
  and would come back as duplicates.
- A new row becomes a photo day on the job of the same league, name and
  season, otherwise a new job (`public.notion_add_row`, all or nothing).
- Rows already here are never overwritten. A value that changed in Notion
  since the last run goes to `notion_changes`; a person accepts or dismisses
  it. A new date, a cancellation or a removed row is only flagged: it goes
  through Change date on the job page.
- At cutover, set `notion.sync_enabled` to false. The schedule does nothing
  and the link on Jobs goes away.

## Posing samples

`posing_galleries` holds one gallery of example poses per sport, and
`posing_samples` its pictures in order, each with an optional title and a
description. The office keeps them at `/posing`; pictures sit in the private
`posing-samples` bucket (no policies: the server hands out one-time upload
links and signs the links for reading) and are shrunk in the browser before
upload. A job shows the gallery whose `sports` list names one of the job's
sports, unless the office picks another gallery (`jobs.posing_gallery_id`) or
none (`jobs.posing_off`) on the job page; `private.job_posing_gallery()` is
the one place that rule lives. Crew never read the tables: `field_view()`
carries the gallery for the day they work, and the day page opens it in a
full-screen viewer that swipes with the browser's own scroll snapping.

## Seasons

Season is never stored. It is derived from a job's earliest photo day by
`public.season_label()` and mirrored in `lib/season.ts`: December, January and
February are one Winter, labeled by the January year (December 2026 is Winter
2027).

## Booking and planning (Wave A)

A held date is a job in status `held` with its photo day and a `date_holds`
row, so the portal is one link per job from the first offer. Signing the
agreement confirms the hold (job to `planning`); a lapsed hold moves the job to
`released`, which frees its stations in `date_capacity`.

| Area | Tables and views |
| --- | --- |
| Season board | `season_offers` (one per league per season), `leads`, `touchpoints` |
| Holds and capacity | `date_holds`, `photo_days.stations`, view `date_capacity` |
| Agreement | `agreement_versions` (signed versions cannot change), `agreement_signatures` (permanent; written only by the signing function) |
| Planning | `planning_forms`, `teams`, `roster_files`, `roster_versions`, `schedules`, `schedule_slots` |
| Portal | `portal_links` (token hash only, office-only), `job_messages` |
| Readiness | view `photo_day_readiness`, computed from the records, never typed |
| Agent intake | `agent_events`, written by triggers on portal actions; staff read |

Coordinators may write only: planning form answers, roster uploads (25 MB
each), their own teams, schedule slots, and schedule status up to `started`.
`public.submit_schedule()` submits only when `public.schedule_problems()` finds
no missing team, overlap or out-of-range station.

## Date changes (Wave A)

Moving, postponing or cancelling a photo day is one action for an owner or
admin: `change_photo_day()`. A trigger refuses a signed-in edit of
`photo_days.date` or `photo_days.status` any other way, so no step is skipped.
The function:

- keeps the first date in `original_date` and records a row in `date_changes`
  (kind, from, to, reason, who);
- sets `photo_days.status` (`scheduled`, `postponed`, `cancelled`). Only
  scheduled days take stations in `date_capacity` or get chased. A reschedule
  onto a full date is refused unless the override is ticked. A job whose
  photo days are all cancelled becomes `cancelled`;
- restarts the chase: old `clock_log` steps keep their rows under a retired
  key, and chase drafts still waiting for the old date are withdrawn;
- queues a `dates.notify` draft to the coordinator (`lib/jobs/date-change.ts`)
  for approval, logs a line on the league timeline, and adds tasks to update
  Captura and the calendar by hand.

Crew shifts, kits, parent notices and the prepay close date join the cascade
when those modules exist.

## Coordinator portal

League coordinators never sign up or keep a password. The office makes a
portal link for one of the job's contacts on the job page (shown once; only
the SHA-256 of the token is stored in `portal_links`). Opening `/p/<token>`:

1. `portal_link_lookup()` (service role only) finds the live link and its
   contact. It refuses outright if the email belongs to staff.
2. The server creates an auth user for that email if none exists.
3. `portal_admit()` (service role only) gives the person the `coordinator`
   role and links them to the job in `job_coordinators`.
4. The server mints a normal Supabase session (admin `generateLink`, then
   `verifyOtp` with the hashed token), so RLS treats them like any user.

Links are reusable until they expire (60 days after the last photo day, at
least 60 days from creation) or the office revokes them.

`sign_agreement()` is the only way to write a signature. It checks the
coordinator, the active version, every required initial and a typed name,
then confirms the hold (hold row, job `held` to `planning`, season offer) and
logs a touchpoint. The PDF is built with pdf-lib from the stored records and
filed in the private `agreements` bucket; downloads go through
`/portal/<job>/agreement/pdf`, which checks RLS before handing out a
five-minute signed URL. Admins edit the agreement in Settings > Agreement;
a signed version never changes, so edits always become a new version.

## The daily clock and the approval queue (Wave A)

- `public.clock_due(company, today)` is the only place that decides what is
  due. It runs from the server (service role) and refuses a signed-in caller.
  It releases lapsed holds, returns the hold reminders due, and returns each
  confirmed job's chase step counted back from its first photo day (8, 5, 4
  and 3 weeks; all settings). A step whose day passed is logged as skipped,
  never sent late. A job with nothing missing gets no chase.
  Jobs imported from Notion (`jobs.notion_page_id` set) stay out of the chase
  until the company's `chase.include_imported` setting is true, because their
  planning lives in Notion until cutover.
- `lib/clock/run.ts` turns each item into a drafted row in `agent_actions`
  (status `proposed`) and logs it in `clock_log`, whose unique key makes each
  step happen once per job, or once per hold window. It sends nothing.
- `/api/cron/daily` (Vercel Cron, `vercel.json`) calls it once a day. The
  route refuses every call unless `CRON_SECRET` is set in Vercel, and skips
  any company whose `clock.enabled` setting is not true. An owner or admin can
  run their company by hand from the queue.
- `public.decide_action` records approve, edit or reject and keeps each action
  type's clean streak. A date-at-risk note is decided by an owner or admin.
- Drafts are templates (`lib/clock/drafts.ts`). The portal link is a
  placeholder filled at send time, so no live token is stored in a draft.
- Approving sends (see Mail). If the send cannot happen, the approval stands
  and the queue offers "Send now".

## Planning form, rosters and the scheduler (Wave A)

The three portal steps after signing. Each page reads as the signed-in person
through `lib/portal/job.ts`, so RLS decides what a coordinator or the office
sees; the office uses the same pages ("View as staff").

- **Planning form** (`/portal/[jobId]/planning`). Answers are one JSON object
  on `planning_forms.answers`, shaped by `lib/planning/form.ts`.
  `save_planning_form()` makes the row on first save (coordinators have no
  insert policy) and marks it submitted on "Send".
- **Rosters** (`/portal/[jobId]/rosters`). Files can be 25 MB, so the browser
  uploads straight to the private `rosters` bucket through a one-time link the
  server makes after checking the person (`lib/rosters/files.ts`). The row in
  `roster_files` is then written as that person, with the size and type read
  back from storage. The bucket has no policies; downloads go through a
  five-minute link after an RLS read. A row's path must sit under its own
  company and job (check constraint).
- **Finished roster** (job page, office only). Rosters are normalized outside
  the platform by the office's roster process; nothing here guesses at a
  league's layout. The office uploads the finished SNAP roster CSV, and
  `lib/rosters/standard.ts` checks it against that one format (exact header,
  reference numbers, Group equals Custom Data 3, Player or Coach, extra
  player rows) and refuses it with the failing lines otherwise.
  `import_standard_roster()` then fills `teams` (matched on
  `teams.roster_group`, the roster's Group value), removes teams an earlier
  roster brought that are gone and not on a schedule, and records a `ready`
  row in `roster_versions` with the file's path. Player names stay in the
  file; tables hold team facts and counts only. `/jobs/[id]/roster` hands
  staff the current file for the Captura upload step.
- **Scheduler** (`/portal/[jobId]/schedule`). Teams, then slots per station
  for each photo day. `open_schedule()` makes the schedule on a coordinator's
  first visit. "Place the remaining teams" (`lib/schedule/layout.ts`) fills
  the next open times and never moves a placed slot. Submit is blocked until
  `schedule_problems()` is empty. A coordinator's change after submitting, or
  any new team, sends the schedule back to started; the office marks a
  submitted schedule complete with `set_schedule_status()`.
- **Dates.** Coordinators are asked for the roster and schedule
  `chase.weeks_due` weeks before photo day (3) and told the last day is
  `chase.deadline_days` before it (10), matching the agreement. The portal
  reads both through `planning_due()`.

Not built yet: reading a roster into teams (the roster worker), drag to swap,
a print layout, and automatic TC numbers.

## Calendar

`/calendar` is one month grid (`lib/calendar.ts`): scheduled photo days, held
dates, the day each hold releases, and open tasks by due date, with photo
stations in use per day against `capacity.stations_per_date`. Views: everything,
my tasks only, photo days only. It reads as the signed-in person. Makeup
sessions and crew shifts join it with their modules.

## Playbook steps editor

`/settings/steps` (owner and admin) edits `playbook_steps`: name, stage, who
does it, days before or after the first photo day, notes, the `captura` tag
and whether the step is in use. Steps are reordered by renumbering the list
and switched off so tasks keep their `playbook_step_id`. A step can be removed
only while no task links to it (`removeStep` counts first; two clicks).
Helpers are in `lib/playbooks/steps.ts`. Steps edited here that came from
Notion would be overwritten by a Notion re-import (`private.import_notion`
upserts by `notion_page_id`), so do not re-import templates after cutover of
this list.

## Captura setup list

The job page lists the planning playbook's steps tagged `captura` as
checkboxes (`lib/captura/setup.ts`). Ticking one writes a task on the job
linked to the step, so it also shows on the task list. Beside the steps are
the values the office pastes into Captura: the coupon code (`jobs.coupon`),
the four marketing fields, and the welcome message, filled from the
`captura.welcome_templates` setting (keys `default` and one per sport, with a
`{{coupon}}` slot). Nothing here calls Captura. A Notion re-import rewrites
step tags, so re-tag the steps after one.

## Copy blocks

A copy block is wording the office copies out of a production step and pastes
somewhere else, such as the gallery welcome message pasted into Captura. The
wording is a row in `copy_blocks` (owner and admin write it at
`/settings/copy-blocks`), never code. A step shows one through
`playbook_steps.copy_block_id`, chosen on the step in Settings, so steps can be
renamed, moved or added without a code change; this is separate from
`playbook_steps.panel`, which names a panel built in code (`team_qa`,
`comp_board`), and a step may have both. Fill-ins in square brackets
(`[COUPONCODE]`, `[DATE]`, `[JOB]`, `[LEAGUE]`, listed in
`lib/production/copy-block.ts`) are filled from the job on `/production/<job>`.
The coupon code is `jobs.coupon`; its expiry is `jobs.coupon_expires_on`, set
by a person and offered as `production.coupon_expiry_days` days from today.
The Copy button stays off while a fill-in the block uses is empty. A new
fill-in is one entry in `COPY_FIELDS` plus its value in `values()`.

## Notices

Notices are for the office (owner, admin, office, support). Crew get none:
`private.notify` writes nothing for someone who is crew only, and the page
and its menu item are closed to them. `/notices` is each person's own list. A notice is one row in `notices`,
written only by triggers through `private.notify()`, which skips the person
who did the thing, inactive people and any kind they turned off
(`notice_mutes`). Three kinds exist: a task someone else assigned you, a
photo day change (owner, admin, office) and a date-at-risk note waiting
(owner, admin). A person can only mark their own notices read. Delivery is
in-app only for now.

## Ask SNAP

`/ask` lets office and support staff ask a question about the business.

- `lib/ask/run.ts` calls the Claude API (key in `ANTHROPIC_API_KEY`, Vercel
  only). The model is the `agent.model` setting and must have a price in
  `lib/ask/pricing.ts`, or the question is refused.
- The model can only call the lookups in `lib/ask/tools.ts`. Each one is a
  read through the asker's own Supabase client, so RLS decides what it sees.
  There are no write tools. Text in records is treated as data.
- Every question is one row in `agent_runs`. `ask_snap_begin()` opens it and
  enforces the cap before anything is sent: `agent.daily_budget_usd` (editable
  in Settings, 0 turns Ask SNAP off) and `agent.monthly_budget_usd` when set.
  `ask_snap_finish()` records tokens and cost. Owner and admin see the last
  30 questions on `/ask` (RLS on `agent_runs`). A question also stops when it
  uses up what is left of the day, or after six model calls.
- A new company has no `agent.daily_budget_usd` row, so Ask SNAP is off until
  an admin saves a cap in Settings.

Ask SNAP is also a pop-up in the corner of every staff page
(`app/(app)/ask-widget.tsx`, mounted in the app layout for the same roles).
It reuses the `/ask` box and server action, so roles, the daily cap and the
question log are the same. The conversation is kept in the layout, so it
stays while the person moves between pages and is gone on a full reload.

## Morning brief (Owner home)

Each morning the assistant writes a short post at the top of `/owner`: what
needs the owner, the week's photo days, orders, support, the queue, tasks and
production, each with a link. Owner and admin read it; it is never emailed or
sent anywhere.

- **When:** `/api/cron/owner-brief` (Vercel Cron, twice each morning so one
  run lands just before 6:00 on either side of the clock change).
  `lib/brief/run.ts` waits for 5 AM company time and the database refuses a
  second morning brief for the same day, so an extra run does nothing.
- **Facts first:** `lib/brief/gather.ts` reads a fixed set of figures for one
  company (every read names the company) into `BriefFacts`, with money and
  waits already worded and a `link` beside each item. It reuses the Owner
  home rules (`ownerNeeds`, `riskScore`, `syncProblems`). The model gets
  those facts and nothing else: one call, no tools (`lib/brief/write.ts`). A
  day with nothing in it is written without calling the model.
- **What the facts cover:** photo days, orders, the customer support desk
  (counts, topics, the longest waits), planning mail, where leagues stand
  (unanswered portal messages, reminder replies to decide, holds lapsing,
  agreements, forms and rosters since yesterday, money due), production
  (the board, stuck jobs, prepay orders with no photos, proofs out, makeups),
  the lab, tasks, crew pay to approve and sync health. A photo day whose job
  is still planned in Notion and has nothing in the platform is noted as
  such and not counted as missing pieces, the same rule Today uses.
- **Room to think:** the models think before they write and that thinking
  counts against `max_tokens`, so the call allows 8,000 tokens at low effort.
  An answer that stops at the cap is a failure and is never saved.
- **Links are an allowlist:** the facts are stored with the brief, and the
  page (`lib/brief/blocks.ts`, `app/(app)/owner/brief-text.tsx`) turns
  `[words](link)` into a link only when that link is in the brief's own facts
  and is a path inside the platform. The Markdown is read into plain data, so
  nothing the model wrote reaches the page as HTML.
- **Style:** `brief.style` picks one of the house styles in
  `lib/brief/styles.ts`; `brief.direction` is the owner's own note on voice
  and format, which the prompt says cannot change facts, links or rules;
  `brief.model` picks the writer (else `agent.model`), and it must have a
  price in `lib/ask/pricing.ts`. `brief.enabled` is the switch. All four are
  edited in Settings, Assistant.
- **Beside the brief:** on a wide screen the card has a column to the right
  (below the brief on a phone), built by `lib/brief/side.ts` from saved
  briefs alone: the day's figures at a glance, what moved since the brief
  before (counts compared, leagues still missing the same pieces), the
  week's photo days, who has waited longest across support, planning mail
  and the portal, what comes due, and past briefs by year, month and day.
  The column sits beside the brief from 1536px and splits in two from 1800px. A day opens in place at `/owner?brief=<date>`.
  Stored facts are read defensively, since older briefs saved fewer fields.
- **Write it again:** an owner or admin can have today's brief written again
  in a style. It runs as that person, adds a version (six a day at most) and
  keeps the earlier ones. `/owner/briefs` lists every day and shows each take.
- **Cost and caps:** every writing is a row in `agent_runs` (trigger
  `owner_brief`), opened by `owner_brief_begin_server()` or
  `owner_brief_begin()` and closed by the matching finish function, so it
  counts against `agent.daily_budget_usd` and `agent.monthly_budget_usd` like
  Ask SNAP, and writes nothing when no cap is set. Nobody writes
  `owner_briefs` directly.


### Brief host (trial)

A pilot: the owner can talk with an AI face about the morning brief and the
state of the business. The face is Nuance Live (nuancelabs.ai), an outside
service in preview, so this is a trial and nothing else depends on it.

- **Switch:** it shows only when `NUANCE_API_KEY` is set in the environment
  (`lib/env.ts`). There is no setting and no migration. Owner and admin only.
- **Where it lives:** `HostDock` (`app/(app)/host/host-dock.tsx`) sits in the
  app layout, so a call carries on while the person moves between pages. The
  "Hear it from a host" button on Owner home opens it with a window event. The
  call itself (`host-call.tsx`) is a small round video in the corner, above
  the Ask SNAP button, loaded only when opened. The owner can drag it
  anywhere and step it through three sizes; both are remembered on the device.
- **Flow:** the popup asks `startBriefHost` (`app/(app)/host/host-actions.ts`)
  for a one-call token; the key never leaves the server. The browser then
  calls Nuance directly with `@nuancelabs/js-sdk`.
- **What it knows:** seven read-only tools, all answered by `hostLookup` as
  the signed-in person, so RLS decides what comes back. `get_morning_brief`
  returns the newest saved brief (`lib/brief/host.ts`). The rest are in
  `lib/brief/host-lookups.ts`: `find_jobs`, `get_job`, `calendar`,
  `production_status`, `makeups` and `staffing`. None of them can change
  anything.
- **What leaves the platform:** job and league names, dates, places, counts,
  production steps and crew names with their positions. Never phone numbers,
  emails, street addresses, parent or player names, or pay. Phone-shaped
  numbers are blanked (`withoutPhones`) because Nuance ends a call on one.
- **The prompt never changes** with the day or the company. Nuance reviews
  each new prompt and tool list and limits reviews per day, so figures come
  from the tools, and today's date is passed as a note when the call starts.
- **Limits kept:** microphone only, camera off and not recorded; each call
  ends after `HOST_MAX_SECONDS`; Nuance gets a hash of the person's id, never
  a name or email. The beta plan gives a small daily credit allowance (a
  credit is about a minute), shown under the host.
- **Known gaps:** Nuance records calls on its side; the host runs on Nuance's
  own model and can misspeak a figure, so the written brief stays the record;
  calls are not saved in the platform or counted in `agent_runs`.

## Support desk (Wave B)

Module 12, the replacement for Hiver. Built so far: the data model, reading
mail in, the pages to work a conversation, replying and saved replies.

- `support_conversations`: one row per Gmail thread in a mailbox listed in
  `mail.mailboxes` (unique on company, mailbox and thread id). Holds the
  subject, the customer, status (`new`, `open`, `waiting_customer`,
  `waiting_lab`, `closed`), category, assignee, and an optional league and job.
- `support_messages`: each mail in (`in`) or out (`out`), plus internal notes
  (`note`). Text only, no attachments yet.
- `support_saved_replies`: reusable answers. Switched off with `active`, never
  removed, so no delete is granted.
- `support_sync_state`: where the mail sync left off per mailbox. Server only.

Conversations hold parents' names and addresses, so every policy is staff only
(`private.is_staff()`: owner, admin, office, support). Coordinators and crew
see nothing.

- People may change only the assignee, status, category, league and job of a
  conversation (`private.guard_support_conversation()`). Mail fields and
  timestamps are written by the server sync alone.
- People may add only notes, in their own name. Mail rows come from the sync
  and from the send path.
- `private.support_message_added()` keeps the conversation's times current,
  stamps the first response, reopens a closed or waiting conversation when the
  customer writes again, and moves `new` to `open` on the first reply.
- Conversations and messages are not copied into the change log, so customer
  text stays in one place. Saved replies are logged.

Mail comes in through `lib/support/sync.ts`, a server job. It reads each
mailbox in `mail.mailboxes` a day at a time, oldest first, and hands every
thread to `public.support_ingest()` (service role only), which stores the
thread and only the messages it does not have yet. It is read only: nothing is
sent, labelled, marked read or moved in Gmail.

- `lib/support/parse.ts` turns a Gmail thread into rows: plain text (HTML is
  reduced to text, never rendered), drafts, spam and trash dropped, and mail
  from the company's own addresses (`mail.mailboxes` plus
  `support.own_addresses`) marked `out`.
- Mail from an address in `support.quiet_senders` (automatic notices such as
  an order receipt) is left out, so its thread appears only once a person
  answers. Each run also clears untouched conversations made only of such
  mail (`public.support_drop_quiet()`), which covers ones stored before the
  sender was listed.
- `support.quiet_rules` does the same for an address that also writes real
  mail: an array of `{ from, subject }`, where the mail is left out only when
  its subject holds that text (`public.support_drop_quiet_rules()` clears the
  ones already stored).
- A thread with no mail from outside is not a conversation, so the platform's
  own sends stay out of the queue until someone answers them.
- The sender is matched to a league when their address belongs to a contact
  of exactly one league.
- The first run goes back `support.first_sync_days` (7 when not set). Each
  finished day is recorded in `support_sync_state`, so a run that stops early
  is picked up by the next one.
- Two ways to run it: "Check for new mail" on `/support` (any support desk
  role, their own company), and `/api/cron/support-sync` every ten minutes,
  which needs `CRON_SECRET` and only touches companies whose
  `support.sync_enabled` setting is true.

`/support` lists conversations (needs a reply, mine, unassigned, waiting,
closed) and `/support/[id]` shows one with its mail and notes, and lets staff
set who has it, where it stands and what it is about. Optional suggestions for
"about" come from the `support.categories` setting.

Replies leave through `lib/mail/reply.ts`, the second place (with
`lib/mail/send.ts`) that may call Gmail's send. The recipient is the
conversation's customer address and passes `lib/mail/guard.ts` like every send.

- Live: the reply goes out from the conversation's own mailbox inside the same
  Gmail thread, with `In-Reply-To` set to the last mail from the customer, and
  is stored as an `out` message in the sender's name. The next mail sync meets
  the same Gmail id and skips it. The sender picks what the conversation
  becomes (waiting on customer by default).
- Test mode: the reply goes only to the test recipient, outside the customer's
  thread, and is stored as a staff note that says so. Reply times and status
  are left alone, because the customer got nothing.

Saved replies are managed at `/support/replies` by anyone on the support desk
and dropped into the reply box from a picker. `{first_name}` and `{my_name}`
are filled in when one is inserted (`lib/support/saved.ts`).

A website form is sent from the site's address with the person's address as
Reply-To. `parseThread` reads the Reply-To person as the writer (unless it is
one of our own addresses), so the conversation's customer and the address a
reply goes to are the person's. Reading a thread again corrects an inbound
message's writer and text and, when the opening message now names someone
else, the conversation's customer (`support_ingest`).

### Drafted replies

"Draft a reply" on a conversation asks the model for a suggested answer and
puts it in the reply box (`lib/support/draft.ts`, prompts in
`lib/support/draft-prompt.ts`). It never sends and stores nothing on the
conversation. It runs as the signed-in person, so RLS decides what it can
read, and it is shown only the conversation, the matched league's name and the
active saved replies. It is told to leave a note in [brackets] for any fact it
does not have, and never to promise a refund, a reprint or a date. It spends
from the Ask SNAP daily cap through `ask_snap_begin` and `ask_snap_finish`;
the run is logged with a fixed label and without the customer's words or the
draft.

When Captura is connected the draft may make up to three rounds of read-only
lookups (`lib/support/draft-tools.ts`): one order by the number the customer
gave, galleries by title, and a player in one gallery by name (access code and
personal link). `lib/captura/shape.ts` passes on only what a reply needs: no
addresses, phone numbers, fee lines or image counts. Each result says whether
the email on the order or player matches the customer's; when it does not, the
draft carries a [bracketed note] asking staff to confirm. The reply box lists
what was looked up. Captura has no search by email, so an order is only found
by its number.

A reply that still holds a [bracketed note] or an unfilled {blank} is not
sent: the Send button is off and `sendReply` refuses it on the server
(`unfilledNotes` in `lib/support/saved.ts`).

## Lab invoices (Wave B)

The lab emails one invoice per order as a PDF. The platform keeps a record of
each so lab costs add up by job, season and year, and any invoice can be found
again.

- **Pickup** (`lib/lab/sync.ts`, run by hand from Lab costs or by
  `/api/cron/lab-invoices` when `lab.invoices_enabled` is true). It searches
  the allowed mailboxes for the senders and subject words in
  `lab.invoice_sources`, reads each PDF attachment, files the PDF in Drive and
  stores the invoice. It only reads Gmail. Messages already stored or skipped
  are not opened again, so a run that stops early is picked up by the next.
- **Reading** (`lib/lab/invoice-parse.ts`, `lib/lab/pdf-text.ts`). By rule
  from the PDF's own text, with no model. One invoice can hold several
  orders, each with its own PO number, job name and customer, and can run
  onto further pages; a remake order has no customer line. The lab's "PO No"
  is the Captura order number; its "Online Order No" is not. The ship-to
  address is never read. Each order gets its own lines plus a share of the
  invoice's tax (`orderCosts`, in cents, adding up to the invoice). An invoice
  whose lines do not add up is stored with `needs_check`.
- **Drive** (`lib/drive/client.ts`). The Workspace service account signs in
  as itself (no delegation), so it sees only what is shared with its own
  address: the one folder in `lab.invoice_drive_folder`. The client finds or
  makes a month folder (`2026-11`, by invoice date) and adds the PDF. It never
  deletes, moves or shares.
- **Captura** (`enrichOrders` in `lib/lab/sync.ts`, read only). Each order's
  PO number is looked up, a few dozen a run: its gallery id, and its money
  (`orderMoney`: total, tax, shipping, Captura's fees, net pay, pay date).
  An order Captura does not know is tried again after a week. Profit is net
  pay less what the lab charged for that order. A PO the lab invoiced twice
  (a remake) counts its net pay once and every lab charge.
- **Jobs** (`lab_invoices_link`). An order's gallery ties it to the job whose
  `job_links.captura_gallery_id` matches, and what one order of a lab job
  name knows holds for that name's other orders. The office can also match a
  lab job name to a job by hand (`lab_assign_reference`); later orders follow.
- **Tables**: `lab_invoices`, `lab_invoice_orders`, `lab_invoice_items`, `lab_invoice_skips`
  (emails that could not be read), `lab_invoice_sync_state`. Office only
  (owner, admin, office); the server is the only writer.
  `lab_cost_summary()` adds costs, net pay and profit up as the person asking.

## Knowledge base (Wave B)

`kb_articles` holds one article per question or topic on one of three shelves:
`answers` (what parents ask, in approved wording; the parent help center will
read this shelf), `support` (voice, handling rules, reply templates, company
facts, open policy questions) and `handbook` (staff procedures). Status is
`published`, `draft` or `retired`; nothing is deleted.

- Staff (owner, admin, office, support) read; owner, admin and office write.
  A before trigger stamps `created_by`, `updated_by` and the version number, and
  keeps `company_id` fixed. An after trigger (security definer) copies every
  new version into `kb_article_versions`, which people can read but not write.
  Reordering (`position`) is not a new version.
- `search` is a generated, weighted tsvector (title, section, body).
  `kb_search(query, shelves, limit)` runs as the caller and matches any word
  of a question, so a support draft finds articles from the customer's words.
- Pages: `/knowledge` (shelves, sections, search across shelves),
  `/knowledge/[id]` (the article, editing, earlier versions), `/knowledge/new`,
  `/knowledge/import`.
- Import (`lib/kb/import.ts`) reads the customer service document's Markdown by
  rule: `##` sections, `###` questions to the answers shelf, whole-line bold
  names (templates) and plain sections to the support shelf. Front matter and
  anything before the first `##` is left out; an article already present with
  the same shelf, section and title is skipped.
- Articles are written in light Markdown and shown through `lib/kb/blocks.ts`
  and `components/kb-text.tsx`, which build elements from plain data, so no
  HTML in an article reaches the page. Links are web or mail addresses only.
- Support drafts (`lib/support/draft.ts`) add up to six matching published
  articles from the answers and support shelves to the prompt.

## Crew texts (Wave B)

Texts go to crew only, and only to someone who said yes. Nothing is sent yet:
SNAP Photo needs its own carrier registration first, so every text is logged.

- `sms_consents`: one row per yes or no, never edited; the newest row is the
  crew member's answer, with the wording version they saw
  (`lib/sms/crew.ts`, `CONSENT_VERSION`). Crew answer on `/shifts` through
  `set_my_text_consent`; the office reads, nobody writes directly.
- `text_messages`: every crew text, `logged` while `sms.enabled` is false.
  `log_crew_text` (staff desk) logs one only when the crew member's newest
  answer is yes. Sending a crew shift notice from the queue logs its text twin.
- Texts stay in the GSM character set (`lib/sms/text.ts`), start with the
  company's name, end with "Reply STOP to opt out" and fit two segments.
- The wording between that opening and ending is in the message catalog
  (`lib/messages/catalog.ts`, entries with `channel: "text"`, keys
  `text.crew.*`) and is written by `lib/messages/texts.ts`. Owner and admin
  edit it under Settings, Messages, Crew texts; a company's wording is a
  settings row `message.text.crew.<kind>` holding only `body`. A save is
  refused when the wording could pass two segments with every field at its
  longest, and at send time wording that still runs long gives way to the
  original. A new text goes into the catalog first.
  Numbers are stored as +1 and ten digits (`lib/sms/phone.ts`).
- Four kinds: `crew.added` and `crew.removed` (logged when the office sends
  the email notice from the queue), `crew.offer` (when shifts on a day are
  published or opened to the next Level; once per person per day, key
  `offer:<dayId>`), `crew.day_before` (the daily run, for tomorrow's filled
  shifts; key `day:<dayId>`).
- Sending (`lib/sms/send.ts`, service role) runs right after a text is logged
  and in the daily run. `lib/sms/guard.ts` decides: nothing while
  `sms.enabled` is false or the Twilio keys (`TWILIO_ACCOUNT_SID`,
  `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`) are missing; in test
  mode (`sms.test_mode`, the default) only to `sms.test_recipient`, marked
  "TEST for <name>"; never to someone whose newest answer is no; a text logged
  more than six hours earlier is skipped, so switching on sends no backlog.
- `/api/sms/inbound` takes Twilio's signed reply webhook. STOP words record a
  no, START words a yes again for someone who said yes at that number before.
  The carrier answers STOP, START and HELP itself.
- `sms.enabled` and `sms.test_mode` are not editable in the app. An owner or
  admin sets the test number under Settings, Integrations, Crew texts.

### Crew group texts

One group text per photo day, started by the office (owner, admin, office)
from the Group text card on `/staffing/<dayId>`. Everyone in it sees every
reply, so the crew can talk before the day and on arrival.

- `text_groups`, `text_group_members`, `text_group_messages`: the office reads
  them, nobody writes them directly. `start_text_group`,
  `post_text_group_message` and `close_text_group` check the role;
  `private.text_group_crew` picks the crew: people on a filled shift whose
  newest answer is yes and who said yes on their shifts page to a wording
  later than `crew-v1` (a group shows each number to the others, which the
  first wording did not say). `text_group_crew` gives the office the same list
  with why someone is left out. A photo day has one waiting or open group.
- The carrier side is `lib/sms/groups.ts` (service role) over a Twilio
  Conversation (`lib/sms/twilio.ts`): the company's number joins as the
  platform's own participant (its projected address), each phone joins by its
  number, and the first message (`text.crew.group_start` in the catalog)
  carries the link to `/field/<dayId>`. US and Canada long codes only, ten in
  a group counting the company's number, so nine crew.
- The guard is `planGroup` in `lib/sms/guard.ts`: nothing opens while
  `sms.enabled` is false or the keys are missing; in test mode the group is
  the numbers in `sms.test_group` (Settings, Integrations, Crew texts), marked
  "TEST for <names>", and no crew phone is in it; live, a group needs two to
  nine crew.
- A phone keeps one group per exact set of people on each company number. The
  sender takes the first number in the Messaging Service that has no open
  group with the same phones (`freeNumber`); when every number is taken the
  start fails and says so. More numbers in the service are used on their own.
- Replies: the platform sets a webhook on each conversation, and Twilio posts
  new messages to `/api/sms/group` (signed, `lib/sms/webhook.ts`). A message
  from a phone is kept for the office; a STOP word from a crew member also
  records their no and takes them out of the group. What the office posts
  goes out with the writer's first name in front.
- When the crew changes the card offers Update group: the old group gets a
  last line (`text.crew.group_moved`) and closes, and a new one starts.
  Nothing changes on its own. The daily run closes a group two days after its
  photo day (`closePastGroups`).

## Staffing (Wave B, module 7)

Replaces StaffMate: shift picking, pay rates, pay per shift with mileage, the
payroll report, and the added or removed notices. Text messages and the
day-before briefing come with the field view and the clock.

- `shifts`: one row per position needed on a photo day (photographer, poser,
  coordinator, photo attendant), with an optional station and times. Status is
  `draft` (crew cannot see it), `open`, `filled` (always with a person) or
  `cancelled`. A trigger keeps `company_id` and `job_id` in step with the photo
  day and stamps `published_at` and `filled_at`. One shift per person per day.
- Waves: Level 1 is asked first. `open_level` is the highest Level that sees an
  open shift; the office widens it one Level at a time from `/staffing/[dayId]`
  until it is null (everyone, including crew with no Level). The clock will
  widen waves on a timer once Josh turns it on.
- Crew never read photo days or jobs directly. `crew_shift_board()` (security
  definer) returns their own coming shifts and the offers open to them, with
  the day's place and times; `respond_to_shift(id, accept)` locks the row,
  checks the offer is still theirs, refuses an overlapping shift the same day,
  and fills it or records the decline in `shift_responses`. Postponed and
  cancelled days are left out.
- `pay_rates`: per person and position, per shift or per hour. Owner and admin
  read and write; a crew member reads their own. Pay is kept out of the
  activity log, which all staff can read.
- A person given the crew role is linked to the crew record with the same
  email (`profile_roles` trigger), so their shifts find them.
- Pages: `/staffing` (coming photo days and how full they are),
  `/staffing/[dayId]` (add shifts from the station count, publish, widen,
  assign, take off, cancel), `/shifts` (the crew phone page), `/crew/[id]`
  (details, coming shifts, pay rates for owner and admin). Crew with no office
  role land on `/shifts` and see only it and their notices.
- `pay_lines`: one per filled shift worked (`create_pay_lines(from, to)`,
  owner and admin only), priced from the person's rate: the rate per shift, or
  per hour times the shift's length. Miles are entered by hand and paid at
  `pay.mileage_cents_per_mile` (0 until Josh sets it); a trigger works out the
  mileage, stamps who approved and when it was paid. Pending, approved, paid;
  a paid line cannot change or be removed. Crew read their own.
- `/crew/pay` (owner and admin): a date range that starts as the last
  `pay.period_days`, totals by person, each line's miles, hours and
  adjustment, approve and mark paid in bulk, and `/crew/pay/export` (CSV, cells
  that look like formulas are defused). Payroll is still run where it runs
  today, from this report.
- Pay matches StaffMate (checked 11/30 against its 11/17 to 11/28 report,
  13 shifts, $1,641.10): hours are rounded to two decimals before the rate
  (`basePay` in `lib/staffing/pay.ts`, the same rule in `create_pay_lines`);
  mileage is miles at the company rate or a flat `mileage_amount`; the rate
  can be changed on a line, and a line can be added by hand for work that is
  not a platform shift (a Party Booths event).
- Clarity: each line keeps `standard_rate` (the person's rate when the line
  was made). A line off the standard (rate changed, flat mileage, or an
  adjustment) needs a reason in `note`, enforced by a check constraint.
  `pay_line_changes` is an append-only history written by a trigger: added,
  each changed field from and to, status, removed, with who and the reason.
  Owner and admin read it; nobody writes it.
- Notices: when the office puts someone on a shift, takes them off or cancels
  their shift, a `crew.notify` draft to that person goes into the approval
  queue (`lib/staffing/notices.ts`). It is sent like any other draft, so test
  mode applies.

## Gear and the field view (Wave B, module 8)

- `kits` (A to K at SNAP: ready, needs service, retired), `kit_checklist_items`
  (the master checklist, by section, some outdoor only), `camera_bodies`
  (serial, letter, model, optionally the kit it lives in) and `kit_checkouts`
  (a kit on a photo day, with its station: planned, out, back, and what came
  back missing or broken). Staff read; owner, admin and office write.
- A trigger fills the checkout's company and job from the photo day, refuses a
  kit on two photo days the same date, and stamps who sent it out and checked
  it in. A kit that comes back with anything missing or an issue is marked
  needs service. A checkout that went out cannot be deleted.
- `field_view(photo_day)` (security definer) returns one day as JSON for its
  booked crew and for staff: times, place and map, rain plan, notes, league
  contact, crew and roles, kits with their cameras, the schedule by station and
  the checklist (outdoor items left off for indoor days). Crew phone numbers
  are shown to staff only.
- Pages: `/gear` (kits, problems from recent returns, camera bodies, the master
  checklist), kits on `/staffing/[dayId]` (add by station, send out, check in
  against the checklist), and `/field/[dayId]` (phone first; prints as the day
  sheet). Crew open it from their shifts page. Offline caching and the
  evening-before push are not built yet.
- SNAP's 11 kits, the 29-line master checklist and 7 camera bodies were loaded
  from the SNAP OS gear files (February 2026, not re-verified); bodies are not
  put in kits until someone confirms which is which.

## Parent photo day page and help center (Wave B, module 13, part one)

- `day_pages` holds one public page per job: an unguessable slug (name words
  plus five random characters), a published flag, what to wear and bring, a
  note, and whether to show team times. Office staff make and publish it from
  the job page. Nothing is public until it is published.
- Visitors are not signed in. `/day/[slug]` reads `public.public_day_page()`
  and `/help/[company]` reads `public.public_help_articles()` and
  `public.public_company()`, all security definer and granted to `anon`. The
  tables stay closed to `anon`.
- The day page carries dates, times, place, day status, the shop link and
  coupon, and, once the schedule is submitted, team names, divisions and
  times. Never players, coaches, contacts, notes or rosters (a permission test
  checks this).
- The help center lists published answers-shelf articles with
  `kb_articles.on_help_center` set. Office staff turn each one on from the
  article page. An answer with a staff slot like `[GALLERY LINK]` cannot go on,
  and comes off if an edit adds one or moves it off the answers shelf.
- Both pages use the light `.outward` theme (`components/public-shell.tsx`).
- Part two (not built): gallery link and order lookups that send only to the
  email or phone on record, rate limited; makeup booking; chat; QR sign and
  flyer.

### Crew pay follow-ups (owner's answers, 2026-11-19)

- Level 1 is the top crew level; offers go to Level 1 first.
- Crew are paid by the hour, so a new pay rate defaults to hourly.
- Mileage is a company setting (`pay.mileage_cents_per_mile`), editable in
  Settings. It is paid round trip, from the person's home to the photo day and back. Home
  addresses live in `crew_homes`, owner and admin only, never in the activity
  log. The pay page links driving directions from home to the day; working
  out the miles automatically needs a maps service and is not built yet.
- Each kit keeps its camera body (`camera_bodies.kit_id`), set on the Gear page.

### Crew profiles and direct assignment (owner's ask, 2026-11-20)

- `/crew/[id]` is the crew member's profile: photo, contact details,
  positions, Level, notes (office edits), home address and emergency contact
  (`crew_private`, owner and admin only, never logged), pay rates (owner and
  admin). `/crew/new` adds someone.
- Photos live in the private `crew-photos` bucket; the server makes one-hour
  signed links for staff (`lib/staffing/photos.ts`).
- The office can put someone straight on a photo day from the job page or
  the staffing page (`assignDirect`): a filled shift in the office's name, with
  the crew notice queued for approval.
- Embedding `crew_members` from `shifts` must name the foreign key
  (`crew_members!shifts_crew_member_id_fkey`): `shift_responses` and
  `pay_lines` also link the two tables, so PostgREST finds more than one path.

## Order ledger (Wave C, module 16)

Every Captura order, read through the API into `captura_orders`, one row per
Captura order id, with its gallery in `captura_galleries`. The mapping in
`lib/orders/map.ts` follows the SNAP OS ledger (`ingest_api_orders.py`):
money in dollars, order date in the company time zone, Captura's order types
folded to prepay, gallery, internal (SNAP's own "blueprint" orders) and
reprint, refunds kept as a positive amount, shipments folded to the slowest
part. Adjustment rows Captura lists among orders (refunds, chargebacks,
commissions) are counted and skipped; the original order's refunded amount
already carries a refund. No names, addresses or emails are stored: a buyer
is a 16-character key from a hash of the company id and the billing email.
Line items are not stored, because the order list does not carry them.

- **Sync** (`lib/orders/sync.ts`, service role, Captura read only): each run
  reads the last few days (`orders.recent_days`, default 3), then walks the
  history a week at a time from `orders.history_from`, resuming at the page
  where the last run stopped (`captura_order_sync`), then refreshes a few
  galleries with an order in the last 60 days in full, because an old
  prepay order's shipment and refund change after its order date.
  Captura's `orderStartDate` is exclusive and `orderEndDate` inclusive.
- **When it runs:** `/api/cron/orders` four times a day for companies whose
  `orders.sync_enabled` is true (off until Josh says), or from the orders
  page. While the history is loading, the page's button keeps calling the
  server action batch after batch until the history is in or the person
  stops it.
- **Reading:** owner, admin and office only (RLS). `order_gallery_totals`
  and `order_daily_totals` run as the caller. Internal orders are counted
  apart and left out of every money figure; refunds are shown, never taken
  off the gross.
- **Jobs:** a gallery's job is `job_links.captura_gallery_id`, so the tie
  lives in one place. `link_gallery_to_job` (ops editors) sets it from the
  orders page and clears it from any other job. A gallery tied to a job
  counts in the season of the job's first photo day; one that is not counts
  in the season of its first order.
- **Pages:** `/orders` (comparisons with the same days a year earlier,
  totals and galleries by season, linking) and an Orders card on the job
  page when the job has a gallery.

## Makeup and retake scheduler

Parents book a makeup or retake themselves; the office sees the bookings,
prints a photo slip for each and ticks off the follow-up.

- **Schedule** (`lib/makeups/schedule.ts`, no network): one company setting,
  `makeup.schedule`: open or closed, hours for each weekday (up to two
  spans), session length, bookings per time, booking notice in hours, how
  far ahead dates are offered, blackout dates, and the place and details
  parents read. A company with no setting is closed; hours and the place
  are company facts and never live in code. Dates and times are wall-clock
  values in the company time zone. Owner and admin edit it at
  `/settings/makeups`.
- **Bookings** (`makeup_bookings`): one row per session with the player,
  parent contact, optional order number, status (booked, photographed, did
  not come, cancelled), the online code for the slip and five follow-up
  boxes. A unique index on (company, date, time, seat) for rows that are not
  cancelled is what stops a double booking: each seat is tried in turn.
  Owner, admin and office work the rows, support reads them, crew and
  coordinators see nothing. The parent's own link holds a token whose hash
  is the only thing stored.
- **Public page** (`/help/[company]/makeup`, no sign-in): the server reads
  the schedule and the counts of taken times with the service role, checks
  the chosen time against the schedule again on submit, and writes the row.
  Nothing a parent sends is trusted, and no other family's booking is read.
  An order number that is on the prepay-no-photos list ties the booking to
  that case and moves it to makeup booked. `/help/[company]/makeup/b/[token]`
  shows the booking and lets the parent cancel until it starts.
- **Alerts:** a trigger writes a `makeup.booked` notice to owners, admins
  and office staff for each booking and each cancellation, and the daily job
  (`lib/makeups/reminders.ts`, `makeup_reminders()`) writes one
  `makeup.upcoming` notice on a morning with sessions. Emails for the same
  events go through `lib/mail/system.ts` when the schedule asks for them.
- **Staff pages:** `/production/makeups` (the list, status and follow-up,
  booking for a parent, finding the online code in Captura read-only),
  `/slip/[id]` (the printable photo slip with a Code 128 barcode of the
  online code and the order's details), and a count on each calendar day.
- **Makeup offer:** the offer wording may use `{booking}`, which becomes the
  booking page with the order number filled in.
