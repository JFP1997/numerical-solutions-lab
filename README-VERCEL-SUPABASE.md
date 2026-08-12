# Numerical Solutions Laboratory — Vercel + Supabase

This is the **migration build** of the app. The original Google Apps Script
files (`Code.gs`, `appscript.json`, `Index.html`) are kept as the legacy
version. This folder deploys the same app on **Vercel** (hosting + API routes)
with **Supabase** (Postgres database + storage).

## Live deployment

| Thing | Where |
|---|---|
| **Production app** | https://numerical-solutions-lab.vercel.app |
| **GitHub repo** | https://github.com/JFP1997/numerical-solutions-lab (private) |
| **Vercel project** | https://vercel.com/jhundel-hobby/numerical-solutions-lab |
| **Supabase project** | `plvsxzfrsybbcmthkueq` (region `ap-southeast-2`) |

> 🔁 **Auto-deploy is wired up.** Every push to `main` on GitHub is
> automatically deployed to Vercel production. Pull requests get preview
> deployments. No manual deploy needed.

```
├─ api/                  Vercel serverless functions (replaces Code.gs endpoints)
│   ├─ auth.js           session / register / login
│   ├─ modules.js        start / validate / finalize / giveup
│   └─ admin.js          instructor portal (PIN-protected)
├─ lib/
│   ├─ solvers.js        numerical-method solvers (ported from Code.gs, identical math)
│   ├─ db.js             Supabase client + password hashing helpers
│   └─ client.js         drop-in `google.script.run` replacement (fetch-based)
├─ supabase/migrations/  0001_init.sql — schema (accounts, module_status, scores, attempts)
├─ scripts/connect.ps1   installs CLIs, signs you in, links the project
├─ vercel.json           Vercel config (rewrites, CORS)
├─ package.json          scripts (dev, deploy, login, db:migrate, setup)
└─ .env.example          environment variables to configure
```

---

## 1) Sign in to Vercel & Supabase CLIs

Both CLIs need **Node.js**. Install it from https://nodejs.org/ if missing, then:

### Option A — one script (recommended)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\connect.ps1
```
It installs both CLIs, then signs you in and links the project.

### Option B — run each step yourself
```powershell
npm install -g vercel@latest supabase@latest

# Sign in to Vercel — opens a browser:
#   https://vercel.com/oauth/authorize
vercel login

# Sign in to Supabase — opens a browser to generate an access token:
#   https://supabase.com/dashboard/account/tokens
supabase login
```

### Option C — VS Code tasks
Open the Command Palette → **Tasks: Run Task** → choose:
- **Sign in to Vercel**
- **Sign in to Supabase**
- **Link Vercel project**
- **Run connect script (install CLIs + sign in + link)**

> ⚠️ These are interactive — they open a browser and wait for **you** to
> approve/grant access, so run them yourself rather than asking the assistant
> to execute them.

---

## 2) Create the Supabase database

1. Create a project at https://supabase.com (note the project URL).
2. Link this folder to it:
   ```powershell
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   ```
3. Apply the schema:
   ```powershell
   npm run db:migrate     # = supabase db push
   ```
   > ✅ Already applied to `plvsxzfrsybbcmthkueq` (migrations `0001`, `0002`).
4. Seed the built-in activities (the 5 numerical methods):
   ```powershell
   npm run db:seed
   ```
   > ✅ Already seeded.
5. **Manual step — storage bucket.** The CLI can't create buckets; create a
   **public** bucket named `lab-files` in the Supabase dashboard:
   **Storage → New bucket → name `lab-files` → Public**.

---

## LMS — activities

This build is a **learning management system**. Every module is an *activity*:

- **Linear System** — a random 4×4 system the student solves step by step with
  one of the 5 numerical methods (validated by the solver engine).
- **Quiz** — custom step-by-step Q&A (numbers, text, multiple choice).

The instructor can add activities from **Instructor Portal → Activities**. The
definition is a JSON object following **`ACTIVITY-SCHEMA.md`** — a documented
format that AI assistants (Gemini, ChatGPT, …) can read to author activities.
A ready-to-paste prompt lives in **`AI-ACTIVITY-PROMPT.md`** (also available via
the **"📋 Copy AI prompt"** button in the admin portal).

### Assessment & attempt rules
- Each **step** allows up to **3 attempts** with degrading grades:
  **1st = 100 %, 2nd = 75 %, 3rd = 60 %** of that step's points; a wrong 3rd
  attempt scores **0** and the **correct answer is revealed** in red so the
  student can proceed to the next step.
- Every module has a **20-minute countdown** (configurable per activity via
  `config.timeLimitMinutes`). When it hits 0:00, unfinished steps are locked at
  0 and the student is sent to the upload/submit screen.
- The random linear-system problem is **deterministic per student ID** — every
  student gets a stable, unique dataset; a fresh one is generated after a reset.
- A student **cannot leave a started module** (sidebar/back blocked) until they
  **submit**. After submitting they can **review** their answers vs the correct
  ones, step by step, from the Home screen.
- Solutions are uploaded as **PDF or images only**, and only after all steps are
  complete (or the timer expires).

### Staff access
- Staff sign in from the **login page only** (subtle "Staff access" link) with a
  **username + password** (default: `adminjhundel` / `jhundel1497`, seeded by
  `npm run db:seed`). Students never see an admin entry point.

---

## 3) Configure environment variables

Copy `.env.example` → `.env.local` and fill in:

| Variable | Where to find it |
|---|---|
| `SUPABASE_URL` | Supabase Dashboard → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Same page → `service_role` secret key (server-side only) |
| `ADMIN_PIN` | Your instructor portal PIN (default `Iron450`) |
| `REQUIRE_APPROVAL` | `true` = new students need admin approval |
| `APP_URL` | Public base URL for reset links (default `https://numerical-solutions-lab.vercel.app`) |

Password-reset emails are sent through **Supabase Auth** (no extra service
needed). If Supabase's built-in mailer is unavailable or rate-limited (free
tier), the app still returns a working recovery link on the forgot page. For
reliable delivery to students, configure **custom SMTP** in Supabase Dashboard →
Authentication → SMTP. `RESEND_API_KEY` / `EMAIL_FROM` are no longer used by the
reset flow and can be removed.

For **Vercel**, set the same variables in Project → Settings → Environment
Variables (or use `vercel env add`).

---

## 4) Run & deploy

```powershell
npm install
vercel dev        # local development (http://localhost:3000)
npm run deploy    # deploy to production (vercel --prod)
```

**Everyday workflow (recommended):** make your changes, then

```powershell
git add -A
git commit -m "describe the change"
git push origin main
```

GitHub → Vercel integration deploys it automatically. If you changed the
database schema, also run `npm run db:migrate` to push migrations to Supabase.

---

## 5) Front-end ↔ API wiring

`Index.html` uses `google.script.run`. Outside Apps Script it loads the shim
**before** the main script, which redirects every call to the Vercel API:

```html
<script src="lib/client.js"></script>
<!-- ...your existing <script> ... -->
```

`lib/client.js` maps every `google.script.run.<method>(...)` call to the matching
`/api/...` route with identical response shapes, so no other front-end changes
are needed.

---

## API quick reference

| Front-end call | Route |
|---|---|
| `getCurrentUserEmail()` | `POST /api/auth {action:'session'}` |
| `getDashboardData(id, password)` | `POST /api/auth {action:'login'}` |
| `registerStudent(id,f,l,pwd)` | `POST /api/auth {action:'register'}` |
| `getActivities(id)` | `POST /api/activities {action:'list'}` |
| `getActivityDefinition(slug)` | `POST /api/activities {action:'get'}` |
| `startModule(id, slug)` | `POST /api/modules {action:'start'}` |
| `validateMethodStep` / `validateAllSteps` | `POST /api/modules {action:'validate'}` |
| `finalizeLab` / `giveUpLab` | `POST /api/modules {action:'finalize'/'giveup'}` |

---

## 6) What changed (2026-08-11)

### Admin login + plain-text password
- The instructor portal no longer uses a salted hash for staff. Staff/admin
  passwords are stored **in plaintext** in the new `accounts.password_plain`
  column so you can read them directly in the Supabase table (and they show in
  the portal → Students → **Password** column for admin rows).
- Students are unchanged — they still use salted SHA-256 hashes.
- **Apply:** `npm run db:migrate` (applies migration `0004`), then
  `npm run db:seed` to backfill the seeded admin (`adminjhundel`) with its
  plain password. Existing admins added via the portal now also require/save a
  password.

### Uploads are visible on the admin portal
- Solutions upload to the **public** `lab-files` Supabase storage bucket
  (path `{student_id}/{slug}_{ts}.{ext}`) and the URL is saved on `scores` /
  `attempts`.
- The admin portal now renders **Recent Submissions** with a real header row and
  a clickable **📎 View file** link, plus an **Attempt Log** table.
- ⚠️ Make sure the `lab-files` bucket is **Public** in the Supabase dashboard,
  otherwise the links return 403.

### Anti-cheat tab-switch counter
- Every time a student switches tabs / leaves the window during an attempt, the
  counter increments (`attempts.tab_switches`, also copied to `scores`).
- The student sees a live **⚠ Tab switches** badge in the module top bar; the
  instructor sees the count in **Recent Submissions** and **Attempt Log**.

### No "continue" — leaving forfeits the attempt
- A student can no longer resume an unfinished module. Leaving, refreshing, or
  logging out **forfeits** the attempt: the accumulated step score is computed
  and recorded, and the attempt is closed (`giveup` via `beforeunload` beacon +
  `logout`/navigation).
- The server also forfeits any leftover `in-progress` attempt when the module is
  next started, so there is never a resume path. An admin can still reset a
  module to allow a retake.

## 8) Round-3 features (2026-08-12)

- **5-decimal rounding**: numeric answers are graded to **±2×10⁻⁵** (answers
  rounded to 5 decimal places); displayed solutions are rounded to 5 places.
  Rounding is mentioned in each module's instructions.
- **Password reset (email)**: "Forgot password?" on the login page issues a
  token and emails a **custom** reset link (`lib/email.js` — Resend when
  `RESEND_API_KEY` is set; otherwise the link is shown in dev). Reset links are
  valid 1 hour. Profile → **Change password** requires the current password.
- **Profile**: edit name/email and upload a **profile picture** (stored in
  `lab-files/avatars/`, shown in the sidebar + hero). Requires the current
  password.
- **Topics**: activities are grouped by a **topic** (default "System of Linear
  Equations") shown to students; admin-customizable in the builder.
- **Module instructions**: an **i** icon on every module card and an **ℹ
  Instructions** button in the module top bar open a usage-info modal
  (don't refresh/leave, rounding limits, upload required, stop-timer note). The
  text is admin-customizable per activity (`usage_instructions`).
- **File types**: solution uploads accept PDF + all image types
  (png/jpg/jpeg/gif/webp/bmp/tif/tiff/heic/heif/svg/avif/ico).
- **Stop timer**: after the last step is completed a **⏹ Stop timer** button
  appears; it bypasses the countdown (persisted via `attempts.timer_stopped_at`)
  so students can upload at their own pace.
- **Practice mode**: each module has a **🧪 Practice** button — unlimited
  attempts, no timer, no upload, a **💡 Show answer** guess feature, and results
  are stored in a separate **`practice_attempts`** table (never the real scores).
- **UI/UX**: author **footer** with the creator's social links, star **reviews**
  section (students post; instructors moderate/delete), name + ID shown
  throughout the instructor monitoring tables, and general visual polish.
- **DB**: migration `0005` (avatar, topic, usage_instructions, timer_stopped_at,
  password_resets, practice_attempts, reviews). Re-run `npm run db:migrate` and
  `npm run db:seed`.
- **Elimination formula bar** (from the earlier round): Gaussian / Gauss-Jordan
  show a sticky side bar that restates the method and progressively reveals the
  exact row operations as attempts are used.

## 9) Round-4 features (2026-08-12)

- **Practice mode fixes**: "💡 Show answer" now works on every module and step
  even before the student hits Check (it fetches the correct values directly),
  a **🙈 Hide answer** button re-enables editing, and after showing the answer
  a **Next → / Finish →** button advances (no more getting stuck). A new audit
  check confirms every `practice-start` returns a different problem.
- **Password reset email (Supabase Auth)**: "Forgot password?" now sends the
  reset email through **Supabase's own mailer** (`resetPasswordForEmail`). Each
  account is auto-synced into Supabase Auth (with `account_id` recorded) so the
  mailer can reach it; the recovery link lands back on the app
  (`/?supabase_reset=1`), where the reset form verifies the token and updates
  **both** the Supabase Auth password and the app's `accounts` table. If the
  mailer is rate-limited/unreachable (free tier), the app shows a working
  recovery link on the forgot page instead. Legacy `?reset=` links still work.
- **Session persistence**: after login the session is stored in `sessionStorage`
  and silently restored on refresh — refreshing **no longer logs you out**
  (students keep their account, admins keep the portal). Refreshing mid-module
  still **forfeits the open attempt** (anti-cheat) — that behavior is unchanged.
- **Inactivity logout**: after **5 minutes** of inactivity a prompt counts down
  "Are you still there?" for 2 minutes; no response logs the user out
  (`Logged out due to inactivity.`). Any mouse/keyboard/touch activity resets
  the timer.
- **Admin: edit activity**: the catalog now has a **✏️ Edit** button that loads
  any activity into the Builder (title, slug, topic, usage text, config, JSON),
  ready to tweak and Save. Saving an edit **preserves the activity order**
  (`sort_order` is kept on upsert). The Builder also gained a **Grades** field
  (e.g. `100, 75, 60`); it merges Time/Attempts/Grades into the JSON unless the
  JSON was edited by hand (then the JSON wins).
- **Admin: collapsible reset-password panel**: the per-row "Reset pwd" button
  opens a reusable **🔑 Reset a password** panel (ID + new password + confirm)
  instead of a browser prompt.
- **Layout presets + phone**: the admin panel has a 🎨 **Layout** chooser
  (Compact / Standard / Comfortable / Wide) persisted in `localStorage` and
  applied as body classes; module cards got a softer border, admin tables scroll
  horizontally on small screens, and the phone layout is single-column.

## 10) Round-5 improvements (2026-08-12)

- **Google Drive uploads** (`lib/drive.js`): solution files and avatars are
  uploaded to the shared Drive folder (`1I_KhvWLtWAbjXJkjl8iIWxVB-bkZCHD9`) when a
  Google **service account** is configured (`GOOGLE_SERVICE_ACCOUNT_JSON`, plus
  optional `GOOGLE_DRIVE_FOLDER_ID`), offloading Supabase Storage. Each file is
  made viewable by link. Without the service account, uploads fall back to the
  `lab-files` bucket. To move the existing files, run
  `npm run db:drive` (`scripts/migrate-to-drive.js`, add `--delete` to remove
  them from Supabase afterwards). Setup: Google Cloud → IAM → Service Accounts →
  create key (JSON) → share the Drive folder with the service-account email.
- **Formula bar reveals only after all attempts**: on Gaussian / Gauss-Jordan,
  the exact row operations now appear only once all `N` attempts on a step are
  used (or the step is revealed / the timer expires) — not after 1 wrong try.
- **Answered steps stay visible**: after a step is answered correctly, the step
  is kept open with the student's submitted answer (read-only) so they can
  review previous steps; the next step opens beneath. Same for **practice mode**.
- **Forfeit & Exit fixed**: leaving a locked module now actually navigates home
  (the attempt is forfeited and the partial score recorded server-side).
- **Module cards show ⏱ time · 📝 steps**: the student home cards now display
  each module's time limit and step count (from the activity definition).
- **Reset removes the submission**: `resetmodule` now also deletes the student's
  `scores` row, so a reset activity disappears from the admin Recent Submissions
  monitoring (new audit check: `reset removes the submission from scores`).
- **Expert math audit**: verified all 5 solvers (determinants, integer
  elimination, Jacobi/Gauss-Seidel with sign-changed setup, per-cell grading,
  zero-row guard, formula-bar ops matching the engine). Improvement added: exact
  problems are now rejected when the solution is unwieldy (max |x_i| ≤ 25), so
  Cramer's / Gaussian / Gauss-Jordan stay pleasant to solve by hand.
- **Password-reset email moved to Brevo SMTP** (`lib/email.js`, `nodemailer`):
  forgot-password sends the custom reset email through `smtp-relay.brevo.com`
  using `BREVO_SMTP_KEY` + `BREVO_SMTP_USER` (your Brevo account email = the
  SMTP login). If Brevo isn't configured, the reset link is shown on the forgot
  page. Add the same vars to Vercel.

## 11) Round-6 updates (2026-08-12)

- **Flexible activity kinds**: the `kind` field is no longer limited to
  `linear-system`/`quiz`. The builder uses a free-text Kind box with presets
  (Linear System, Quiz, Lecture, Lab, Project, Exam, …). Backend accepts any
  kind: `linear-system` keeps the solver math, everything else validates
  quiz-style, and informational steps (a prompt with no inputs) are
  auto-correct. The kind label is shown on cards/catalog/preview.
- **Forfeited status**: leaving a module mid-attempt now marks the attempt
  `forfeited` and the card shows **Forfeited · score%** with a **Review** button
  (instead of Pending). Needs **migration 0006** (see below).
- **Locked module review**: the result page now renders the **actual module** —
  the system, matrices/equations and every step exactly as the student saw
  them — with their submitted entries filled in and **locked**; wrong cells
  show the correct value. No more flat key/value list.
- **Brevo email via API**: reset emails now prefer the Brevo **REST API**
  (`BREVO_API_KEY`, `xkeysib-…`) with SMTP (`BREVO_SMTP_USER` + `BREVO_SMTP_KEY`)
  as fallback. NOTE: Brevo requires approving the sending IP (Settings → API
  Keys → IP access control); for Vercel, add Vercel's egress IP ranges (or
  create an SMTP key, which isn't IP-restricted).
- **Drive via Apps Script** (`scripts/gas-uploader.gs`): because a Google Cloud
  service account isn't possible, uploads can go through a **Google Apps Script
  web app** that saves into the Drive folder as your own account. Deploy the
  script as a web app (Execute as: Me, Access: Anyone) and set `GAS_WEBAPP_URL`.
  Uploads use it when set, otherwise fall back to Supabase Storage.

## 12) Migration 0006 (apply this)

Two features need one SQL migration. Run it in the Supabase Dashboard → SQL
Editor (or `supabase db push` with your DB password) — the file is at
`supabase/migrations/0006_forfeited.sql`:

```sql
alter table public.attempts drop constraint if exists attempts_status_check;
alter table public.attempts add constraint attempts_status_check check (status in ('in-progress', 'finished', 'forfeited'));
alter table public.activity_progress drop constraint if exists activity_progress_status_check;
alter table public.activity_progress add constraint activity_progress_status_check check (status in ('Pending', 'In Progress', 'Finished', 'Forfeited'));
alter table public.activities drop constraint if exists activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind is not null and length(kind) between 1 and 40);
```

Until it's applied, the app degrades gracefully (forfeits record as Finished,
custom kinds are gated), so nothing breaks.

## 7) Audit run (2026-08-11) — all 5 modules + both portals verified

An end-to-end audit harness (`scripts/e2e-audit.js`, run with
`npm run db:audit`) exercised every activity and both portals against the real
backend: register → admin approve → login → solve **cramers, gaussian,
gaussjordan, jacobi, seidel** (all steps correct on 1st attempt = 100 %) →
finalize → forfeit (partial score) → no-resume → upload → admin actions → tab
switches. **47/47 checks pass.**

Fixes + improvements found during the audit:
- **Critical grading fix:** an all-zero matrix row was accepted as a "scalar
  multiple" of any non-zero row (students could type zeros and get 100 %).
  `matrixRowEquivalent` now rejects a zero row unless the expected row is also
  zero. Fixed in `lib/solvers.js` (live engine) and `Code.gs` (legacy parity).
- **Uploads were broken:** the `lab-files` storage bucket did not exist, so every
  upload silently returned `No File Uploaded`. The bucket is now auto-created
  (public) by `npm run db:seed` (service-role Storage API), and uploads were
  verified returning a public URL (HTTP 200).
- **`vercel dev` recursion:** `package.json` had `dev`/`start` scripts pointing
  back at `vercel dev` (Vercel refuses). Removed them; run `vercel dev`
  directly. If `.env.local` isn't picked up in dev, load it into the shell
  session first (or rely on `npm run db:*` which use `--env-file`).
- **Step reveal:** future steps are now genuinely locked (only the current step
  is shown) and unlock sequentially, matching the "reveal step X+1" hint.
- **Student results** now show the recorded **tab-switch count**.
- **Forfeit & Exit** button in the module top bar (explicit leave → forfeit).
- **CSV export** (Accounts / Submissions / Attempts) in the instructor portal.
- **`npm run db:audit`** re-runs the full E2E check at any time.
| `getAdminData(pin)` | `POST /api/admin {action:'data'}` |
| `adminApprove/adminAddAccount/adminResetPassword/adminResetModule` | `POST /api/admin` |
| `adminListActivities` | `POST /api/admin {action:'listactivities'}` |
| `adminAddActivity` | `POST /api/admin {action:'addactivity'}` |
| `adminArchiveActivity` | `POST /api/admin {action:'archiveactivity'}` |

Passwords are stored as **salted SHA-256** (same scheme as the Apps Script
version), scores are always recomputed server-side, and problems are locked per
attempt in the `attempts` table — so students cannot re-roll an easy matrix.
