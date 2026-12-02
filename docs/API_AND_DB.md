# DocuDash — API & Database Reference

---

## 1. PostgreSQL Schema (`supabase/migrations/`)

Run migrations in order: `001_schema.sql` → `002_rls_policies.sql` → `003_rpc_functions.sql` → `004_storage.sql` → `005_barangays_and_payments.sql` → `006_push_tokens.sql` → `007_app_manager_bootstrap.sql` *(optional)* → `008_oauth_profile_onboarding.sql` → `009_retain_deleted_account_records.sql` → `010_barangay_document_customization.sql` → `011_barangay_custom_forms.sql`. All migration scripts are idempotent.

### Enums
- `public.user_role`: `'resident' | 'staff' | 'admin'`
- `public.request_status`: `'pending' | 'reviewing' | 'ready' | 'completed' | 'rejected'`
- `public.payment_method`: `'cash' | 'gcash'`
- `public.payment_timing`: `'pay_now' | 'pay_on_pickup'`
- `public.payment_status`: `'unpaid' | 'submitted' | 'verified' | 'rejected' | 'waived'`

### Tables

#### `public.profiles` (1:1 with `auth.users`)
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | References `auth.users(id) ON DELETE CASCADE` |
| `full_name` | `text` NOT NULL | Trimmed length 2–120 |
| `address` | `text` NOT NULL | Trimmed length 5–300 |
| `contact_number` | `text` NOT NULL | Regex `^\+?[0-9][0-9 -]{6,18}[0-9]$` |
| `role` | `user_role` NOT NULL | Default `'resident'`; immutable by client |
| `privacy_consent_at` | `timestamptz` NOT NULL | Explicit RA 10173 consent timestamp (not future) |
| `created_at` | `timestamptz` NOT NULL | Server-assigned on insert |
| `barangay_id` | `uuid` | FK `barangays(id) ON DELETE SET NULL` |
| `barangay_code` | `text` | PSGC barangay code |
| `barangay_name` | `text` | Barangay name |
| `city_municipality` | `text` | City or municipality name |
| `province` | `text` | Province name |
| `region` | `text` | Region name |

#### `public.barangays`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `psgc_code` | `text` UNIQUE | PSGC code (nullable) |
| `name` | `text` NOT NULL | Unique case-insensitively with `city_municipality` |
| `city_municipality` / `province` / `region` | `text` NOT NULL | Geographic hierarchy |
| `hall_address` | `text` NOT NULL | Barangay Hall street/landmark address |
| `hall_latitude` / `hall_longitude` | `double precision` | Coordinates for Google Maps locator |
| `google_maps_url` | `text` | Optional `https://` or `http://` Google Maps link |
| `gcash_qr_storage_path` | `text` | Path inside `barangay-assets` bucket |
| `gcash_account_name` / `gcash_account_number` | `text` | Barangay Treasury GCash account details |
| `is_active` | `boolean` NOT NULL | Default `true` |
| `created_at` / `updated_at` | `timestamptz` NOT NULL | Maintained by triggers |

#### `public.barangay_admin_requests`
Stores onboarding applications submitted via `POST /api/request-barangay-admin` (`psgc_code`, `barangay_name`, `city_municipality`, `province`, `region`, `hall_address`, `google_maps_url`, `applicant_name`, `applicant_position`, `applicant_email`, `contact_number`, `notes`, `status`, `created_at`). Managed exclusively via `service_role` and the App Manager portal.

#### `public.user_push_tokens`
Stores Expo Push tokens (`user_id`, `expo_push_token`, `platform` `'android' | 'ios'`, `created_at`, `updated_at`) for remote mobile notifications.

#### `public.document_types`
Seeded with 4 global default documents (`barangay_id IS NULL`): **Barangay Clearance** (PHP 50, 1 working day), **Certificate of Indigency** (Free, 1 working day), **Certificate of Residency** (PHP 30, 1 working day), and **Business Clearance** (PHP 300, 3 working days). App Manager manages global defaults (`barangay_id IS NULL`), while Barangay Admins can create barangay-exclusive custom document types (`barangay_id = current_user_barangay_id()`).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `barangay_id` | `uuid` | `NULL` for App Manager global defaults; FK `barangays(id) ON DELETE CASCADE` for barangay-exclusive documents |
| `name` | `text` NOT NULL | Length 3–120; unique case-insensitively globally (`barangay_id IS NULL`) or per barangay |
| `description` | `text` NOT NULL | Default `''` |
| `fee` | `numeric(10,2)` NOT NULL | `>= 0` |
| `processing_days` | `integer` NOT NULL | `0`–`60` working days (`0` = same-day pickup; drives automatic `estimated_pickup_date`) |
| `required_docs` | `jsonb` NOT NULL | Array of `{ key, label, description }` |
| `is_active` | `boolean` NOT NULL | Default `true` |
| `created_at` | `timestamptz` NOT NULL | Default `now()` |

#### `public.barangay_document_configs`
Stores per-barangay overrides for global App Manager default `document_types` (`barangay_id`, `document_type_id`, `is_enabled`, `custom_name`, `custom_description`, `fee`, `processing_days`, `required_docs`). Strictly isolated per barangay via RLS.

#### `public.barangay_requirements`
Stores barangay-exclusive requirement definitions and local edits (`barangay_id`, `key`, `label`, `description`, `requirement_kind` in `'attachment' | 'note' | 'custom_form'`, `custom_form_id` FK to `barangay_custom_forms`) that admins can assign and edit across any combination of their barangay's documents. Strictly isolated per barangay via RLS and `private.enforce_barangay_requirement_scope()`.

#### `public.barangay_custom_forms`
Stores barangay-exclusive custom forms built by Barangay Admins (`barangay_id`, `title`, `description`, `placement_mode` in `'via_requirement' | 'extra_step' | 'before_submit' | 'replace_form' | 'after_document'`, `step_position`, `target_document_ids`, `include_standard_requirements`, ordered `fields` JSONB array, `is_active`, `sort_order`). Strictly isolated per barangay via RLS and `private.enforce_barangay_custom_form_scope()`. Resident submissions are saved as immutable snapshots on `requests.custom_form_responses`.

#### `public.deleted_account_records`
Archives non-attachment resident details (`original_user_id`, `full_name`, `email`, `address`, `contact_number`, `role`, barangay fields, `deleted_by`, `retained_requests_count`, `purged_attachments_count`, `deleted_at`) when accounts are deleted, while all uploaded requirement files and payment proofs are permanently erased. Staff reads are isolated to their own `barangay_id`.

#### `public.pickup_slots`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `slot_date` | `date` NOT NULL | Local date (`Asia/Manila`) |
| `time_window` | `text` NOT NULL | 24h `"HH:MM-HH:MM"`, start < end |
| `max_capacity` | `integer` NOT NULL | 1–500 |
| `booked_count` | `integer` NOT NULL | `0 <= booked_count <= max_capacity`; maintained by RPC/triggers |
| `created_at` | `timestamptz` NOT NULL | Default `now()` |
| Unique | `(slot_date, time_window)` | Prevents duplicate windows |

#### `public.requests`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `resident_id` | `uuid` | Nullable FK `profiles(id) ON DELETE SET NULL` (preserved when account is deleted) |
| `resident_full_name` / `resident_address` / `resident_contact_number` / `resident_account_deleted` | `text` / `boolean` | Snapshot fields maintained by triggers so barangay transaction history survives account deletion |
| `document_type_id` | `uuid` NOT NULL | FK `document_types(id) ON DELETE RESTRICT` |
| `purpose` | `text` NOT NULL | Trimmed length 3–500 |
| `status` | `request_status` NOT NULL | Default `'pending'` |
| `rejection_reason` | `text` | Required (≥ 3 chars) when `status = 'rejected'` |
| `pickup_slot_id` | `uuid` | Legacy nullable FK `pickup_slots(id) ON DELETE RESTRICT`; cleared on rejection |
| `estimated_pickup_date` | `date` | Automatically computed on insert via `private.add_business_days()` from barangay processing time |
| `processing_days_snapshot` | `integer` NOT NULL | Snapshot of barangay `processing_days` in effect at submission |
| `required_docs_snapshot` | `jsonb` | Snapshot of effective per-barangay `required_docs` used for checklist display and attachment RLS |
| `qr_token` | `text` UNIQUE | Non-null (43+ chars) iff `status IN ('ready', 'completed')` |
| `reviewed_by` | `uuid` | FK `profiles(id) ON DELETE SET NULL` |
| `completed_at` | `timestamptz` | Non-null iff `status = 'completed'` |
| `barangay_id` | `uuid` | Auto-initialized from resident profile barangay |
| `payment_method` | `payment_method` NOT NULL | `'cash'` or `'gcash'` |
| `payment_timing` | `payment_timing` NOT NULL | `'pay_now'` or `'pay_on_pickup'` |
| `payment_status` | `payment_status` NOT NULL | `'unpaid'`, `'submitted'`, `'verified'`, `'rejected'`, or `'waived'` |
| `payment_amount` | `numeric(10,2)` NOT NULL | Document fee snapshot at request creation |
| `payment_reference` | `text` | Optional GCash transaction reference number |
| `payment_proof_path` | `text` | Private storage path in `requirements` (`payment-proof-*`) |
| `payment_notes` | `text` | Staff payment verification/rejection note |
| `payment_verified_by` / `payment_verified_at` | `uuid` / `timestamptz` | Staff verifier & timestamp |
| `created_at` / `updated_at` | `timestamptz` NOT NULL | Maintained by triggers |

#### `public.request_attachments`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `request_id` | `uuid` NOT NULL | FK `requests(id) ON DELETE CASCADE` |
| `storage_path` | `text` UNIQUE NOT NULL | Matches `{uuid}/{uuid}/{filename}` |
| `doc_type` | `text` NOT NULL | Must exist in parent `document_types.required_docs[*].key` |
| `uploaded_at` | `timestamptz` NOT NULL | Server-assigned on insert |

#### `public.audit_logs`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | `bigint` IDENTITY PK | Monotonic sequence |
| `actor_id` | `uuid` | Actor user ID (no FK so history survives account deletion) |
| `barangay_id` | `uuid` | Auto-resolved via `BEFORE INSERT` trigger; strictly isolates Barangay Admin reads per barangay |
| `action` | `text` NOT NULL | Snake-case action identifier (`^[a-z][a-z0-9_]{2,63}$`) |
| `request_id` | `uuid` | Associated request UUID (nullable, no FK) |
| `metadata` | `jsonb` NOT NULL | JSON object (data-minimized, no raw PII) |
| `created_at` | `timestamptz` NOT NULL | Forced to `now()` for all roles |

### Realtime Publication
`public.requests`, `public.pickup_slots`, `public.audit_logs`, `public.profiles`, `public.barangays`, `public.barangay_admin_requests`, `public.document_types`, `public.request_attachments`, `public.deleted_account_records`, `public.barangay_document_configs`, and `public.barangay_requirements` are published in `supabase_realtime`. Supabase Realtime applies RLS policies before delivering `postgres_changes` events.

### PostgreSQL RPC Functions

| Function | Executable By | Purpose |
| --- | --- | --- |
| `public.is_staff()` | `authenticated`, `service_role` | Returns `true` if `auth.uid()` has role `staff` or `admin`. |
| `public.is_admin()` | `authenticated`, `service_role` | Returns `true` if `auth.uid()` has role `admin`. |
| `public.current_user_barangay_id()` | `authenticated`, `service_role` | Returns the authenticated user's assigned `barangay_id` (`SECURITY DEFINER`) for per-barangay RLS isolation. |
| `public.assign_my_barangay(...)` | `authenticated`, `service_role` | Resolves or creates a `public.barangays` row from PSGC metadata and links it to the caller's `profiles` row. |
| `public.complete_oauth_profile(...)` | `authenticated` | Finalizes deferred first-time Google OAuth registration: validates name/address/contact, enforces explicit RA 10173 consent, assigns barangay, and creates `profiles` with `role = 'resident'`. |
| `public.book_pickup_slot(p_request_id uuid, p_slot_id uuid)` | `authenticated`, `service_role` | Atomically reserves or re-books a slot using deterministic `FOR UPDATE` locking, decrements old slot if re-booking, logs `slot_booked` / `slot_rebooked`, returns updated `requests` row. |
| `public.set_request_payment_option(...)` | `authenticated`, `service_role` | Lets the request owner switch between Cash (`pay_on_pickup`) and GCash (`pay_now`) before verification. |
| `public.submit_gcash_payment(...)` | `authenticated`, `service_role` | Records GCash reference number and `payment_proof_path`, updates `payment_status = 'submitted'`, and writes `payment_submitted` audit log. |
| `public.verify_request_payment(...)` | `authenticated`, `service_role` | Staff/admin payment verification (`verified` or `rejected` with notes); enforces separation of duties and writes audited payment logs. |
| `public.verify_pickup(p_qr_token text, p_staff_id uuid)` | `service_role` ONLY | Validates staff role & separation of duties, locks request by `qr_token`, rejects replay/non-`ready`, transitions to `completed`, logs `pickup_verified`, returns updated `requests` row. |
| `public.get_expired_attachment_paths(p_retention_days int default 30)` | `service_role` ONLY | Returns `{ attachment_id, request_id, storage_path }` rows eligible for RA 10173 30-day purge. |

### Storage Buckets (`004_storage.sql`, `005_barangays_and_payments.sql`)
- **`requirements` (Private):** `public = false`, `file_size_limit = 5242880` bytes (5 MiB), allowed MIME types: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`. Object path convention: `{user_id}/{request_id}/{unique-filename}` (`upsert: false`; includes `payment-proof-*` receipts).
- **`barangay-assets` (Public read / Staff write):** `public = true`, `file_size_limit = 5242880` bytes, allowed MIME types: `image/jpeg`, `image/png`, `image/webp`. Stores Barangay Treasury GCash QR images.

---

## 2. Vercel Serverless API (`api/`)

All `/api/*` endpoints enforce:
- Strict CORS (`https://docu-dash-ph.vercel.app` + `ALLOWED_ORIGINS` + exact same-origin requests; `403 origin_not_allowed` otherwise)
- `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`
- Auth guard matching the endpoint's privilege boundary: staff/admin JWT (`requireStaff`), cron secret or admin JWT (`requireCronOrAdmin`), authenticated resident/user JWT (`requireAuthenticatedUser`), verified App Manager identity (`requireAppManager`), or public rate-limited + Turnstile-protected flows (`bot-challenge`, `request-barangay-admin`)
- Standardized error envelope (`ApiErrorResponse`):
  ```json
  { "ok": false, "code": "string", "error": "Human-readable message" }
  ```

### `POST /api/verify-pickup`
Atomically verifies a resident's QR pickup pass and completes the document release.

**Request Body:**
```json
{ "qrToken": "<43-char-base64url-token>" }
```

**Success (`200 OK` — `VerifyPickupResponse`):**
```json
{
  "ok": true,
  "request": { "...DocumentRequest row (status: 'completed')..." },
  "resident": { "id": "...", "full_name": "...", "address": "...", "contact_number": "..." },
  "documentType": { "id": "...", "name": "Barangay Clearance", "fee": 50 },
  "pickupSlot": { "id": "...", "slot_date": "2026-11-27", "time_window": "08:00-10:00" }
}
```

**Error Status Codes:**
- `400 invalid_qr_token` — Token missing or malformed (must match `^[A-Za-z0-9_-]{43,128}$`)
- `401 missing_auth` / `invalid_token` — Missing or expired JWT
- `403 forbidden` — Caller is not staff/admin, or staff tried to verify their own request
- `404 pickup_not_found` — Unknown QR token
- `409 already_claimed` / `not_ready_for_pickup` — Pass was already claimed or request is not `ready`

---

### `POST /api/notify-resident`
Dispatches a status update or pickup reminder alert to a resident and writes a `notification_dispatched` audit log entry.

**Request Body (`NotifyResidentPayload`):**
```json
{
  "requestId": "<request-uuid>",
  "event": "reviewing | ready | rejected | completed | slot_reminder",
  "message": "Optional note from barangay office (max 500 chars)"
}
```

**Delivery Behavior:**
- **Email:** Uses **Gmail / Custom SMTP** (`SMTP_USER` + `SMTP_PASS`, via `nodemailer`) with priority when configured, or falls back to **Resend** (`RESEND_API_KEY` + `NOTIFICATION_FROM_EMAIL` + `RESEND_TEMPLATE_ID`) with deterministic idempotency keys and bounded retries on `429`/`5xx`.
- **Expo Push:** Also sends remote mobile push alerts to tokens registered in `public.user_push_tokens`.
- **Fallback:** When external providers are absent, returns `deliveredVia: "in_app_logged"` (residents still receive live updates via Supabase Realtime).

**Success (`200 OK` — `NotifyResidentResponse`):**
```json
{
  "ok": true,
  "requestId": "<request-uuid>",
  "event": "ready",
  "deliveredVia": "email",
  "emailId": "<resend-email-id>",
  "auditLogged": true
}
```

**Error Status Codes:** `400` (invalid UUID/event/message), `401`/`403` (auth/role), `404 request_not_found`, `502 notification_provider_error`.

---

### `POST /api/purge-attachments`
Purges resident requirement attachments from the private `requirements` bucket for requests completed or rejected at least `retentionDays` ago (default `30` days, RA 10173 compliance).

**Authorization:** Either `Authorization: Bearer <CRON_SECRET>` (constant-time SHA-256 comparison; used by `.github/workflows/retention-purge.yml` or `supabase/retention_pg_cron.sql`) OR an authenticated admin JWT (`profiles.role = 'admin'`).

**Request Body (optional — `PurgeAttachmentsPayload`):**
```json
{
  "retentionDays": 30,
  "dryRun": false
}
```

**Success (`200 OK` — `PurgeAttachmentsResponse`):**
```json
{
  "ok": true,
  "retentionDays": 30,
  "dryRun": false,
  "matchedCount": 4,
  "purgedCount": 4,
  "failedCount": 0,
  "affectedRequestCount": 2,
  "hasMore": false,
  "auditLogged": true,
  "triggeredBy": "cron_secret"
}
```

**Error Status Codes:** `400 invalid_retention_days` / `invalid_dry_run`, `401 missing_auth` / `invalid_token`, `403 forbidden`, `500 retention_lookup_failed`.

---

### `POST /api/delete-account`
Self-service account deletion endpoint for resident accounts. Permanently purges all private Storage requirement files and payment proofs plus `request_attachments` rows, closes open requests and frees any booked pickup slots, snapshots resident details onto retained `requests` rows and `public.deleted_account_records`, writes a barangay-tagged `account_deleted` audit entry, and deletes the Supabase Auth user (`requests.resident_id` becomes `NULL`). Staff/admin/App Manager self-deletion is blocked (`403`).

**Request Body (`DeleteAccountPayload`):**
```json
{
  "confirmation": "DELETE"
}
```

**Success (`200 OK` — `DeleteAccountResponse`):**
```json
{
  "ok": true,
  "deletedRequestsCount": 2,
  "deletedAttachmentsCount": 4,
  "auditLogged": true
}
```

**Error Status Codes:** `400 confirmation_required`, `401 missing_auth` / `invalid_token`, `403 staff_self_delete_forbidden`, `500 storage_cleanup_failed` / `account_delete_failed`.

---

### `GET / POST /api/bot-challenge`
Cloudflare Turnstile verification endpoint and native hosted Turnstile HTML page.

- `GET /api/bot-challenge?format=html&redirect=<docudash://...>&theme=light|dark`: Serves a self-contained Cloudflare Turnstile verification page used by native Android/iOS `expo-web-browser` sessions. Without `format=html`, returns `{ ok: true, provider: 'cloudflare_turnstile', configured: boolean }`.
- `POST /api/bot-challenge` (`BotVerifyPayload`: `{ turnstileToken, honeypot? }`): Rate-limited (40 requests / 5 minutes / IP), validates `turnstileToken` via Cloudflare `siteverify` using `TURNSTILE_SECRET_KEY`, and returns a 5-minute HMAC-SHA256 signed proof token (`{ ok: true, verifiedToken, expiresAt }`).

---

### `POST /api/request-barangay-admin`
Public onboarding endpoint allowing barangay officials to request Barangay Admin portal provisioning (`BarangayAdminRequestPayload`). Inserts the request into `public.barangay_admin_requests` via `service_role` and emails the configured `ADMIN_REQUEST_EMAIL` inbox via SMTP when configured (`BarangayAdminRequestResponse`: `{ ok: true, requestId, deliveredVia: 'email' | 'recorded_only' }`).

---

### `GET / POST /api/app-manager`
Exclusive App Manager control plane protected by `requireAppManager()` (verified email identity check + Bearer JWT).
- `GET /api/app-manager`: Returns `AppManagerDashboardResponse` with privacy-minimized user accounts, Barangay Admin onboarding requests, barangay summaries (no private GCash account numbers), global default document type catalog, aggregate PII-free `analytics` telemetry (14-day trends, document demand, top barangays, payment mixes), and up to 200 sanitized audit trail logs.
- `POST /api/app-manager`: Executes discriminated `AppManagerActionPayload` actions: `update_user_role`, `assign_user_barangay`, `delete_user` (purges attachments while retaining non-attachment records), `review_admin_request`, `toggle_barangay`, `create_document_type`, `update_document_type` (including `processingDays` and `requiredDocs`), and `run_retention_purge`.

---

## 3. Client Service Layer Summary (`services/`)

| Module | Key Exports |
| --- | --- |
| `services/supabase.ts` | `PRODUCTION_APP_URL`, `isSupabaseConfigured`, `getSupabaseClient`, `requireAuthenticatedUserId`, `getApiBaseUrl`, `getAppOrigin`, `callApi`, `ServiceError`, `toServiceError` |
| `services/authService.ts` | `register`, `login`, `logout`, `deleteAccount`, `signInWithOAuthProvider`, `getOAuthRedirectUrl`, `parseOAuthCallbackParams`, `completeOAuthFromUrl`, `completeOAuthProfile`, `getOAuthUserSummary`, `sendPasswordReset`, `isRecoveryUrl`, `parseRecoveryUrlParams`, `establishPasswordRecoverySession`, `updateAccountPassword`, `changeAuthenticatedPassword`, `getSession`, `getCurrentUser`, `getCurrentProfile`, `updateProfile`, `onAuthStateChange`, `isStaffRole`, `isAdminRole`, `isAppManagerEmail` |
| `services/botProtectionService.ts` | `getTurnstileSiteKey`, `verifyBotChallenge`, `openNativeTurnstileSession` |
| `services/barangayService.ts` | `BARANGAY_ASSETS_BUCKET`, `getBarangayById`, `listBarangays`, `assignMyBarangay`, `updateBarangayOffice`, `getBarangayGcashQrUrl`, `getBarangayGcashQrDownloadUrl`, `downloadBarangayGcashQr`, `uploadBarangayGcashQr`, `buildBarangayHallMapsUrl`, `openBarangayHallInMaps`, `submitBarangayAdminRequest`, `subscribeToBarangay` |
| `services/barangayCatalogService.ts` | `getBarangayCatalog`, `listAvailableDocumentsForResident`, `saveBarangayDocumentConfig`, `resetBarangayDocumentOverride`, `createBarangayDocumentType`, `deleteBarangayDocumentType`, `addBarangayRequirement`, `toggleRequirementForDocument`, `deleteBarangayRequirement`, `subscribeToBarangayCatalog` |
| `services/locationService.ts` | `fetchRegions`, `fetchProvinces`, `fetchCitiesByProvince`, `fetchCitiesByRegion`, `fetchBarangays`, `composePhilippineAddress` |
| `services/requestService.ts` | `listDocumentTypes`, `createRequest`, `updateRequestPurpose`, `listResidentRequests`, `listAllRequests`, `getRequestById`, `updateRequestStatus`, `startReview`, `approveRequest`, `rejectRequest`, `setRequestPaymentOption`, `submitGcashPayment`, `verifyRequestPayment`, `verifyPickupByQrToken`, `notifyResident`, `subscribeToRequest`, `subscribeToResidentRequests`, `subscribeToAllRequests` |
| `services/storageService.ts` | `REQUIREMENTS_BUCKET`, `MAX_ATTACHMENT_BYTES`, `ALLOWED_ATTACHMENT_MIME_TYPES`, `SIGNED_URL_TTL_SECONDS`, `buildAttachmentPath`, `uploadRequirementAttachment`, `uploadPaymentProofFile`, `deleteRequirementAttachment`, `listRequestAttachments`, `getSignedAttachmentUrl` (`60s` TTL) |
| `services/scheduleService.ts` | `getTodayManilaDate`, `listPickupSlots`, `getPickupSlotById`, `createPickupSlot`, `updatePickupSlot`, `deletePickupSlot`, `bookPickupSlot`, `subscribeToPickupSlots` |
| `services/notificationService.ts` | `NOTIFICATION_CHANNEL_ID`, `configureNotificationHandler`, `ensureNotificationChannelAsync`, `getNotificationPermissionStatus`, `requestNotificationPermissions`, `registerExpoPushTokenForUser`, `unregisterExpoPushToken`, `presentStatusChangeNotification`, `presentWebStatusNotification`, `schedulePickupReminder`, `cancelPickupReminder`, `loadNotificationInbox`, `saveNotificationInbox`, `sendTestNotification` |
| `services/permissionService.ts` | `isNativePermissionsSupported`, `getCameraPermissionDetails`, `requestCameraPermission`, `getNotificationPermissionStatusDetails`, `openDeviceAppSettings`, `getPermissionPromptDismissed`, `setPermissionPromptDismissed`, `getPermissionEnableSteps` |
| `services/auditService.ts` | `appendAuditLog`, `listAuditLogs`, `listDeletedAccountRecords`, `subscribeToAuditLogs` |
| `services/managerService.ts` | `getManagerDashboard`, `runManagerAction`, `updateManagerUserRole`, `assignManagerUserBarangay`, `deleteManagerUser`, `reviewBarangayAdminRequest`, `toggleBarangayActive`, `createDocumentTypeConfig`, `updateDocumentTypeConfig`, `runManagerRetentionPurge`, `subscribeToManagerLiveUpdates` |
