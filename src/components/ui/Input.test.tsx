import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Input } from "./Input";

afterEach(cleanup);

describe("Input", () => {
  it("links and announces its error", () => {
    render(<Input aria-label="Address" error="Bad address" />);
    const input = screen.getByRole("textbox");
    const alert = screen.getByRole("alert");

    expect(alert).toHaveTextContent("Bad address");
    expect(alert.id).not.toBe("");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", alert.id);
  });

  it("keeps the caller's description alongside the error", () => {
    render(<Input id="addr" aria-label="Address" aria-describedby="help" error="Bad address" />);
    expect(screen.getByRole("textbox")).toHaveAttribute("aria-describedby", "addr-error help");
  });

  it("adds no error attributes when valid", () => {
    render(<Input aria-label="Address" aria-describedby="help" />);
    const input = screen.getByRole("textbox");
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveAttribute("aria-describedby", "help");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
