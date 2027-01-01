---
name: api-and-interface-design
description: Use when designing or changing what an API promises in the UniVerse monorepo, before writing the code - a new endpoint, the shape of a request or response, a contract in @universe/core, status codes and errors, pagination, a partial update, or what happens when a write is sent twice. Also use when reviewing such a change or splitting a feature between frontend and backend. Triggers on "design an endpoint", "what should this API return", "add a field to the response", "PUT or PATCH", "спроєктуй ендпоінт", "який має бути контракт", "спроектируй эндпоинт", "какой должен быть контракт".
---

# API and interface design for UniVerse

This skill covers the design: what the caller sends, what comes back, and what happens when something goes wrong. Related documents:

- [Data and contracts](../../../docs/ai/data-and-contracts.md): where shared types and constants live. Its rules win over this skill.
- `nestjs-patterns`: how to build the endpoint (module, DTO decorators, guards, tests).
- `prisma-patterns`: queries, constraints and migrations behind it.
- `security-and-hardening`: who may call it and what must not leak.

Adapted from the `api-and-interface-design` skill of [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, Copyright (c) 2025 Addy Osmani), rewritten for our stack.

## Before you design

1. Search for an endpoint or type that already does this, or nearly does. An optional filter on an existing list is often enough.
2. Name the caller and what it will show or do with the answer. Return what that screen needs, not the whole row. If you store something, say who will read it and where; otherwise leave it out.
3. Find out who else uses the contract:

| Who calls it | How to change it |
| --- | --- |
| Only our own packages, which is almost every endpoint | Change it in place and update every consumer in the same PR, including the mock API for Lighthouse (`scripts/lhci-api.cjs`). No old field kept "just in case", no `v2` |
| Something outside this repo: calendar apps read `GET /timetable/calendar/feed/:token`, and the Grip CLI calls `/dev-tools/grip/v1/chat/completions`, which follows the OpenAI format | Only add to it, and make every new request field optional. To change or remove anything, use `deprecation-and-migration` |

People also depend on what a contract does not promise: list order, error text, `null` or a missing field. For an outside caller, treat those as part of the contract too.

## Write the contract first

Agree on the types before the service exists. The frontend and the backend can then be built separately, and the compiler reports when they drift apart. Work in this order:

1. Closed sets of values and limits in `packages/core/constants/<domain>.ts`. If a set is also a Prisma enum, add it to `<module>.contracts.spec.ts`, which fails when the two differ.
2. Request and response types in `packages/core/types/<domain>.ts`.
3. The DTO that `implements` the request type, then the controller and the service.
4. The method in `packages/uni-hub/services/api.<domain>.ts`, then the query or mutation.

Example: a student reports an opportunity.

```typescript
// packages/core/constants/opportunities.ts
export const OPPORTUNITY_REPORT_REASON = { SPAM: 'SPAM', MISLEADING: 'MISLEADING' } as const;
export type OpportunityReportReason =
  (typeof OPPORTUNITY_REPORT_REASON)[keyof typeof OPPORTUNITY_REPORT_REASON];
export const OPPORTUNITY_REPORT_COMMENT_MAX_LENGTH = 1000 as const;

// packages/core/types/opportunities.ts
export interface CreateOpportunityReportRequest {
  reason: OpportunityReportReason;
  comment?: string;
}

export interface OpportunityReportResponse {
  id: string;
  reason: OpportunityReportReason;
  comment: string | null;
  createdAt: string;
}

// packages/backend/opportunities/dto/create-opportunity-report.dto.ts
export class CreateOpportunityReportDto implements CreateOpportunityReportRequest {
  @ApiProperty({ enum: OPPORTUNITY_REPORT_REASON })
  @IsEnum(OPPORTUNITY_REPORT_REASON)
  reason: OpportunityReportReason;

  @ApiPropertyOptional({ maxLength: OPPORTUNITY_REPORT_COMMENT_MAX_LENGTH })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(OPPORTUNITY_REPORT_COMMENT_MAX_LENGTH)
  comment?: string;
}
```

What the example shows:

- **Input and output are separate types.** The caller sends only what it decides. `id`, the author and the dates come from the server, and the author is read from the token, never from the body.
- **Dates are ISO strings in the contract.** The response is JSON, so a `Date` in a shared type is wrong on the frontend.
- **In a response, an empty value is `null`, not a missing field.** In a request, a missing field means "not provided".
- **The service maps the row to the response type.** If it returns the Prisma row, every new column becomes public.

When a result has several forms, use a union with a field that tells them apart, such as `{ ok: true; changes } | { ok: false; error }` in `packages/core/types/timetable.ts`. A set of optional fields lets callers build states that cannot exist.

## Routes and methods

| Need | Design | Existing example |
| --- | --- | --- |
| List or read | `GET` on a plural noun | `GET /opportunities`, `GET /opportunities/:id` |
| The caller's own records | `my/`, with the user taken from the token | `GET /opportunities/my/applications` |
| Create | `POST` on the collection, answers 201 | `POST /timetable/my/reschedule-requests` |
| Change some fields | `PATCH /:id` | `PATCH /user/:id` |
| Set a whole value or a flag, safe to repeat | `PUT` | `PUT /opportunities/:id/favorite` |
| Move a record to another state | `POST /:id/<action>` with `@HttpCode(HttpStatus.OK)` | `POST /timetable/versions/:id/publish` |
| Delete or switch off | `DELETE` | `DELETE /opportunities/:id/favorite` |

- A state change gets its own action because it has its own permission, checks and notifications. Do not let a general update accept `status`.
- Name fields in camelCase, booleans with `is`, `has` or `can`, and paths of several words in kebab-case (`reschedule-requests`).
- Some older endpoints differ. In `opportunities`, `PUT /:id` takes a partial body, some state changes use `PUT`, and some wrong states answer 400 instead of 409. Follow this skill in new code and leave those as they are.
- An endpoint that `uni-hub` calls answers with a JSON body, also after `DELETE`. `ApiClient.request()` parses every successful answer as JSON, so an empty 204 looks like a failure. Only file downloads differ: they go through `requestBlob()`.
- Put fixed paths before `:id` in the controller. Otherwise `GET /opportunities/my` is read as the ID `my`.

### Partial updates

Decide for each field what a missing value and `null` mean: missing leaves the field unchanged, and `null` clears it. Only a nullable column may accept `null`. Two things are needed to keep `null` out of the other columns, where it would fail with a 500:

- Build the DTO with `PartialType(CreateDto, { skipNullProperties: false })`. Without that option, `null` skips validation on every field.
- In the create DTO, use `@IsOptional()` only when `null` is allowed, and `@ValidateIf((_, value) => value !== undefined)` when it is not. The option above does not change a field that is already `@IsOptional()`.

`UpdateOpportunityDto` has the option, but its `tags` and `acceptsApplications` are still `@IsOptional()` and accept `null`. Do not copy that part.

## Errors

Throw Nest exceptions with a text message. The body is then Nest's own `{ statusCode, message, error }`, with no envelope of ours. An object passed to the exception replaces the whole body, as some timetable errors do, and `ApiClient` reads only `message` from it. Use an object only when a caller really needs the extra fields, and put their type in core.

| Status | When |
| --- | --- |
| 400 | The input is invalid. The global `ValidationPipe` does this; we do not use 422 for validation |
| 401 | Not signed in, or the session expired. The frontend refreshes the session and tries again |
| 403 | Signed in, but the role does not allow it, or the caller can see the record but may not do this with it |
| 404 | The record does not exist, or the caller should not learn that it exists |
| 409 | The request is valid but does not fit the current state: a duplicate, a wrong status, or someone else changed the record first |
| 429 | Too many requests |

If the screen must react to a particular error, the message is part of the contract. `uni-hub` looks for a known text in it, so add that text to `<DOMAIN>_ERROR` in `packages/core/constants/<domain>.ts` and use the constant on both sides. Otherwise rewording the message breaks the screen and no check notices. On the client, the error text ends with the status, such as ` (HTTP 409)`, so `===` does not match: do it as `getOpportunityErrorMessage` does, where the constant is also the translation key.

List every status the endpoint can return with `@ApiResponse`.

## Lists

Decide whether the list can keep growing.

- **Limited by nature** (the semesters of a year, one student's own applications): return a plain array.
- **Growing, with page numbers or a total on screen**: take `page` and `pageSize` and return `{ items, total, page, pageSize }`. Copy `ListRescheduleRequestsDto` and `RescheduleRequestPage`: both parameters have a maximum, and the page and the count are read in one snapshot.
- **Growing, with "load more"**: use a cursor and return `{ items, nextCursor }`, where `nextCursor` is `null` on the last page. See "Queries" in `prisma-patterns`.

Filter and sort on the server when the list has pages, because the browser sees only one of them. State the order and end it with `id`, so that equal values do not move between pages. Do not add pages to an existing list as part of another task: every consumer would have to change.

## Writes that arrive twice

A user can double-click, a reply can be lost after the server has saved the change, and a client may send a failed request again by itself. Check what ours does in [API clients](../../../docs/ai/api-and-config.md#api-clients) when you add the client method. Decide what the second request does. Take the first option that fits. Options 1 to 3 protect only our database: if the write also calls an outside system and repeating that call would do harm, go straight to option 4.

1. **The write sets a value.** Repeating `PUT /opportunities/:id/favorite` changes nothing, so there is nothing to add.
2. **The record may exist only once.** Add a unique constraint and turn `P2002` into a 409 with a constant from `<DOMAIN>_ERROR`. Checking first and inserting after is not enough: two requests can both pass the check.
3. **The change depends on what the user saw.** Send back every value the decision relies on and put them in the `where` of the update. For example, `updateApplicationStatus` takes `reapplyCount`, which catches an application that was withdrawn and sent again, but not other changes. If a value has changed since, Prisma finds no row and throws `P2025`. Here that means 409, not the usual 404.
4. **A repeat would do real harm and none of the above fits**, for example a call to an outside system that cannot be undone: use an idempotency key. Read [references/idempotency-keys.md](references/idempotency-keys.md) first.

If a repeat only creates a harmless extra draft, it is fine to accept that. Say so in the PR description. For double clicks, see "Double submit" in [data and contracts](../../../docs/ai/data-and-contracts.md#server-state-tanstack-query).

## Data from outside

Moodle answers, calendar files and model output are input, even when our own service requested them. Check the shape where the data enters and map it to our type there, so the rest of the code can trust it. Do not validate again between our own functions.

## Before you finish

- [ ] The request and response types are in `@universe/core`, and the DTO `implements` the request type.
- [ ] A value set that is also a Prisma enum is in the contract spec.
- [ ] The response holds only what the caller needs, with dates as strings.
- [ ] Missing and `null` are defined for every optional field.
- [ ] Every error the screen reacts to has a constant in core.
- [ ] The list is limited by nature, or it has pages with a maximum size and a fixed order.
- [ ] You know what a repeated write does.
- [ ] Every consumer inside the repo is updated, or the contract is used outside and only grew.
