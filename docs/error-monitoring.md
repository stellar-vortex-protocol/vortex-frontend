# Error Monitoring

This page describes how errors are surfaced and reported in the app. It is
kept in sync with the actual error boundary files and reporting call sites.

## Error boundaries

Next.js App Router error boundaries live next to the routes they protect. Each
one is a client component that receives `{ error, reset }` and renders a
recoverable fallback. The boundaries in this repo are:

| File | Scope |
| --- | --- |
| `src/app/error.tsx` | Root app segment (catches errors from all routes below it) |
| `src/app/explore/error.tsx` | `/explore` listing |
| `src/app/explore/[id]/error.tsx` | `/explore/[id]` intent detail |
| `src/app/governance/error.tsx` | `/governance` |
| `src/app/my-intents/error.tsx` | `/my-intents` |
| `src/app/solve/error.tsx` | `/solve` listing |
| `src/app/solve/[address]/error.tsx` | `/solve/[address]` solver detail |

Each boundary renders a fallback with a retry action wired to `reset()`. They
do not send errors to an external reporting service; there is no third-party
error-tracking integration in these files. If you add one, update this page and
the boundary files together.

## Logged failure paths

These handled failures are logged through `secureLogger` instead of being
surfaced to the user:

| File | Log message | Details |
| --- | --- | --- |
| `src/app/api/csp-report/route.ts` | `CSP report rejected` | `reason`, plus `documentUri` (query string removed) when known |

The CSP report route always answers 204, so the log line is the only sign that
a report was dropped. `reason` is one of:

- `unreadable-body` — the request body could not be read.
- `too-large` — the body exceeds the 8 KB limit.
- `invalid-json` — the body is not valid JSON.
- `empty-report` — the Reporting API array has no entries.
- `invalid-shape` — a report is not a JSON object.
- `missing-field` — a report does not name the violated directive.

The report body itself is never logged.

The root boundary (`src/app/error.tsx`) never shows `error.message` or the
stack. Instead it shows a reference line with the current path and, when Next.js
provides one, the error `digest`. The digest shown on screen matches the
`digest` in the server log entry for the same error, so a user report can be
traced to its log line. Errors thrown only in the browser have no digest; the
line then shows the path alone.

It also logs each error once in the browser console through
`secureLogger.error`, as `Route error boundary caught an error` followed by JSON
with `pathname`, `digest` and `error`. Redaction applies to the path as well, so
a Stellar address in it is logged as `[REDACTED]`.

## Transaction error taxonomy

Transaction flows classify failures with `classifyFlowError` in
`src/lib/flow/errors.ts`. It maps a thrown value to a `FlowErrorKind`:

- `network` — timeouts and fetch failures (`TimeoutError`, `failed to fetch`).
- `user-rejected` — wallet rejections (`WalletError` with kind `user-rejected`)
  and messages containing denied/rejected/declined/cancelled.
- `balance` — 400/422 responses mentioning balance, insufficient, or funds.
- `no-solver` — 409 responses or messages mentioning no solver.
- `validation` — `XdrMismatchError` and `ValidationError`.
- `generic` — anything else.

`FLOW_ERROR_GUIDANCE_KEY` and `FLOW_ERROR_GUIDANCE` provide the one-line
user-facing guidance for each kind (`generic` has none). The raw error message
is always preserved alongside the kind so no backend detail is lost.

## CSP violation reports

[`src/app/api/csp-report/route.ts`](../src/app/api/csp-report/route.ts) handles
`POST /api/csp-report`, which receives Content-Security-Policy violation
reports from browsers.

**When reports are sent.** Only when `CSP_REPORT_ONLY=true`. In that mode
[`middleware.ts`](../middleware.ts) sends `Content-Security-Policy-Report-Only`
with `report-uri /api/csp-report`. The enforcing header it sends otherwise has
no `report-uri`, and neither does the static `Content-Security-Policy` header in
[`next.config.mjs`](../next.config.mjs), so violations of those are not reported.

**What the route accepts.** A JSON body in either format:

- Legacy `report-uri` format, `{ "csp-report": { ... } }`, which browsers send
  as `application/csp-report`.
- Reporting API format, an array of `{ "type": "csp-violation", "body": { ... } }`,
  which browsers send as `application/reports+json`. Only the first 10 entries
  are processed.

The route does not check the `Content-Type` header; it parses any body as JSON.

**Where reports go.** Each report is written to the server log with
`secureLogger.warn("CSP violation", ...)`. Only the violated directive, blocked
URI and document URI are logged, with query strings and fragments removed and
each value cut to 200 characters. The route does not store reports, forward them
to another service or raise alerts.

**Responses.** Every `POST` gets an empty `204`. Malformed JSON and bodies longer
than 8192 characters are dropped without being logged, so a `204` does not mean
that a report was recorded.

## Handling errors in new code

When you add a `try`/`catch` (or a `.catch()` handler), follow the conventions
the existing code already uses:

1. **Never catch and ignore.** Every `catch` block must either log the failure
   or rethrow it. An empty `catch {}` or a bare `console.error(error)` with no
   context hides failures from operators and from callers.
2. **Include the operation and identifier in the log line.** Say what was being
   attempted and which record or request it concerned, e.g. the intent id, the
   solver address, or the CSP report endpoint. This matches the boundaries in
   `src/app/error.tsx` (which log the error alongside the segment they protect),
   the handler in `src/app/api/csp-report/route.ts`, and the Horizon client in
   `src/lib/chain/horizon.ts` (which logs the failing request path).
3. **Rethrow when the caller can act on the failure.** If the caller can retry,
   show guidance, or fall back to another path, let the error propagate (or
   rethrow it after logging) instead of returning a silent default. Only swallow
   an error when the failure is genuinely non-actionable for the caller, and
   still log it.

```ts
try {
  const intent = await loadIntent(intentId);
  return intent;
} catch (error) {
  console.error(`loadIntent failed for intent ${intentId}`, error);
  throw error; // the caller renders a retryable fallback
}
```
