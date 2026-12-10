# iMac helper

`snap-helper.py` runs on the production iMac. It takes over from
`job-folders.py` (SNAP-OS `_system/scripts/`), which made job folders from
Notion. The platform now says which jobs are in production.

Every 5 minutes it:

1. Asks the platform (`GET /api/helper/jobs`) which jobs to look at.
2. Makes `PHOTO IMPORT/<YY Job>/` from `~Job_Folder_Template`, with
   `Session <Job>/` from `~Session Template`, for each job that started
   production after the helper was connected. It never overwrites, moves or
   deletes anything. Jobs already in production when it was connected keep the
   folders made by hand; set the folder name on the job page ("Folder has
   another name") when it differs from `YY Job name`.
3. Counts image files (RAW, JPEG, TIFF, PNG, HEIC) per part folder in the job
   folder, in the Capture One session (leaving out Output, Trash and the cache),
   and in the NAS copy at `/Volumes/SNAP Photo/PHOTOS/<YY Job>/`, and notes a
   verify receipt there.
4. Sends those counts and folder names (`POST /api/helper/report`). Never
   images, file contents or passwords. Only the team folder QA below sends
   file names.

The platform marks the **import done** when as many part folders hold images
as photographers were booked on the job (at least one; the session when the
folder has no parts), and **on the NAS** when the Capture One session in the
NAS copy (`Session ...`, leaving out Output, Trash and the cache) holds at least
as many originals as were ever seen in PHOTO IMPORT. From version 1.1.0 the job
page shows the NAS session's originals and `FINAL JPEGS` separately (Josh,
2026-11-30); older versions sent one total for the whole folder. The job page shows both, and the
production board shows them on each card.

## Teams board listing (from version 1.4.0)

For each job whose team QA or Team Composites step is open on the platform,
the helper lists the job's `TEAMS` folder on the NAS once a minute:

- how many cut-out PNGs each folder in `TEAMS/PNG` holds, and
- the names and save times of the finished composites in `TEAMS/JPEG` (a file
  is listed once it has not been written to for 15 seconds).

It reads only. The listing is names and counts, and it is sent again only
when something changed, and otherwise every 10 minutes. The platform shows
the result on the job's Teams board (`/production/<job>/teams`), beside the
counts it reads from Captura. A composite must be named after its team
(`<team>.jpg`, a split team's second file `<team>_2.jpg`); any other name is
shown on the board as matching no team.

`install` sets up a second scheduled run for this (`com.snapphoto.snap-helper-teams`,
every minute), so after replacing the script with 1.4.0 run `install` once more.
`python3 snap-helper.py teams --dry-run` prints what would be sent.

### Composite pictures (from version 1.5.0)

After the listing, the helper sends the platform a web-size copy (longest side
1,600 pixels, JPEG) of each finished composite in `TEAMS/JPEG`, so the board
shows the picture on its team. This is the one kind of image that leaves the
NAS (Josh, 2026-12-07); cut-outs, originals and QA contact sheets never do.
The file on the NAS is only read. A composite is sent once, and again when it
is saved again; at most about 35 seconds of each minute go to pictures, so a
folder full of composites fills in over a few minutes. The copy is made with
Pillow when it is installed, otherwise with macOS's `sips`. The platform keeps
the pictures in private storage, shows them only to signed-in office and
support people, and removes them 30 days after the job closes out (a Setting).
No new scheduled run: replace the script and the next minute's listing uses it.

## Team folder QA (from version 1.3.0)

After the counts are sent, the helper checks the team cut-out folders of each
job whose QA step is open on the platform (the production step with the
`team_qa` panel, "QA Team png folders & rename coach images with TOP_"). It
is the script half of the SNAP-OS `team-png-qa` skill; looking at jerseys,
uniforms and ages is still done from the contact sheet.

1. It waits until `<NAS job folder>/TEAMS/PNG/<team>/` holds the same files at
   two checks in a row, so a copy still running is never judged.
2. It lists duplicated people (twice in a team, or a player in two teams),
   coaches typed as players, teams of three players or fewer, empty folders,
   file names that do not follow `Last-First-player|coach-FRAME_T.png`, and
   coaches on more than one team.
3. It adds `TOP_` to the front of every coach file that lacks it (Josh,
   2026-12-07: rename them without asking). This is the only change the helper
   ever makes on the NAS. It never renames over an existing file and never
   touches a player's file.
4. It writes `sheetNN.jpg` and `Team cut-out contact sheet.pdf` into
   `<NAS job folder>/TEAMS/QA/`. This needs Pillow, once:
   `/usr/bin/python3 -m pip install --user pillow`. Without it the list still
   arrives and the job says why there is no sheet.
5. It sends the list (`POST /api/helper/qa`): team names and the cut-out file
   names concerned. Images stay on the NAS.

The job's Production view shows the list under the QA step, and the board
card shows "QA: 3 to fix, 2 to check". A person ticks lines off and finishes
the step. When the files change (a team exported again), the helper checks
again, drops what no longer holds and keeps the ticks on what does.

`python3 snap-helper.py qa --dry-run` prints what it would report and rename
for every job on the list, and changes and sends nothing. The QA has its own
time limit (15 minutes, `SNAP_HELPER_QA_LIMIT`), apart from the 4 minutes of
the check.

Not included yet: the Captura flags the skill folds in (no team pose, two
records), and the visual check.

## Setup on the iMac

1. In the platform: Settings, Integrations, iMac helper, **Connect a
   computer**. It shows a key once.
2. Copy `snap-helper.py` to the iMac (for example `~/OS/_system/scripts/`).
3. `python3 snap-helper.py setup https://<platform address>` and paste the key
   when asked (twice). It is saved in the login Keychain as
   `snap-platform-helper`.
4. `python3 snap-helper.py run` once. It should end with "reported N jobs".
5. `python3 snap-helper.py install` starts the 5-minute run and switches off
   the old job-folders check (its plist is renamed to `.off`). If macOS asks
   whether python3 may use the Keychain item, choose Always Allow.
6. Give the background run access to the NAS: System Settings, Privacy &
   Security, Full Disk Access, press +, then Cmd+Shift+G, type
   `/usr/bin/python3`, choose Open and switch it on. Without it, macOS lets
   the 5-minute run see that a NAS folder exists but not look inside it (a run
   from Terminal works because Terminal has its own access). From version
   1.0.1 the helper reports this in Settings instead of counting 0.

## When a check gets stuck (from version 1.2.0)

launchd never starts a check while the last one is still running, so one
stuck check used to stop every later one without a word (2026-12-04: the log
went silent at 12:56 AM and a job started that afternoon got no folder).

- A check still going after 4 minutes is stopped. The log says
  `STOPPED: the last check was stopped after 4 minutes while <step>`, and the
  next report carries the same line to Settings and Today.
- Reading the key from the Keychain is given 20 seconds. A locked Keychain or
  a box asking whether python3 may read the key no longer waits for ever.
- Folders are made for every job before anything is counted, so a NAS that
  stopped answering cannot hold up a new job's folder.
- The platform says so when a job in production has waited 15 minutes for its
  folder: a line on Today, a notice on the production board, and
  "No folder yet" on the job's card.

To update the iMac: replace `snap-helper.py` with the new file. The schedule
keeps calling `run`, so nothing needs installing again.

`status` shows what it finds; `uninstall` stops it. The log is
`~/Library/Logs/snap-helper/snap-helper.log`. To stop a computer for good,
press Disconnect next to it in Settings; its key stops working at once.

Tested end to end against the app in `e2e/helper-path.spec.ts` with temporary
folders. Not yet run on the iMac, the real templates or NASTY.

## Check now (from version 1.6.0)

The team folder QA waits until a job's cut-outs look the same at two checks
five minutes apart, so a person who has just finished a download waits up to
ten minutes. From 1.6.0 the office can press **Check now** under the QA step
on `/production/<job>` (or at the top of the job's Teams board):

1. The button adds a request. The one-minute run (`teams-run`) sees it the
   next time it asks the platform which jobs to list.
2. The helper tells the platform it has **started**, then checks that job's
   team folders at once. In place of the five-minute second look it looks
   twice 8 seconds apart (`SNAP_HELPER_SETTLE`); if files are still arriving
   after six looks it stops and says so.
3. It tells the platform how it ended: **finished** with one line of counts
   ("213 cut-outs in 13 teams, 0 to look into, ...") or **did not finish** with
   the reason (NAS not mounted, no `TEAMS/PNG` folder, files still arriving).

The page shows each stage and asks for news every 5 seconds while a request
is on its way. A request nobody picked up in 30 minutes is dropped. The Teams
board listing waits while an asked-for check runs, and the scheduled QA and an
asked-for one never work the same folders at once (`qa.lock` beside
`state.json`).

The one-minute run also tells the platform whether the NAS is mounted, every
minute, so the page can say "The NAS is not mounted on the iMac" instead of
the QA quietly doing nothing.

Updating from 1.4.0 or 1.5.0 needs only the new script in place; the scheduled
runs stay as they are (no `install`).
