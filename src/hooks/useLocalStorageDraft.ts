/**
 * useLocalStorageDraft
 *
 * Provides debounced persistence of an arbitrary draft value via the storage facade,
 * with TTL-based expiry and a wallet-address guard so stale drafts from a
 * different wallet are never silently restored.
 *
 * Usage:
 *   const [draft, setDraft, clearDraft, saveError] = useLocalStorageDraft<MyDraft>(
 *     "solver-registration",
 *     connectedWalletAddress ?? null,
 *   );
 *
 * Behaviour:
 * - Reads on mount; returns null when the key is absent, the TTL has elapsed,
 *   or the stored wallet address doesn't match the current one.
 * - Writes are debounced (default 500 ms) to avoid thrashing localStorage on
 *   every keystroke.
 * - A failed write is retried only when the failure may be transient, up to
 *   `MAX_SAVE_ATTEMPTS` in total. `saveError` holds the reason once the hook has
 *   given up, and is reset by the next successful save or `clearDraft()`.
 * - `clearDraft()` removes the entry immediately (no debounce).
 * - When the wallet address changes mid-draft, the previous wallet's entry is
 *   flushed synchronously and the hook re-reads for the new wallet, so drafts
 *   are never lost or leaked across wallets.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isTransientWriteError,
  storage,
  type StorageWriteError,
  type StorageWriteResult,
} from "@/lib/storage";

const DEFAULT_DEBOUNCE_MS = 500;
/** Total writes tried per save, including the first. */
export const MAX_SAVE_ATTEMPTS = 3;
export const SAVE_RETRY_DELAY_MS = 1000;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

type StoredEntry<T> = {
  value: T;
  savedAt: number;
  walletAddress: string | null;
};

function writeEntry<T>(key: string, value: T, walletAddress: string | null): StorageWriteResult {
  const entry: StoredEntry<T> = { value, savedAt: Date.now(), walletAddress };
  return storage.trySetJSON(key, entry);
}

function loadDraft<T>(key: string, walletAddress: string | null, ttlMs: number): T | null {
  if (typeof window === "undefined") return null;
  const entry = storage.getJSON<StoredEntry<T>>(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > ttlMs) {
    storage.removeItem(key);
    return null;
  }
  if (entry.walletAddress !== walletAddress) {
    storage.removeItem(key);
    return null;
  }
  return entry.value;
}

export function useLocalStorageDraft<T>(
  key: string,
  walletAddress: string | null,
  options?: { debounceMs?: number; ttlMs?: number },
): [T | null, (value: T) => void, () => void, StorageWriteError | null] {
  const debounceMs = options?.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;

  // Read on mount — return null for absent, expired, or wrong-wallet entries.
  const [draft, setDraftState] = useState<T | null>(() =>
    loadDraft<T>(key, walletAddress, ttlMs),
  );

  const [saveError, setSaveError] = useState<StorageWriteError | null>(null);

  // Keep a stable ref to the latest wallet address so the debounced write
  // always uses the current value (avoids stale closure issues).
  const walletRef = useRef(walletAddress);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef<T | null>(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Flush any pending debounced write immediately (used on wallet switch and
  // unmount so in-flight edits are not dropped).
  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      if (draftRef.current !== null) {
        writeEntry(key, draftRef.current, walletRef.current);
      }
    }
  }, [key]);

  // Handle wallet switching mid-draft: persist the outgoing wallet's draft,
  // then re-read the entry for the incoming wallet.
  useEffect(() => {
    if (walletRef.current === walletAddress) return;
    flush();
    walletRef.current = walletAddress;
    setDraftState(loadDraft<T>(key, walletAddress, ttlMs));
  }, [walletAddress, key, ttlMs, flush]);

  const setDraft = useCallback(
    (value: T) => {
      setDraftState(value);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      const save = (attempt: number) => {
        timerRef.current = null;
        const result = writeEntry(key, value, walletRef.current);
        if (result.ok) {
          setSaveError(null);
        } else if (isTransientWriteError(result.reason) && attempt < MAX_SAVE_ATTEMPTS) {
          timerRef.current = setTimeout(() => save(attempt + 1), SAVE_RETRY_DELAY_MS);
        } else {
          setSaveError(result.reason);
        }
      };
      timerRef.current = setTimeout(() => save(1), debounceMs);
    },
    [key, debounceMs],
  );

  const clearDraft = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setDraftState(null);
    setSaveError(null);
    storage.removeItem(key);
  }, [key]);

  // Flush any pending debounced write on unmount.
  useEffect(() => {
    return () => {
      flush();
    };
  }, [flush]);

  return [draft, setDraft, clearDraft, saveError];
}
