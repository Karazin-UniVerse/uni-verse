# Timetable API

## Overview

The Timetable module manages academic groups, curriculum plans, teaching assignments, semester calendars, teacher slot preferences, constraint-based timetable generation, atomic publication, rescheduling workflows, and RFC 5545 `.ics` subscription feeds.

## Database Migrations

Schema changes are managed with Prisma migrations (not standalone SQL scripts). Before deploying or starting the updated backend against an existing database, apply pending migrations and regenerate the Prisma client:

```bash
pnpm --filter @universe/backend db:migrate:deploy
pnpm --filter @universe/backend db:generate
```

For local schema inspection or status checks:

```bash
pnpm --filter @universe/backend db:migrate:status
```

## Authentication & Authorization

- **Global guards**: `AtGuard` and `CsrfGuard` are registered globally (`APP_GUARD`). Every route except `GET /timetable/calendar/feed/:token` requires a valid JWT access token (via `Authorization: Bearer <token>` or the `accessToken` HTTP-only cookie). State-changing requests authenticated via cookies must also satisfy `CsrfGuard`.
- **Role-based access control (`RolesGuard`)**: Protected endpoints enforce role requirements declaratively via `@UseGuards(RolesGuard)` and `@Roles(...)` using `Role` from `@universe/database`.
- **Public ICS feed**: `GET /timetable/calendar/feed/:token` is marked `@Public()` and protected by `FeedTokenThrottlerGuard` (`60` requests per `60` seconds keyed by the SHA-256 digest of `:token`), `ParseFeedTokenPipe` (`[A-Za-z0-9_-]{16,128}`), `Cache-Control: private, no-store`, and `Content-Disposition: inline; filename="universe-timetable.ics"`.

## Endpoints & Authorization

| Method   | Path                                                                | Access                          | Description                                                                                                                            |
| -------- | ------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/timetable/groups`                                                 | `ADMIN`                         | Create an academic group with optional subgroups (up to 20 unique names).                                                              |
| `GET`    | `/timetable/groups`                                                 | `ADMIN`                         | List all academic groups with subgroups.                                                                                               |
| `GET`    | `/timetable/streams`                                                | `ADMIN`                         | List all lecture streams by name.                                                                                                      |
| `GET`    | `/timetable/teachers`                                               | `ADMIN`                         | List instructors (`id`, `name`, `roles`) available for teaching assignments.                                                           |
| `POST`   | `/timetable/curriculum-plans`                                       | `ADMIN`                         | Create a curriculum plan (optional `studySemester` 1–8; parity must match `semester`).                                                 |
| `GET`    | `/timetable/curriculum-plans`                                       | `ADMIN`                         | List active (non-archived) curriculum plans.                                                                                           |
| `GET`    | `/timetable/curriculum-plans/:id`                                   | `ADMIN`                         | Get a curriculum plan with its active teaching assignments.                                                                            |
| `POST`   | `/timetable/calendar`                                               | `ADMIN`                         | Configure or upsert a semester calendar (`academicYear`, `semester`, `startDate`, `teachingWeeks` 1–52, exclusions, makeup Saturdays). |
| `GET`    | `/timetable/calendar`                                               | `ADMIN`                         | Get a semester calendar by `academicYear` and `semester`.                                                                              |
| `POST`   | `/timetable/assignments`                                            | `ADMIN`                         | Create a teaching assignment (`academicHours` even integer `2..400`; `streamId` or `groupId`/`subgroupId`; rejects archived plans).    |
| `PUT`    | `/timetable/assignments/:id`                                        | `ADMIN`                         | Update a teaching assignment (atomic teacher/title snapshot sync; layout changes blocked if published classes exist).                  |
| `DELETE` | `/timetable/assignments/:id`                                        | `ADMIN`                         | Soft-delete (`deletedAt`) a teaching assignment idempotently without deleting historical events.                                       |
| `GET`    | `/timetable/assignments?curriculumPlanId=...`                       | `ADMIN`                         | List active teaching assignments for a curriculum plan.                                                                                |
| `GET`    | `/timetable/my/assignments`                                         | `INSTRUCTOR`                    | List active teaching assignments assigned to the current instructor.                                                                   |
| `PUT`    | `/timetable/assignments/:id/meeting-url`                            | Assigned `INSTRUCTOR` / `ADMIN` | Update online meeting URL (`https` only, no embedded credentials, max `2048` chars, or `null` to clear).                               |
| `GET`    | `/timetable/my/slot-preferences/semesters`                          | `INSTRUCTOR`                    | List available semester calendars for recurring slot preferences.                                                                      |
| `GET`    | `/timetable/my/slot-preferences/:semesterCalendarId`                | `INSTRUCTOR`                    | Get current instructor's Monday–Friday slot preferences for a semester.                                                                |
| `PUT`    | `/timetable/my/slot-preferences/:semesterCalendarId`                | `INSTRUCTOR`                    | Atomically replace current instructor's Monday–Friday slot preferences (max 35 slots).                                                 |
| `GET`    | `/timetable/semester-calendar/:semesterCalendarId/slot-preferences` | `ADMIN`                         | List every instructor's Monday–Friday slot preferences for a semester.                                                                 |
| `POST`   | `/timetable/teachers/:teacherId/unavailability`                     | Self `INSTRUCTOR` / `ADMIN`     | Submit an unavailability request (non-admins cannot overwrite confirmed unavailability; admin edits preserve `isConfirmed`).           |
| `PUT`    | `/timetable/unavailability/:id/confirm`                             | `ADMIN`                         | Confirm or reject a teacher unavailability request (optional `reason`, max `500` chars).                                               |
| `POST`   | `/timetable/plans/:id/generate`                                     | `ADMIN`                         | Generate up to `maxCandidates` (`1..5`, timeout `1..10000` ms, max `200` demands) draft versions; optional `compactSaturdays`.         |
| `PATCH`  | `/timetable/versions/:versionId/slots`                              | `ADMIN`                         | Move all non-cancelled recurring occurrences of an assignment in a `DRAFT` version after checking conflicts.                           |
| `POST`   | `/timetable/versions/:id/publish`                                   | `ADMIN`                         | Atomically validate and publish a `DRAFT` timetable version (HTTP 200).                                                                |
| `POST`   | `/timetable/reschedule-preview`                                     | `INSTRUCTOR` / `ADMIN`          | Preview single (`ONCE`) or series (`SERIES`) rescheduling changes and validate conflicts without mutating events (HTTP 200).           |
| `POST`   | `/timetable/my/reschedule-requests`                                 | `INSTRUCTOR`                    | Submit a rescheduling request for own future published occurrences (`reason` max `1000` chars).                                        |
| `GET`    | `/timetable/my/reschedule-requests`                                 | `INSTRUCTOR`                    | List current instructor's rescheduling requests (`page` default `1`, `pageSize` default `20`, max `100`).                              |
| `GET`    | `/timetable/reschedule-requests`                                    | `ADMIN`                         | List all rescheduling requests for dean's office review (`page`, `pageSize`, optional `status` filter).                                |
| `POST`   | `/timetable/reschedule-requests/:id/approve`                        | `ADMIN`                         | Atomically re-validate snapshot/conflicts, update affected occurrences, record audit rows, and mark `APPROVED` (HTTP 200).             |
| `POST`   | `/timetable/reschedule-requests/:id/reject`                         | `ADMIN`                         | Reject a pending request with a required nonblank `explanation` (max `1000` chars, HTTP 200).                                          |
| `PATCH`  | `/timetable/events/:id/reschedule`                                  | `ADMIN`                         | Directly reschedule single or series published occurrences with conflict checks and audit logging.                                     |
| `GET`    | `/timetable/my/events`                                              | Authenticated                   | Fetch current user's published schedule events as JSON (`IcsCalendarEvent[]`) with the viewer's `canEditMeetingUrl` and `canReschedule` flags.                                                         |
| `POST`   | `/timetable/calendar/tokens`                                        | Authenticated                   | Return existing active subscription metadata (`token: null`) or create a new token and return its plaintext once (HTTP 200).           |
| `POST`   | `/timetable/calendar/tokens/rotate`                                 | Authenticated                   | Deactivate existing tokens and issue a new subscription token.                                                                         |
| `DELETE` | `/timetable/calendar/tokens`                                        | Authenticated                   | Revoke all active subscription tokens for the current user.                                                                            |
| `GET`    | `/timetable/calendar/feed/:token`                                   | Public (Token)                  | Fetch personal `.ics` calendar feed (`text/calendar; charset=utf-8`).                                                                  |

### Lecture streams

The API has no endpoint that creates a stream yet: `GET /timetable/streams` only lists them. Until one exists, an administrator adds the stream and links its groups in the database. Each link row in `_AcademicGroupToAcademicStream` has the group ID in `A` and the stream ID in `B`:

```sql
INSERT INTO "AcademicStream" ("id", "name", "updatedAt")
VALUES (gen_random_uuid()::text, 'CS year 1, stream 1', now())
RETURNING "id";

INSERT INTO "_AcademicGroupToAcademicStream" ("A", "B")
VALUES ('<group id>', '<stream id>'), ('<another group id>', '<stream id>');
```

A teaching assignment then takes the stream by its `streamId`.

### Assigning student schedules

Administrators can provision new and existing students with `PUT /user/:id/academic-membership`. Use a user ID from `GET /user` and group/subgroup IDs from `GET /timetable/groups`. The body replaces the entire membership atomically:

```json
{
  "academicGroupId": "8b9c6391-9d10-430b-bd3a-257d3d211299",
  "academicSubgroupId": "8840ee36-5762-466c-8656-06a98f7d37a2"
}
```

Omit the optional subgroup to receive only group-wide and stream classes. Sending `{"academicGroupId": null}` removes the membership. Success returns HTTP 204. A missing user, group, or subgroup outside the specified group returns HTTP 404. Invalid IDs or a subgroup supplied without a group return HTTP 400.

## Study Semester, Elective Slot & Short-Semester Compensation

- **Study semester (`CurriculumPlan.studySemester`)**: Nullable integer (`1..8`, counted from the first year). Its parity must match `semester` (`1` for odd study semesters, `2` for even ones), otherwise `POST /timetable/curriculum-plans` returns HTTP 400.
- **Reserved elective slot**: In study semesters `4..6`, Wednesday pair `3` is kept free. The generator never schedules classes there, and the shared conflict validator reports `RESERVED_SLOT_OCCUPIED` during draft adjustment, publication, and rescheduling.
- **Source-day compensation (`14` and `15` weeks)**: Generation plans a nominal 16-week weekday timetable and moves missing source days onto distinct Saturdays inside the actual semester without mixing two source days on the same Saturday. Each candidate saves `automaticMakeupDates` and `automaticMakeupDays: Array<{ date, sourceDate }>` on its `TimetableVersion` without modifying the shared `SemesterCalendar`.
- **Compact Saturdays (`compactSaturdays: true`)**: After normal generation for semesters shorter than 16 weeks, Saturdays with the fewest makeup classes are consolidated onto other Saturdays while respecting all hard constraints and the 5-pair Saturday limit. Compact candidates keep `automaticMakeupDates` and store an empty `automaticMakeupDays` array.
- **Draft slot edits with source-day compensation**: Draft slot adjustments on assignments with `automaticMakeupDays` return HTTP 409 (`SOURCE_DAY_REGENERATION_REQUIRED`); regenerate the draft instead. A target date outside the semester calendar or on an excluded date, or an assignment that moved to a plan of another semester, also returns 409.
- **Teacher slot preferences**: Cover Monday to Friday only (`weekday` `1..5`, at most `35` slots). Saturday rows are rejected on write and excluded from reads.

## Draft Generation, Publication & Archival Rules

### Editing and archiving workload

- **`PUT /timetable/assignments/:id`**: Rejects layout-affecting changes (`curriculumPlanId`, `teachingType`, `academicHours`, `groupId`, `subgroupId`, `streamId`, `isSaturdayOnly`, `hasLateSlotAuthorization`) with HTTP 409 when non-cancelled `PUBLISHED` classes exist. Updating `teacherId`, `disciplineTitle`, or `meetingUrl` remains allowed:
  - Changing `teacherId` runs inside a `Serializable` transaction with `lockTimetableWrites`, validates future occurrences against published occupancy, affected drafts, and confirmed unavailability, and updates `teacherIdSnapshot` atomically (past occurrences keep their historical snapshot).
  - Changing `disciplineTitle` updates `disciplineTitleSnapshot` on upcoming non-cancelled `PUBLISHED` and `DRAFT` events inside the same transaction; past classes keep their title, like a teacher change. Changing `teachingType` (only possible without published classes) updates `teachingTypeSnapshot` on draft events.
- **`PUT /timetable/assignments/:id/meeting-url`**: The body must contain `meetingUrl`; only an explicit `null` clears the link, while an empty body or `""` is rejected with `400`. Meeting links must be `https` and must not embed credentials (`https://host@other.example` is rejected).
- **`DELETE /timetable/assignments/:id`**: Runs under `lockTimetableWrites` and sets `TeachingAssignment.deletedAt` idempotently (`{ "count": 1 }` or `{ "count": 0 }`) without deleting existing events or breaking historical lookups. Archived assignments are excluded from assignment lists and new generations, and prevent draft slot adjustment or publication until regenerated.

### Generation & per-plan publication

1. **Solver execution & persistence**:
   - `POST /timetable/plans/:id/generate` runs the solver in a bounded worker pool (max `2` concurrent `worker_threads` workers; returns HTTP `429` when saturated).
   - Rejects archived plans (`409`), missing calendars (`404`), empty plans with `0` active assignments (`400`), and plans exceeding `200` demands (`400`).
   - Loads `PUBLISHED` events from other plans within the calendar date window as `fixedEvents` and confirmed teacher unavailability within that window.
   - Replaces prior `DRAFT` versions for that `curriculumPlanId` and `semesterCalendarId` in a `Serializable` transaction using bulk `createMany`; `PUBLISHED` and `ARCHIVED` versions are preserved.
2. **Atomic per-plan publication**:
   - `POST /timetable/versions/:id/publish` runs in a `Serializable` transaction under `lockTimetableWrites`.
   - Rejects empty drafts, drafts referencing archived assignments, assignments that moved to a plan of another semester, incomplete workloads (summing `pairSpan` against `academicHours / 2`), calendar/compensation mismatches, or hard/precedence conflicts against external `PUBLISHED` events and confirmed unavailability.
   - **Per-plan archival**: Archives (`status = ARCHIVED`) only prior `PUBLISHED` versions in the same `semesterCalendarId` that belong to the same curriculum plan(s) (`events.some.teachingAssignment.curriculumPlanId`), leaving published timetables of other curriculum plans in the same semester active.

## Personal Schedule, ICS Feed & Subscription Tokens

- **Event filtering (`loadPublishedScheduleForUser`)**:
  - Only events belonging to `PUBLISHED` timetable versions are included.
  - **Teacher filtering**: Matches `event.teacherIdSnapshot === user.id` (historical names resolve from `teacherIdSnapshot`).
  - **Student filtering**:
    - Group-wide classes: `assignment.groupId === user.academicGroupId && assignment.subgroupId === null`.
    - Subgroup classes: `user.academicSubgroupId !== null && assignment.subgroupId === user.academicSubgroupId`.
    - Stream classes: `assignment.stream.groups.some(group => group.id === user.academicGroupId)`.
- **ICS generation**: Uses `event.stableKey` (unique per version and immutable across draft slot adjustments and rescheduling) as the RFC 5545 `UID` base (`${stableKey}@timetable.universe.karazin.ua`) and honours `pairSpan` and `isCancelled`.
- **Subscription tokens**:
  - Generated using `crypto.randomBytes(32).toString('base64url')` and stored at rest as SHA-256 hex digests (`tokenHash`).
  - `POST /timetable/calendar/tokens` runs inside a `Serializable` transaction: if an active subscription already exists, it returns `{ id, userId, token: null, createdAt }` without breaking existing feeds; otherwise it creates a new token and returns its plaintext `token` once.
  - `POST /timetable/calendar/tokens/rotate` deactivates active tokens, stores a new SHA-256 `tokenHash`, and returns the new plaintext `token` once atomically.
  - `DELETE /timetable/calendar/tokens` deactivates all active tokens for the user.
  - `GET /timetable/calendar/feed/:token` hashes the incoming `:token` with SHA-256 to look up `tokenHash`, and updates `lastAccessedAt` only when null or more than 15 minutes stale.

## Rescheduling & Concurrency Testing

- `ONCE` moves a single occurrence; `SERIES` moves the selected and subsequent matching occurrences while preserving intervals and occurrence counts.
- Past or started classes (`Europe/Kyiv` bell schedule) and out-of-semester targets are rejected.
- `POST /timetable/my/reschedule-requests` returns `409` when any event it would move already belongs to a `PENDING` request, including another event of a pending `SERIES`; reject the pending request first.
- A move is rejected when it puts a practice before the first lecture of its discipline and group. A practice that was already before that lecture does not block it.
- Timetable write transactions use a 15 s timeout that includes waiting for `lockTimetableWrites`; a timeout returns `409`.
- `approve` acquires `lockTimetableWrites` and re-validates `sourceContext` (excluding mutable `SemesterCalendar.updatedAt`) and series membership via deep equality before applying moves and recording `TimetableRescheduleAudit` rows. `reject` does not take the timetable lock. The loser of concurrent decisions on one request gets `409`.
- Isolated PostgreSQL concurrency integration suite. Requires `TIMETABLE_TEST_DATABASE_URL` pointing to a dedicated disposable PostgreSQL database whose name ends with `_test`. Apply the migrations first; the `DATABASE_URL` override covers only that command, so the migration cannot reach the application database:

```bash
DATABASE_URL="${TIMETABLE_TEST_DATABASE_URL:?export it first}" pnpm db:migrate:deploy
pnpm --filter @universe/backend test:timetable:postgres
```
