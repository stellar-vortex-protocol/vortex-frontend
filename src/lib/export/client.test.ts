import { beforeEach, describe, expect, it, vi } from "vitest";

const error = vi.fn();
vi.mock("@/lib/secureLogging", () => ({
  secureLogger: { error, info: vi.fn(), warn: vi.fn() },
}));

import { startExport } from "./client";

describe("startExport worker failure logging", () => {
  beforeEach(() => {
    error.mockReset();
  });

  it("logs a worker-level failure with the export id before surfacing the error", async () => {
    let worker: {
      postMessage: ReturnType<typeof vi.fn>;
      terminate: ReturnType<typeof vi.fn>;
      onmessage: ((e: { data: unknown }) => void) | null;
      onerror: ((e: { message?: string }) => void) | null;
      onmessageerror: ((e: { message?: string }) => void) | null;
    } | null = null;

    const workerFactory = () => {
      worker = {
        postMessage: vi.fn(),
        terminate: vi.fn(),
        onmessage: null,
        onerror: null,
        onmessageerror: null,
      };
      return worker;
    };

    const job = startExport([], { format: "csv" } as never, vi.fn(), workerFactory as never);
    // Simulate a worker crash (no protocol message, just onerror).
    worker!.onerror!({ message: "boom" });

    await expect(job.promise).rejects.toThrow("boom");
    expect(error).toHaveBeenCalledTimes(1);
    const [msg, ctx] = error.mock.calls[0] as [string, { jobId: string; message: string }];
    expect(msg).toBe("Export worker failed");
    expect(ctx).toMatchObject({ message: "boom" });
    expect(typeof ctx.jobId).toBe("string");
    expect(ctx.jobId.length).toBeGreaterThan(0);
  });
});
