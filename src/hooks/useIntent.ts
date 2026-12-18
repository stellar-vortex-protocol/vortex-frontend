"use client";

import useSWR from "swr";
import { apiFetch } from "@/lib/api";
import type { IntentDetail } from "@/lib/types";
import { parseIntentDetail } from "@/lib/generated/relay";

export const INTENT_RECEIPT_FIELDS = [
  "id",
  "status",
  "srcChain",
  "srcToken",
  "srcAmount",
  "dstToken",
  "dstAmount",
  "minOut",
  "solver",
  "dstAddress",
  "createdAt",
  "txHash",
] as const;

type UseIntentOptions = {
  projection?: "full" | "receipt";
};

const fullFetcher = (url: string) =>
  apiFetch<unknown>(url).then((d) => parseIntentDetail(d));

const receiptFetcher = (url: string) => apiFetch<IntentDetail>(url);

export function useIntent(id: string | null, options?: UseIntentOptions) {
  const projection = options?.projection ?? "full";
  const key = id
    ? `/intents/${encodeURIComponent(id)}${projection === "receipt" ? `?fields=${INTENT_RECEIPT_FIELDS.join(",")}` : ""}`
    : null;
  const fetcher = projection === "receipt" ? receiptFetcher : fullFetcher;
  const { data, error, isLoading } = useSWR<IntentDetail | null>(key, fetcher as any);

  return { intent: (data as IntentDetail | null) ?? null, isLoading, error };
}
