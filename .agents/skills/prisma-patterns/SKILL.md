---
name: prisma-patterns
description: Use when writing or reviewing Prisma schema changes, queries, transactions or bulk writes in the UniVerse backend, or when debugging a Prisma error such as P2002 or P2025. Covers the non-obvious Prisma traps (updateMany, @updatedAt, transaction timeouts, soft delete) and the project conventions for PrismaService and error handling. Triggers on "prisma query", "add a model", "transaction", "unique constraint error", "запит prisma", "додай модель", "запрос prisma", "добавь модель".
---

# Prisma patterns for `packages/backend`

Prisma 7 on PostgreSQL. The schema is `packages/backend/prisma/schema.prisma`; the generated client is written to `packages/database/client` and imported as `@universe/database` (models, enums, the `Prisma` namespace).

Adapted from the `prisma-patterns` skill of [everything-claude-code](https://github.com/affaan-m/everything-claude-code) (MIT, Copyright (c) 2026 Affaan Mustafa). Schema changes ship as Prisma migrations: see [Schema changes](#schema-changes).

## Project conventions

- Inject `PrismaService` (a `PrismaClient` with the `pg` adapter, provided by the global `PrismaModule`) into services, as [architecture](../../../docs/ai/architecture.md#backend-nestjs) requires. Never call `new PrismaClient()`: every instance opens its own connection pool.
- Import types and enums from `@universe/database`, not from `@prisma/client`.
- After editing `schema.prisma`, regenerate the client with `pnpm --filter @universe/backend db:generate`. Update a local database with `pnpm db:push`. It refuses changes that would lose data, such as a drop or a rename, unless you use `pnpm db:push:force` (`--accept-data-loss`), so call them out in the PR description. Neither command can add a `NOT NULL` column without a default to a table that has rows. Deployed databases change only through migrations: see [Schema changes](#schema-changes).
- Read an error code with `getPrismaErrorCode` from `utils/prisma-error.ts`; never compare `error.code` by hand. If you touch a hand-written check, switch it to the helper or list a follow-up in the PR description ([DRY](../../../docs/ai/code-style.md#reuse-before-writing-dry)).

## Schema changes

Every change to `schema.prisma` ships in the same PR with a migration in `packages/backend/prisma/migrations/`. It is applied by hand on the server with `pnpm db:migrate:deploy` before the PR is merged (CI does not run it; see [deployment](../../../docs/deployment.md#database-migrations)), so the live code must keep working on the new schema. `pnpm db:push` is for local databases only and records no migration.

`prisma migrate dev` stops in a non-interactive shell, so an agent generates the SQL from two versions of the schema: the one your branch started from and yours. This needs no database. In Git Bash, from `packages/backend`:

```bash
BASE_SHA=$(git merge-base origin/develop HEAD)
git show "$BASE_SHA:./prisma/schema.prisma" > <temp folder>/base.prisma
mkdir prisma/migrations/<YYYYMMDDHHMMSS>_<change>
pnpm exec prisma migrate diff \
  --from-schema <temp folder>/base.prisma \
  --to-schema prisma/schema.prisma \
  --script --output prisma/migrations/<YYYYMMDDHHMMSS>_<change>/migration.sql
```

- Do not compare with the tip of `develop`: the SQL would drop every column that was added there after you branched. In a stack, use the branch below instead of `origin/develop`.
- If the schema changes again in the same PR, do not add a second migration from the same base: it would repeat the first one. Ask the human whether the first one is applied on the server; do not assume. If it is not applied yet, delete it, generate one migration for the whole PR and add any hand-written SQL again. If it is applied, keep it and replace the first line of the block above with `BASE_SHA=<the commit that contains it>`. If `develop` was merged after that commit, the SQL also repeats `develop`'s schema changes, which already have their own migrations: remove only the repeated clauses, because one `ALTER TABLE` can also hold your columns, and check that all your changes are still there.
- If the file says `-- This is an empty migration.`, the database does not change: delete the folder and say so in the PR description.
- Read the SQL: it must contain only your change. A rename appears as a drop and an add, which loses data. If the live release uses the old name, do not write a `RENAME` either: follow expand and contract (below), for tables as well as columns.
- A new required column needs a default in the database, because existing rows have no value for it and the live release inserts rows without it. Check that the SQL contains `DEFAULT`: `uuid()`, `cuid()` and `@updatedAt` are applied by Prisma Client and add none, while `dbgenerated("gen_random_uuid()")` and `now()` do. If no default makes sense, add the column as optional and make it required in a later PR, once the live code always sets it and old rows are backfilled.
- If existing rows need a value in a new optional column, add the `UPDATE` that fills it to the same migration, as `20261216000000_add_opportunity_submitted_at` does. The live release can still write rows without the value until the deploy finishes, so the new code must handle `NULL`. If those rows need the value too, repeat the `UPDATE` in the migration of a later PR, once the new code is live, and only for rows where the column is still `NULL`.
- Dropping or renaming a table or column in use follows expand and contract (the `deprecation-and-migration` skill): the drop ships in a later PR, once no live code uses the old name. Say so in the PR description.
- Use a timestamp later than the newest existing migration, and never edit a merged one.

## Errors

Catch at the service boundary and translate to a Nest exception. Never forward a raw Prisma message to the client.

| Code    | Meaning                | Typical translation                                   |
| ------- | ---------------------- | ----------------------------------------------------- |
| `P2002` | Unique constraint      | `ConflictException` (or `BadRequestException`)        |
| `P2025` | Record not found       | `NotFoundException`                                   |
| `P2003` | Foreign key violation  | `BadRequestException`                                 |

Rely on the database constraint instead of check-then-insert: `@@unique([applicantId, opportunityId])` plus a `P2002` catch is race-free, a `findFirst` before `create` is not. A pre-check may stay when it gives a friendlier message, but the `P2002` catch is the real guard.

## Schema

- PostgreSQL does not index foreign key columns automatically. Ensure foreign keys have suitable index coverage: add `@@index` only when no existing index (such as `@unique` or a composite constraint whose leading column matches the foreign key) covers it. Also add `@@index` for columns used in frequent `where` or `orderBy` clauses. Check every new model for this explicitly.
- Add `deletedAt DateTime?` only when a model really needs soft delete; see the soft-delete trap below.

## Queries

- Order a list by the value the user sees as its order (for example, the date on each row), not by a hidden column. Add `id` as the last `orderBy` key, so that rows with equal values do not shuffle between requests or pages.
- `select` returns only the listed fields; `include` returns every scalar plus the relations. Prefer `select` on hot paths and wide tables, and nest `select` inside `include` (`include: { applicant: { select: { name: true, email: true } } }`) so a relation does not drag its whole row along.
- Never load relations inside a loop (N+1). Use one `findMany` with `include` or `select`, or one `findMany` with `where: { id: { in: ids } }`.
- Cursor pagination for feeds and large lists: take `limit + 1` rows, and drop the extra one to learn whether a next page exists. Use offset pagination only where users jump to arbitrary pages.
- Prefer the `*OrThrow` methods over manual null checks; a missing row then surfaces as `P2025`, which you translate once.

## Traps

**Returning rows from bulk writes.** For bulk updates that need to return modified records, use `updateManyAndReturn()` (supported on PostgreSQL in Prisma 7); it executes a single `UPDATE ... RETURNING` query, preserving the original filter and avoiding race conditions. Plain `updateMany` and `deleteMany` return only `{ count }`. If you need rows affected by `deleteMany`, wrap the pre-read and `deleteMany` in an interactive transaction with `RepeatableRead` or `Serializable` isolation (or use row-level locking) so concurrent writes cannot alter the set between reading and deleting. `notifications.service.ts` uses `updateMany`, so keep this in mind when changing it.

**`@updatedAt` is applied by Prisma Client, not by the database.** The column has no database default or trigger, so `$executeRaw` / `$queryRaw` updates leave it unchanged; set `"updatedAt" = now()` in the SQL yourself. Prisma sets it for its own write methods when you do not supply a value, and an empty `data` object leaves it unchanged.

**`deleteMany()` without `where` deletes every row.** Always pass a `where`.

**Interactive transactions time out after 5 seconds.** Keep email, HTTP and Moodle calls outside `$transaction`; a slow external call closes the transaction and the next query fails with "Transaction already closed". Use the array form `$transaction([...])` when the operations do not depend on each other, and the callback form only when a later step needs an earlier result. Inside the callback use the `tx` client, never the outer `prisma`, or the work escapes the transaction. Raise `timeout` only for bulk work that truly needs it.

**Soft delete does not hide rows.** A soft-deleted row still exists, so `findUniqueOrThrow({ where: { id } })` returns it. Prisma 5 and later accept extra filters next to a unique field, so `findUniqueOrThrow({ where: { id, deletedAt: null } })` works and throws `P2025` for a deleted row. Filter `deletedAt: null` explicitly in every query and list instead of hiding it behind a client extension, so the behaviour stays visible at the call site.

## Testing

Unit tests mock `PrismaService` and assert the translated exception, for example a rejected `{ code: 'P2002' }` becoming `ConflictException` (see `opportunities.service.spec.ts`). Mock only the methods the service calls, so a renamed query fails the test instead of silently passing.
