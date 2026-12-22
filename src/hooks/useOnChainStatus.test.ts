import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { horizonProvider } from "@/lib/chain/horizon";
import { useOnChainStatus } from "./useOnChainStatus";

vi.mock("@/hooks/useConnectivity", () => ({ useConnectivity: () => ({ connectivity: "online" }) }));

describe("useOnChainStatus", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reports unknown and keeps polling after a failed lookup", async () => {
    const lookup = vi
      .spyOn(horizonProvider, "getTransaction")
      .mockRejectedValueOnce(new Error("Horizon returned malformed JSON"))
      .mockResolvedValue({ state: "confirmed", ledger: 7 });
    const { result } = renderHook(() => useOnChainStatus("b".repeat(64)));

    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.state).toBe("unknown");

    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(result.current.state).toBe("confirmed");
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
