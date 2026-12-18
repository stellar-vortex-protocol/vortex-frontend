import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const useSWRMock = vi.fn(() => ({ data: null, error: undefined, isLoading: false }));
vi.mock("swr", () => ({ default: (...args: unknown[]) => useSWRMock(...args) }));

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/generated/relay", () => ({ parseIntentDetail: (v: unknown) => v }));

import { useIntent, INTENT_RECEIPT_FIELDS } from "./useIntent";

describe("useIntent receipt projection", () => {
  it("requests only receipt fields (not the full record)", () => {
    useSWRMock.mockClear();
    renderHook(() => useIntent("intent-123", { projection: "receipt" }));

    const key = useSWRMock.mock.calls[0]?.[0] as string;
    expect(key).toContain("/intents/intent-123");
    expect(key).toContain("fields=");

    const fields = new URL(`https://example.test${key}`).searchParams.get("fields") ?? "";
    const requested = fields.split(",").filter(Boolean);
    expect(requested).toEqual([...INTENT_RECEIPT_FIELDS]);
    expect(key).not.toBe("/intents/intent-123");
  });
});
