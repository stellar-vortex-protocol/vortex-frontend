# API Contract

All JSON API routes under `src/app/api/` share a common error convention.

## Error shape

Every error response is JSON with a single `error` field:

```json
{ "error": "<code>" }
```

Known error codes:

| Code              | Status | Meaning                                              |
| ----------------- | ------ | ---------------------------------------------------- |
| `invalid-address` | 400    | The `address` query parameter is missing or invalid. |
| `not-found`       | 404    | The requested resource does not exist upstream.      |
| `rate-limited`    | 429    | The caller exceeded the per-IP rate limit.           |
| `unavailable`     | 502    | The upstream service could not be reached.           |

## Rate limiting

Routes that proxy an upstream service use a per-IP token bucket. When the
bucket is empty the route responds with `429` and a `Retry-After` header
(seconds) indicating when the caller may retry.

## `GET /api/account-status`

Reports whether a Stellar account exists on the ledger. Implemented in
`src/app/api/account-status/route.ts` as a proxy to Horizon for the network set in
`NEXT_PUBLIC_NETWORK` (testnet when unset or unknown).

Query: `address` (Stellar public key, required).

- `200` → `{ "funded": boolean }`
- `400` → `{ "error": "invalid-address" }`
- `429` → `{ "error": "rate-limited" }` with `Retry-After`
- `502` → `{ "error": "unavailable" }`

Success body:

| Field    | Type      | Description                                                              |
| -------- | --------- | ------------------------------------------------------------------------ |
| `funded` | `boolean` | `true` when the account exists on the ledger, `false` when it does not.  |

The queried address and the account balance are not returned.

| Status | When                                                                                       |
| ------ | ------------------------------------------------------------------------------------------ |
| `200`  | Horizon answered. An account Horizon does not know (its `404`) is `{ "funded": false }`.   |
| `400`  | `address` is missing or is not a valid Stellar public key.                                 |
| `429`  | The caller used up its budget: a burst of 30 requests, refilled at one every 2 seconds. `Retry-After` is `2`. |
| `502`  | Horizon returned any other error, was unreachable, or took longer than 5 seconds.          |

## `GET /api/federation`

Query: `address` (Stellar account address).

- `200` → `{ "address": string, "account_id": string }`
- `400` → `{ "error": "invalid-address" }`
- `404` → `{ "error": "not-found" }`
- `429` → `{ "error": "rate-limited" }` with `Retry-After`
- `502` → `{ "error": "unavailable" }`

`scripts/gen-api.mjs` supports only what the frontend needs: `components.schemas` with object and
string-enum schemas; `string` (with `format: date-time` and `pattern`), `number`, `integer`,
`boolean`, `const`, `$ref` to a component, and `[T, "null"]` for nullable scalars. Anything else
throws with the schema path, so an unsupported change fails loudly instead of drifting silently.
Paths are documented in the snapshot but are not generated.

## Health route status codes

`GET /api/health` (`src/app/api/health/route.ts`) reports the aggregate state of its dependency
checks. The JSON body shape is unchanged; only the status code reflects the aggregate result.

| Status | Meaning                                                                         |
| ------ | ------------------------------------------------------------------------------- |
| `200`  | Every dependency check passed.                                                  |
| `503`  | At least one dependency check failed. The body names the failing dependency(s). |

Uptime monitors should treat any non-`200` response as degraded.

## Frontend-only types

Types that exist only in the frontend (view models, derived fields, UI state) stay in their own
modules and are not part of the contract. Examples include `TrackableIntent`
(`src/lib/intentLifecycle.ts`) and the analytics summaries in `src/lib/analytics.ts`.

## Health endpoint status codes

`GET /api/health` (`src/app/api/health/route.ts`) reports dependency health. The HTTP status code
mirrors the `status` field in the JSON body so uptime monitors can rely on the status code alone:

| Body `status` | HTTP status | Meaning                                              |
| ------------- | ----------- | ---------------------------------------------------- |
| `healthy`     | `200`       | All dependencies are reachable.                      |
| `degraded`    | `503`       | At least one dependency is degraded but reachable.   |
| `unhealthy`   | `503`       | At least one dependency is unreachable.              |

The JSON body shape is unchanged; consumers that parse `status` keep working, and monitors that
only inspect the status code now see a non-2xx response whenever the service is not fully healthy.

## Verify-solver endpoint status codes

`GET /api/verify-solver` (`src/app/api/verify-solver/route.ts`) verifies a solver address. The
`address` query parameter is required and must be a valid Stellar address (validated with the
shared helper in `src/lib/chain/`).

| Condition                                   | HTTP status | Body                                              |
| ------------------------------------------- | ----------- | ------------------------------------------------- |
| `address` present and valid                 | `200`       | Verification verdict.                             |
| `address` missing or not a valid Stellar address | `400`  | `{ "error": "<message>" }`                        |

A missing or malformed `address` is rejected with `400` and an error body instead of returning a
`200` with an empty verdict.
