# Hardening Patterns

> **UniVerse:** samples are illustrative. Validate NestJS input with `class-validator` DTOs (`CONSTRAINTS.md`, `nestjs-patterns` skill); do not add `zod`.

Code patterns and decision aids for the `security-and-hardening` skill. The skill states each rule; this file shows one concrete implementation of it. Open the section you need when you reach that code — it is not meant to be read top to bottom.

Shared checklists (threat modeling, pre-commit checks, security headers, CORS, the package-manager matrix, install-script gate, and the OWASP quick-reference tables) live in `docs/ai/references/security-checklist.md`.

## OWASP Top 10 Prevention Patterns

These are prevention patterns, not a ranking. For the 2025 ordering, see the quick-reference table in `docs/ai/references/security-checklist.md#owasp-top-10-quick-reference`.

### Injection

```typescript
// BAD: SQL injection via string concatenation
const query = `SELECT * FROM users WHERE id = '${userId}'`;

// GOOD: Parameterized query
const user = await db.query('SELECT * FROM users WHERE id = $1', [userId]);

// GOOD: ORM with parameterized input
const user = await prisma.user.findUnique({ where: { id: userId } });
```

### Broken Authentication

```typescript
// Password hashing
import { hash, compare } from 'bcrypt';

const SALT_ROUNDS = 12;
const hashedPassword = await hash(plaintext, SALT_ROUNDS);
const isValid = await compare(plaintext, hashedPassword);
```

Sessions are JWT cookies, set only in `setAuthCookies` (`packages/backend/auth/auth.controller.ts`): `httpOnly`, `sameSite: 'lax'`, and `secure` in production. Do not add a second session mechanism.

CSRF: besides `sameSite`, the global `CsrfGuard` (`packages/backend/auth/guards/csrf.guard.ts`) rejects a foreign `Origin` or `Referer` and requires `X-Requested-With: XMLHttpRequest` on mutations authenticated by cookie. Do not bypass it.

### Cross-Site Scripting (XSS)

```typescript
// BAD: Rendering user input as HTML
element.innerHTML = userInput;

// GOOD: Use framework auto-escaping (React does this by default)
return <div>{userInput}</div>;

// If you MUST render HTML, sanitize first
import DOMPurify from 'dompurify';
const clean = DOMPurify.sanitize(userInput);
```

### Broken Access Control

```typescript
import { PartialType } from '@nestjs/swagger';

// The DTO lists the only fields an owner may change. The global ValidationPipe
// rejects every other field (ownerId, id, ...) with 400. Without the option,
// PartialType lets null through every rule, and Prisma then fails with a 500.
export class UpdateTaskDto extends PartialType(CreateTaskDto, { skipNullProperties: false }) {}

// Controller
@Patch(':id')
update(
  @Param('id') taskId: string,
  @GetUser('sub') userId: string,
  @Body() dto: UpdateTaskDto,
): Promise<TaskResponse> {
  return this.tasksService.update(taskId, userId, dto);
}

// Service: always check authorization, not just authentication. The owner is part of
// the write itself, so nothing can change between a check and the update.
async update(taskId: string, userId: string, dto: UpdateTaskDto): Promise<TaskResponse> {
  const { dueDate, ...fields } = dto;

  try {
    return await this.prisma.task.update({
      where: { id: taskId, ownerId: userId },
      data: { ...fields, dueDate: dueDate ? new Date(dueDate) : undefined },
      select: { id: true, title: true }, // only the fields of TaskResponse, never the whole row
    });
  } catch (error) {
    // The same 404 for a missing task and for someone else's task, so IDs cannot be probed.
    if (getPrismaErrorCode(error) === PRISMA_ERROR_CODE.RECORD_NOT_FOUND) {
      throw new NotFoundException('Task not found');
    }

    throw error;
  }
}
```

A request DTO must not contain `ownerId`, `id`, `role` or `status` unless the endpoint exists to change them.

This sample rejects `null`, so the owner cannot clear an optional column. If a field may be cleared, allow that on purpose: declare it `string | null` with `@IsOptional()` instead of `@ValidateIf`, as `paymentDetails` in `create-opportunity.dto.ts`, and write the `null` to the column.

### Security Misconfiguration

API security headers and CORS are configured once, in `packages/backend/main.ts`. Change them there and do not add them per route:

- **Headers:** `helmet()` runs first, so preflights and parser errors get the headers too. Recommended values: `docs/ai/references/security-checklist.md`.
- **CORS:** `app.enableCors(getCorsConfig())`. The exact allowlist is built in `packages/backend/utils/cors.config.ts` from `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS` and the hardcoded production origin `https://universemvp.tech`. Localhost is allowed only outside production. Do not hardcode more origins.

This does not cover the `uni-hub` pages: their headers are set in `headers()` of `packages/uni-hub/next.config.ts`. The CSP there is report-only and is not enforced yet (`docs/tech-debt.md`).

### Sensitive Data Exposure

```typescript
// Never return sensitive fields in API responses. List what may leave the server; do not
// strip secrets from a full row (User holds `password`, `token` and `refreshToken`).
const user = await this.prisma.user.findUniqueOrThrow({
  where: { id: userId },
  select: { id: true, email: true, name: true, roles: true },
});

// Use environment variables for secrets
const API_KEY = process.env.STRIPE_API_KEY;
if (!API_KEY) throw new Error('STRIPE_API_KEY not configured');
```

### Server-Side Request Forgery (SSRF)

Any time the server fetches a URL the user influenced — webhooks, "import from URL", image proxies, link previews — an attacker can aim it at internal services (cloud metadata, `localhost`, private IPs).

**Incomplete example — URL pre-validation only.** The checks below reject disallowed URLs and addresses at validation time, but do not bind the later connection to those addresses. Do not copy this as a complete SSRF defense.

```typescript
// BAD: fetch whatever the user gives you
await fetch(req.body.webhookUrl);

// PARTIAL: allowlist scheme + host, reject private/reserved IPs before connecting
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

const ALLOWED_HOSTS = new Set(['hooks.example.com']);

async function prevalidateUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'https:') throw new Error('https only');
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new Error('host not allowed');
  // Resolve ALL records; a single private/reserved address fails the check.
  const addrs = await lookup(url.hostname, { all: true });
  if (addrs.some((a) => ipaddr.parse(a.address).range() !== 'unicast')) {
    throw new Error('private/reserved IP');
  }
  return url;
}

// INCOMPLETE: fetch resolves DNS again; the checked addresses are not pinned.
await fetch(await prevalidateUrl(req.body.webhookUrl), { redirect: 'error' });
```

The `range() !== 'unicast'` check covers loopback, link-local `169.254.169.254` (cloud metadata, the #1 SSRF target), private, and unique-local ranges across IPv4 and IPv6.

**Close the check/connection gap before using this with untrusted URLs.** An attacker using a short-TTL record can rebind to an internal IP between validation and connection. Use an HTTP transport that connects only to validated addresses, or a filtering transport that enforces the destination policy at connection time. Preserve the original hostname for the HTTP `Host` header, TLS SNI, and certificate verification; keep redirects disabled and enforce the same policy on retries and fallback connections. See the [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html#domain-name).

## Input Validation Patterns

### Schema Validation at Boundaries

```typescript
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
// Reuse these two. When a second module needs them, move them to packages/backend/utils/.
import { IsIsoDate, Trim } from '../../timetable/dto/decorators';

// Generic sample. In real code the limits and value sets are constants in @universe/core.
const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;

export class CreateTaskDto {
  // Trim first, so a title of spaces fails @IsNotEmpty().
  @ApiProperty({ maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  // May be left out, but not null: @IsOptional() would let null through.
  @ApiPropertyOptional({ maxLength: 2000 })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ enum: TASK_PRIORITIES })
  @IsIn(TASK_PRIORITIES)
  priority: (typeof TASK_PRIORITIES)[number];

  // YYYY-MM-DD. The service converts it with new Date(): Prisma rejects the bare string.
  @ApiPropertyOptional({ format: 'date' })
  @ValidateIf((_, value) => value !== undefined)
  @IsIsoDate()
  dueDate?: string;
}

// Controller: the global ValidationPipe rejects bad input with 400 before this runs.
@Post()
create(@GetUser('sub') userId: string, @Body() dto: CreateTaskDto): Promise<TaskResponse> {
  return this.tasksService.create(userId, dto);
}
```

Do not wrap errors in a custom `{ error: { code, message } }` envelope: throw the matching Nest exception (`nestjs-patterns` skill).

### File Upload Safety

- Cap the size (for example 5 MB) before reading the file.
- The client sends the file name and the `Content-Type`, so neither proves what the file is. Detect the type from the content (magic bytes) and allowlist it.
- HTML can follow the magic bytes of an image. Store and serve the file as the detected type, not as the claimed one, and with `X-Content-Type-Options: nosniff`.

### Destructive Operations on Derived Paths

A delete, move, or overwrite is only as safe as the value that names its target. Reading that value from the kernel, a job payload, or a sibling service proves where it *arrived from*, not who *wrote* it — another process's command line is as attacker-controlled as a form field. A shape check ("absolute path, at least one directory deep") proves well-formedness and gets mistaken for authorization; that is how a cleanup routine deletes the root instead of the leaf.

Before a destructive call, require all three: the resolved target sits under an **allowlisted root** (compare after resolving symlinks, never on the raw string); it is at least one level **below** that root, so a root is never itself the target; and it carries **evidence that it is yours**, read *before* the operation and before any teardown that removes it — otherwise "absent" and "not mine" are indistinguishable. On refusal, log the rejected target and stop: a cleanup that falls back to a broader default path is the failure this guards against. Worked example in `docs/ai/references/security-checklist.md#destructive-path-operations`.

Two limits, because the check reads stronger than it is. A marker inside the tree is self-attestation — anything that can write there can write the marker — so the expected owner has to come from authenticated state, and the marker needs integrity protection (restrictive ownership, or a MAC) before it counts as authorization. And resolving a path and then operating on the *name* is a check/use race wherever an untrusted process can swap an ancestor: on a shared volume, hold the target by descriptor and use no-follow, beneath-the-root operations, or make sure the hierarchy cannot change for the duration.

## Dependency Audit Triage

Package-manager audits report known advisories; they do not prove a package is trustworthy or that vulnerable code is reachable. Use this decision tree:

```
The native package-manager audit reports a vulnerability
├── Severity: critical or high
│   ├── Is the vulnerable code reachable in runtime, build, test, or deployment paths?
│   │   ├── YES --> Fix immediately (update, patch, or replace the dependency)
│   │   └── NO (confirmed unused across those paths) --> Fix soon, but not a blocker
│   └── Is a fix available?
│       ├── YES --> Update to the patched version
│       └── NO --> Check for workarounds, consider replacing the dependency, or add to allowlist with a review date
├── Severity: moderate
│   ├── Reachable in production? --> Fix in the next release cycle
│   └── Dev-only? --> Fix when convenient, track in backlog
└── Severity: low
    └── Track and fix during regular dependency updates
```

**Key questions:**
- Is the vulnerable function actually called in your code path?
- Is the dependency a runtime dependency or dev-only?
- Is the vulnerability exploitable given your deployment context (e.g., a server-side vulnerability in a client-only app)?

When you defer a fix, document the reason and set a review date.

## Rate Limiting

Use `@nestjs/throttler`. Do not add a second limiter library.

- **Never use the stock `ThrottlerGuard`.** It counts per `req.ip`, and browser requests reach the backend through the Next.js `/api` rewrite, so all users would share one limit. Extend it and override `getTracker` with a stable key, as `CredentialsThrottlerGuard` (login) and `FeedTokenThrottlerGuard` (token) do.
- **Do not set `trust proxy` to `true` to fix that.** The client can then forge `X-Forwarded-For` and skip the limit. `docs/tech-debt.md` explains what an IP limit needs first.
- **The caller must not be able to change the key to get a new bucket.** Use the authenticated `user.sub`, or the account under attack (the login). A key taken from other request input does not stop someone who tries many values.
- **Counters are in memory.** With more than one backend instance the effective limit is the configured one × the number of instances. Before scaling out, give `@nestjs/throttler` a shared Redis storage; that is not a second limiter.

## Secrets Management

```
.env files:
  ├── .env.example  → Committed (template with placeholder values)
  ├── .env          → NOT committed (contains real secrets)
  └── .env.local    → NOT committed (local overrides)

.gitignore must include:
  .env
  .env.local
  .env.*.local
  *.pem
  *.key
```

**Always check before committing:**
```bash
# Check for accidentally staged secrets — prints only the names of files whose
# staged diff matches, so the raw value never lands in terminal output or agent
# tool logs. Any output means review those files before committing.
git diff --cached -i -G'password|secret|api_key|token' --name-only
```

**If a secret is ever committed, rotate it.** Deleting the line or rewriting history is not enough — assume it's compromised the moment it reaches a remote. Revoke and reissue the key first, then purge it from history.

## Data Classification

Classify personal data as you add fields, so export and deletion requests can find it later:

| Class | Examples | Handling |
|---|---|---|
| **Non-personal** | Aggregates, anonymized counts | Normal handling |
| **Personal (PII)** | Name, email, IP, device/user IDs | Minimize, access-control, include in export/delete |
| **Sensitive** | Health, finance, location, biometrics, gov IDs, anything about minors | Extra basis to collect, stricter access, often encryption + audit logging |

## LLM Output Handling

```typescript
// BAD: trusting model output as a command or as markup
const sql = await llm.generate(`Write SQL for: ${userQuestion}`);
await db.query(sql);                                   // arbitrary query execution
container.innerHTML = await llm.reply(userMessage);   // stored XSS, via the model

// GOOD: model output is data — parse defensively, then validate, then encode
// (plainToInstance from class-transformer, validateOrReject from class-validator)
let intent: CommandDto;
try {
  intent = plainToInstance(CommandDto, JSON.parse(await llm.replyJson(userMessage)) as object);
  await validateOrReject(intent, VALIDATION_PIPE_OPTIONS);
} catch {
  throw new BadGatewayException('Unexpected model output'); // JSON.parse or validation failed
}
await runAllowlistedAction(intent.action, intent.params);
container.textContent = await llm.reply(userMessage);
```
