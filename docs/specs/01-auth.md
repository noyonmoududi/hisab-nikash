# 01 Authentication & data isolation

Users sign in with Firebase Authentication; the server turns the Firebase ID token into an httpOnly session cookie and maps the Firebase uid to a `User` row. All data access is scoped by that row's id.

## User stories

- As a new user, I sign in with Google (or email and password) and land on an empty dashboard with default categories and methods.
- As a returning user, I stay signed in for 5 days on this device.
- As a user, I sign out from the account menu and my session ends on the server.
- As a user, I never see anyone else's data, even if I edit a URL or request.

## Sign-in flow

1. `/login` renders a shadcn `Card` with "Continue with Google" and an email/password form (sign-up, sign-in, "Forgot password").
2. The client calls `signInWithPopup(GoogleAuthProvider)` or `signInWithEmailAndPassword`, then `user.getIdToken()`. The Google provider sets `prompt: 'select_account'`, so after sign-out the user can choose a different Google account instead of Google silently reusing the last one.
3. The client POSTs `{ idToken }` to `/api/auth/session`.
4. The handler verifies the token (`adminAuth.verifyIdToken`, rejecting tokens older than 5 minutes via `auth_time`), creates a session cookie (`adminAuth.createSessionCookie`, 5 days) and sets `__session` (httpOnly, Secure, SameSite=Lax, Path=/).
5. The handler upserts `User` by `firebaseUid`. On first sign-in it also creates `UserSettings`, 14 default categories with colours, 6 default payment methods, and sets Cash as the default method, in one transaction.
6. The client signs out of the Firebase client SDK (the cookie is now the session) and redirects to `next` or `/dashboard`.

Default categories (name → colour): Food #2f7fb5, Groceries #e07b39, Transport #3aa676, Rent #c9505b, Utilities #8a6bc4, Mobile & Internet #c9a227, Shopping #3fb0b8, Health #d16aa5, Education #6f8a3a, Entertainment #7a7f8c, Family #b8664a, Gifts & Charity #4d6fd1, Personal care #9c8b6e, Other #5a9e9a.
Default methods: Cash, bKash, Nagad, Rocket, Bank, Card.

## Functional requirements

| ID | Requirement |
| --- | --- |
| FR-1.1 | `middleware.ts` redirects any `(app)` route to `/login?next=<path>` when `__session` is absent; `/login` redirects to `/dashboard` when present |
| FR-1.2 | `requireUser()` (server-only, cached per request with React `cache`) verifies the cookie with `verifySessionCookie(cookie, true)` and returns `{ id, firebaseUid, email, name, photoUrl }`; on failure it clears the cookie and redirects to `/login` |
| FR-1.3 | Every page, Server Action and Route Handler calls `requireUser()` first |
| FR-1.4 | Account menu (shadcn `DropdownMenu` on the avatar) shows name, email and "Sign out" |
| FR-1.5 | Sign out: `DELETE /api/auth/session` revokes refresh tokens (`revokeRefreshTokens(uid)`), clears the cookie, redirects to `/login` |
| FR-1.6 | Display name and photo come from the decoded token; shown, not stored (only `email` is stored) |
| FR-1.7 | Auth errors map to friendly messages: wrong password, account exists with another provider, popup closed, too many attempts |

## Data model & API

| Item | Details |
| --- | --- |
| Tables | `User (id, firebaseUid unique, email, createdAt)`, `UserSettings` |
| `POST /api/auth/session` | Body `{ idToken }` (Zod). 200 sets cookie, returns `{ ok: true }`; 401 for invalid or stale token |
| `DELETE /api/auth/session` | Clears cookie, revokes tokens; 204 |
| Env (server) | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` |
| Env (client) | `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` |

## Business rules

| ID | Rule |
| --- | --- |
| BR-1.1 | The server never accepts a user id from the client; it always comes from the verified cookie |
| BR-1.2 | Every Prisma query on user data includes `where: { userId }`; every referenced id is ownership-checked before a write |
| BR-1.3 | Requests for another user's record behave as 404, never 403 |
| BR-1.4 | Session lifetime 5 days; revoked or disabled Firebase users are rejected on the next request |
| BR-1.5 | Account deletion (later phase) deletes the `User` row and cascades all data |

## Edge cases

- Popup blocked → fall back to `signInWithRedirect`.
- Same email via Google and password → Firebase account linking; show "Sign in with Google for this email".
- Token looks stale due to clock skew → retry once with `getIdToken(true)`.
- Sign out in one tab → the other tab's next action redirects to `/login`.

## Acceptance tests

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AT-1.1 | Signed out | Visit `/transactions` | Redirect to `/login?next=/transactions` |
| AT-1.2 | New Google user (Auth Emulator) | Sign in | User, settings, 14 categories, 6 methods created; lands on `/dashboard` with welcome banner |
| AT-1.3 | User A's expense id | User B calls `updateExpense` with it | `{ ok: false }`, record unchanged |
| AT-1.4 | Signed in | Sign out | Cookie cleared; back to `/dashboard` redirects to `/login` |
| AT-1.5 | Session revoked in Firebase | Any request | Redirect to `/login` |
