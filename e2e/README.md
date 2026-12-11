# End-to-end tests

The real app, driven in a browser, against a throwaway local Supabase. They
never reach the hosted project, Gmail, Twilio, Captura or the Claude API.

    npm run test:e2e          # resets the local database, builds, runs everything
    E2E_DEV=1 npm run test:e2e -- e2e/support-path.spec.ts   # one file, dev server

Needs Docker and `psql`. `scripts/e2e-db.sh` starts Supabase from
`e2e/supabase/config.toml`, applies the first migration, adds the test company
(`fixtures/company.sql`), applies the other migrations, then loads
`fixtures/seed.sql`. Each run starts from a clean database
(`E2E_SKIP_RESET=1` skips the reset).

| Spec | Path it proves |
| --- | --- |
| `booking-path` | Season board hold, portal link, coordinator signs, adds teams, schedule blocked until complete, submitted |
| `support-path` | Customer email read from the mailbox, reply sent, test mode holds it to the test address; a drafted offer approved in the queue and sent |
| `staffing-path` | Shifts added and published, taken on a phone, pay added, approved and marked paid |
| `posing-path` | The office builds a posing gallery with pictures, the job picks it up by its sport, a crew member swipes through it on a phone, and the office switches it off for the job |
| `crew-signin-path` | The office invites a crew member; they choose a password on the emailed link, then sign in with it, with an emailed code, and after Forgot password; a stranger's address gets nothing |
| `text-wording-path` | The owner rewords a crew text on the Messages page: fixed opening and ending, too-long wording refused, saved, then back to the original |
| `copy-block-path` | The owner writes the gallery welcome message as a copy block and chooses it for a production step; the job's step shows it filled in and copies only once the coupon code and expiry date are set |
| `owner-brief-path` | A saved morning brief shows on Owner home with only its own links live; past takes are kept; the column beside it shows the day's figures, what moved since the brief before and a calendar that opens a past day in place; the owner picks a style and writes a note in Settings; with no Claude key Write it again says so; the brief host trial stays hidden with no Nuance key |
| `help-path` | A parent books a makeup on a phone, gets the confirmation, cancels |
| `test-set` | A finished support conversation is added to the agent test set; a run refuses cleanly with no Claude key |
| `shortcuts` | Control and a letter opens each main page on a Mac (Ctrl, Alt and the letter elsewhere); nothing happens while typing or for a page outside the person's menu |
| `tasks-grouping` | Tasks of one job sit under that job's heading with a count, late flag, Open the job and Production links and step progress; a closed heading stays closed; the box at the left finishes a task and Undo brings it back; a whole job's dates move together and its tasks are handed over; the list reads by due day; a new task is tied to a job |
| `contacts-path` | An empty job gets its league's main contact in one click; a new person is added to the job and its league, listed without getting the job's emails; the same address is refused; main contact moves; the contact book searches, flags duplicates and merges two records |
| `smoke` | Signed-out visitors go to sign in; the main staff pages load |

**Mail.** `fake-gmail.ts` stands in for Google on 127.0.0.1:3199. Setup stores
a throwaway Workspace key whose token address points there, and the app reads
`E2E_GMAIL_API`, which `lib/gmail/client.ts` accepts only for a loopback
address. Tests read what was sent from the fake.

**Sign-in.** Tests sign in with a password through the local auth, not Google.
Users and roles come from the staff invites in the seed.

**Docker images.** The script pulls from Docker Hub
(`SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`) because some networks block the
default registry.
