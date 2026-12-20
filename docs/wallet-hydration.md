# Wallet Hydration Flow

How a previously-connected wallet session is restored on page load — and,
importantly, when it deliberately isn't. The nuance here isn't visible from the
UI: a returning user who has opted in just sees the wallet already connected,
while everyone else sees the "Connect" button with no explanation for why they
were logged out.

Relevant files: [`src/store/wallet.ts`](../src/store/wallet.ts) (`hydrate`) and
[`src/components/WalletHydrator.tsx`](../src/components/WalletHydrator.tsx).
For the adapter surface used below (`isConnected`, `isAllowed`, `getPublicKey`,
`getNetwork`, `connect`), see [Wallet Adapters](./wallet-adapters.md).

## The flow

1. [`WalletHydrator`](../src/components/WalletHydrator.tsx) is mounted once in
   [`src/app/layout.tsx`](../src/app/layout.tsx). On first client paint (`useEffect`
   with an empty dependency array), it fires `useWalletStore.getState().hydrate()`
   and renders nothing.
2. `useWalletStore` is a Zustand store wrapped in `persist` (see
   [`src/store/wallet.ts`](../src/store/wallet.ts)), backed by `localStorage`
   under the key `vortex-wallet`. Only the `PersistedWalletState` slice is
   persisted (see [Persisted shape](#persisted-shape)) — so by the time
   `hydrate()` runs, the store has already been rehydrated from `localStorage`
   with whatever was last persisted, provided it passed validation.
3. `hydrate()` (in [`src/store/wallet.ts`](../src/store/wallet.ts)) then decides
   whether that persisted state should be restored:

   - Returns immediately if the rehydrated state isn't connected.
   - Returns immediately if the persisted opt-in flag is absent or `false` —
     hydration is gated on the user having explicitly opted in to automatic
     reconnect. No Freighter calls are made in this case.
   - Otherwise asks the wallet (via `walletAdapter`, see
     [`src/lib/wallet`](../src/lib/wallet/index.ts)) whether it is reachable
     and still allows this site, then re-reads the account and network from the
     wallet. See the [transition table](#state-transitions) for every outcome.

All wallet access in the store goes through `walletAdapter` (currently the
Freighter adapter); the store never imports `@stellar/freighter-api` directly.

## When it restores

Only when **all** of the following hold:

- The user has explicitly opted in to automatic reconnect (the persisted
  opt-in flag is `true`).
- `localStorage` says the app was last in a connected state (`isConnected: true`
  from the persisted snapshot).
- The Freighter extension is installed and reachable (`walletAdapter.isConnected()`).
- The extension still recognizes this site as **allowed**
  (`walletAdapter.isAllowed()`) — i.e. the user hasn't revoked the site's access
  in the extension since the last visit.

If all of these hold, it re-fetches the current `address` and `network` directly
from Freighter (not from `localStorage`) and confirms `isConnected: true`. This
means the restored session always reflects the extension's current account/network,
even if the user switched accounts in Freighter since the last visit.

## When it deliberately doesn't

- **The opt-in flag is absent or `false`** — `hydrate()` returns immediately and
  no Freighter calls are made. This is the default for users who never opted in,
  and for anyone who has turned the opt-in off.
- **Nothing was persisted as connected** (`isConnected` was already `false`) —
  `hydrate()` returns immediately, no Freighter calls are made at all.
- **The extension is locked, uninstalled, or unreachable** — `isAppConnected` is
  `false`, so `allowed` short-circuits to `false` and the stale session is
  cleared.
- **The site's access was revoked** — `isAppConnected` is `true` but
  `isAllowed()` is `false` (the user removed this site from Freighter's allowed
  list). The persisted session is cleared rather than restored.
- **Any Freighter call throws** — e.g. the extension API rejects — the `catch`
  clears the session rather than leaving it in an inconsistent state.

Crucially, `hydrate()` **never calls `walletAdapter.connect()`** (Freighter's
`requestAccess()`), which is
the only call that pops the Freighter approval UI. That call only happens in
`connect()` (user-initiated, via
[`ConnectWalletButton`](../src/components/ConnectWalletButton.tsx)). Hydration is
strictly a read of already-granted access — if the extension would need to
prompt the user, hydration clears the session instead of prompting silently on
page load. This is the same contract the adapter documents in
[Wallet Adapters → Reconnect vs. connect](./wallet-adapters.md#reconnect-vs-connect),
and the behaviour exercised by `e2e/fixtures/wallet.ts`.

## Turning the opt-in off

Automatic reconnect is opt-in: the persisted flag is only set when the user
explicitly enables it. To turn it off, the user disables the automatic-reconnect
option in the wallet UI (or disconnects the wallet, which clears the persisted
session). Once the flag is `false` or absent, subsequent page loads skip
hydration entirely and the user must connect manually via
[`ConnectWalletButton`](../src/components/ConnectWalletButton.tsx).

## Multi-tab reconciliation (#302)

`useWalletStore` persists to `localStorage` under `PERSIST_KEY` (`vortex-wallet`).
The browser's `storage` event fires in **every other same-origin tab** whenever
one tab writes that key, so [`WalletHydrator`](../src/components/WalletHydrator.tsx)
also registers a `storage` listener (once, alongside the mount-time `hydrate()`).

When another tab changes the persisted wallet slice, the listener parses the new
value and calls `useWalletStore.getState().syncFromStorage(persisted)`:

- **Already in sync** (`isConnected` and `address` match this tab) — no-op. This
  is what prevents a reconciliation loop: a tab's own reconciling write lands in
  the other tabs as a `storage` event, but by then every tab already agrees, so
  nothing further is written.
- **Another tab disconnected** (`persisted.isConnected === false`) — trusted
  directly; this tab clears its wallet state. A user-initiated disconnect is
  authoritative and there's nothing to re-verify.
- **Another tab connected or switched account** — the new address is adopted
  optimistically and then `hydrate()` re-confirms it against the extension
  (`isConnected` / `isAllowed` / `getPublicKey`), so a tab never trusts an
  account it can't verify.

The `storage` event never fires in the tab that made the change, so the
originating tab keeps the correct state from its own `set()` and is unaffected.

## Wallet error kinds (#417)

Every adapter rejects with a `WalletError` (`src/lib/wallet/errors.ts`), and
the store exposes the failure as `errorKind` plus a derived i18n `errorKey`
(`wallet.error.<kind>`). Raw extension text is kept only on `WalletError.cause`
and logged through `secureLogger`; it never reaches the UI. `normalizeWalletError`
accepts thrown strings (freighter-api <= 2.x), thrown `Error`s and `{ error }`
result objects (>= 3.x); a call that doesn't settle within `WALLET_TIMEOUT_MS`
becomes `timeout`, and a method missing from the installed API becomes
`unsupported-method`.

| Kind | Typical cause | Recovery UI in `ConnectWalletButton` |
| --- | --- | --- |
| `not-installed` | `isConnected()` is false; no extension (incl. mobile) | Install link for the detected browser (Chrome/Edge store, Firefox add-ons, else freighter.app) |
| `locked` | Extension is locked / user not logged in | "I've unlocked it — retry" button |
| `user-rejected` | User declined access or a signature | "Retry Connection" button |
| `wrong-network` | Extension reports a different network | Instructions to switch to `NEXT_PUBLIC_NETWORK` (a connected wallet on the wrong network sets `networkMismatch` instead) |
| `unsupported-method` | Installed Freighter lacks the API method | Update Freighter, then retry |
| `timeout` | Extension never responded | "Retry Connection" button |
| `unknown` | Anything unmatched | "Retry Connection" button |

Guidance is rendered in a `role="alert"` element with copy from
`wallet.error.<kind>` and `wallet.errorHint.<kind>` (en/es). Hooks branch on
`kind`: `classifySwapError` maps `user-rejected` to its `user-rejected`
category and `timeout` to `network`, with no message-substring matching.

## Persisted shape

`PersistedWalletState` in [`src/store/wallet.ts`](../src/store/wallet.ts) is the
single definition of what is written to `localStorage`; `partialize` writes
exactly these fields and `isValidPersistedState` (used as the persist `merge`
guard) accepts exactly this shape:

| Field | Type | Notes |
|---|---|---|
| `address` | `string \| null` | Must be a valid Stellar public key when set |
| `lastKnownAddress` | `string \| null` | Must be a valid Stellar public key when set; survives disconnects so the UI can offer "Reconnect G..." |
| `network` | `string \| null` | As reported by the wallet, e.g. `TESTNET` |
| `isConnected` | `boolean` | Required |
| `autoReconnect` | `boolean` | Opt-in flag gating hydration; absent/false means no automatic reconnect |

A payload that doesn't match (corrupted or hand-edited) is discarded and the
store falls back to its initial disconnected state.
