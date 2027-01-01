# API Clients, Constants and Configuration

Applies when writing or changing HTTP clients, shared constants and magic values, browser storage, or environment configuration.

## API clients

HTTP access is class-based so that transport settings and dependencies live in one place.

- **Frontend (`packages/uni-hub/services/`)**: one class per backend domain (`AuthApi`, `MoodleApi`), in `api.<domain>.ts`, exported as one shared instance (`export const authApi = new AuthApi()`). Components and hooks call methods on the instance; they never call `fetch` or a raw `request` function.
- UI code reads and writes API data through TanStack Query ([data and contracts](data-and-contracts.md#server-state-tanstack-query)): client methods are called from loaders and mutation functions, not from effects. Query defaults disable retries because the transport already retries.
- Shared transport (base URL, auth cookies and session refresh, timeout, retries, error mapping) lives in the `ApiClient` base class in `api.request.ts`. Every domain class extends it and calls its protected methods: `request<T>()` by default, `requestBlob()` for downloads, and `requestSerializedCookieMutation()` or `runWithAuthCookieLock()` for endpoints that change auth cookies. Do not copy transport logic into a domain class.
- A write is sent once, except for the replay after a 401 and a session refresh. `request()` retries only `GET` requests by default (twice): after a timeout the server may already have applied a write, and a retry would apply it twice. An explicit `retries` value still wins, for example `retries: 0` for a read that must not be repeated.
- **Backend**: one injectable client service per external system (Moodle: `MoodleClientService`). Other services depend on it through DI and never call `fetch` directly.
- Pure functions stay functions: query-string building, message mapping and other stateless helpers are not wrapped in a class. Put them where [shared code lives](code-style.md#reuse-before-writing-dry), or make them `private` members of the client when only it uses them.
- Migration of existing code: see the working agreements in [AGENTS.md](../../AGENTS.md).

## No magic values

Never put bare numbers or domain strings into logic: HTTP status codes, grade thresholds, filter names, storage keys, timeouts. Declare a const object with a derived type once, in `@universe/core/constants` when more than one package can use it ([where shared code lives](code-style.md#reuse-before-writing-dry)), and import it. Do not use TS `enum`; see [quality](quality.md#nodejs-22-type-stripping).

```typescript
// ❌ if (response.status === 401)
// ✅ if (response.status === RESPONSE_CODES.UNAUTHORIZED)
export const RESPONSE_CODES = { UNAUTHORIZED: 401 } as const;
export type ResponseCode = (typeof RESPONSE_CODES)[keyof typeof RESPONSE_CODES];
```

## Browser storage

- Read and write browser storage through `safeLocalStorage` or `safeSessionStorage` (`@core/utils/storage`), never through `localStorage` or `sessionStorage` directly. They never throw: on the server, or when storage is blocked, reads return `null` and writes return `false`. When storage is full, only writes fail (`false`); reads still return whatever was stored before. Check the result when a lost write matters.
- Take every key from `STORAGE_KEYS` (`@core/constants/storage`) and add new keys there.
- If a `localStorage` value belongs to the signed-in user and is not stored per user ID, also add its key to `USER_SESSION_STORAGE_KEYS` (`packages/uni-hub/services/api.session.ts`), so logout and session expiry remove it. They do not clear `sessionStorage`, so do not keep user data there.
- For JSON use `getJson` and `setJson`. Stored data is untrusted, so validate its shape after reading.
- Direct access is allowed only in tests and in the inline theme script in `app/layout.tsx`, which runs before any module loads. Keys still come from `STORAGE_KEYS`.

## Config and environment

- `.env.example` is the single source of truth for environment variables. A new variable is added there in the same PR; developers copy it to `.env`.
- Code reads configuration from `process.env` and does not carry fallback defaults for values that `.env.example` or the server always provides. Never hardcode URLs or hosts.
- Do not duplicate `.env` files or entries in `.gitignore`, `tsconfig` paths or `package.json`; search for an existing entry first. A workspace alias is declared once (`workspace:*` in `package.json`, one path in `tsconfig.json`).
- Secrets are never committed. In README or docs write "ask the Project coordinator" for private values.
