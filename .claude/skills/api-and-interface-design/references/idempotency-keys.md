# Idempotency keys

Read this only when a repeated write would do real harm and neither a unique constraint nor a conditional update can stop it. No endpoint in this repo uses a key today, so explain in the PR description why this one needs it.

A key that the server accepts but handles carelessly is worse than none, because the client then believes that a retry is safe.

## Choose the key

The key stands for what the user wants to do, not for one attempt to do it.

- The client creates it once, when the user starts the action, and sends the same value on every retry in the `Idempotency-Key` header. A value created inside the retry code is new each time and protects nothing.
- If the server starts the action, build the key from IDs that do not change, for example `submission:<assignmentId>:<userId>:<attempt>`.
- Do not build it from the content alone. Two identical requests can both be intended.

Keep the key unique per user with `@@unique([actorId, key])`, so one user can never receive another user's stored answer.

## Claim it before doing the work

Insert the key first and let the constraint pick the winner. Reading first and inserting after lets two requests through.

```typescript
async runOnce(claim: IdempotencyClaim, effect: () => Promise<SubmissionResult>): Promise<SubmissionResult> {
  const { actorId, key, requestHash } = claim;
  const where = { actorId_key: { actorId, key } };

  try {
    await this.prisma.idempotencyKey.create({
      data: { actorId, key, requestHash, state: 'IN_PROGRESS' },
    });
  } catch (error) {
    if (getPrismaErrorCode(error) === 'P2002') {
      return this.replayOrReject(claim);
    }

    throw error;
  }

  const result = await effect();

  await this.prisma.idempotencyKey.update({ where, data: { state: 'SUCCEEDED', response: result } });

  return result;
}

private async replayOrReject({ actorId, key, requestHash }: IdempotencyClaim): Promise<SubmissionResult> {
  const existing = await this.prisma.idempotencyKey.findUniqueOrThrow({
    where: { actorId_key: { actorId, key } },
  });

  if (existing.requestHash !== requestHash) {
    throw new UnprocessableEntityException('Idempotency key reused with a different request');
  }

  if (existing.state !== 'SUCCEEDED') {
    throw new ConflictException('The first request has not finished');
  }

  return existing.response;
}
```

- **Do not put `effect` inside a transaction.** It calls an outside system, and our transactions time out after 5 seconds. The claim must also be saved before the call, so that a crash leaves a trace.
- **The same key with another body is a client bug.** Answer 422. This is the only place we use that status.
- **A second request while the first is running gets 409.** Do not let it through because the first one "seems stuck".

## When the result is unknown

A call can succeed, fail, or time out without telling you which. In the sample, an error from `effect` leaves the key `IN_PROGRESS`, and every retry gets 409. That is right for a timeout: the change may have been made.

Two things are still needed before this goes live:

- **A final refusal.** If the outside system clearly said no, store that answer with the state `FAILED` and return it on a retry.
- **A way out of `IN_PROGRESS`.** Ask the outside system what happened, or let an administrator decide. Never clear the key on a timer alone.

Keep keys longer than the longest time in which a retry can still arrive.
