# DocuDash — Project Master File

> Living source of truth for scope, progress, and operational state. Updated at the end of every phase.

**Last updated:** 2026-12-01 (Per-Barangay Document/Requirement Customization, Elderly-Friendly Request Wizard, In-Page Camera, Automatic Estimated Pickup Dates, Analytics/Audit Portals & Live Sync)
**Current phase:** Post-Phase 6 — Production Feature Releases, Per-Barangay Catalog Customization, Analytics/Audit Portals & Live Realtime Sync — `[x] Active & Verified`
**Next phase:** Production maintenance, EAS / Play Store distribution & localization (see Roadmap in `README.md`)

---

## 1. Project Metadata

| Field | Value |
| --- | --- |
| App name | DocuDash: A Barangay Document Pre-Processing and Scheduled Pickup Application |
| Version | 1.0.0 |
| Repository path | `HighOnKohi/DocuDash` → app root is the repository root |
| Live deployment | [www.docudash-ph.online](https://www.docudash-ph.online) ([Vercel portal](https://docu-dash-ph.vercel.app)) |
| Target platforms | Android (APK release signing via `scripts/sign-apk.mjs`), iOS (Expo native builds), Web / PWA (Vercel) |
| Language | TypeScript (strict, plus `noUncheckedIndexedAccess` and `noImplicitOverride`) |
| Framework | Expo SDK 58, React Native 0.88, React 19.3 (React Compiler), Expo Router 58 (file-based, typed routes) |
| Styling & UI | NativeWind 4.2 (Tailwind CSS 3.4), `ThemeContext` (Light / Dark / System), `expo-glass-effect` + `<GlassSurface>`, mobile `<FloatingPillNavBar />`, desktop layouts (`>= 1024px`) |
| Icons | `@expo/vector-icons/MaterialIcons` only — no emojis in UI |
| Backend | Supabase: PostgreSQL 17, Auth (Email/Password + Google OAuth), Storage (`requirements` private + `barangay-assets` public), Realtime |
| Hosting / server API | Vercel: static Expo Web export (`dist/` + `public/`) + 7 Serverless Functions in `api/` |
| Design system | Adaptive Light/Dark/System (`constants/theme.ts`). Royal Blue primary (`#01227F` light / `#3B6AE6` dark), Amber-Gold accent (`#FBC128`), surfaces `#FFFFFF` / `#111827`, muted `#F8FAFC` / `#090E1A`, borders `#E2E8F0` / `#1F2A44`, ink `#0F172A` / `#F8FAFC` |

### Architecture Summary

```mermaid
flowchart LR
  subgraph Client["Expo app (Android / iOS / Web SPA)"]
    UI["app/ screens + components/ + contexts/"] --> SVC["services/ (12 modules)"]
  end

  SVC -- "anon key + user JWT (RLS enforced)" --> SB[("Supabase: Postgres, Auth, Storage, Realtime")]
  SVC -- "user JWT or Turnstile proof" --> API["Vercel /api functions (7 endpoints)"]
  SVC -- "PSGC geographic lookup" --> PSGC["PSGC Cloud API"]
  API -- "SUPABASE_SERVICE_ROLE_KEY (server only)" --> SB
  API -- "siteverify" --> CF["Cloudflare Turnstile"]
  API -- "SMTP / Resend / Expo Push" --> NOTIFY["Resident & Onboarding Delivery"]
```

- **UI layer** (`app/`, `components/`, `contexts/`, `constants/`, `hooks/`): rendering, theme/glass surfaces (Liquid Glass toggle disabled by default), elderly-friendly request wizard with in-page camera capture, responsive breakpoints (`DESKTOP_BREAKPOINT = 1024`), live sync hooks, and navigation only. Zero direct Supabase queries.
- **Service layer** (`services/`): 14 focused modules — the only client layer talking to Supabase (anon key), PSGC Cloud API, native Google Sign-In, or `/api`.
- **Database layer** (`supabase/migrations/` `001`–`010`): RLS across 12 `public` tables (including `deleted_account_records`, `barangay_document_configs`, and `barangay_requirements`), `is_staff()`/`is_admin()`/`current_user_barangay_id()` `SECURITY DEFINER` helpers, per-barangay isolated `audit_logs`, automatic business-day `estimated_pickup_date` calculation, atomic RPCs, private `requirements` bucket, and public-read `barangay-assets` QR bucket.
- **Server layer** (`api/`): 7 privileged endpoints (`app-manager`, `bot-challenge`, `delete-account`, `notify-resident`, `purge-attachments`, `request-barangay-admin`, `verify-pickup`) + 9 server helpers (`api/_lib/*`) using `SUPABASE_SERVICE_ROLE_KEY`, Cloudflare Turnstile, SMTP/Resend, and Expo Push — strictly blocked from Metro client bundles.

---

## 2. Phase & Task Progress Tracker

Legend: `[ ] Pending` · `[~] In Progress` · `[x] Completed`

### Phase 1 — Foundation & Project Tracking — `[x] Completed` (2026-11-24)

- [x] Audit existing Expo SDK 58 template; remove tutorial screens, components, hooks, and sample assets — 2026-11-24 — kept app icons/splash only.
- [x] Move routing from `src/app/` to root-level `app/` to match the agreed architecture; `@/*` alias now maps to project root — 2026-11-24
- [x] Install NativeWind 4.2.7 + Tailwind CSS 3.4 (Babel `jsxImportSource`, `nativewind/babel`, `withNativeWind` Metro wrapper, `nativewind-env.d.ts`) — 2026-11-24
- [x] Define design tokens in `tailwind.config.js` (`primary`, `surface`, `border`, `ink`) mirrored in `constants/theme.ts` — 2026-11-24
- [x] Install foundation runtime deps: `@expo/vector-icons`, `@supabase/supabase-js`, `@react-native-async-storage/async-storage`, `react-native-url-polyfill` — 2026-11-24 — via `npx expo install` for SDK-compatible versions.
- [x] Configure `app.json`: adaptive UI, `web.bundler=metro`, `web.output=single` (SPA), bundle IDs `online.docudashph.app` — 2026-11-30
- [x] Harden `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `noImplicitOverride`) — 2026-11-24
- [x] Block `api/` and `supabase/` from the Metro bundle (root-anchored `resolver.blockList`) so server code cannot leak into the client — 2026-11-24
- [x] Create `vercel.json` (static export to `dist/`, SPA rewrite excluding `/api/*`, security headers, function limits) — 2026-11-24
- [x] Create `.env.example` with separated client and server-only variables; `.gitignore` excludes all `.env*` except the example — 2026-11-24
- [x] Root layout (`app/_layout.tsx`) with global CSS, light navigation theme, headerless stack — 2026-11-24
- [x] Public landing screen (`app/index.tsx`) + stateless `BrandMark` and `FeatureCard` components — 2026-11-24
- [x] ESLint (`eslint-config-expo` flat config) and Prettier (`prettier-plugin-tailwindcss`) — 2026-11-24
- [x] Verification: `tsc --noEmit`, `expo lint`, `expo export -p web` — 2026-11-24 — see Section 5 for results.
- [x] Create `PROJECT.md` with full roadmap — 2026-11-24

### Phase 2 — Database & Security Layer — `[x] Completed` (2026-11-25)

- [x] `supabase/migrations/001_schema.sql` — enums (`user_role`, `request_status`), tables `profiles`, `document_types`, `pickup_slots`, `requests`, `request_attachments`, `audit_logs`; constraints (`booked_count <= max_capacity`, `privacy_consent_at NOT NULL`, unique `qr_token`, QR/status coupling), indexes, `updated_at` trigger, `handle_new_user` profile trigger (enforces RA 10173 consent and forces `'resident'` role), append-only `audit_logs` triggers, Realtime publication — 2026-11-25
- [x] Seed `document_types`: Barangay Clearance, Certificate of Indigency, Certificate of Residency, Business Clearance (fees + `required_docs` JSONB) — 2026-11-25
- [x] `002_rls_policies.sql` — RLS on all 6 tables; `public.is_staff()` & `public.is_admin()` SECURITY DEFINER (pinned `search_path`); least-privilege grants; resident own-row SELECT/INSERT; column-protection triggers blocking resident changes to `role`, `status`, `reviewed_by`, `qr_token`, `pickup_slot_id`, `completed_at`; staff workflow state machine with server-side 256-bit `qr_token` generation (`extensions.gen_random_bytes`) on transition to `ready`; append-only `audit_logs` — 2026-11-25
- [x] `003_rpc_functions.sql` — `book_pickup_slot(p_request_id, p_slot_id)` with deadlock-free `SELECT ... FOR UPDATE`, ownership and capacity checks, slot release on re-book; `release_slot_on_reject` trigger; server-only `verify_pickup(p_qr_token, p_staff_id)` RPC — 2026-11-25
- [x] `004_storage.sql` — private `requirements` bucket (5 MiB limit; JPEG/PNG/WebP/PDF), `{user_id}/{request_id}/{filename}` path policies for residents, staff read-all for 60s signed URLs — 2026-11-25
- [x] Data retention function `get_expired_attachment_paths(p_retention_days default 30)` for purging ID attachments 30 days after completion/rejection (RA 10173) — 2026-11-25
- [x] `types/database.ts` — typed `Database` definition for `@supabase/supabase-js` v2 generics plus domain aliases and API payload/response contracts — 2026-11-25
- [x] **Phase 2 re-audit** — 2026-11-25 — fixed 4 issues (all in place, migrations remain idempotent):
  - Clients could backdate `requests.created_at` (jump the staff queue), `request_attachments.uploaded_at` (dodge the 30-day purge), and `audit_logs.created_at`. New `private.force_insert_timestamps()` trigger now sets these on the server (`audit_logs`: for every role).
  - A rejected request kept pointing at its slot after the capacity was released, so staff got an FK error when deleting the emptied slot. Rejection now clears `pickup_slot_id`.
  - Deleting an account (cascade) leaked slot capacity. `release_slot_on_reject` now also runs on `DELETE` of open requests.
  - Status changes were only audited if the client remembered to write a log. New `private.audit_request_changes()` trigger writes `request_created`, `request_reviewing`, `request_approved` and `request_rejected` automatically (`pickup_verified` stays in `verify_pickup()`).

### Phase 3 — Modular Service Layer & Vercel API — `[x] Completed` (2026-11-25)

- [x] `services/supabase.ts` — typed lazy singleton client (anon key only), platform-aware session storage (SSR-safe `localStorage` on web, `AsyncStorage` + `AppState` token refresh on native), URL polyfill, `ServiceError`, and authenticated `callApi()` helper for `/api/*` — 2026-11-25
- [x] `services/authService.ts` — register (enforces explicit RA 10173 consent timestamp, never sends `role`), login with profile fetch, logout, session/profile retrieval, editable profile update, auth state listener, role helpers — 2026-11-25
- [x] `services/requestService.ts` — document types catalogue, create/edit/list/get requests (disambiguated FK joins), staff workflow transitions (`reviewing`, `ready`, `rejected`), `/api/verify-pickup` & `/api/notify-resident` callers, Realtime subscriptions — 2026-11-25
- [x] `services/storageService.ts` — strict `{user_id}/{request_id}/{filename}` path uploads (`upsert: false`, 5 MiB & MIME validation, orphan cleanup on DB insert failure), attachment deletion, 60-second signed URLs with `attachment_viewed` audit logging — 2026-11-25
- [x] `services/scheduleService.ts` — `Asia/Manila` date filtering, staff slot CRUD, atomic `book_pickup_slot` RPC caller, Realtime slot capacity subscription — 2026-11-25
- [x] `services/auditService.ts` — append audit entries (`actor_id = auth.uid()`), staff audit trail query — 2026-11-25
- [x] `api/verify-pickup.ts` — staff JWT verification, QR format check, server-only `verify_pickup` RPC invocation with status-coded error mapping, hydrated receipt response — 2026-11-25
- [x] `api/notify-resident.ts` — staff-authenticated status/reminder notification dispatch (optional Resend email delivery with in-app Realtime fallback) and data-minimized `notification_dispatched` audit log — 2026-11-25
- [x] Shared API helpers (`api/_lib/supabaseAdmin.ts`, `api/_lib/http.ts`, `api/_lib/auth.ts` for strict CORS allow-list, JSON error handling, staff JWT validation), `@vercel/node` dev types, and restored `functions` (`api/*.ts`, `maxDuration: 10`) in `vercel.json` — 2026-11-25

### Phase 4 — Auth & Resident Application — `[x] Completed` (2026-11-25)

- [x] `contexts/AuthContext.tsx` + root auth/role guard in `app/_layout.tsx` using Expo Router SDK 58 `Stack.Protected` (separates public/`(auth)`, `(resident)`, and `(admin)` by session & `profiles.role`) + splash screen lifecycle — 2026-11-25
- [x] `app/(auth)/login.tsx`, `app/(auth)/register.tsx` (with explicit RA 10173 Data Privacy notice and mandatory consent checkbox), and Sign In / Register CTAs on `app/index.tsx` — 2026-11-25
- [x] `app/(resident)/_layout.tsx` & `app/(resident)/index.tsx` — mobile-first tab navigation, live Realtime dashboard, summary counters, status filters, and ready-for-pickup QR highlight — 2026-11-25
- [x] `app/(resident)/request-new.tsx` — document selection (with fee & required docs checklist), purpose form, `expo-document-picker` private ID uploads (JPG/PNG/WebP/PDF, 5 MiB limit), and live upcoming slot picker — 2026-11-25
- [x] `app/(resident)/request/[id].tsx` — real-time status timeline, vector QR pickup pass (`qrcode` + `react-native-svg`), inline slot booking/re-booking, pending purpose edits, and requirement preview/upload/delete — 2026-11-25
- [x] `app/(resident)/profile.tsx` — contact details editor, recorded RA 10173 consent timestamp, 30-day retention policy summary, and sign out — 2026-11-25
- [x] Reusable components (`Button`, `TextField`, `StatusBadge`, `Card`, `StateView`, `QrCodeMatrix`, `RequestCard`), `constants/format.ts`, and `(admin)` Phase 4 bridge screen — 2026-11-25

### Phase 5 — Barangay Admin Web Portal — `[x] Completed` (2026-11-26)

- [x] `app/(admin)/_layout.tsx` — responsive desktop sidebar (>= 1024px) & mobile top nav bar with defense-in-depth staff/admin guard and sign-out — 2026-11-26
- [x] `app/(admin)/index.tsx` — real-time FIFO queue overview, daily pickup capacity & status metrics, today's slot load bars, status filters, and search — 2026-11-26
- [x] `app/(admin)/requests/[id].tsx` — 60-second signed requirement viewer (live expiry countdown, inline image preview, external PDF open, automatic `attachment_viewed` audit logging), workflow transitions (`Start Review`, `Approve & Issue QR Pass`, `Reject with Reason`), optional `/api/notify-resident` dispatch, and per-request append-only audit trail — 2026-11-26
- [x] `app/(admin)/schedules.tsx` — pickup date, time window, and capacity management (single slot or standard 4-window day helper, inline capacity editing, unbooked deletion, Realtime capacity bars) — 2026-11-26
- [x] `app/(admin)/scanner.tsx`, `components/QrScannerView.tsx` (`expo-camera`), and `components/QrScannerView.web.tsx` (webcam `getUserMedia` + `jsqr`) — camera QR scan plus manual token verification via `/api/verify-pickup`, verified release receipts, and session history — 2026-11-26

### Phase 6 — Complete Documentation & Final Audit — `[x] Completed` (2026-11-26)

- [x] `README.md` (app-level) — full project overview, features, tech stack, folder structure, quickstart, scripts, and links to `docs/` — 2026-11-26
- [x] `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/API_AND_DB.md`, `docs/DEPLOYMENT.md` — Mermaid system/routing/lifecycle diagrams, verified RLS policy matrix, RA 10173 compliance, schema/RPC/API reference, and Supabase/Vercel/Resend/EAS deployment guides — 2026-11-26
- [x] Security review — verified RLS matrix against `services/` and `api/`, 0 UI direct Supabase imports, 0 emojis in UI, 0 tracked `.env` files, 0 pattern or actual secret leaks in `dist/**/*.js` — 2026-11-26
- [x] Full verification — `tsc --noEmit` (0 errors), `expo lint` (0 errors/warnings), `expo export -p web` (18 bundles), `expo-doctor` (20/20 checks passed) — 2026-11-26
- [x] Finalized `PROJECT.md` with 100% status accuracy — 2026-11-26

### Post-Phase 6 Releases & Hardening — `[x] Completed` (2026-11-26 – 2026-11-30)

- [x] **Multi-Barangay PSGC, Hall Locator & GCash/Cash Payments** (`005_barangays_and_payments.sql`, `locationService.ts`, `barangayService.ts`, `PhilippineBarangayPicker.tsx`, `GcashPaymentDetails.tsx`, `app/(admin)/barangay.tsx`) — auto-assigns residents to barangays via PSGC API, supports staff-uploaded Barangay Treasury GCash QR images (`barangay-assets` bucket), downloadable QR + proof uploads (`payment-proof-*`), and audited `verify_request_payment()` RPCs.
- [x] **Multi-Channel Notifications, Alerts Inbox & Push Tokens** (`006_push_tokens.sql`, `NotificationContext.tsx`, `InAppNotificationBanner.tsx`, `NotificationInboxModal.tsx`, `api/_lib/smtp.ts`, `api/_lib/expoPush.ts`) — adds resident Alerts inbox, in-app toast banners, high-priority native/web alerts, Expo Push token registration, and Gmail/custom SMTP primary email delivery with Resend fallback.
- [x] **App Manager Control Plane, Right to Erasure & Retention Purge** (`007_app_manager_bootstrap.sql`, `app/(manager)/*`, `ManagerDataContext.tsx`, `api/app-manager.ts`, `api/delete-account.ts`, `api/purge-attachments.ts`, `api/request-barangay-admin.ts`, `.github/workflows/retention-purge.yml`, `supabase/retention_pg_cron.sql`) — adds exclusive privacy-minimized App Manager console, Barangay Admin onboarding workflow (without exposing personal/admin emails in UI), RA 10173 resident self-deletion, and automated 30-day attachment purge jobs.
- [x] **Cross-Platform Password Recovery & Google OAuth Onboarding** (`008_oauth_profile_onboarding.sql`, `app/reset-password.tsx`, `app/auth-callback.tsx`, `app/complete-profile.tsx`, `components/SocialAuthButtons.tsx`) — supports cross-device recovery links and Google OAuth sign-ups with deferred `/complete-profile` onboarding (`public.complete_oauth_profile`) enforcing RA 10173 consent, PSGC barangay assignment, and phone validation.
- [x] **Cloudflare Turnstile Bot Protection** (`api/bot-challenge.ts`, `api/_lib/botChallenge.ts`, `services/botProtectionService.ts`, `components/BotProtectionField.tsx`, `components/TurnstileWidget.tsx`/`.web.tsx`) — secures login, registration, and Barangay Admin request forms via Cloudflare Turnstile (inline widget on Web, `expo-web-browser` hosted sheet on Native) + HMAC-SHA256 proof tokens.
- [x] **Adaptive Royal Blue Theme, Frosted Glass & Responsive Desktop UI** (`ThemeContext.tsx`, `GlassSurface.tsx`, `FloatingPillNavBar.tsx`, `DesktopAuthShell.tsx`) — transitions to Royal Blue (`#01227F` / `#3B6AE6`) + Amber-Gold (`#FBC128`) adaptive light/dark/system palettes, mobile floating pill nav (`< 1024px`), frosted sidebars, and multi-column desktop workspaces (`>= 1024px`) across Auth, Resident, Admin, and Manager screens.
- [x] **Automated Local Android Release APK Signing** (`plugins/withAndroidReleaseSigning.js`, `scripts/sign-apk.mjs`, `eas.json`) — automates PKCS12 keystore setup, Gradle release builds, `zipalign` + `apksigner` v2 verification, and `JAVA_HOME` / JDK 17–21 auto-detection (tested and verified with Gradle 9.4.1 + Android Studio JBR 21).
- [x] **Validation Hardening, Record Retention on Account Deletion, Analytics/Audit Portals, Glass Toggle & Live Sync** (`009_retain_deleted_account_records.sql`, `constants/phone.ts`, `api/_lib/accountDeletion.ts`, `hooks/useLiveSync.ts`, `components/AnalyticsCharts.tsx`, `app/(admin)/analytics.tsx`, `app/(admin)/audit.tsx`, `app/(manager)/analytics.tsx`, `app/(manager)/audit.tsx`) — blocks duplicate email registrations (while letting Google OAuth sign existing users straight in), moves form errors directly beside submit CTAs, restricts phone inputs to digits/`+` and blocks fake phone numbers, retains non-attachment resident/request records on account deletion while purging all Storage files, defaults Liquid Glass Effects to **off** with a Settings toggle, adds dedicated Analytics and Audit Trail pages for both Barangay Admin and App Manager, and enables live Realtime + foreground auto-sync across both portals.
- [x] **Per-Barangay Document & Requirement Customization, In-Page Camera, Automatic Estimated Pickup Dates & Barangay-Exclusive Audit Logs** (`010_barangay_document_customization.sql`, `services/barangayCatalogService.ts`, `app/(admin)/documents.tsx`, `components/InlineCameraCapture.tsx`/`.web.tsx`, `app/(resident)/(tabs)/request-new.tsx`, `app/(manager)/system.tsx`) — allows both App Manager (global defaults) and Barangay Admins (barangay-exclusive overrides & custom document types) to create/edit documents, toggle availability, set estimated processing days, and manage a checkbox Requirements Matrix (e.g., adding "Mayor's Permit" and assigning it to specific documents); redesigns the Resident request flow for elderly accessibility with in-page camera capture (Android/iOS/Web) and automatic business-day Estimated Pickup Dates; strictly isolates `audit_logs` (and `deleted_account_records`) per barangay via RLS and trigger resolution.
- [x] **Paginated Request & Registration Wizards + Admin Pickup Schedule Removal** (`components/StepProgressBar.tsx`, `app/(resident)/(tabs)/request-new.tsx`, `app/(auth)/register.tsx`, `app/(admin)/_layout.tsx`, `app/(admin)/index.tsx`, `app/(admin)/analytics.tsx`, `app/(admin)/scanner.tsx`) — paginates both Resident document requests (5 steps) and Resident registration (3 steps) with an accessible interactive progress bar (`StepProgressBar`), per-step validation, and Back/Next navigation; removes the obsolete Pickup Schedules screen and slot-capacity widgets from the Barangay Admin portal in favor of automatically computed estimated pickup dates.
- [x] **Barangay-Exclusive Drag-and-Drop Custom Form Builder & Customizable Requirement Types** (`011_barangay_custom_forms.sql`, `services/customFormService.ts`, `services/barangayCatalogService.ts`, `components/DraggableWrapper(.web).tsx`, `components/FormBuilderWorkspace.tsx`, `components/CustomFormRenderer.tsx`, `components/CustomFormAnswersCard.tsx`, `app/(admin)/forms.tsx`, `app/(admin)/documents.tsx`, `app/(resident)/(tabs)/request-new.tsx`, `app/(resident)/request/[id].tsx`, `app/(admin)/requests/[id].tsx`) — allows Barangay Admins to create barangay-exclusive custom forms (strictly isolated via Postgres RLS & scope triggers) using an elderly-friendly 3-step drag-and-drop visual builder (HTML5 DnD on Web, PanResponder touch drag on Mobile + large Up/Down buttons and starter templates); upgrades Requirements (`barangay_requirements`) with full **Edit** support and 3 customizable kinds (**File / Photo Attachment**, **Requirement Note / Reminder**, and **Linked Custom Barangay Form**), attaching custom forms dynamically through the Requirements Matrix (`via_requirement` inline or dedicated step) as well as `extra_step`, `before_submit`, and `replace_form` placement modes; persists immutable Q&A snapshots on `requests.custom_form_responses`.

---

## 3. File Inventory

Paths are relative to the repository root (`./`). `credentials/` (`.jks`, `keystore.properties`) and `.env*` secret files are gitignored and never tracked.

| Path / Module | Purpose | Status |
| --- | --- | --- |
| `PROJECT.md`, `README.md`, `AGENTS.md` | Master project tracker, overview, and agent development rules | Updated (2026-11-30) |
| `docs/ARCHITECTURE.md`, `SECURITY.md`, `API_AND_DB.md`, `DEPLOYMENT.md`, `EMAIL_TEMPLATES.md` | System architecture, RLS matrix, schema/API specs, deployment guide, and auth emails | Updated (2026-11-30) |
| `package.json`, `app.json`, `eas.json`, `vercel.json`, `metro.config.js`, `tailwind.config.js`, `tsconfig.json`, `eslint.config.js`, `.env.example` | Project dependencies/scripts, Expo CNG/plugins (`expo-camera`, `expo-notifications`, `withAndroidReleaseSigning`), EAS profiles, Vercel SPA/serverless config, Metro server-dir blocklist | Active (2026-11-30) |
| `plugins/withAndroidReleaseSigning.js`, `scripts/sign-apk.mjs` | Expo Android release signing plugin + automated keystore/Gradle/JDK 17–21 APK signer | Active (`sign-apk.mjs` updated 2026-11-29) |
| `public/index.html`, `manifest.json`, `icons/*`, `apple-touch-icon.png` | Installable PWA web shell, manifest, and app icons | Active |
| `constants/theme.ts`, `constants/format.ts`, `constants/phone.ts` | Adaptive Royal Blue/Amber-Gold light & dark CSS variables, `DESKTOP_BREAKPOINT = 1024`, PHP/Manila & business-day pickup formatters, PH phone sanitization & fake-number blocking | Active (2026-12-01) |
| `contexts/AuthContext.tsx`, `ThemeContext.tsx`, `NotificationContext.tsx`, `ManagerDataContext.tsx` | Auth & OAuth onboarding state, theme + Liquid Glass toggle (default off), notification inbox/push controller, live-syncing App Manager state | Active (2026-12-01) |
| `hooks/useLiveSync.ts` | Cross-platform Realtime + focus/visibility + foreground fallback live-sync hook for Barangay Admin screens | Active (2026-12-01) |
| `app/_layout.tsx`, `auth-callback.tsx`, `complete-profile.tsx`, `reset-password.tsx` | Root `<Stack.Protected>` guards (`(auth)`, `complete-profile`, `(resident)`, `(admin)`, `(manager)`), OAuth callback, onboarding, password recovery | Active |
| `app/(auth)/*` | Welcome (`index`), Sign In (`login`), 3-step paginated Register wizard with progress bar (`register`), and Barangay Admin Request (`barangay-admin-request`) screens with `DesktopAuthShell`, Google OAuth, Turnstile, phone sanitization, and RA 10173 consent | Active (2026-12-02) |
| `app/(resident)/*` | Mobile `<FloatingPillNavBar />` / frosted desktop sidebar (`_layout`), Dashboard (`(tabs)/index`), 5-step paginated elderly-friendly Request Wizard with progress bar, in-page camera & automatic Est. Pickup Date (`request-new`), Profile (`profile`), and Tracker (`request/[id]`) | Active (2026-12-02) |
| `app/(admin)/*` | Frosted sidebar / mobile pill bar (`_layout`), live FIFO queue (`index`), per-barangay Document & Requirements customization (`documents`), drag-and-drop Barangay Custom Form Builder (`forms`), 60s signed requirement, custom-form response & payment review (`requests/[id]`), QR scanner (`scanner`), live Analytics with upcoming estimated pickups (`analytics`), barangay-exclusive Audit Trail (`audit`), office/GCash settings (`barangay`) | Active (2026-12-02) |
| `app/(manager)/*` | Exclusive App Manager console: frosted sidebar / mobile pill bar (`_layout`), live overview (`index`), users (`users`), barangays & admin requests (`barangays`), PII-free Analytics (`analytics`), sanitized Audit Trail (`audit`), default document catalog CRUD & purge tools (`system`) | Active (2026-12-01) |
| `components/*` | UI primitives, `StepProgressBar`, `DraggableWrapper(.web)`, `FormBuilderWorkspace`, `CustomFormRenderer`, `CustomFormAnswersCard`, `GlassSurface`, `FloatingPillNavBar`, `DesktopAuthShell`, `AnalyticsCharts`, `InlineCameraCapture(.web)`, `SocialAuthButtons`, `GoogleWebSignInButton(.web)`, `BotProtectionField`, `TurnstileWidget(.web)`, `PhilippineAddressFields`, `PhilippineBarangayPicker`, `GcashPaymentDetails`, `QrCodeMatrix`, `QrScannerView(.web)`, and modals | Active (39 components) |
| `services/*` | Client data access layer (`supabase`, `authService`, `barangayService`, `barangayCatalogService`, `customFormService`, `botProtectionService`, `locationService`, `managerService`, `nativeGoogleAuth(.web)`, `notificationService`, `permissionService`, `requestService`, `scheduleService`, `storageService`, `auditService`) | Active (15 modules) |
| `api/*` & `api/_lib/*` | Server-only Vercel functions (`app-manager`, `bot-challenge`, `delete-account`, `notify-resident`, `purge-attachments`, `request-barangay-admin`, `verify-pickup`) and helpers (`accountDeletion`, `auth`, `botChallenge`, `expoPush`, `http`, `resend`, `retentionPurge`, `smtp`, `supabaseAdmin`) | Active (7 endpoints + 9 helpers) |
| `supabase/migrations/001`–`011` & `retention_pg_cron.sql` | Idempotent Postgres schema, RLS policies, atomic RPCs, Storage buckets (`requirements`, `barangay-assets`), barangays/payments, push tokens, App Manager bootstrap, OAuth onboarding, deleted-account record retention, per-barangay document/requirement customization, automatic pickup dates, barangay-scoped audit logs, and barangay-exclusive custom forms | Active (11 migrations) |
| `.github/workflows/retention-purge.yml` | Daily 03:00 AM `Asia/Manila` GitHub Actions workflow calling `POST /api/purge-attachments` | Active |
| `types/database.ts`, `types/assets.d.ts` | Strict TypeScript database schema, RPC contracts, API contracts, and CSS ambient types | Active |

---

## 4. Environment Variables Checklist

### Client (bundled, `EXPO_PUBLIC_*`) — set in `.env.local`, EAS, and Vercel

- [x] `EXPO_PUBLIC_SUPABASE_URL` — Supabase project URL.
- [x] `EXPO_PUBLIC_SUPABASE_ANON_KEY` — anon/public key (safe; RLS enforced).
- [x] `EXPO_PUBLIC_API_BASE_URL` — absolute Vercel URL for `/api` (optional on web, defaults to same origin; native builds default to `https://docu-dash-ph.vercel.app` when unset).
- [x] `EXPO_PUBLIC_TURNSTILE_SITE_KEY` — Cloudflare Turnstile public site key for Web & Native Bot Protection.

### Server-only (Vercel Project Settings → Environment Variables; never `EXPO_PUBLIC_`)

- [x] `SUPABASE_URL` — same project URL, read by `/api`.
- [x] `SUPABASE_SERVICE_ROLE_KEY` — bypasses RLS; used only inside `/api`.
- [x] `ALLOWED_ORIGINS` — comma-separated CORS allow-list for `/api` (include custom domain `https://www.docudash-ph.online`, Vercel domain, and local dev).
- [x] `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret key used by `POST /api/bot-challenge`.
- [x] `BOT_CHALLENGE_SECRET` — optional HMAC-SHA256 signing secret for short-lived Turnstile proof tokens.
- [x] `CRON_SECRET` — optional; protects scheduled RA 10173 retention purge runs.
- [x] `APP_MANAGER_EMAIL` / `ADMIN_REQUEST_EMAIL` — optional server-only inbox addresses for App Manager exclusivity and Barangay Admin application routing.
- [x] `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` — optional primary SMTP delivery (Gmail App Password or custom SMTP) for `/api/notify-resident`, `/api/request-barangay-admin`, and `/api/app-manager`.
- [x] `RESEND_API_KEY` / `NOTIFICATION_FROM_EMAIL` / `RESEND_TEMPLATE_ID` — optional fallback email delivery via Resend when SMTP is unset.

---

## 5. Known Issues & Next Actions

### Verification results (Phase 1)

- `npx tsc --noEmit` — passes (0 errors).
- `npx expo lint` — passes (0 warnings, 0 errors).
- `npx expo export -p web` — succeeds; `dist/` contains `index.html`, Tailwind CSS (design tokens such as `bg-primary`, `border-border`, and `lg:` responsive variants compiled), and the MaterialIcons font.
- `npx expo-doctor` — 20/20 checks passed.
- Bundle secret scan — no `SERVICE_ROLE` references in `dist/` JS.

### Verification results (Phase 2)

- **PostgreSQL migration & security test suite** (executed against ephemeral `supabase/postgres:17.12.0.005` Docker container):
  - All 4 migrations (`001` → `004`) applied cleanly twice (idempotent).
  - Verified 4 seeded `document_types` and private `requirements` bucket (`public = false`).
  - Verified `on_auth_user_created` rejects missing RA 10173 consent and forces `role = 'resident'` even when client passes `role: 'admin'`.
  - Verified residents cannot elevate `role` or tamper with `status`/`qr_token`, and cannot view other residents' requests or storage objects.
  - Verified `book_pickup_slot()` atomically reserves capacity, decrements old slot on re-book, rejects overbooking when full, and `release_slot_on_reject` restores capacity on rejection.
  - Verified staff workflow `pending -> reviewing -> ready` generates a 43-char CSPRNG `qr_token` server-side; `verify_pickup()` is restricted to `service_role`, completes the request atomically, writes `audit_logs`, and rejects replay.
  - Verified `audit_logs` rejects `DELETE`/`UPDATE` even for superusers.
- `npx tsc --noEmit` — passes (0 errors) with `types/database.ts`.

### Verification results (Phase 2 re-audit, 2026-11-25)

- Docker Desktop could not be started from the agent session, so the suite ran on PGlite (Postgres 17, WASM) with small stubs for the Supabase roles (`anon`, `authenticated`, `service_role`), `auth.users`/`auth.uid()`, and `storage.buckets`/`storage.objects`/`storage.foldername()`.
- All 4 migrations applied twice (idempotent); **48/48 assertions passed**: consent and role at signup, profile/role guards, request insert/update guards, timestamp backdating, attachment and storage path policies, cross-resident isolation, slot booking/re-booking/overbooking, staff state machine and QR generation, rejection slot release plus slot deletion, `verify_pickup` grants and replay, automatic audit trail, append-only audit log, account deletion slot release, retention helper grants.
- The same suite fails on the pre-audit migrations (first failure: request `created_at` backdating), which confirms the new checks catch the fixed bugs.
- Re-run against a real Supabase project (or `supabase start`) once one exists, because the stubs don't cover Realtime or the Storage API.

### Verification results (Phase 3, 2026-11-25)

- `npx tsc --noEmit` — passes (0 errors) across `services/`, `api/`, `types/`, `app/`, and `components/` under strict TS 6 (`noUncheckedIndexedAccess`, `noImplicitOverride`).
- `npx expo lint` — passes (0 warnings, 0 errors).
- `npx expo export -p web` — succeeds cleanly to `dist/`.
- Bundle secret scan (`dist/**/*.js`) — 0 references to `SERVICE_ROLE`, `RESEND_API_KEY`, or `supabaseAdmin` (`metro.config.js` blocks `api/`).
- `vercel.json` — valid JSON; `functions` pattern updated to `api/*.ts` so it matches only `api/verify-pickup.ts` and `api/notify-resident.ts` (ignoring `api/_lib/`).

### Verification results (Phase 4, 2026-11-25)

- `npx tsc --noEmit` — passes (0 errors) across all new contexts, components, and Expo Router typed routes.
- `npx expo lint` — passes (0 warnings, 0 errors), including React Compiler memoization and effect checks.
- `npx expo export -p web` — succeeds cleanly to `dist/` (all 16 route bundles generated).
- Bundle secret scan (`dist/**/*.js`) — 0 leaks of `SERVICE_ROLE`, `RESEND_API_KEY`, `supabaseAdmin`, or `re_*` tokens.
- Layering scan (`app/`, `components/`) — 0 direct `@supabase/supabase-js` or client imports; 100% of data access goes through `services/`.

### Verification results (Phase 5, 2026-11-26)

- `npx tsc --noEmit` — passes (0 errors) across native and web scanner files and all `(admin)` typed routes.
- `npx expo lint` — passes (0 warnings, 0 errors).
- `npx expo export -p web` — succeeds cleanly to `dist/` (all 18 route bundles generated).
- Bundle secret scan (`dist/**/*.js`) — 0 leaks of `SERVICE_ROLE`, `RESEND_API_KEY`, `supabaseAdmin`, or `re_*` tokens.
- Layering scan (`app/`, `components/`) — 0 direct `@supabase/supabase-js` or client imports.

### Verification results (Phase 6 — Final Audit, 2026-11-26)

- JSON config syntax (`app.json`, `vercel.json`, `package.json`, `tsconfig.json`) — all valid.
- `npx tsc --noEmit` — passes (0 errors).
- `npx expo lint` — passes (0 warnings, 0 errors, including React Compiler rules).
- `npx expo export -p web` — succeeds cleanly to `dist/` (18 route bundles).
- `npx expo-doctor` — **20/20 checks passed**.
- Bundle secret scan (`dist/**/*.js`) — 0 pattern matches (`SERVICE_ROLE`, `RESEND_API_KEY`, `CRON_SECRET`, `supabaseAdmin`, `api/_lib`, `re_*`) and 0 literal secret matches against local `.env` server keys.
- Code hygiene & layering scan — 0 direct Supabase imports in `app/` or `components/`, 0 emojis in UI, 0 tracked `.env` files.
- `npm audit --omit=dev` — 0 high/critical production advisories (3 moderate transitive advisories in Expo's `@expo/fingerprint` build tooling).

### Verification results (Latest — 2026-11-29 / 2026-11-30)

- `npx tsc --noEmit` — passes (0 errors).
- `npx expo lint` — passes (0 errors/warnings, including React 19 Compiler checks).
- `npx expo export -p web` — succeeds cleanly to `dist/` (31 web bundles; React Compiler enabled).
- **Security & hygiene scans (2026-11-29):** `layer_violations=0`, `project_source_email_hits=0`, `dist_email_hits=0`, `dist_secret_leaks=0`.
- **Android release APK build (`node scripts/sign-apk.mjs`, 2026-11-29):** Built and signed `android/app/build/outputs/apk/release/app-release.apk` (`BUILD SUCCESSFUL in 31m 36s`, `955` actionable tasks) using auto-detected Android Studio JBR JDK `21.0.9`; verified APK Signature Scheme v2 (`Verifies`).

### Known issues / notes

- **App root is the repository root.** On Vercel, leave **Root Directory** as the default (`./`).
- **First admin / App Manager setup.** Standard signup always creates `resident`. For barangay staff/admin, either promote the first admin once in SQL (`update public.profiles set role = 'admin' where id = '<user uuid>';`), submit through `/barangay-admin-request`, or approve through the App Manager portal (`/(manager)`).
- **Turnstile hostname allowlist.** Ensure `www.docudash-ph.online`, `docu-dash-ph.vercel.app`, and `localhost` are listed under allowed hostnames in the Cloudflare Turnstile widget dashboard (otherwise widget error `110200` occurs).
- **Storage upserts.** `requirements` has no `UPDATE` policy, so uploads must use `upsert: false` (replace = delete + upload). Both requirements and `payment-proof-*` receipts follow this pattern.
- **Native modules & Android APK builds.** After changing `app.json` or `plugins/`, re-run `node scripts/sign-apk.mjs --prebuild` so Continuous Native Generation regenerates `android/` cleanly. `scripts/sign-apk.mjs` handles `JAVA_HOME` normalization and JDK 17–21 auto-selection automatically.
- **`@expo/vector-icons` deprecation notice.** Retained as the SDK 58-compatible icon library (`MaterialIcons` only).

### Pending / ongoing maintenance

- [ ] Configure EAS / App Store / Play Store credentials and FCM/APNs keys when publishing to official mobile stores.
- [ ] *(Optional)* Configure Tagalog / Cebuano / Ilocano localization strings.

### Next actions

1. Commit and push documentation refresh updates to `main`, verify Vercel production deployment on `https://www.docudash-ph.online`, and keep offline backups of `credentials/` for future signed Android APK releases.
