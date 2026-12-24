# Waymark Security Specification (PRD v2.1 + Zero-Trust Rules)

## 1. Data Invariants

1. **Identity Isolation**: No user may create or mutate a document under another user's `uid`, nor assign themselves an `admin` role. Public user docs (`/users/{uid}`) contain zero PII (`email`, `phone`, `address`). Private PII resides strictly in `/users/{uid}/private/profile` (owner/admin only).
2. **Human-in-the-Loop Gate**: AI classification (`/api/reports/classify`) returns structured JSON validated against strict enums. Gemini never writes to Firestore; only an authenticated, verified human submitting the confirmation sheet can create a report with `confirmationStatus: "Confirmed"`.
3. **Immutability & Temporal Integrity**: `id`, `createdBy`, `ownerId`, and `createdAt` cannot be modified after creation. All timestamp fields (`createdAt`, `lastConfirmedAt`, `updatedAt`) must equal `request.time`.
4. **Action-Based Updates & Terminal State Locking**: Once a report reaches `roadStatus == "Resolved"`, non-admin updates are blocked. Community members can only increment `confirmCount` (with `lastConfirmedAt == request.time`), mark `roadStatus: "Resolved"`, or increment `flagCount`.
5. **Volumetric & Array Bounds**: Report descriptions are capped at `300` characters (PRD Section 8). `affectedVehicles` is strictly bounded to length `<= 2` and allowlisted to `["Motorcycle", "Car"]`. Every ID matches `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
6. **Secure List Queries**: Every `allow list` rule enforces `resource.data` predicates (`confirmationStatus == 'Confirmed'` for reports; `ownerId == request.auth.uid` for saved trips and chat logs).
7. **Server-Side Prompt Injection & Rate Limit Controls**: Express backend strips ASCII control chars, enforces strict character caps, wraps user inputs inside `<untrusted_user_input>` delimiters, validates AI output with Zod enums, verifies Firebase ID tokens using Google public X509 certificates, and enforces per-IP sliding-window rate limits and strict CORS allowlists.

## 2. Adversarial "Dirty Dozen" Payloads

1. **Shadow Field Injection (Report Create)**: Extra field `isOfficial: true` added to a report payload -> rejected by `keys().hasOnly(...)`.
2. **Identity Spoofing (Report Create)**: `createdBy` set to another user's UID -> rejected by `incoming().createdBy == request.auth.uid`.
3. **Self-Assigned Admin Role (User Create)**: `role: "admin"` sent when creating `/users/{uid}` -> rejected by `data.role == 'member'`.
4. **PII Leak (Cross-User Read)**: Authenticated User B requests `GET /users/{userA}/private/profile` -> rejected by `isOwner(userId) || isAdmin()`.
5. **Unverified Admin Email Spoof**: Token with `email: "imzaman2008@gmail.com"` and `email_verified: false` -> rejected by `request.auth.token.email_verified == true`.
6. **Prompt-Overflow Description (Report Create)**: `description` of 1,500 characters -> rejected by `data.description.size() <= 300`.
7. **Vehicle Array Poisoning**: `affectedVehicles: ["Motorcycle", "Car", "Truck"]` -> rejected by `list.size() <= 2 && list.hasOnly(['Motorcycle', 'Car'])`.
8. **ID Poisoning**: Document ID `bad/id$with%chars` or 200-character string -> rejected by `isValidId(reportId)`.
9. **Client Timestamp Forgery**: `createdAt` backdated 24 hours on create -> rejected by `incoming().createdAt == request.time`.
10. **Confirm Count Jump**: Community member tries to jump `confirmCount` from `1` to `50` in one update -> rejected by `incoming().confirmCount == existing().confirmCount + 1`.
11. **Terminal State Mutation**: Non-admin tries to reconfirm or edit a report already marked `roadStatus: "Resolved"` -> rejected by `existing().roadStatus != 'Resolved'`.
12. **Blanket Trip Listing**: User B attempts to list `/users/{userA}/trips` -> rejected by `resource.data.ownerId == request.auth.uid && userId == request.auth.uid`.
