import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Dialog } from "./Dialog";

function Harness({ autoFocus = false, removeTrigger = false }: { autoFocus?: boolean; removeTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!(removeTrigger && open) && (
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} aria-label="Test dialog">
        <input aria-label="Amount" autoFocus={autoFocus} />
        <button type="button" onClick={() => setOpen(false)}>
          Close
        </button>
      </Dialog>
    </>
  );
}

function openFromTrigger() {
  const trigger = screen.getByRole("button", { name: "Open" });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Test dialog" })).toContainElement(
    document.activeElement as HTMLElement,
  );
  return trigger;
}

describe("Dialog focus restoration", () => {
  it.each([false, true])("returns focus to the trigger on Escape (autoFocus child: %s)", (autoFocus) => {
    render(<Harness autoFocus={autoFocus} />);
    const trigger = openFromTrigger();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it.each([false, true])("returns focus to the trigger via the close button (autoFocus child: %s)", (autoFocus) => {
    render(<Harness autoFocus={autoFocus} />);
    const trigger = openFromTrigger();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("falls back to the body when the trigger is gone", () => {
    render(<Harness removeTrigger />);
    openFromTrigger();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});
