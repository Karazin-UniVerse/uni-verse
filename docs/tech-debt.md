# Tech debt

Known gaps that were consciously left out of a PR. Each item says where it lives, why it was deferred and what the fix looks like. When you close one, delete it from this file in the same PR.

## Backend

### Roles backfill runs on every local `db push`

`db:push` and `db:push:force` first run `prisma/scripts/backfill-roles.sql` (`pnpm db:backfill-roles`), which copies `User.role` into `User.roles` and drops `role` (PR #217). Containers no longer run `db push` (deployed schemas go through Prisma migrations, and the `00000000000000_init` baseline already has `roles`), so the script now only touches local databases. It is idempotent and does nothing once `role` is gone.

- **Why deferred:** a developer database that still has `role` would reset everyone to `[STUDENT]` on the next `db push` without it.
- **Fix:** once every deployed database is baselined and local databases are migrated, delete `prisma/scripts/backfill-roles.sql`, the `db:backfill-roles` script and its calls in `db:push` and `db:push:force`.

### Credential rate limit is per instance and has no per-IP bucket

`CredentialsThrottlerGuard` limits `POST /auth/register`, `/auth/login` and `/auth/moodle/link`, shared across the three routes, to 10 attempts a minute per Moodle login (`CREDENTIALS_THROTTLE`).

- **Per instance:** the throttler uses in-memory storage, so the effective limit is the configured one × the number of backend instances (one on the VPS today, so this bites only after scaling out).
- **No per-IP bucket:** browser requests go through the Next.js `/api/*` rewrite on `universe-frontend` so auth cookies stay first-party `SameSite=Lax`. The backend therefore sees the frontend container's address rather than the client IP (only direct calls through Caddy, such as Grip's, carry the real client IP in `X-Forwarded-For`); an IP bucket on the backend would collapse all users into one bucket and enable a global login DoS.
- **Targeted lockout:** anyone who knows a student's login can keep that student out for a minute with 10 junk attempts. Counting only failed attempts would not help, because the junk attempts fail too.
- **Why deferred:** shared storage needs Redis; an IP limit needs either a shared load balancer/Cloudflare edge in front of the backend without the Next.js hop or an authenticated client-IP header from a Next.js Route Handler proxy; lockout needs a product decision on how the real user gets through.
- **Fix:** move throttler storage to Redis, enforce IP-level rate limiting at the edge (Cloudflare/LB) or via an authenticated proxy hop, and add a challenge or login+IP keying to mitigate targeted lockout.

### No global exception filter

Nest's built-in `BaseExceptionFilter` handles all errors (pentest finding 16). It already answers unknown errors with a generic `500 Internal server error` and no stack or message, so nothing leaks today.

- **Why deferred:** a custom filter would only add one response shape and central logging, which no client needs yet.
- **Fix:** add an `APP_FILTER` that logs unknown errors with the request id and keeps the same generic 500 body.

## Frontend (uni-hub)

### The page CSP is not enforced

`headers()` in `packages/uni-hub/next.config.ts` sends the page CSP as `Content-Security-Policy-Report-Only`, so it blocks nothing. It has no reporting endpoint, so violations show only in the browser console. `script-src` allows `'unsafe-inline'`, which weakens it against XSS.

- **Why deferred:** pages with real Moodle data (courses, assignments, grades, avatars) have not been checked against the policy. Removing `'unsafe-inline'` needs nonces, which make every page render dynamically.
- **Fix:** check those pages with a linked Moodle account and read the avatar origin in `img-src` from an env variable (it is hardcoded, while the backend uses `MOODLE_BASEURL`), then rename the header to `Content-Security-Policy`. Decide on nonces separately.

### Status values are string literals in the views

Components and hooks compare against `'PAID'`, `'READY_FOR_REVIEW'`, `'ACCEPTED'`, `'WITHDRAWN'`, `'APPROVE'` and similar literals (`CatalogTab`, `MyApplicationsTab`, `ModerationQueueTab`, `ApplicationStatusBadge`, `useModeration`). Sub-tabs and nav keys already use const objects (`OPPORTUNITY_SUB_TAB`, `NAV_KEY`).

- **Fix:** replace the literals with the const objects in `packages/core/constants/opportunities.ts` (`OPPORTUNITY_STATUS`, `OPPORTUNITY_PAYMENT_TYPE`, `OPPORTUNITY_APP_STATUS`, `OPPORTUNITY_MODERATE_ACTION`).

### Other places that read the access token

`useCurrentUser` (`packages/uni-hub/hooks/useCurrentUser.ts`) is the single place to read the user from the token, but `AssignmentDetail` still reads `localStorage.accessToken` directly.

- **Fix:** use `useCurrentUser` or a small token helper there.
