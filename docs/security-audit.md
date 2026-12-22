# Security Audit: Client-Side Logging

## Overview

This document outlines the security measures implemented to prevent accidental exposure of sensitive information through client-side console logging.

## Sensitive Data Categories

The application handles the following types of sensitive data that must never be logged to the browser console:

1. **Wallet Addresses** - Stellar addresses (56-character strings starting with 'G')
2. **Private Keys** - Secret keys (56-character strings starting with 'S')
3. **XDR Transaction Blobs** - Serialized transaction data (long base64-like strings)
4. **Backend Error Details** - May contain sensitive API information
5. **Seed Phrases** - User recovery phrases

## Implementation

### Secure Logger Utility

A `secureLogger` utility has been implemented in `src/lib/secureLogging.ts` that provides:

- **Automatic Redaction**: Detects and redacts sensitive patterns in all logged data
- **Pattern Matching**: Uses regex patterns to identify:
  - Stellar addresses (G + 55 alphanumeric characters)
  - Private keys (S + 55 alphanumeric characters)
  - XDR blobs (AAAA + base64 characters)
  - Seed phrases (sequences of common words)

### API

The secure logger provides the same interface as `console`:

```typescript
import { secureLogger } from '@/lib/secureLogging';

// Usage
secureLogger.log('Event', data);      // Logs with redaction
secureLogger.warn('Warning', data);   // Warns with redaction
secureLogger.error('Error', data);    // Errors with redaction
```

### Redaction Examples

**Before:**
```
Error: Failed to submit intent
{ intentId: "intent_abc123", address: "GBUQWP3BOUZX34ULNQG23RQ6F4YUSXHTWYTTE2XYGDWKIUZQVHAEDO74", xdr: "AAAAAgAAAABgSvLU8OZaKKAx7BRgZQ5s76q5xOE1..." }
```

**After:**
```
Error: Failed to submit intent
{ intentId: "intent_abc123", address: "[REDACTED]", xdr: "[REDACTED]..." }
```

## Audit Findings

### Audit Date
- Initial audit: 2026-08-31
- Scanner: Automated grep for `console.*` calls

### Files Reviewed
1. `src/hooks/useSwapSubmission.ts` - Uses error messages only (no sensitive data)
2. `src/hooks/useSolverRegistration.ts` - Uses error messages only (no sensitive data)
3. `src/lib/api.ts` - Uses error messages only (no sensitive data)
4. `src/lib/i18n-legacy.ts` - Updated to use secureLogger ✓

### Remediation Status
- [x] Secure logging utility created
- [x] Tests added for redaction logic
- [x] i18n-legacy.ts updated to use secureLogger
- [x] Documentation created

## Guidelines for Contributors

When logging data in this application:

1. **Never log raw sensitive data** to console without redaction
2. **Always use `secureLogger`** instead of `console` — `no-console` is an ESLint error in `src/**` (only `src/lib/secureLogging.ts` and tests are exempt), so CI fails on stray `console.*` calls. This especially covers data that might contain:
   - User wallet addresses
   - Transaction details
   - API responses with sensitive fields
3. **Review logs during debugging** to ensure no unredacted sensitive data appears
4. **Test your logging** with the `secureLogging.test.ts` suite

## Future Considerations

- Monitor for additional sensitive patterns to redact
- Consider error reporting integration (e.g., Sentry) with redaction hooks
- Periodic audits of logging statements during code reviews

---

# Security Audit: Environment Variable Exposure

## Overview

Next.js automatically inlines all `NEXT_PUBLIC_*` environment variables into the client bundle at build time. While this is necessary for publicly-accessible configuration, it creates a risk: if a sensitive value (API key, token, secret) is accidentally prefixed with `NEXT_PUBLIC_`, it will be permanently embedded in the browser bundle and exposed to all clients.

## The Problem

Without validation, a well-intentioned but uninformed contributor could write:

```bash
NEXT_PUBLIC_BACKEND_SECRET=my-secret-key  # ❌ DANGER: Now in client bundle!
```

This would be baked into every deployment, potentially compromising the application.

## Solution

A validation utility (`src/lib/envValidation.ts`) provides:

- **Pattern Detection**: Flags `NEXT_PUBLIC_*` variables matching suspicious keywords
- **Build-Time Enforcement**: Validation can be called during the build process
- **Clear Error Messages**: Guides contributors on the issue and resolution

### Suspicious Patterns

The validator flags these patterns in `NEXT_PUBLIC_*` variable names:

- `SECRET` - `NEXT_PUBLIC_API_SECRET` ❌
- `KEY` - `NEXT_PUBLIC_PRIVATE_KEY` ❌
- `TOKEN` - `NEXT_PUBLIC_AUTH_TOKEN` ❌
- `PASSWORD` - `NEXT_PUBLIC_DB_PASSWORD` ❌
- `PRIVATE` - `NEXT_PUBLIC_PRIVATE_DATA` ❌
- `CREDENTIAL` - `NEXT_PUBLIC_CREDENTIAL` ❌
- `BEARER` - `NEXT_PUBLIC_BEARER_TOKEN` ❌

### Safe Variables

These are acceptable as `NEXT_PUBLIC_*`:

- `NEXT_PUBLIC_API_URL=http://localhost:4000` ✓
- `NEXT_PUBLIC_WS_URL=ws://localhost:4000/ws` ✓
- `NEXT_PUBLIC_NETWORK=testnet` ✓
- `NEXT_PUBLIC_RELAY_HOST=relay.example.com` ✓

## Implementation

### Validation API

```typescript
import { validatePublicEnvVariables, enforcePublicEnvValidation } from '@/lib/envValidation';

// Check for issues (returns array of errors)
const errors = validatePublicEnvVariables(process.env);
if (errors.length > 0) {
  console.error('Environment variable issues found:', errors);
}

// Enforce validation (throws if issues found)
enforcePublicEnvValidation(process.env);
```

### Build Integration

The same patterns (`SUSPICIOUS_PATTERNS` in `src/lib/env-schema.mjs`) are checked
by `scripts/check-env-vars.mjs`, which runs on `npm run check:env` in CI and at
the start of every `npm run build`. A `NEXT_PUBLIC_*` variable whose name
matches one of them fails the build. See `docs/configuration.md` for the full
set of environment checks.

## Test Coverage

The utility includes comprehensive tests in `src/lib/envValidation.test.ts`:

- Pattern detection for all suspicious keywords
- Case-insensitive matching
- Validation of multiple variables
- Error message verification
- Test coverage for edge cases

## Guidelines for Contributors

### DO ✓

- Use `NEXT_PUBLIC_` only for truly public configuration
- Keep API URLs, hostnames, and network identifiers as public config
- Review the `.env.example` file for acceptable variable names
- Run validation before committing environment variable changes

### DON'T ❌

- Never prefix secrets, keys, tokens, or credentials with `NEXT_PUBLIC_`
- Never put API keys, passwords, or private data in any environment variable visible in source control
- Don't ignore validation warnings during development
- Don't commit actual `.env` files (use `.env.example` instead)

## What Constitutes a Secret?

If you wouldn't paste it into a public Slack channel, it's a secret. This includes:

**Assessment:** Safe from XSS. React automatically escapes all text content rendered via JSX (`{expression}`), preventing XSS. No sanitization change is needed for XSS.

**Note:** While safe from XSS, these surfaces are susceptible to Unicode visual-spoofing attacks — see Issue #247 mitigation below.

## Future Considerations

No unsafe rendering sinks were found. The codebase does not use `dangerouslySetInnerHTML`, `eval()`, or dynamic URL construction that bypasses React's built-in sanitization. All externally-sourced strings are rendered safely as plain text by React's default behavior.

---

## Security Mitigations (Issues #244–#247)

### #244 — XDR Transaction Review Before Freighter Signing

**Risk:** Blind signing. The backend relay constructs the transaction XDR and the frontend previously passed it straight to Freighter for signing, with no client-side validation that the encoded transaction matched what the user intended to sign. A compromised or buggy relay could cause a user to sign a transaction with different amounts or destinations.

**Mitigation implemented in:** `src/lib/xdrReview.ts`, `src/hooks/useSwapSubmission.ts`, `src/hooks/useSolverRegistration.ts`

**Details:**
- A new `reviewing` status was inserted between `building` and `awaiting-signature` in both hook state machines.
- `decodeXdr()` uses `@stellar/stellar-sdk`'s `TransactionBuilder.fromXDR()` to decode the XDR returned by the relay. Fee-bump transactions are unwrapped to their inner transaction.
- `validateSwapXdr()` cross-checks the decoded destination and amount against the user's submitted params (amount tolerance: ±1% to accommodate stroops rounding). Any mismatch throws `XdrMismatchError`, a hard stop that prevents `freighterApi.signTransaction` from ever being called.
- `validateRegistrationXdr()` applies the same approach to the bond-deposit transaction for solver registration.
- **XDR decode failures are always a hard stop.** We never fall back to signing an XDR that failed to decode.
- Soroban invoke operations cannot be field-validated without full ABI decoding; they are surfaced to the user as a summary for acknowledgement.
- Edge cases handled: fee-bump transactions (unwrapped), network passphrase mismatches (caught by `TransactionBuilder.fromXDR`), multi-operation transactions, null/unknown network (defaults to testnet passphrase).

**Tests:** `src/lib/xdrReview.test.ts` (decode failure, destination mismatch, amount mismatch, tolerance boundary, multi-op, zero-op), `src/hooks/useSwapSubmission.test.ts` and `src/hooks/useSolverRegistration.test.ts` (mismatch blocking, decode failure, happy path now asserts the review step runs).

---

### #245 — CSV Formula Injection Hardening

**Risk:** CSV/formula injection (CWE-1236). `buildIntentsCsv` wrote solver-supplied fields directly into CSV cells without neutralising leading formula-trigger characters (`=`, `+`, `-`, `@`, tab, CR). A malicious solver name like `=HYPERLINK("http://evil.example","click")` would execute as a formula when the exported `.csv` is opened in Excel, Google Sheets, or LibreOffice Calc.

**Mitigation implemented in:** `src/lib/csv.ts`

**Details:**
- `escapeCsv` now detects leading `=`, `+`, `-`, `@`, tab (U+0009), and carriage-return (U+000D) characters using a compiled regex and prefixes any matching value with a leading apostrophe `'` — the standard OWASP-recommended neutralisation for this class of issue.
- The apostrophe causes spreadsheet apps to treat the cell as inert text rather than a formula.
- Formula-injection neutralisation is applied before the existing CSV quoting logic, so values needing both (e.g. `=HYPERLINK(...)` containing a comma) are handled correctly.
- **Tradeoff:** A leading apostrophe causes Excel to display the apostrophe in the formula bar and sorts the field as text rather than a number. All fields currently exported (`id`, `srcChain`, `srcToken`, `srcAmount`, `dstToken`, `solver`, `status`, `createdAt`) are strings in practice, so no numeric semantics are lost. If a genuinely numeric column is added in future, it should be explicitly excluded from this sanitisation path or pre-formatted to avoid the trigger characters.
- The `-` trigger is intentional: while `-1` is a negative number, no currently-exported field is a bare signed number, and the security benefit of neutralising DDE injection via `-2+3+cmd|'/c calc'!A0`-style payloads outweighs the loss of numeric cell type for hypothetical future numeric fields.

**Tests:** `src/lib/csv.test.ts` — explicit cases for each trigger character (`=`, `+`, `-`, `@`, tab, CR), combined injection + CSV-quoting, safe values unchanged.

---

### #246 — Content-Security-Policy and Security Headers

**Risk:** No CSP or security headers were set. The app was embeddable in hostile iframes (clickjacking risk against Freighter wallet-connect/sign flows) and had no defence-in-depth against future introduction of unsafe sinks.

**Mitigation implemented in:** `next.config.mjs`

**Details:**
- Added a `headers()` export that applies the following to all routes (`source: "/(.*)"`).:
  - `Content-Security-Policy`: `default-src 'self'`; `script-src 'self' 'unsafe-inline'`; `connect-src 'self' <API_ORIGIN> <WS_ORIGIN>` (plus `ws://localhost:*` in dev for HMR); `frame-ancestors 'none'`; `upgrade-insecure-requests`.
  - `X-Frame-Options: DENY` — belt-and-suspenders alongside `frame-ancestors 'none'` for browsers with partial CSP support.
  - `X-Content-Type-Options: nosniff` — prevents MIME-type sniffing attacks.
  - `Referrer-Policy: strict-origin-when-cross-origin` — limits referrer leakage to cross-origin requests.
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()` — disables unnecessary browser features.
- **`'unsafe-inline'` tradeoff:** Next.js 14 injects inline hydration scripts that cannot be removed without a nonce-based CSP requiring custom middleware. `'unsafe-inline'` is accepted for this baseline pass; a nonce-based policy is the recommended follow-up. The XSS risk is low given the absence of `dangerouslySetInnerHTML`, `eval`, or dynamic script insertion in this codebase (confirmed by the audit above).
- API and WebSocket origins are read from `process.env` at server start time (not inlined at build time), so they correctly reflect the runtime configuration.
- **Dev mode:** HMR WebSocket traffic on `ws://localhost:*` is whitelisted only when `NODE_ENV === "development"` so the production policy is not weakened.
- **Freighter wallet communication** happens via `window.postMessage` between the page and the browser extension, which is not a network request and requires no CSP allowance.

**Verification:** Run the production build (`npm run build && npm start`) and confirm the headers are present in DevTools → Network → Response Headers for any page. Verify no CSP violations appear in the browser console during the full swap/solve/explore flows.

---

### #247 — Unicode Confusable / Bidi-Override / Zero-Width Character Defense

**Risk:** Unicode visual spoofing. Solver names and address-adjacent strings were displayed without normalisation, allowing bidi-override characters (e.g. U+202E RIGHT-TO-LEFT OVERRIDE) or zero-width characters (U+200B, U+200C, U+200D, U+FEFF) to make a malicious string appear visually identical to a trusted one — a known "address poisoning" attack vector in crypto UIs.

**Mitigation implemented in:** `src/lib/textSafety.ts` (new), applied to all solver name and truncated-address rendering surfaces.

**Details:**
- `sanitizeDisplayText(value: string): string` strips the following code point ranges:
  - Bidi controls: U+202A–U+202E (LRE, RLE, PDF, LRO, RLO) and U+2066–U+2069 (LRI, RLI, FSI, PDI)
  - Zero-width / invisible: U+200B–U+200D (ZWSP, ZWNJ, ZWJ), U+FEFF (BOM / ZWNBS), U+00AD (soft hyphen)
- Stripping (rather than flagging) is the chosen default because there is no legitimate use of these characters in solver names or Stellar addresses. Stripping is transparent to the user and prevents spoofing without requiring UI changes to every consumer.
- Non-Latin scripts (Arabic, CJK, Cyrillic, etc.) are explicitly NOT stripped — this targets control and invisible code points only.
- Applied to: `ActivityFeed.tsx` (solver route display), `CopyButton.tsx` (sanitizes before clipboard write), `ConnectWalletButton.tsx` (truncated wallet address display), `SolvePageClient.tsx` (leaderboard solver names), `solve/[address]/page.tsx` (solver name and truncated address), `explore/[id]/page.tsx` (solver field and truncated addresses), `ExplorePageClient.tsx` (solver via field), `my-intents/page.tsx` (solver via field).
- **Stellar address note:** Stellar public keys are fixed-format 56-character base32 G-strkeys validated structurally by `isValidStellarPublicKey` before any display or form submission. Confusable-character risk is inherently limited there. No address-adjacent free-text field (such as a future memo field) currently bypasses validation, but any future memo or label field must route through `sanitizeDisplayText` before display — this is the expected pattern established by this change.

**Tests:** `src/lib/textSafety.test.ts` — real Unicode attack fixtures for every bidi control (U+202A–U+202E, U+2066–U+2069), every zero-width character (U+200B–U+200D, U+FEFF, U+00AD), combined payloads, safe ASCII/non-Latin strings asserted unchanged.

---

# Security Audit

## Security Mitigations (Issues #479, #482, #483, #486)

### #479 — Contributors page under a strict CSP

- The browser no longer calls `api.github.com`. `/contributors` fetches the same-origin `/api/contributors` route (`src/app/api/contributors/route.ts`), which calls GitHub server-side via `src/lib/contributors.ts`.
- The fetcher has a 5 s timeout, a 1 MB body cap and schema validation. Logins must match GitHub's login rules, bots are dropped, and the avatar and profile URLs are rebuilt from the login instead of trusted from upstream. It never takes user-controlled URLs.
- Caching: `revalidate = 3600` plus `Cache-Control: s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400`. When GitHub fails (rate limit, 5xx, malformed body), the route serves the last good in-memory response, then a bundled snapshot (`src/lib/contributors.fallback.json`). The page shows a "cached list" notice instead of an error.
- `GITHUB_TOKEN` is optional and server-only. It is not `NEXT_PUBLIC_*`, so `envValidation` never inlines or flags it.
- Avatars render through `next/image`, with `images.remotePatterns` restricted to `https://avatars.githubusercontent.com/*`. The optimizer fetches them server-side and serves them from `/_next/image`, so CSP `img-src` and `connect-src` are **unchanged** (see the note in `next.config.mjs`).
- Verified by `e2e/contributors-csp.spec.ts`, which asserts no CSP violations and no browser requests to GitHub hosts.

### #482 — `secureLogger` everywhere, hardened redaction

- ESLint `no-console: error` applies across `src/**`, with an override only for `src/lib/secureLogging.ts` and tests/stories. Existing call sites (route error boundaries, `useGlobalErrorCapture`) were migrated.
- The redactor is a pluggable rule list (`DEFAULT_RULES`: `{name, pattern, test?, replace?}`). It covers:
  - SEP-0023 strkeys `G/S/M/C/T/X/P`, checksum-validated. `S…` seeds are redacted on shape alone, so truncated or mistyped seeds are still caught. A 56-char uppercase string that fails the checksum is left alone.
  - XDR blobs and generic base64 blobs, checked by length, charset and a mixed-character-class plausibility test.
  - `Bearer` tokens (the scheme is kept) and JWTs.
  - Hex strings of 40+ characters.
  - 12–24-word mnemonics. A prose stop-word heuristic avoids redacting ordinary sentences.
- Allowlist: `createRedactor({ allowlist: [/…/] })` exempts known-benign ids such as intent ids.
- Redaction is deep: objects, arrays, `Error` (`message`, `stack`, `cause`), circular refs and sensitive key names (`password`, `seed`, `signedXdr`, …). It is bounded (depth 8, 200 keys, 64 KB per string, then truncated) and never throws. A 10 MB payload is handled in under 100 ms.
- Tests (`src/lib/secureLogging.test.ts`) include 200 seeded fuzz runs over every sensitive format, 500 benign-string runs, and a performance check.

### #483 — Confusable-address (address-poisoning) detection

- `src/lib/addressRisk.ts` → `assessAddress(candidate, known)` returns `{risk: none|low|high, reasons[], lookalike?}`. It uses a memoised prefix/suffix index (no O(n²) scans; bucket scans capped at 64) and takes under 5 ms against 2,000 known addresses.
- **False-positive policy:** identical addresses (including the user's own) never flag. `high` (blocking, dismissible) means the same first 4 **and** last 4 characters, or a Hamming distance of 4 or less. `low` means only the prefix or only the suffix matches; it is informational only because random collisions are expected. Comparison is case-insensitive.
- Known set (`src/lib/knownAddresses.ts`, local only, max 2,000, 90-day retention): the connected wallet, destinations used in SwapCard, and solver addresses viewed.
- Labels: `assessLabel` compares homoglyph skeletons (`confusableSkeleton` in `textSafety.ts`: NFKC, invisible-char stripping, Cyrillic/Greek lookalike mapping) and flags mixed scripts.
- UI: the SwapCard destination field shows a blocking-but-dismissible `role="alert"` warning. `AddressDiff` compares the addresses side by side, highlights differing characters and gives a screen-reader text alternative listing the positions. The app has no delegation flow yet; any future one must call `assessAddress` in the same way.

### #486 — Privacy & local-data center

See [`docs/privacy-and-local-data.md`](./privacy-and-local-data.md).

---

# Input-Boundary Audit (Issue #485)

## Overview

This table inventories every place external input enters the app and maps it to the central validator that gates it. All validators are defined in `src/lib/inputs.ts` and return branded types so unvalidated strings cannot reach API helpers or path-interpolation sites.

## Audit Table

| # | Input Source | Location | Raw Value | Validator | Branded Type | Test Coverage |
|---|-------------|----------|-----------|-----------|-------------|---------------|
| 1 | Explore intent ID (dynamic route) | `src/app/explore/[id]/page.tsx` | `params.id` | `parseIntentId` | `IntentId` | `inputs.test.ts` |
| 2 | Solver address (dynamic route) | `src/app/solve/[address]/page.tsx` | `params.address` | `parseStrKey` | `StrKey` | `inputs.test.ts` |
| 3 | Governance proposal ID (dynamic route) | `src/app/governance/[id]/page.tsx` | `params.id` | `parseIntentId` | `IntentId` | `inputs.test.ts` |
| 4 | Intent ID in API path interpolation | `src/lib/api.ts` | `intentId` | `encodeURIComponent` | — (runtime) | `api.test.ts` |
| 5 | Solver address in API path interpolation | `src/lib/api.ts` | `address` | `encodeURIComponent` | — (runtime) | `api.test.ts` |
| 6 | Intent ID in SWR key | `src/hooks/useIntent.ts` | `id` | `encodeURIComponent` | — (runtime) | `api.test.ts` |
| 7 | Solver address in SWR key | `src/hooks/useSolver.ts` | `address` | `encodeURIComponent` | — (runtime) | `api.test.ts` |
| 8 | Toast href (internal) | `src/store/toast.ts` | `href` | `parseInternalHref` | `InternalHref` | `toast.test.ts` |
| 9 | Toast href (external) | `src/store/toast.ts` | `href` | `parseExternalUrl` | `ExternalUrl` | `toast.test.ts` |
| 10 | Solver address in CommandPalette | `src/components/CommandPalette.tsx` | user input | `parseStrKey` | `StrKey` | `inputs.test.ts` |
| 11 | Intent ID in CommandPalette | `src/components/CommandPalette.tsx` | user input | `parseIntentId` | `IntentId` | `inputs.test.ts` |
| 12 | Explore page searchParams (status/chain/sort) | `src/app/explore/ExplorePageClient.tsx` | `searchParams` | inline `Set.has` + `includes` | — | `ExplorePageClient.test.tsx` |
| 13 | Home page prefill (searchParams) | `src/app/page.tsx` | `searchParams` | inline checks | — | `page.test.tsx` |

## Validator Reference (`src/lib/inputs.ts`)

### `parseIntentId(value: string): IntentId | null`
- **Grammar:** ASCII alphanumeric, hyphens, underscores only; 1–64 chars.
- **Rejects:** `..`, `/`, `?`, `#`, `&`, `=`, Unicode, empty string, >64 chars.
- **Branded type:** `IntentId` — cannot be passed to functions expecting raw `string` without explicit cast.

### `parseStrKey(value: string): StrKey | null`
- **Grammar:** 56-char Stellar G-strkey with valid base32 encoding and CRC-16 checksum.
- **Rejects:** wrong length, wrong prefix, invalid base32, bad checksum.
- **Branded type:** `StrKey`.

### `parseChainId(value: string): ChainId | null`
- **Grammar:** Must be one of the known chain IDs: `ethereum`, `base`, `polygon`, `arbitrum`, `optimism`, `avalanche`.
- **Rejects:** any string not in the known set.
- **Branded type:** `ChainId`.

### `parseInternalHref(value: string): InternalHref | null`
- **Grammar:** Starts with `/`, no `//` prefix, no `..` segments, no backslashes, ≤256 chars.
- **Rejects:** absolute URLs, protocol-relative URLs, path traversal, query injection.
- **Branded type:** `InternalHref`.

### `parseExternalUrl(value: string, allowedOrigins?: string[]): ExternalUrl | null`
- **Grammar:** Valid URL with `https:` or `http:` protocol, origin in the allowed whitelist, ≤2048 chars.
- **Rejects:** `javascript:`, `data:`, `vbscript:` protocols, non-whitelisted origins, malformed URLs.
- **Branded type:** `ExternalUrl`.

## Toast Href Policy

`useToastStore.addToast` validates the `href` parameter before storing it:
1. First tries `parseInternalHref` — accepts relative paths like `/explore/abc123`.
2. Falls back to `parseExternalUrl` — accepts only whitelisted external origins.
3. If neither validates, the href is dropped and a dev warning is emitted via `secureLogger.warn`.

## External Link Component (`src/components/ExternalLink.tsx`)

- Always renders `target="_blank"` and `rel="noopener noreferrer"`.
- Validates `href` with `parseExternalUrl`; invalid hrefs render children as plain text (no `<a>` element).
- Optionally shows the destination host label when `showHostLabel` is true.
- Uses `secureLogger.warn` for invalid hrefs in development.

## Path Safety in `api.ts`

All API path interpolations now use `encodeURIComponent`:
- `submitIntent`: `/intents/${encodeURIComponent(intentId)}/submit`
- `acceptIntent`: `/intents/${encodeURIComponent(intentId)}/accept`
- `submitSolverRegistration`: `/solvers/${encodeURIComponent(registrationId)}/submit`
- `useIntent` hook: `/intents/${encodeURIComponent(id)}`
- `useSolver` hook: `/solvers/${encodeURIComponent(address)}`

This prevents `../` or `?` in IDs from altering the API path.

## Test Coverage

- `src/lib/inputs.test.ts` — table-driven and fuzz tests for every validator; ≥95% coverage of `inputs.ts`.
- `src/lib/api.test.ts` — path-safety tests proving `../` or `?` in IDs cannot alter the API path.
- `src/store/toast.test.ts` — href validation tests for internal and external toasts.

## Intent export center (#445)

- Exports (CSV/JSON) are serialised in a Web Worker
  (`src/lib/export/export.worker.ts`) in 500-row chunks and assembled as Blob
  parts; the worker is terminated on cancel. If a worker can't be created the
  same runner (`src/lib/export/runner.ts`) runs in-thread, yielding between chunks.
- CSV cells keep the `escapeCsv` formula-injection neutralisation from
  `src/lib/csv.ts`; files start with a UTF-8 BOM for Excel.
- JSON exports carry `schemaVersion`, `network` and `generatedAt` and contain only
  whitelisted public `FeedItem` columns - no XDR, keys or signatures.
- The relay has no paginated history endpoint, so only loaded intents are
  exported; the dialog says so explicitly.
- CSP gains `worker-src 'self' blob:` (`next.config.mjs`) for the export worker.
- Object URLs are revoked right after the download click.

---

### Solver domain verification proxy — threat model (`/api/verify-solver`)

**Feature:** solvers may claim a home domain. The app fetches `https://<domain>/.well-known/stellar.toml` (SEP-0001) server-side and shows a *verified* badge when the file's `ACCOUNTS` list contains the solver's address. Implemented in `src/app/api/verify-solver/route.ts`, `src/lib/server/safeFetch.ts`, `src/lib/stellarToml.ts`, `src/lib/solverIdentity.ts`, `src/hooks/useSolverIdentity.ts`.

**Trust boundary:** the domain string comes from solver-controlled data, so the proxy is an attacker-steerable server-side HTTP client (SSRF surface). The TOML body is attacker-controlled content.

| Threat | Mitigation |
| --- | --- |
| SSRF to internal services / cloud metadata (`169.254.169.254`, `10.0.0.0/8`, `::1`, …) | `safeFetch` resolves DNS itself and rejects the request if **any** resolved address is loopback, private, link-local, CGNAT, multicast, reserved, documentation, IPv4-mapped/NAT64-embedded private, or unspecified. IP-literal hosts, non-443 ports, credentials in the URL and non-https schemes are refused before resolution. |
| DNS rebinding (public IP at check time, private IP at connect time) | Validation runs inside the socket's own `lookup` hook and the validated address is the one connected to — there is no second resolution between check and use. |
| Redirect to an internal host or another domain | Redirects are followed manually (max 3), each hop is re-validated, and only same-host https redirects are allowed. |
| Resource exhaustion (huge / slow responses) | 100 KB body cap (declared `Content-Length` and streamed bytes), 3 s overall timeout, per-IP token bucket (burst 10, 1 req / 6 s) on uncached lookups, bounded in-memory caches (1 000 entries). Results — including failures — are cached for 1 h. |
| Malformed or hostile TOML | Strict-subset parser: only top-level `ACCOUNTS` and `[DOCUMENTATION] ORG_NAME / ORG_URL` are read; line, string-length and account-count caps; non-G-strkey accounts dropped; non-https `ORG_URL` dropped. No `eval`, no general TOML library. |
| Name spoofing / homographs | Org name passes through `sanitizeDisplayText`. IDN domains are normalised to punycode for fetching; the badge tooltip shows both the Unicode and punycode forms when they differ. |
| Arbitrary-origin images | `ORG_LOGO` is **deliberately ignored** — logos are never loaded, so the CSP (`img-src 'self' data:`) is unchanged and no image proxy is needed. |
| Verification used as an authorization signal | Identity state is **display-only**. It is never sent to the relay, never gates accepting intents, registering, or any transaction. Tooltip copy says "not an endorsement". |

**Residual risks:** the rate limiter and cache are per server instance (not shared across serverless instances); a solver can serve different TOML to the proxy than to users (only affects its own badge); domain ownership proves control of the domain, not real-world identity.

**Related same-origin proxy:** `/api/account-status?address=` (registration wizard funding check) only calls the fixed Horizon URL for the configured network with a validated G-address, so it is not an SSRF vector; it exists so the browser CSP `connect-src` stays unchanged.

**Tests:** `src/lib/server/safeFetch.test.ts` (blocked ranges, mixed DNS answers, redirects, size/timeout caps, domain normalisation, token bucket), `src/app/api/verify-solver/route.test.ts`, `src/lib/stellarToml.test.ts`.

An address-adjacent free-text field (such as a future memo field) currently bypasses validation, but any future memo or label field must route through `sanitizeDisplayText` before display — this is the expected pattern established by this change.

**Tests:** `src/lib/textSafety.test.ts` — real Unicode attack fixtures for every bidi control (U+202A–U+202E, U+2066–U+2069), every zero-width character (U+200B–U+200D, U+FEFF, U+00AD), combined payloads, safe ASCII/non-Latin strings asserted unchanged.


## Rate limiting and the single SSRF guard

**Rate limits (per client IP, `src/lib/server/clientIp.ts`):** `/api/verify-solver` 10 burst, 1 / 6 s; `/api/federation` 5 burst, 1 / 10 s (DNS + outbound fetch to an arbitrary domain, so strictest); `/api/account-status` 30 burst, 1 / 2 s (single call to fixed Horizon). All return `429` with `Retry-After`. `x-forwarded-for` is trusted because Vercel sets it at the edge.

**Accepted risk — per-instance state:** `createTokenBucket` stores buckets in memory, so the effective burst is `capacity × warm instances`. The project provisions no shared store (no KV/Redis in `package.json`), so adding one is not justified yet; the algorithm is separated from storage (`RateLimitStore`) so a shared backend can be dropped in without changing call sites. Revisit if abuse is observed.

**Single SSRF guard:** `src/lib/server/safeFetch.ts` is the only sanctioned path for any server-side fetch to a non-fixed, user- or third-party-influenced host, and the only place a private-IP blocklist may live. `npm run check:single-ssrf-guard` (CI) fails if another one is introduced under `src/`.

**Empty-module guard:** `npm run check:no-empty-modules` (CI) fails on any tracked `src/**/*.{ts,tsx}` that is zero bytes or has no `export`. Known-empty files are listed, each with a `reason`, in `scripts/empty-modules-allowlist.json` (pending issues #61–#65 and sibling restorations); the list must shrink to zero.

## CSP `style-src 'unsafe-inline'` follow-up (2026-10-22)

`buildCsp` keeps `style-src 'self' 'unsafe-inline'` even when `script-src` is nonce-based. A nonce-based `style-src` is **not currently feasible**: Next.js inline critical CSS and runtime style injection do not carry the request nonce, so enforcing it would break styling and hydration. Blocking condition: inline critical CSS must be disabled (or Next.js must nonce its inline styles), which is out of scope here. Trigger to revisit: `CSP_REPORT_ONLY` data from `/api/csp-report` showing no inline-style violations, or a Next.js upgrade that nonces inline styles. The accepted risk is CSS-injection data exfiltration, which requires a separate HTML-injection bug to exploit.
