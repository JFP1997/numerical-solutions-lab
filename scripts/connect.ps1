# ============================================================
# Numerical Solutions Lab — connect to Vercel + Supabase
# Run:  powershell -ExecutionPolicy Bypass -File scripts\connect.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

Write-Host "== Numerical Solutions Lab : Vercel + Supabase setup ==" -ForegroundColor Cyan

# 0) Node.js is required for both CLIs
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "`nNode.js is not installed." -ForegroundColor Yellow
  Write-Host "Install the LTS from https://nodejs.org/  (or run:  winget install OpenJS.NodeJS.LTS)"
  Write-Host "then re-run this script."
  exit 1
}

# 1) Vercel CLI
if (-not (Get-Command vercel -ErrorAction SilentlyContinue)) {
  Write-Host "`nInstalling Vercel CLI..." -ForegroundColor Green
  npm install -g vercel@latest
}
else { Write-Host "`nVercel CLI installed: $(vercel --version)" -ForegroundColor Green }

# 2) Supabase CLI
if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
  Write-Host "`nInstalling Supabase CLI..." -ForegroundColor Green
  npm install -g supabase@latest
}
else { Write-Host "Supabase CLI installed: $(supabase --version)" -ForegroundColor Green }

Write-Host "`n=== Sign in to Vercel ===" -ForegroundColor Cyan
Write-Host "A browser will open at https://vercel.com/oauth/authorize — approve, then return here."
vercel login

Write-Host "`n=== Sign in to Supabase ===" -ForegroundColor Cyan
Write-Host "A browser will open at https://supabase.com/dashboard/account/tokens — copy the access token back into the CLI."
supabase login

Write-Host "`n=== Link this folder to a Vercel project ===" -ForegroundColor Cyan
Write-Host "Follow the prompts (create a new project or pick an existing one)."
vercel link

Write-Host "`n=== Done. Next steps ===" -ForegroundColor Green
Write-Host "  1. Copy .env.example to .env.local and fill in SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY."
Write-Host "  2. supabase db push                 # create the tables"
Write-Host "  3. vercel env add SUPABASE_URL etc  # or set env vars in the Vercel dashboard"
Write-Host "  4. vercel dev                       # run locally"
Write-Host "  5. npm run deploy                   # deploy to production"
