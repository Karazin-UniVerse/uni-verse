# Tech debt

Known gaps that were consciously left out of a PR. Each item says where it lives, why it was deferred and what the fix looks like. When you close one, delete it from this file in the same PR.

## Backend

### Application status races (opportunities)

`OpportunitiesService.updateApplicationStatus` and `withdrawApplication` read the application, check its status and then update it without a guard. If the applicant withdraws while the owner changes the status (or the other way round), the later write overwrites the earlier one: an owner's `ACCEPTED` can become `WITHDRAWN`, or a `WITHDRAWN` application can become `ACCEPTED`.

- **Why deferred:** the window is a few milliseconds between two manual actions, and the damage is one wrong status on one application. Raised in PR #181 and skipped.
- **Fix:** make the transition conditional. For withdrawal, add `status: { in: [SUBMITTED, UNDER_REVIEW] }` to the `where` of `update` and map `P2025` to a 409. For the owner update, use `updateMany` with `status: { not: WITHDRAWN }` (or a transaction) and throw when `count` is 0. Add tests for both losing orders.

### Roles backfill runs on every local `db push`

`db:push` and `db:push:force` first run `prisma/scripts/backfill-roles.sql` (`pnpm db:backfill-roles`), which copies `User.role` into `User.roles` and drops `role` (PR #217). Containers no longer run `db push` (deployed schemas go through Prisma migrations, and the `00000000000000_init` baseline already has `roles`), so the script now only touches local databases. It is idempotent and does nothing once `role` is gone.

- **Why deferred:** a developer database that still has `role` would reset everyone to `[STUDENT]` on the next `db push` without it.
- **Fix:** once every deployed database is baselined and local databases are migrated, delete `prisma/scripts/backfill-roles.sql`, the `db:backfill-roles` script and its calls in `db:push` and `db:push:force`.

### Credential rate limit is per instance and only partly stops lockout

`CredentialsThrottlerGuard` limits `POST /auth/register`, `/auth/login` and `/auth/moodle/link`, shared across the three routes, with two buckets: 10 attempts a minute per Moodle login (`CREDENTIALS_THROTTLE`) and 100 attempts per 10 minutes per client IP (`CREDENTIALS_IP_THROTTLE`). The IP comes from `getClientIp` (`utils/client-ip.ts`): the address Cloud Run's front end saw, or `CF-Connecting-IP` when that address belongs to Cloudflare.

- **Per instance:** the throttler uses in-memory storage, so each real limit is the configured one × the number of Cloud Run instances.
- **Targeted lockout:** anyone who knows a student's login can still keep that student out with 10 junk attempts a minute, now from a single IP before the IP bucket stops them. Counting only failed attempts would not help, because the junk attempts fail too.
- **Shared NAT:** one campus or dormitory address is one IP bucket, which is why that limit is high.
- **Cloudflare ranges:** `constants/cloudflare.ts` is a copy of Cloudflare's published list and must be refreshed by hand when Cloudflare adds a range.
- **Why deferred:** shared storage needs a Redis instance, and lockout needs a product decision on how the real user gets through.
- **Fix:** move throttler storage to Redis. For lockout, add a challenge after the login limit or key that limit on login plus client IP.

### No global exception filter

Nest's built-in `BaseExceptionFilter` handles all errors (pentest finding 16). It already answers unknown errors with a generic `500 Internal server error` and no stack or message, so nothing leaks today.

- **Why deferred:** a custom filter would only add one response shape and central logging, which no client needs yet.
- **Fix:** add an `APP_FILTER` that logs unknown errors with the request id and keeps the same generic 500 body.

## Frontend (uni-hub)

### Opportunity types are duplicated outside `@universe/core`

`packages/uni-hub/types.ts` declares `OpportunityStatus`, `OpportunityLifecycle`, `OpportunityPaymentType`, `OpportunityAppStatus`, `Opportunity` and `OpportunityApplication` by hand. The backend uses the Prisma enums. Shared contracts belong in `@universe/core/types` (see [architecture](ai/architecture.md#packages-and-dependency-rules)).

- **Fix:** move the contracts to `@universe/core/types`, make the backend DTOs and the frontend import the same types.

### Status values are string literals in the views

Components and hooks compare against `'PAID'`, `'READY_FOR_REVIEW'`, `'ACCEPTED'`, `'WITHDRAWN'`, `'APPROVE'` and similar literals (`CatalogTab`, `MyApplicationsTab`, `ModerationQueueTab`, `ApplicationStatusBadge`, `useModeration`). Sub-tabs and nav keys already use const objects (`OPPORTUNITY_SUB_TAB`, `NAV_KEY`).

- **Fix:** add const objects next to the shared types above (`OPPORTUNITY_STATUS`, `APPLICATION_STATUS`, `MODERATION_ACTION`) and replace the literals.

### Other places that read the access token

`useCurrentUser` (`packages/uni-hub/hooks/useCurrentUser.ts`) is the single place to read the user from the token, but `AssignmentDetail` still reads `localStorage.accessToken` directly.

- **Fix:** use `useCurrentUser` or a small token helper there.

### Token is read in a `useState` initializer

`useCurrentUser` reads `safeStorage` during the first render. There is no hydration mismatch today because the opportunities tab mounts only after client-side navigation, but it breaks if the tab ever renders on the server. A reviewer asked for `useSyncExternalStore` or an effect (PR #182).

- **Fix:** read the token with `useSyncExternalStore` on `safeStorage`, or move the user into a provider.
