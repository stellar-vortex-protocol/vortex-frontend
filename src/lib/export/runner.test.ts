import { describe, expect, it, vi } from "vitest";
import { handleExportMessage } from "./runner";
import type { ExportRequest } from "./protocol";

describe("handleExportMessage", () => {
  it("logs worker error with export kind and stage before surfacing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const posted: unknown[] = [];

    const badRequest = {
      type: "start",
      jobId: "job-1",
      items: [{ id: "1" }],
      options: {
        format: "csv",
        columns: null,
        meta: { network: "testnet", generatedAt: "2026-01-01T00:00:00Z" },
      },
    } as unknown as ExportRequest;

    await handleExportMessage(badRequest, new Set(), (msg) => posted.push(msg));

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [message, context] = errorSpy.mock.calls[0];
    expect(message).toContain("Export worker failed");
    expect(context).toMatchObject({ kind: "csv", stage: "serialize" });
    expect(context).toHaveProperty("error");

    // user-facing message must stay the same
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      type: "error",
      jobId: "job-1",
      message: expect.any(String),
    });
    // ensure we didn't leak data - only kind/stage/error in log
    expect(JSON.stringify(context)).not.toContain('"items"');

    errorSpy.mockRestore();
  });
});
