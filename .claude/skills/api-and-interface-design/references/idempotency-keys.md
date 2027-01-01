# Idempotency keys

Read this only when a repeated write would do real harm and neither a unique constraint nor a conditional update can stop it. No endpoint in this repo uses a key today, so explain in the PR description why this one needs it.

A key that the server accepts but handles carelessly is worse than none, because the client then believes that a retry is safe.

## Choose the key

The key stands for what the user wants to do, not for one attempt to do it.

- The client creates it once, when the user starts the action, and sends the same value on every retry in the `Idempotency-Key` header. A value created inside the retry code is new each time and protects nothing.
- If the server starts the action, build the key from IDs that do not change, for example `submission:<assignmentId>:<userId>:<attempt>`.
- Do not build it from the content alone. Two identical requests can both be intended.
- Check the header like any other input: a missing or too long key is a 400. Keep the maximum length as a constant in core.

## Store it

One table, with one row per key: the user, the key, a hash of the request, the state and the answer with its HTTP status.

- **Unique per user:** `@@unique([actorId, key])`, so one user can never receive another user's stored answer.
- **The hash covers the whole request:** the operation, the IDs from the path and the validated body. With a hash of the body alone, the same key sent for another record would return the first record's answer.
- **States:** `IN_PROGRESS`, `SUCCEEDED` and `FAILED`, as a Prisma enum.
- **The stored answer is a JSON column**, so Prisma returns it without a type. Map it to the response type when you read it.

## Handle a request

1. **Insert the key as `IN_PROGRESS` and let the constraint pick the winner.** Reading first and inserting after lets two requests through. Save this row before the outside call, so that a crash leaves a trace.
2. **If the insert fails with `PRISMA_ERROR_CODE.UNIQUE_CONSTRAINT`**, read the existing row and do not repeat the work. Any other insert error fails the request:

   | Existing row | Answer |
   | --- | --- |
   | The hash is different | 422. The client reused the key by mistake. This is the only place we use that status |
   | `IN_PROGRESS` | 409. Do not let it through because the first request "seems stuck" |
   | `SUCCEEDED` or `FAILED` | The stored answer with its original HTTP status. A refusal sent back as 200 would look like a success |

3. **Only after the insert succeeded, make the outside call**, and never inside a database transaction: it would hold the transaction open, and Prisma closes it after 5 seconds by default.
4. **Save the result:**
   - It worked: `SUCCEEDED` with the answer.
   - The outside system clearly refused: `FAILED` with the refusal.
   - You cannot tell, for example after a timeout: leave `IN_PROGRESS`. The change may have been made.

## Before it goes live

- Plan a way out of `IN_PROGRESS`: ask the outside system what happened, or let an administrator decide. Clear the key only when the first attempt can no longer finish and its result is known, never on a timer alone.
- Keep keys longer than the longest time in which a retry can still arrive.
- Test two requests at the same moment, the same key with another body and with another record, a refusal, and a timeout.
