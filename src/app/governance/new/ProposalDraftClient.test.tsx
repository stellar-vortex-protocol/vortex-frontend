import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SAVE_ATTEMPTS } from "@/hooks/useLocalStorageDraft";
import { STORAGE_KEYS } from "@/lib/storage";
import { ProposalDraftClient } from "./ProposalDraftClient";

vi.mock("../ProposalPreviewCard", () => ({ ProposalPreviewCard: () => null }));

const KEY = STORAGE_KEYS.governanceProposalDraft.key;

/** Makes the first `times` draft writes throw; returns a counter of draft writes. */
function failDraftWrites(error: Error, times = Infinity) {
  const original = localStorage.setItem;
  let writes = 0;
  vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
    if (key === KEY && ++writes <= times) throw error;
    original(key, value);
  });
  return () => writes;
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(60_000));

describe("ProposalDraftClient autosave", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("attempts a rejected save once and reports the error", async () => {
    const writes = failDraftWrites(new DOMException("full", "QuotaExceededError"));
    render(<ProposalDraftClient />);
    await settle();
    expect(writes()).toBe(1);
    expect(screen.getByRole("alert")).toHaveTextContent("browser storage is full");
  });

  it("stops retrying a transient failure after the cap", async () => {
    const writes = failDraftWrites(new Error("disk busy"));
    render(<ProposalDraftClient />);
    await settle();
    expect(writes()).toBe(MAX_SAVE_ATTEMPTS);
    expect(screen.getByRole("alert")).toHaveTextContent("after several attempts");
  });

  it("recovers from a transient failure without showing an error", async () => {
    const writes = failDraftWrites(new Error("disk busy"), 1);
    render(<ProposalDraftClient />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Raise bond" } });
    await settle();
    expect(writes()).toBe(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toContain("Raise bond");
  });
});
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ProposalDraftClient from './ProposalDraftClient';
import { PROPOSAL_TITLE_MAX_LENGTH } from '@/lib/contractSpecs';

describe('ProposalDraftClient', () => {
  it('disables submission and announces the over-limit state when the title exceeds the contract limit', () => {

    const titleInput = screen.getByLabelText(/title/i);
    const overLimitTitle = 'a'.repeat(PROPOSAL_TITLE_MAX_LENGTH + 1);

    fireEvent.change(titleInput, { target: { value: overLimitTitle } });

    const submitButton = screen.getByRole('button', { name: /submit|preview/i });
    expect(submitButton).toBeDisabled();

    const remaining = PROPOSAL_TITLE_MAX_LENGTH - overLimitTitle.length;
    expect(
      screen.getByText(new RegExp(`${Math.abs(remaining)}\\s*(characters?\\s*)?over`, 'i')),
    ).toBeInTheDocument();
