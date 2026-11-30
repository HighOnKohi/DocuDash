# DocuDash — System Architecture

DocuDash is a cross-platform Expo (Android, iOS, Web) application backed by Supabase (PostgreSQL, Auth, private Storage, Realtime) and Vercel Serverless Functions. The codebase enforces strict separation between UI rendering, client data access, database policy enforcement, and privileged server operations.

---

## 1. High-Level System Diagram

```mermaid
flowchart LR
  subgraph Client["Expo App (Android / iOS / Web SPA)"]
    UI["app/ screens + components/ + contexts/"] --> SVC["services/ (12 modules)"]
  end

  SVC -- "Anon key + User JWT (RLS enforced)" --> SB[("Supabase\nPostgres · Auth · Storage · Realtime")]
  SVC -- "Bearer User JWT or Turnstile proof" --> API["Vercel Serverless Functions\n(7 api/*.ts endpoints)"]
  SVC -- "Geographic lookup" --> PSGC["PSGC Cloud API"]
  API -- "SUPABASE_SERVICE_ROLE_KEY\n(Server-only, bypasses RLS)" --> SB
  API -- "siteverify" --> CF["Cloudflare Turnstile"]
  API -- "Gmail/Custom SMTP (primary)\nor Resend SDK (fallback)" --> EMAIL["Transactional Email"]
  API -- "Expo Push API" --> PUSH["Mobile Push Notifications"]
```

---

## 2. Four-Layer Architecture

### Layer 1 — UI & Routing (`app/`, `components/`, `contexts/`, `constants/`)
- Responsible exclusively for rendering, user input validation feedback, and navigation.
- **Zero direct Supabase imports:** Screens, components, and contexts never import `@supabase/supabase-js` or construct queries; all reads, mutations, uploads, and Realtime subscriptions flow through `services/`.
- **Design system & adaptive themes:** `ThemeContext` supports **Light**, **Dark**, and **System** appearances backed by CSS variables defined in `constants/theme.ts` and `tailwind.config.js` — Royal Blue (`#01227F` light / `#3B6AE6` dark), Amber-Gold accent (`#FBC128`), adaptive surfaces (`#FFFFFF` / `#111827`, muted `#F8FAFC` / `#090E1A`), and ink tokens (`#0F172A` / `#F8FAFC`). React Native `<Modal>` overlays apply `style={themeVars}` from `useTheme()` so CSS tokens resolve across native portals.
- **Glass & navigation surfaces:** `<GlassSurface>` renders `expo-glass-effect` on supported native devices and translucent `backdrop-filter: blur(...)` surfaces on web; `<FloatingPillNavBar />` provides mobile bottom navigation below `DESKTOP_BREAKPOINT = 1024`, while `<DesktopAuthShell>` and frosted left sidebars power desktop views (`>= 1024px`).
- **Icons:** `@expo/vector-icons/MaterialIcons` only; no emojis anywhere in the UI.

### Layer 2 — Client Service Layer (`services/`)
Twelve focused modules isolate all Supabase SDK, PSGC, Cloudflare Turnstile, device permission, and `/api` interactions:
- `services/supabase.ts` — Lazy singleton `SupabaseClient<Database>` using `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`, platform-aware auth persistence (`AsyncStorage` + `AppState` token auto-refresh on native; SSR-safe `window.localStorage` on web), `ServiceError` normalization, and authenticated `callApi()` for Vercel endpoints.
- `services/authService.ts` — Registration (enforcing explicit RA 10173 consent timestamp, never passing `role`), email/password login, Google OAuth sign-in & callback completion (`completeOAuthFromUrl`, `completeOAuthProfile`), password recovery/change, profile loading/updating, account erasure, and auth state listener.
- `services/botProtectionService.ts` — Cloudflare Turnstile verification (`POST /api/bot-challenge`) and native hosted Turnstile session launcher via `expo-web-browser`.
- `services/barangayService.ts` — Barangay catalog lookup/auto-assignment (`assign_my_barangay`), office settings & Google Maps link builder/opener, staff GCash QR uploads (`barangay-assets`), and public Barangay Admin onboarding applications (`POST /api/request-barangay-admin`).
- `services/locationService.ts` — PSGC Philippine geographic hierarchy API client (Regions, Provinces, Cities/Municipalities, Barangays).
- `services/requestService.ts` — Document types catalog, request CRUD, disambiguated PostgREST joins, staff workflow transitions, payment option/GCash proof/verification RPCs, `/api` callers, and Realtime subscriptions.
- `services/storageService.ts` — Path-scoped private uploads (`{user_id}/{request_id}/{unique-filename}` with `upsert: false`) for requirements and `payment-proof-*` receipts, client MIME/size checks (5 MiB), automatic orphan cleanup, and 60-second signed URLs with `attachment_viewed` audit logging.
- `services/scheduleService.ts` — `Asia/Manila` date filtering, staff pickup slot CRUD, atomic `book_pickup_slot` RPC invocation, and Realtime slot capacity updates.
- `services/notificationService.ts` — In-app inbox persistence, Web Notification API alerts, high-priority native `expo-notifications` channel alerts & scheduled pickup reminders, and `user_push_tokens` registration.
- `services/permissionService.ts` — Cross-platform camera/notification permission helpers and device Settings deep-link helper.
- `services/auditService.ts` — Staff `audit_logs` inserts and staff audit trail queries.
- `services/managerService.ts` — Exclusive App Manager dashboard query & management action client (`GET / POST /api/app-manager`).

### Layer 3 — Database & Storage Security (`supabase/migrations/`)
The database is the authoritative security boundary across migrations `001_schema.sql` through `008_oauth_profile_onboarding.sql`:
- RLS enabled on all 9 `public` tables (`profiles`, `document_types`, `pickup_slots`, `requests`, `request_attachments`, `audit_logs`, `barangays`, `barangay_admin_requests`, `user_push_tokens`) plus `storage.objects`.
- `private` schema holds trigger functions and helpers so PostgREST never exposes them as RPCs.
- Business invariants (workflow transitions, payment verification, QR generation, atomic capacity locking, OAuth deferred onboarding, append-only audit trail, timestamp integrity, separation of duties) are enforced directly in PostgreSQL triggers and `SECURITY DEFINER` RPCs with pinned `search_path = ''`.

### Layer 4 — Privileged Server API (`api/`)
- Deployed on Vercel (`vercel.json` `functions: { "api/*.ts": { "maxDuration": 10 } }`) covering 7 serverless endpoints: `app-manager.ts`, `bot-challenge.ts`, `delete-account.ts`, `notify-resident.ts`, `purge-attachments.ts`, `request-barangay-admin.ts`, and `verify-pickup.ts`.
- Shared server-only helpers live under `api/_lib/` (`auth.ts`, `botChallenge.ts`, `expoPush.ts`, `http.ts`, `resend.ts`, `retentionPurge.ts`, `smtp.ts`, `supabaseAdmin.ts`) — ignored by Vercel's function router.
- **Bundle isolation:** `metro.config.js` adds root-anchored `resolver.blockList` regexes excluding `api/` and `supabase/`, preventing accidental client bundling of server code or service-role keys.

---

## 3. Navigation & Role Guard Flow

DocuDash uses Expo Router SDK 58 `<Stack.Protected>` guards in `app/_layout.tsx` backed by `contexts/AuthContext.tsx`:

```mermaid
flowchart TD
  Start["App Launch"] --> Load{"AuthContext\nisLoading?"}
  Load -- Yes --> Splash["Splash / Session Check View"]
  Load -- No --> Auth{"Auth State"}
  Auth -- "Password recovery" --> Reset["/reset-password"]
  Auth -- "OAuth first-time\n(needsProfileOnboarding)" --> Onboard["Stack.Protected: /complete-profile\n(Mandatory info + PSGC barangay + RA 10173)"]
  Auth -- "Signed out" --> Pub["Stack.Protected: (auth)\n/ (Welcome) · /login · /register · /barangay-admin-request"]
  Auth -- "Verified App Manager" --> Mgr["Stack.Protected: (manager)\nOverview · Users & Requests · Barangays · System"]
  Auth -- "resident" --> Res["Stack.Protected: (resident)/(tabs)\nDashboard · New Request · Profile\n+ request/[id] tracker"]
  Auth -- "staff / admin" --> Adm["Stack.Protected: (admin)\nQueue · requests/[id] · Schedules · Scanner · Barangay"]
```

- `/auth-callback` and `/reset-password` sit outside `<Stack.Protected>` groups so OAuth redirects and cross-device recovery deep links resolve cleanly before session promotion.
- Only one route group owning `/` is active at any time, preventing URL collisions and clearing history automatically when auth state changes.
- `app/(admin)/_layout.tsx` and `app/(manager)/_layout.tsx` repeat their role/identity guards as defense in depth.
- True access control is always enforced on the server (PostgreSQL RLS + Vercel JWT/role checks), never solely in client routing.

---

## 4. End-to-End Request & QR Pickup Lifecycle

```mermaid
sequenceDiagram
  actor Resident
  participant App as Expo Client (services/)
  participant DB as Supabase Postgres & Storage
  actor Staff as Barangay Staff
  participant API as Vercel /api

  Resident->>App: Submit request + upload ID + pick slot
  App->>DB: INSERT public.requests (pending)
  Note over DB: Trigger logs request_created
  App->>DB: Upload to private requirements/{uid}/{reqId}/{file}
  App->>DB: INSERT public.request_attachments
  App->>DB: RPC book_pickup_slot() [FOR UPDATE lock]
  Note over DB: Slot booked_count + 1; logs slot_booked

  Staff->>App: Open request in Admin Portal
  App->>DB: createSignedUrl(..., 60s) + INSERT audit_logs (attachment_viewed)
  Staff->>App: Start Review -> Approve
  App->>DB: UPDATE status = reviewing -> ready
  Note over DB: Trigger generates 43-char CSPRNG qr_token & logs request_approved
  App->>API: POST /api/notify-resident (event: ready)
  API->>DB: Verify staff JWT + log notification_dispatched
  DB-->>Resident: Realtime postgres_changes push (QR pass appears)

  Resident->>Staff: Present QR Pickup Pass at counter
  Staff->>App: Scan QR (CameraView / webcam jsQR / manual)
  App->>API: POST /api/verify-pickup { qrToken }
  API->>DB: Verify staff JWT + RPC verify_pickup() [service_role]
  Note over DB: Atomic ready -> completed, sets completed_at, logs pickup_verified
  API-->>Staff: Hydrated VerifyPickupResponse receipt
```

---

## 5. Cross-Platform Strategy

- **QR Rendering (`components/QrCodeMatrix.tsx`):** Computes the ISO/IEC 18004 matrix via `qrcode` (`errorCorrectionLevel: 'M'`) and renders a single vector `<Path>` via `react-native-svg` across Android, iOS, and Web.
- **QR Scanning:** Metro platform resolution automatically selects:
  - `components/QrScannerView.tsx` on iOS/Android (`expo-camera` `CameraView` with `barcodeScannerSettings={{ barcodeTypes: ['qr'] }}`, microphone disabled via `recordAudioAndroid: false`).
  - `components/QrScannerView.web.tsx` on Web (`navigator.mediaDevices.getUserMedia` + hidden `<canvas>` + `jsqr` frame decoding every 250ms, cleanly stopping camera tracks on pause/unmount).
- **Cloudflare Turnstile Bot Protection:** Metro resolves platform implementations automatically:
  - `components/TurnstileWidget.web.tsx` renders Cloudflare's `turnstile/v0/api.js` widget inline on Web.
  - `components/TurnstileWidget.tsx` launches `GET /api/bot-challenge?format=html` inside `expo-web-browser` (`openAuthSessionAsync`) on Android/iOS, redirecting back via `docudash://turnstile-callback`. Both platforms exchange tokens with `POST /api/bot-challenge`.
- **Google OAuth & Deferred Onboarding:** `services/authService.ts` initiates OAuth via Supabase Auth + `expo-web-browser` on native or browser redirect on web, resolving tokens in `app/auth-callback.tsx` and routing first-time OAuth users (`needsProfileOnboarding`) to `app/complete-profile.tsx`.
- **Frosted Glass & Navigation (`components/GlassSurface.tsx`, `FloatingPillNavBar.tsx`):** Uses `expo-glass-effect` on native when available and translucent CSS `backdrop-filter` on web. Mobile viewports (`< 1024px`) use `<FloatingPillNavBar />` while desktop viewports (`>= DESKTOP_BREAKPOINT`, `1024px`) switch to `<DesktopAuthShell>`, persistent frosted left sidebars across Resident, Admin, and App Manager portals, and 2-column Resident workspaces (`index.tsx`, `request-new.tsx`, `profile.tsx`, `request/[id].tsx`).
- **Requirement & Receipt File Uploads (`expo-document-picker`):** Uses the browser `File` object on web (`asset.file`) and `fetch(asset.uri).arrayBuffer()` on native, passing normalized payloads to `services/storageService.ts`.
