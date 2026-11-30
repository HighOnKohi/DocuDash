# DocuDash — Deployment Guide

This guide covers deploying DocuDash to **Supabase** (database, Auth, private Storage, Realtime), **Vercel** (Expo Web SPA + `/api/*` Serverless Functions), **Resend** (transactional notifications), and **EAS** (Android/iOS native builds).

---

## 1. Supabase Project Setup

1. Create a new project at [supabase.com](https://supabase.com) (recommended region: **Southeast Asia — Singapore** for lowest latency to the Philippines).
2. Open the **SQL Editor** and run the migrations in order:
   1. `supabase/migrations/001_schema.sql`
   2. `supabase/migrations/002_rls_policies.sql`
   3. `supabase/migrations/003_rpc_functions.sql`
   4. `supabase/migrations/004_storage.sql`
   5. `supabase/migrations/005_barangays_and_payments.sql`
   6. `supabase/migrations/006_push_tokens.sql`
   7. `supabase/migrations/007_app_manager_bootstrap.sql` *(optional: allows bootstrapping the configured App Manager account directly via Supabase Dashboard → Authentication → Users)*
   8. `supabase/migrations/008_oauth_profile_onboarding.sql`
3. Verify the setup:
   - **Table Editor:** `document_types` contains the 4 seeded barangay documents; RLS is enabled across all 9 `public` tables (`profiles`, `document_types`, `pickup_slots`, `requests`, `request_attachments`, `audit_logs`, `barangays`, `barangay_admin_requests`, `user_push_tokens`).
   - **Storage:** `requirements` bucket exists and is marked **Private** (`public = false`), and `barangay-assets` exists and is marked **Public** (`public = true`) for staff-uploaded Barangay Treasury GCash QR images.
   - **Database → Replication / Publications:** `supabase_realtime` includes `public.requests` and `public.pickup_slots`.
4. **Authentication Settings & Google OAuth:**
   - Under **Authentication → URL Configuration**, set **Site URL** to `https://www.docudash-ph.online` (or `https://docu-dash-ph.vercel.app`) and add these **Redirect URLs**:
     - `https://www.docudash-ph.online/auth-callback`
     - `https://www.docudash-ph.online/**`
     - `https://docu-dash-ph.vercel.app/auth-callback`
     - `https://docu-dash-ph.vercel.app/**`
     - `docudash://auth-callback`
     - `http://localhost:8081/auth-callback` (for local Expo Web development)
   - Under **Authentication → Sign In / Providers**:
     - **Google (Web GIS + Fallback OAuth):** Enable Google provider with your Google Cloud **Web application** OAuth 2.0 Client ID & Client Secret. Add `https://www.docudash-ph.online`, `https://docu-dash-ph.vercel.app`, and `http://localhost:8081` under **Authorized JavaScript origins** in Google Cloud Console (so Web Google Identity Services `signInWithIdToken` authenticates directly against your domain without exposing `*.supabase.co`), and keep Supabase's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) under Authorized Redirect URIs as fallback.
     - **Native In-App Google Account Picker (Android / iOS):** Set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (the Web Client ID) in `.env` and Vercel, create an **Android** OAuth 2.0 Client ID in Google Cloud Console with package name `ph.gov.barangay.docudash` and your release keystore SHA-1 fingerprint, and add that Android Client ID under **Authorized Client IDs** in Supabase Google Auth settings (enable **Skip nonce checks** if targeting iOS).
   - **Domain-Branded Auth Emails:** Paste the `token_hash` HTML templates from [Email Templates](EMAIL_TEMPLATES.md) into **Authentication → Email Templates** (**Confirm signup**, **Change email address**, and **Reset password**) so confirmation and recovery links point to `https://www.docudash-ph.online/...` instead of `*.supabase.co`.
   - First-time Google sign-ups are automatically directed to `/complete-profile` to submit their full name, Philippine contact number, PSGC barangay address, and explicit RA 10173 Data Privacy consent before entering the resident portal.
   - *(Optional)* Under **Authentication → SMTP Settings**, configure Resend Custom SMTP (`smtp.resend.com`, port `465` SSL or `587` STARTTLS, username `resend`, password = your sending-only `RESEND_API_KEY`) once you have a verified domain. Without a custom domain, keep Supabase's default mailer or disable email confirmation during development.
5. **Promote the First Admin Account:**
   Signup always creates `role = 'resident'`. Register your initial admin user in the app, copy their UUID from **Authentication → Users**, and run once in the SQL Editor:
   ```sql
   update public.profiles
   set role = 'admin'
   where id = '<your-user-uuid>';
   ```
   After that, sign out and back in to enter the Barangay Staff Web Portal.

---

## 2. Resend Email Setup (Optional)

If you want `POST /api/notify-resident` to deliver emails (otherwise it logs alerts cleanly alongside live Supabase Realtime):

1. Create a **sending-only** API key (`sending_access`, never full-access) in [resend.com/api-keys](https://resend.com/api-keys).
2. Ensure the template `docudash-status-update` (7 string variables: `RESIDENT_NAME`, `HEADLINE`, `DOCUMENT_NAME`, `STATUS_LABEL`, `BODY_MESSAGE`, `PICKUP_SLOT`, `OFFICE_NOTE`) is **published** in Resend.
3. **Production domain:** Add and verify a dedicated sending subdomain (e.g., `mail.yourbarangay.ph`) in [resend.com/domains](https://resend.com/domains), add its DKIM/SPF/DMARC DNS records, and set:
   ```text
   NOTIFICATION_FROM_EMAIL=DocuDash <notifications@mail.yourbarangay.ph>
   ```
   *(Sandbox testing without a custom domain uses `DocuDash <onboarding@resend.dev>`, which can only deliver to your own Resend account email and `@resend.dev` test addresses.)*

---

## 3. Vercel Web & API Deployment

The Expo app and `api/` live at the **repository root** (`./`).

1. Import the GitHub repository into [vercel.com](https://vercel.com) and leave **Root Directory** as default (`./`).
2. `vercel.json` automatically configures:
   - `installCommand`: `npm ci`
   - `buildCommand`: `npx expo export -p web`
   - `outputDirectory`: `dist`
   - `functions`: `api/*.ts` with `maxDuration: 10` (covers all 7 serverless endpoints: `app-manager.ts`, `bot-challenge.ts`, `delete-account.ts`, `notify-resident.ts`, `purge-attachments.ts`, `request-barangay-admin.ts`, and `verify-pickup.ts`, ignoring `api/_lib/`)
   - `rewrites`: SPA fallback `/((?!api/|_expo/|icons/|manifest\.json|apple-touch-icon\.png|favicon\.ico).*)` → `/` (keeps `/api/*` and static assets intact)
   - Security headers (`Cross-Origin-Opener-Policy: same-origin-allow-popups` for Google Identity Services, HSTS, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Cache-Control: no-store` on `/api/*`)
3. Add **Environment Variables** in **Vercel Project Settings → Environment Variables**:

   **Client (bundled into SPA):**
   - `EXPO_PUBLIC_SUPABASE_URL` — `https://<ref>.supabase.co`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY` — Supabase anon key
   - `EXPO_PUBLIC_API_BASE_URL` — Leave blank on Vercel web (uses same-origin `/api/*`)
   - `EXPO_PUBLIC_TURNSTILE_SITE_KEY` — Cloudflare Turnstile public site key for Bot Protection across Web and Native *(in the Cloudflare Turnstile widget settings, add `www.docudash-ph.online`, `docu-dash-ph.vercel.app`, and `localhost` under allowed hostnames to avoid Turnstile error `110200`)*
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` — Google Cloud Web application OAuth Client ID (`*.apps.googleusercontent.com`) enabling domain-branded Web Google Identity Services and Native Google Account Picker via `signInWithIdToken`

   **Server-only (NEVER prefix with `EXPO_PUBLIC_`):**
   - `SUPABASE_URL` — `https://<ref>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key
   - `ALLOWED_ORIGINS` — Comma-separated allowed origins, e.g. `https://www.docudash-ph.online,https://docu-dash-ph.vercel.app,http://localhost:8081` (`https://docu-dash-ph.vercel.app` is also included by default in `api/_lib/http.ts`)
   - `APP_MANAGER_EMAIL` *(optional)* — Verified App Manager email address (`requireAppManager` falls back to its compiled SHA-256 digest if unset)
   - `ADMIN_REQUEST_EMAIL` *(optional)* — Recipient inbox for Barangay Admin onboarding notifications sent by `POST /api/request-barangay-admin`
   - `SMTP_HOST` *(optional)* — SMTP host for `/api/notify-resident` (defaults to `smtp.gmail.com`)
   - `SMTP_PORT` *(optional)* — SMTP port (`465` for SSL or `587` for STARTTLS; defaults to `465`)
   - `SMTP_USER` *(optional)* — SMTP login username (takes priority over Resend when set with `SMTP_PASS`)
   - `SMTP_PASS` *(optional)* — SMTP password or 16-character Gmail App Password (no spaces)
   - `SMTP_FROM` *(optional)* — Sender display string (defaults to `DocuDash <$SMTP_USER>`)
   - `RESEND_API_KEY` *(optional)* — Sending-only Resend key (used when SMTP is not configured)
   - `NOTIFICATION_FROM_EMAIL` *(optional)* — Verified sender or `DocuDash <onboarding@resend.dev>`
   - `RESEND_TEMPLATE_ID` *(optional)* — Published template ID or `docudash-status-update`
   - `CRON_SECRET` *(optional)* — Shared secret for scheduled RA 10173 retention purge jobs
   - `BOT_CHALLENGE_SECRET` *(optional)* — Dedicated HMAC-SHA256 signing secret for short-lived Turnstile proof tokens issued by `POST /api/bot-challenge`
   - `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret key paired with `EXPO_PUBLIC_TURNSTILE_SITE_KEY` for server-side `siteverify` validation across Web and Native

4. Deploy and verify:
   - Visit `https://docu-dash-ph.vercel.app` (or your custom domain `https://www.docudash-ph.online/`); confirm landing page, login, registration, and staff portal load cleanly.
   - Confirm `GET https://docu-dash-ph.vercel.app/api/verify-pickup` returns `405 method_not_allowed` JSON with `Cache-Control: no-store` (proving the serverless function is active and protected).
   - **Installable PWA:** `public/manifest.json`, `public/index.html`, and `public/icons/` configure DocuDash as an installable standalone Progressive Web App with zero security warnings on Android Chrome (**Install app / Add to Home Screen**) and iOS Safari (**Share -> Add to Home Screen**).

---

## 4. Mobile Builds (Android & iOS with EAS)

DocuDash uses Continuous Native Generation (CNG) — never commit manual `ios/` or `android/` folders. Because DocuDash includes `expo-camera`, `expo-document-picker`, and `expo-notifications`, use a local native build (`npm run android` / `npm run ios`) or an EAS build for native testing:

```bash
# Configure EAS once
npx eas-cli@latest login
npx eas-cli@latest build:configure

# Native builds default EXPO_PUBLIC_API_BASE_URL to https://docu-dash-ph.vercel.app when unset
# Override in .env or EAS if targeting a staging/local API:
# EXPO_PUBLIC_API_BASE_URL=https://docu-dash-ph.vercel.app

# Development build (Android)
npx eas-cli@latest build --platform android --profile development

# Production builds
npx eas-cli@latest build --platform android --profile production
npx eas-cli@latest build --platform ios --profile production
```

### Local Signed Release APK (Free, No EAS/Play Store Required)

`scripts/sign-apk.mjs` and `plugins/withAndroidReleaseSigning.js` automate permanent release keystore provisioning, Gradle release compilation, APK alignment/signing, and signature verification without committing secrets to Git. `scripts/sign-apk.mjs` also normalizes `JAVA_HOME` (stripping trailing `\bin`) and automatically locates an Android-compatible JDK 17–21 (such as Android Studio's JBR or JDK 21/17) even if `JAVA_HOME` is unset or points to a newer JDK.

#### Recommended Automated Workflow

```powershell
# 1. Check or auto-generate gitignored credentials/docudash-release.jks & credentials/keystore.properties
npm run android:signing-setup

# 2. Build the signed release APK and verify its certificate (pass --prebuild after app.json or native plugin changes)
npm run android:release
# or: node scripts/sign-apk.mjs --prebuild
```

Keep an offline backup of the `credentials/` folder so future sideloaded updates share the same signing certificate.

#### Manual Setup & Verification Reference

1. **Generate a private release keystore manually** (if you prefer not to use `npm run android:signing-setup`):
   ```powershell
   mkdir credentials -Force
   keytool -genkeypair -v -storetype PKCS12 -keystore credentials\docudash-release.jks -alias docudash-release -keyalg RSA -keysize 2048 -validity 10000
   ```
2. **Create `credentials\keystore.properties`** (already gitignored):
   ```properties
   DOCUDASH_UPLOAD_STORE_FILE=credentials/docudash-release.jks
   DOCUDASH_UPLOAD_KEY_ALIAS=docudash-release
   DOCUDASH_UPLOAD_STORE_PASSWORD=<your-strong-password>
   DOCUDASH_UPLOAD_KEY_PASSWORD=<your-strong-password>
   ```
3. **Manual prebuild, build, and verify** (requires JDK 17–21 in `JAVA_HOME` without trailing `\bin`):
   ```powershell
   npx expo prebuild --platform android --clean
   cd android
   .\gradlew.bat assembleRelease
   $sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
   $apksigner = (Get-ChildItem "$sdk\build-tools\*\apksigner.bat" | Sort-Object FullName -Descending | Select-Object -First 1).FullName
   & $apksigner verify --verbose --print-certs app\build\outputs\apk\release\app-release.apk
   ```
   *(Modern Android APKs with `minSdk >= 24` use APK Signature Scheme v2 rather than v1 JAR signing, so `keytool -printcert -jarfile` reports `Not a signed jar file`; use Android SDK's `apksigner` instead and confirm the certificate DN shows your `docudash-release` key, not `Android Debug`.)*
4. **Play Protect appeal (free, no Play Console required):** If Android Play Protect flags your signed sideloaded APK, submit the APK / SHA-256 fingerprint via Google's free Play Protect Appeal form (`https://support.google.com/googleplay/android-developer/contact/protectappeals`).

---

## 5. RA 10173 30-Day Attachment Retention Job (No Vercel Cron Required)

`POST /api/purge-attachments` queries `public.get_expired_attachment_paths(30)`, deletes expired ID files through the Supabase Storage API in 100-file batches (up to 500 per call), deletes the matching `request_attachments` rows only after Storage deletion succeeds, and appends a single PII-free `attachments_purged` audit log entry.

First, generate a random secret (`openssl rand -hex 32`) and add it as `CRON_SECRET` in **Vercel Project Settings → Environment Variables**. Then pick either free automated scheduler (no Vercel Cron needed):

### Option A — GitHub Actions (Already Configured)
`.github/workflows/retention-purge.yml` runs automatically every day at **03:00 AM `Asia/Manila`** (`19:00 UTC`) and supports one-click manual runs (including `dry_run` preview) in the **Actions** tab:
1. Open **GitHub Repository → Settings → Secrets and variables → Actions → New repository secret**.
2. Add `CRON_SECRET` with the exact same value set in Vercel.
3. *(Optional)* Test immediately via **Actions → RA 10173 Attachment Retention Purge → Run workflow** (try `dry_run: true` first).

### Option B — Supabase Native `pg_cron` + `pg_net` (Never Pauses on Repo Inactivity)
1. Enable `pg_cron` and `pg_net` in **Supabase Dashboard → Database → Extensions** (available on the Free tier).
2. Open `supabase/retention_pg_cron.sql`, replace `<YOUR_CRON_SECRET>` with your Vercel `CRON_SECRET`, and run it once in the **SQL Editor**.
3. The job (`docudash-ra10173-attachment-purge`) executes daily at **03:00 AM `Asia/Manila`** directly from Postgres using Supabase Vault.
