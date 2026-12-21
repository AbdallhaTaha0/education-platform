---
owner: role-architect
status: review
inputs:
  - docs/02-specs/auto-linked-packages-spec.md
  - docs/04-risk/auto-linked-packages-risk.md
  - docs/03-architecture/adr/adr-0002-auto-linked-package-slots.md
  - docs/03-architecture/system-overview.md
version: 1.0
date: 2026-12-20
---

# API & SSR Contract: Auto-Linked 3-Month Presale Packages (`T-016`)

Contract-first specification for every API and SSR endpoint added or extended for auto-linked 3-month presale packages. Aligns with `company/standards/architecture-and-apis.md` and the live Express-in-Worker conventions in `server/src/app.ts` and `server/src/worker.ts`.

---

## 1. Base Conventions

- **URL Prefix:** External clients call `/api/...` (`server/src/worker.ts` strips `/api` before dispatching to Express). Internal Express router paths are noted in parentheses. (Unversioned `/api/*` follows the onboarded monolith baseline in `system-overview.md` §5; all changes below are backward-compatible or additive.)
- **Content-Type & Body Limit:** `application/json; charset=utf-8`, global body cap `256 KiB`. Unknown request fields are rejected with `400 VALIDATION_ERROR` (`rejectUnknownFields`).
- **Authentication & Authorization:**
  - **Public:** No auth required. Never returns unpublished, archived, historical, working-copy, or deletion-pending course data.
  - **Student (`requireAuth`, `requireStudent`):** Valid `edu_access` HttpOnly JWT cookie, `User.role === 'STUDENT'`, `User.disabledAt IS NULL`, legal consent accepted. `ADMIN` callers receive `403 FORBIDDEN`.
  - **Admin (`requireAuth`, `requireAdmin`):** Valid `edu_access` cookie, `User.role === 'ADMIN'`, `User.disabledAt IS NULL`. `STUDENT` callers receive `403 FORBIDDEN`.
  - **State-changing routes (`POST`, `PATCH`):** Must additionally pass `requireOrigin` (allowlisted `Origin` header) and `requireSessionCsrf` (`x-csrf-token` matching session token).
- **Success Envelope (`ok(data)`):**
  ```json
  { "data": { ... } }
  ```
- **Error Envelope (`ApiError` / `errorHandler`):**
  ```json
  {
    "error": {
      "code": "STABLE_ERROR_CODE",
      "message": "Human-readable English fallback message.",
      "requestId": "req-uuid",
      "details": { "field": "slots[0].overrideCourseId", "reason": "TUPLE_MISMATCH" }
    }
  }
  ```
  `details` is omitted when empty. Errors never leak internal IDs of unpublished courses to non-`ADMIN` callers.
- **Pagination (`parseListPage`):** Optional query params `page` (int `>= 1`) and `pageSize` (int `1..100`). When supplied, response includes `pagination: { page, pageSize, total, totalPages }`.
- **Time Format:** All timestamps are ISO-8601 UTC strings (`...Z`). Deadlines (`endsAt`) are validated from `Africa/Cairo` wall time (`cairoDeadline`; DST gaps/ambiguities rejected with `400 VALIDATION_ERROR`).
- **Internal-Only Boundary:** Presale fulfillment (`fulfillTuple`, `fulfillItem`, `onCoursePublished`, `onCourseInvalidated`, `reconcilePackages`) is strictly internal — **no HTTP endpoint** accepts a caller-supplied `studentId` to trigger fulfillment.

---

## 2. Shared Data Shapes

### 2.1 `PublicSlotView` (produced exclusively by `publicSlotView`)

```json
{
  "position": 1,
  "teachingMonth": "2026-10",
  "state": "AVAILABLE",
  "course": {
    "id": "uuid",
    "slug": "physics-g1-oct-2026",
    "titleAr": "فيزياء - أكتوبر 2026",
    "titleEn": "Physics - October 2026",
    "coverUrl": "/api/catalog/courses/uuid/cover?v=abc12345"
  }
}
```
When `state === "COMING_SOON"`, `course` is **omitted** (never `null` with hidden fields). No `bindingMode`, `overrideCourseId`, `scopeException`, or `version` appears in `PublicSlotView`.

### 2.2 `PublicPackageView` (produced exclusively by `publicPackageView`)

```json
{
  "id": "uuid",
  "titleAr": "باقة الفيزياء - الترم الأول",
  "titleEn": "Physics Term 1 Bundle",
  "descriptionAr": "...",
  "descriptionEn": "...",
  "pricePiastres": 45000,
  "endsAt": "2027-01-31T21:59:59.000Z",
  "grade": "FIRST_SECONDARY",
  "subject": { "id": "uuid", "slug": "physics", "nameAr": "الفيزياء", "nameEn": "Physics" },
  "teacher": { "id": "uuid", "slug": "mr-ahmed", "nameAr": "أ. أحمد", "nameEn": "Mr. Ahmed", "bioAr": null, "bioEn": null },
  "academicYear": "2026/2027",
  "term": 1,
  "available": true,
  "presale": true,
  "savingsPiastres": 15000,
  "slots": [ /* exactly 3 PublicSlotView ordered by position ASC */ ],
  "courses": [ /* backward-compatible array of AVAILABLE slots only */ ]
}
```
- `available`: `true` iff `status === 'PUBLISHED'`, subject and teacher active, and `endsAt > now` (regardless of whether `0..3` slots are currently `AVAILABLE`).
- `presale`: `true` iff at least one slot has `state === 'COMING_SOON'`.
- `savingsPiastres`: omitted unless all 3 slots are `AVAILABLE`, every bound course has an active standalone plan, and `sum(standalonePrices) - pricePiastres > 0`.
- `courses[]` (backward-compatible projection): contains only slots whose `state === 'AVAILABLE'` (each item `{ id, slug, titleAr, titleEn, position, published: true, grade, academicYear, term, teachingMonth, subject, teacher }`). Unbound or ineligible slots are excluded from `courses[]` so legacy clients never receive unpublished course data.
- `version` is **omitted** from public catalog responses (returned only in authenticated admin and student review responses).

### 2.3 `AdminSlotView`

```json
{
  "position": 1,
  "teachingMonth": "2026-10",
  "bindingMode": "AUTO",
  "state": "BOUND",
  "scopeException": false,
  "boundAt": "2026-10-01T10:00:00.000Z",
  "course": {
    "id": "uuid",
    "titleAr": "فيزياء - أكتوبر 2026",
    "titleEn": "Physics - October 2026",
    "status": "PUBLISHED"
  }
}
```
When `state === "COMING_SOON"`, `course` and `boundAt` are `null`/omitted.

### 2.4 `PackagePurchaseReceipt` & `PackagePurchaseItemView`

```json
{
  "id": "uuid",
  "packageId": "uuid",
  "version": 3,
  "titleAr": "باقة الفيزياء - الترم الأول",
  "titleEn": "Physics Term 1 Bundle",
  "pricePiastres": 40000,
  "endsAt": "2027-01-31T21:59:59.000Z",
  "createdAt": "2026-10-02T12:00:00.000Z",
  "completedAt": "2026-10-02T12:00:00.120Z",
  "items": [
    {
      "position": 1,
      "teachingMonth": "2026-10",
      "state": "FULFILLED",
      "courseId": "uuid",
      "slug": "physics-g1-oct-2026",
      "titleAr": "فيزياء - أكتوبر 2026",
      "titleEn": "Physics - October 2026",
      "subjectNameAr": "الفيزياء",
      "subjectNameEn": "Physics",
      "teacherNameAr": "أ. أحمد",
      "teacherNameEn": "Mr. Ahmed",
      "fulfilledAt": "2026-10-02T12:00:00.120Z"
    },
    {
      "position": 2,
      "teachingMonth": "2026-11",
      "state": "PENDING",
      "courseId": null,
      "slug": null,
      "titleAr": null,
      "titleEn": null,
      "subjectNameAr": "الفيزياء",
      "subjectNameEn": "Physics",
      "teacherNameAr": "أ. أحمد",
      "teacherNameEn": "Mr. Ahmed",
      "fulfilledAt": null
    }
  ]
}
```
Derived item states: `FULFILLED` (`courseId != null && fulfilledAt != null`), `PENDING` (`fulfilledAt == null && purchase.endsAt > now`), `EXPIRED` (`fulfilledAt == null && purchase.endsAt <= now`). All fields come from the immutable `PackagePurchase` + `PackagePurchaseItem` snapshot (never joining live `CoursePackage`).

---

## 3. Admin Endpoints

### 3.1 `GET /api/admin/catalog/packages` (`/admin/catalog/packages`)
- **Auth:** `ADMIN` (`requireAuth`, `requireAdmin`).
- **Query:** Optional `page`, `pageSize` (`1..100`).
- **Response `200 OK`:** `{ "data": { "packages": AdminPackageView[], "pagination"?: PageInfo } }` where each `AdminPackageView` includes all `CoursePackage` scalar fields (`id`, `titleAr`, `titleEn`, `descriptionAr`, `descriptionEn`, `pricePiastres`, `endsAt`, `status`, `version`, `grade`, `subjectId`, `teacherId`, `academicYear`, `term`, `mixedScope`, `createdAt`, `updatedAt`), `subject`, `teacher`, `slots[3]` (`AdminSlotView[]`), and `existingPurchaseCount` (count of completed `PackagePurchase` rows for this package).
- **Errors:** `401` (`TOKEN_MISSING`/`SESSION_EXPIRED`), `403` (`FORBIDDEN`), `400` (`VALIDATION_ERROR`).

### 3.2 `POST /api/admin/catalog/packages` (`/admin/catalog/packages`)
- **Auth & Guards:** `ADMIN`, `requireOrigin`, `requireSessionCsrf`, rate limit `catalog-create` (`ADMIN_CREATE_LIMIT`).
- **Request Body:**
  ```json
  {
    "titleAr": "string (1..300)",
    "titleEn": "string (1..300)",
    "descriptionAr": "string (1..5000)",
    "descriptionEn": "string (1..5000)",
    "pricePiastres": 45000,
    "endsAt": "2027-01-31T23:59:59+02:00",
    "status": "DRAFT | PUBLISHED",
    "grade": "FIRST_SECONDARY | SECOND_SECONDARY",
    "subjectId": "uuid",
    "teacherId": "uuid",
    "academicYear": "2026/2027",
    "term": 1,
    "slots": [
      { "teachingMonth": "2026-10", "overrideCourseId": "uuid-optional" },
      { "teachingMonth": "2026-11" },
      { "teachingMonth": "2026-12" }
    ]
  }
  ```
- **Validation Rules:**
  - `expectedVersion` must be omitted on create (`400 VALIDATION_ERROR`).
  - `slots` must have length `3` with distinct `YYYY-MM` `teachingMonth` values (sorted ascending into positions `1..3` on save).
  - `subjectId` and `teacherId` must exist and be `active = true`.
  - `academicYear` must match `YYYY/YYYY` with `second = first + 1`; `term` in `{1, 2}`.
  - `pricePiastres` positive integer.
  - `status === 'PUBLISHED'` requires `endsAt > now` (`409 OFFER_EXPIRED`).
  - Any `overrideCourseId` must satisfy `ELIGIBLE(course, T(slot))` and be unique within the package (`409 PACKAGE_SLOT_OVERRIDE_INVALID` with `details: { field, reason }`).
  - Synchronously runs `reconcileSlot` on unbound `AUTO` slots before returning so the response reflects immediate auto-bindings.
- **Response `201 Created`:** `{ "data": { "package": AdminPackageView } }`.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403`, `409 OFFER_EXPIRED`, `409 PACKAGE_SLOT_OVERRIDE_INVALID`, `429 RATE_LIMITED`, `503 LOCK_UNAVAILABLE`.

### 3.3 `PATCH /api/admin/catalog/packages/:id` (`/admin/catalog/packages/:id`)
- **Auth & Guards:** `ADMIN`, `requireOrigin`, `requireSessionCsrf`.
- **Path Params:** `id` (UUID).
- **Request Body:** Partial subset of create fields **plus required `expectedVersion` (int `>= 1`)**.
  - Per-slot `overrideCourseId` semantics (matched by `teachingMonth` identity):
    - Omitted: preserves existing binding/mode if package scope is unchanged and `teachingMonth` already existed; otherwise cleared to `AUTO`.
    - `null`: clears `MANUAL` pin to `AUTO` and runs `reconcileSlot`.
    - UUID string: validates `ELIGIBLE(course, T(slot))` against the new scope and pins `MANUAL`.
  - **Archive fast-path (`status: "ARCHIVED"`):** Skips slot/override validation (AC-11); requires only `expectedVersion` and non-archived current state.
  - **Terminal & transition rules:** Updating an `ARCHIVED` package returns `409 PACKAGE_UNAVAILABLE`. Transitioning `PUBLISHED -> DRAFT` returns `400 VALIDATION_ERROR`.
  - **Post-sale behavior:** Increments `version` and affects only future purchases; existing `PackagePurchase` and `PackagePurchaseItem` snapshots are untouched.
- **Response `200 OK`:** `{ "data": { "package": AdminPackageView } }` (includes `existingPurchaseCount`).
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403`, `404 NOT_FOUND`, `409 OFFER_CHANGED`, `409 OFFER_EXPIRED`, `409 PACKAGE_UNAVAILABLE`, `409 PACKAGE_SLOT_OVERRIDE_INVALID`, `503 LOCK_UNAVAILABLE`.

### 3.4 `DELETE /api/admin/catalog/packages/:id` (`/admin/catalog/packages/:id`)
- **Auth & Guards:** `ADMIN`, `requireOrigin`, `requireSessionCsrf`, rate limit.
- **Lock:** `package:{id}` (serializes against concurrent `purchasePackage` and `savePackage`).
- **Behavior:** Permanently deletes the `CoursePackage` (cascading its `PackageMember` slots) **only when total `PackagePurchase` count is `0`** (including incomplete rows). Emits `PACKAGE_DELETED` audit event (`status`, `version`, zero PII) and purges package edge caches.
- **Response `200 OK`:** `{ "data": { "deleted": true, "id": "uuid" } }`.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403`, `404 NOT_FOUND`, `409 PACKAGE_HAS_PURCHASES` (must archive instead), `429 RATE_LIMITED`, `503 LOCK_UNAVAILABLE`.

---

## 4. Public Catalog Endpoints

### 4.1 `GET /api/catalog/packages` (`/catalog/packages`)
- **Auth:** Public (unauthenticated). Edge rate limit `RL_PUBLIC` (`60 req/60s`).
- **Caching:** Edge-cached in `caches.default` (`public, max-age=30, stale-while-revalidate=60`), purged best-effort on package write / slot bind / unbind / archive.
- **Query:** Optional `page`, `pageSize` (`1..100`; default unpaged cap `100`).
- **Filter:** Returns only packages with `status = 'PUBLISHED'`, active subject and teacher, and `endsAt > now` (`available = true`).
- **Response `200 OK`:** `{ "data": { "packages": PublicPackageView[], "pagination"?: PageInfo } }`.
- **Errors:** `400 VALIDATION_ERROR`, `429 RATE_LIMITED`.

### 4.2 `GET /api/catalog/packages/:id` (`/catalog/packages/:id`)
- **Auth:** Public (unauthenticated). Edge rate limit `RL_PUBLIC`.
- **Path Params:** `id` (UUID; invalid format returns `400 VALIDATION_ERROR` or `404 NOT_FOUND`).
- **Filter:** Returns `PUBLISHED` packages (including expired `endsAt <= now` with `available: false` so historical links resolve without 404). `DRAFT` and `ARCHIVED` packages return `404 NOT_FOUND`.
- **Response `200 OK`:** `{ "data": { "package": PublicPackageView } }`.
- **Errors:** `404 NOT_FOUND`, `429 RATE_LIMITED`.

---

## 5. Student Wallet & Presale Purchase Endpoints

### 5.1 `GET /api/wallet/packages/:id/review` (`/wallet/packages/:id/review`)
- **Auth & Guards:** `STUDENT` (`requireAuth`, `requireStudent`, `User.disabledAt IS NULL`, legal consent). `ADMIN` gets `403 FORBIDDEN`. `Cache-Control: no-store`.
- **Path Params:** `id` (UUID).
- **Query Params:** Optional `couponCode` (string, trimmed & uppercased) for live discount preview (AC-17).
- **Preconditions:**
  - Package must exist and have `status === 'PUBLISHED'`, else `404 NOT_FOUND` (missing) or `409 PACKAGE_UNAVAILABLE` (`DRAFT`/`ARCHIVED`).
  - `endsAt > now`, else `409 OFFER_EXPIRED`.
  - Cross-package coverage guard (Spec §7.2): `Covered(s) = Owned(s) OR CoveredByPurchase(s)` where `CoveredByPurchase(s)` checks any completed `PackagePurchase` (`completedAt IS NOT NULL`, `endsAt > now`, `endsAt >= P.endsAt`) with a `PackagePurchaseItem` matching `T(s)`. If all 3 slots are covered (`!purchasable`), returns `409 ALREADY_SUBSCRIBED`.
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "packageId": "uuid",
      "version": 3,
      "pricePiastres": 45000,
      "effectivePricePiastres": 40000,
      "discountPiastres": 5000,
      "endsAt": "2027-01-31T21:59:59.000Z",
      "presale": true,
      "slots": [ /* 3 PublicSlotView via publicSlotView */ ],
      "existingAccess": { "courseIds": ["uuid"] },
      "coveredSlotPositions": [1],
      "warnings": [
        { "code": "EXISTING_ACCESS", "courseIds": ["uuid"] }
      ]
    }
  }
  ```
  `effectivePricePiastres` and `discountPiastres` reflect the validated `couponCode` when supplied (otherwise `effectivePricePiastres = pricePiastres`, `discountPiastres = 0`).
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 OFFER_EXPIRED`, `409 PACKAGE_UNAVAILABLE`, `409 ALREADY_SUBSCRIBED`, `400`/`409 COUPON_*`.

### 5.2 `POST /api/wallet/package-purchases` (`/wallet/package-purchases`)
- **Auth & Guards:** `STUDENT`, `requireOrigin`, `requireSessionCsrf`, fail-closed DO rate limit `wallet-package-purchase` (`20 req / 60s` per user, evaluated **before** acquiring any entity lock). `Cache-Control: no-store`.
- **Request Body:**
  ```json
  {
    "packageId": "uuid",
    "expectedVersion": 3,
    "idempotencyKey": "client-generated-key (8..128 chars)",
    "couponCode": "SAVE50"
  }
  ```
- **Execution Guarantees:**
  1. Pre-lock `(studentId, idempotencyKey)` lookup: if a completed purchase (`completedAt IS NOT NULL`) exists for the same `packageId`, returns `200 OK` with the exact same `PackagePurchaseReceipt` without acquiring locks. If used for a different `packageId`, returns `409 IDEMPOTENCY_CONFLICT`.
  2. Acquires sorted outer locks (`['coupon:{code}?', 'package:{packageId}', 'user:{studentId}', 'wallet:{studentId}']`, max 4 keys). Holding `user:{studentId}` serializes purchase-time eligibility against `anonymizeStudent`.
  3. Inside lock: verifies `User.disabledAt === null`, `status === 'PUBLISHED'`, `endsAt > now`, `version === expectedVersion`, `purchasable === true`, coupon validity, and `wallet.balancePiastres >= effectivePrice`.
  4. Executes ordered idempotent writes (`PackagePurchase` with `completedAt = NULL` -> 3 immutable `PackagePurchaseItem` snapshots -> conditional wallet debit -> `CouponRedemption` -> conditional `completedAt` stamp).
  5. **Releases the outer purchase lock**, then invokes `fulfillItem(item, item.courseId, { startsAt: purchase.createdAt })` sequentially for each bound `VALID(slot)` item under its own bounded 2-key lock `['sub:{studentId}:{courseId}', 'user:{studentId}']`.
  6. Writes `AuditEvent` `PACKAGE_PURCHASED` via `auditBestEffort`.
- **Response:** `201 Created` (fresh purchase) or `200 OK` (idempotent replay) with `{ "data": PackagePurchaseReceipt }`.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `402 INSUFFICIENT_FUNDS`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 OFFER_CHANGED`, `409 OFFER_EXPIRED`, `409 PACKAGE_UNAVAILABLE`, `409 ALREADY_SUBSCRIBED`, `409 IDEMPOTENCY_CONFLICT`, `400`/`409 COUPON_*`, `429 RATE_LIMITED`, `503 LOCK_UNAVAILABLE`.

### 5.3 `GET /api/wallet/package-purchases` (`/wallet/package-purchases`)
- **Auth & Guards:** `STUDENT` (`requireAuth`, `requireStudent`). `Cache-Control: no-store`.
- **Ownership Rule (`APK-11`):** Strictly filters `WHERE studentId = session.userId AND completedAt IS NOT NULL`. Never accepts a caller-supplied `studentId`.
- **Query:** Optional `page`, `pageSize` (`1..100`).
- **Response `200 OK`:** `{ "data": { "purchases": PackagePurchaseReceipt[], "pagination"?: PageInfo } }` ordered by `createdAt DESC`.
- **Errors:** `400 VALIDATION_ERROR`, `401`, `403 FORBIDDEN`.

---

## 6. Student Learning Dashboard Endpoint

### 6.1 `GET /api/learning/dashboard` (`/learning/dashboard`)
- **Auth & Guards:** `STUDENT` (`requireAuth`, `studentOf(req)`). `Cache-Control: no-store`.
- **Ownership Rule (`APK-11`):** Strictly filters `PackagePurchase.studentId = session.userId AND completedAt IS NOT NULL`.
- **Additive Response Field:** Extends existing `DashboardPayload` (`active`, `expired`, `walletBalancePiastres`, `studySummary`) with:
  ```json
  {
    "upcomingPackageSlots": [
      {
        "purchaseId": "uuid",
        "position": 2,
        "packageId": "uuid",
        "packageTitleAr": "باقة الفيزياء - الترم الأول",
        "packageTitleEn": "Physics Term 1 Bundle",
        "teachingMonth": "2026-11",
        "subject": { "nameAr": "الفيزياء", "nameEn": "Physics" },
        "teacher": { "nameAr": "أ. أحمد", "nameEn": "Mr. Ahmed" },
        "endsAt": "2027-01-31T21:59:59.000Z"
      }
    ]
  }
  ```
- **Query Semantics:** Returns items with `fulfilledAt IS NULL` and `purchase.endsAt > now`, ordered by `endsAt ASC, teachingMonth ASC, position ASC`, capped at `60` rows. Returned even when `active` and `expired` are empty. Read-only (no lazy repair).
- **Errors:** `401`, `403 FORBIDDEN`.

---

## 7. SSR & SEO Contract (`server/src/modules/seo/router.ts`)

| Route | Behavior & Contract |
| :--- | :--- |
| `GET /:lang/package/:id` (`lang` in `ar \| en`) | Loads `CoursePackage` by UUID; if missing or `status !== 'PUBLISHED'`, renders `404` (`page: 'not-found'`, `X-Robots-Tag: noindex, follow`). Otherwise projects via **`publicPackageView(row)`** into `SiteData.pkg` and serializes via `safeJson` into `<script id="public-page-data">`. Sets `X-Robots-Tag: index, follow` only when `data.indexing && data.pkg.available`. |
| `GET /:lang/courses` | Loads public packages via `listPackages(prisma)` (which uses `publicPackageView`) into `SiteData.packages`. |
| `GET /package/:id`, `GET /packages/:id` | `308 Permanent Redirect` to `/ar/package/:id` (existing behavior preserved). |
| `GET /sitemap.xml` | Includes `/:lang/package/:id` only for packages where `publicPackageView(p).available === true` (0..3 bound slots with `endsAt > now`). |
| **Edge Cache (`worker.ts`)** | Anonymous `200` SSR responses cached `60s` in `caches.default` keyed with `?__v=<SSR_ASSET_VERSION>`. Best-effort purged on package/slot mutation; max cross-colo staleness `60s`. Security headers (`HTML_CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`) unchanged. |

---

## 8. Error Code & Auth Matrix

| Error Code | HTTP | Endpoints | `details` / Notes |
| :--- | :-: | :--- | :--- |
| `VALIDATION_ERROR` | 400 | All mutating & paged | `{ field }` (Cairo deadline, 3-slot count, duplicate month, invalid UUID, unknown field) |
| `TOKEN_MISSING` / `SESSION_EXPIRED` | 401 | Admin, Student | Unauthenticated request |
| `INSUFFICIENT_FUNDS` | 402 | `POST /wallet/package-purchases` | Wallet balance `< effectivePricePiastres` |
| `FORBIDDEN` / `ACCOUNT_DISABLED` / `CSRF_INVALID` / `ORIGIN_FORBIDDEN` | 403 | Admin, Student | Role mismatch, frozen/disabled account, missing consent, CSRF/Origin failure |
| `NOT_FOUND` | 404 | Public `:id`, Admin `:id`, Review `:id`, Purchase | Missing package or non-owned resource (no existence leak) |
| `OFFER_CHANGED` | 409 | `PATCH /admin/catalog/packages/:id`, `POST /wallet/package-purchases` | Stale `expectedVersion` or slot binding changed during lock acquisition |
| `OFFER_EXPIRED` | 409 | Admin create/patch (`PUBLISHED`), Review, Purchase | `endsAt <= now` |
| `PACKAGE_UNAVAILABLE` | 409 | Admin patch (`ARCHIVED`), Review, Purchase | Package is `DRAFT` or `ARCHIVED` |
| `ALREADY_SUBSCRIBED` | 409 | Review, Purchase | All 3 slots already covered (`Owned OR CoveredByPurchase`) |
| `PACKAGE_SLOT_OVERRIDE_INVALID` | 409 | Admin create/patch | `{ field: "slots[i].overrideCourseId", reason: "NOT_FOUND \| NOT_PUBLISHED \| NOT_MONTHLY \| HISTORICAL_OR_WORKING_COPY \| DELETION_REQUESTED \| TUPLE_MISMATCH \| DUPLICATE_IN_PACKAGE" }` |
| `IDEMPOTENCY_CONFLICT` | 409 | `POST /wallet/package-purchases` | `idempotencyKey` already bound to a different `packageId` |
| `COUPON_INVALID` / `COUPON_WALLET_ONLY` / `COUPON_EXHAUSTED` / `COUPON_ALREADY_USED` | 400/409 | Review, Purchase | Existing coupon validation mapping (AC-17) |
| `RATE_LIMITED` | 429 | Public, Admin create, Purchase | Includes `Retry-After` header; evaluated **before** DO locks |
| `LOCK_UNAVAILABLE` | 503 | Admin create/patch, Purchase | Existing `locks-do.ts` timeout/abort code (reconciles Spec §10 `LOCK_TIMEOUT`); safe to retry with same `idempotencyKey` |
