# Numerical Solutions Laboratory — Vercel + Supabase

This is the **migration build** of the app. The original Google Apps Script
files (`Code.gs`, `appscript.json`, `Index.html`) are kept as the legacy
version. This folder deploys the same app on **Vercel** (hosting + API routes)
with **Supabase** (Postgres database + storage).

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
├─ vercel.json           Vercel config (Node 20 functions, rewrites, CORS)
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
   supabase db push
   ```
4. Create the storage bucket for solution files:
   ```powershell
   supabase storage create lab-files
   ```
   (or create a public bucket named `lab-files` in the Supabase dashboard.)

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

---

## 5) Switch the front-end to this API

The existing `Index.html` still uses `google.script.run`. To point it at the
Vercel API, load the shim before the main script:

```html
<script src="lib/client.js"></script>
<!-- ...your existing <script> ... -->
```

`lib/client.js` maps every `google.script.run.<method>(...)` call to the matching
`/api/...` route with identical response shapes, so no other front-end changes
are needed. (`Index.html` at the repo root is the Apps Script version; copy it
to a `web/` or `public/` folder if you want to keep them separate.)

---

## API quick reference

| Front-end call | Route |
|---|---|
| `getCurrentUserEmail()` | `POST /api/auth {action:'session'}` |
| `getDashboardData(id, password)` | `POST /api/auth {action:'login'}` |
| `registerStudent(id,f,l,pwd)` | `POST /api/auth {action:'register'}` |
| `startModule(id, method)` | `POST /api/modules {action:'start'}` |
| `validateMethodStep` / `validateAllSteps` | `POST /api/modules {action:'validate'}` |
| `finalizeLab` / `giveUpLab` | `POST /api/modules {action:'finalize'/'giveup'}` |
| `getAdminData(pin)` | `POST /api/admin {action:'data'}` |
| `adminApprove/adminAddAccount/adminResetPassword/adminResetModule` | `POST /api/admin` |

Passwords are stored as **salted SHA-256** (same scheme as the Apps Script
version), scores are always recomputed server-side, and problems are locked per
attempt in the `attempts` table — so students cannot re-roll an easy matrix.
