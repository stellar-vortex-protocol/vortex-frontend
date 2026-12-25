# Persisted State

This page explains how persisted state works in the app and how to store it safely.

## Overview

Persisted state is any data that must survive a page reload or a new session — for example, the selected wallet, user preferences, or cached feature flags. Persisted values are written to browser storage and rehydrated on startup.

## Storage facade and `STORAGE_KEYS`

Direct access to `localStorage` or `sessionStorage` is **lint-enforced** and will fail CI. All persisted state must go through the `storage` facade in [`src/lib/storage.ts`](../src/lib/storage.ts), and every key must be registered in `STORAGE_KEYS` in that same module.

Why:

- Keys are centralized so they can be audited, versioned, and migrated.
- The facade handles serialization, namespacing, and safe access (e.g. SSR / private-mode guards).
- The lint rule in [`.eslintrc.json`](../.eslintrc.json) (`no-restricted-globals` / `no-restricted-properties`) rejects direct `localStorage` / `sessionStorage` calls with a message pointing back to the facade.

### Correct pattern

1. Register the key in `STORAGE_KEYS` in `src/lib/storage.ts` (do not duplicate the module here — see the file for the full list).
2. Read and write through the `storage` facade.

```ts
import { STORAGE_KEYS, storage } from "@/lib/storage";

// Write
storage.set(STORAGE_KEYS.selectedWallet, walletId);

// Read
const walletId = storage.get<string>(STORAGE_KEYS.selectedWallet);
```

### Write errors

The facade never throws. `setItem` / `setJSON` return `false` on failure; `trySetItem` / `trySetJSON` also return a `reason`:

| Reason | Cause | Retry? |
| --- | --- | --- |
| `quota` | Browser storage is full | No |
| `unavailable` | Storage is blocked or missing | No |
| `invalid` | The value cannot be serialised | No |
| `unknown` | Any other failure | Yes, with a cap |

`useLocalStorageDraft` follows this contract: it makes at most three attempts for `unknown`, one for everything else, then exposes the reason as `saveError`.

### What fails lint

```ts
// ❌ Rejected by the lint rule — use the storage facade instead.
localStorage.setItem("selectedWallet", walletId);
window.sessionStorage.getItem("selectedWallet");
```

## Adding a new key

When you need to persist a new value, follow these steps:

1. **Register the key** in `STORAGE_KEYS` in [`src/lib/storage.ts`](../src/lib/storage.ts):

   ```ts
   export const STORAGE_KEYS = {
     // ...existing keys
     myNewKey: "myNewKey",
   } as const;
   ```

2. **Use the `storage` facade** instead of touching `localStorage` / `sessionStorage` directly:

   ```ts
   import { STORAGE_KEYS, storage } from "@/lib/storage";

   storage.set(STORAGE_KEYS.myNewKey, value);
   const value = storage.get<MyType>(STORAGE_KEYS.myNewKey);
   ```

3. **Run the lint check** to confirm no direct storage access slipped in. The `no-restricted-globals` / `no-restricted-properties` rules in [`.eslintrc.json`](../.eslintrc.json) are what fail when `localStorage` or `sessionStorage` is used directly:

   ```
   npm run lint
   ```

   If lint fails with a restricted-global/property error, it means a key was accessed without going through `STORAGE_KEYS` and the `storage` facade.

For the data-handling and privacy rules that apply to any persisted value, see [`docs/privacy-and-local-data.md`](./privacy-and-local-data.md).
