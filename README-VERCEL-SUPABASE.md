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
| `getAdminData(pin)` | `POST /api/admin {action:'data'}` |
| `adminApprove/adminAddAccount/adminResetPassword/adminResetModule` | `POST /api/admin` |
| `adminListActivities` | `POST /api/admin {action:'listactivities'}` |
| `adminAddActivity` | `POST /api/admin {action:'addactivity'}` |
| `adminArchiveActivity` | `POST /api/admin {action:'archiveactivity'}` |

Passwords are stored as **salted SHA-256** (same scheme as the Apps Script
version), scores are always recomputed server-side, and problems are locked per
attempt in the `attempts` table — so students cannot re-roll an easy matrix.
