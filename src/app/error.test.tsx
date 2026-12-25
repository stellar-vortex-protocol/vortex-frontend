import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RouteError from "./error";

const nav = vi.hoisted(() => ({ pathname: "/explore" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
vi.mock("@/components/Nav", () => ({ Nav: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));

const makeError = (digest?: string): Error & { digest?: string } =>
  Object.assign(new Error("db password leaked"), digest ? { digest } : {});

describe("root error boundary", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    nav.pathname = "/explore";
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    consoleError.mockRestore();
  });

  it("shows the digest and path, and never the error message", () => {
    render(<RouteError error={makeError("2338113645")} reset={() => {}} />);

    expect(screen.getByText("Reference: 2338113645 · Page: /explore")).toBeInTheDocument();
    expect(screen.getByText(/We hit an unexpected error/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("db password leaked");
  });

  it("shows only the path when there is no digest", () => {
    render(<RouteError error={makeError()} reset={() => {}} />);
    expect(screen.getByText("Page: /explore")).toBeInTheDocument();
  });

  it("logs each error once with the path and digest", () => {
    const error = makeError("2338113645");
    const ui = () => (
      <StrictMode>
        <RouteError error={error} reset={() => {}} />
      </StrictMode>
    );
    const { rerender } = render(ui());
    nav.pathname = "/solve";
    rerender(ui());

    expect(consoleError).toHaveBeenCalledTimes(1);
    const [message, data] = consoleError.mock.calls[0] as [string, string];
    expect(message).toBe("Route error boundary caught an error");
    expect(JSON.parse(data)).toMatchObject({
      pathname: "/explore",
      digest: "2338113645",
      error: { message: "db password leaked" },
    });
  });

  it("retries through reset", () => {
    const reset = vi.fn();
    render(<RouteError error={makeError()} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
