"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocalStorageDraft } from "@/hooks/useLocalStorageDraft";
import type { GovernanceProposal } from "@/lib/governanceStore";
import type { MessageKey } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n/I18nProvider";
import { STORAGE_KEYS, type StorageWriteError } from "@/lib/storage";
import { sanitizeText } from "@/lib/textSafety";
import { PROPOSAL_TITLE_MAX_LENGTH } from "@/lib/contractSpecs";
import { ProposalPreviewCard } from "../ProposalPreviewCard";

type Draft = {
  title: string;
  description: string;
  category: string;
  includeBondChange: boolean;
  currentBond: string;
  proposedBond: string;
};

const EMPTY_DRAFT: Draft = {
  title: "",
  description: "",
  category: "Protocol Parameters",
  includeBondChange: false,
  currentBond: "",
  proposedBond: "",
};

const SAVE_ERROR_KEYS: Record<StorageWriteError, MessageKey> = {
  quota: "governance.draft.saveError.quota",
  unavailable: "governance.draft.saveError.unavailable",
  invalid: "governance.draft.saveError.invalid",
  unknown: "governance.draft.saveError.unknown",
};

export function ProposalDraftClient() {
  const { t } = useTranslation();
  const [savedDraft, saveDraft, clearDraft, saveError] = useLocalStorageDraft<Draft>(
    STORAGE_KEYS.governanceProposalDraft.key,
    null,
  );
  const [draft, setDraft] = useState<Draft>(savedDraft ?? EMPTY_DRAFT);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveAttempt = useRef(0);

  const persistDraft = useCallback(
    async (value: Draft) => {
      const attempt = ++saveAttempt.current;
      setSaving(true);
      setSaveError(null);
      setSaved(false);
      try {
        await saveDraft(value);
        if (attempt !== saveAttempt.current) return;
        setSaved(true);
      } catch {
        if (attempt !== saveAttempt.current) return;
        setSaveError("We couldn't save your draft on this device. Your text is still here — try saving again.");
      } finally {
        if (attempt === saveAttempt.current) setSaving(false);
      }
    },
    [saveDraft],
  );

  useEffect(() => {
    void persistDraft(draft);
  }, [draft, persistDraft]);

  const proposal = useMemo<GovernanceProposal>(() => {
    const now = new Date();
    const deadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const currentValue = Number(draft.currentBond);
    const proposedValue = Number(draft.proposedBond);
    return {
      id: "DRAFT",
      title: sanitizeText(draft.title),
      description: sanitizeText(draft.description),
      category: sanitizeText(draft.category),
      proposer: "Connected wallet",
      status: "active",
      votesFor: 0,
      votesAgainst: 0,
      createdAt: now.toISOString(),
      deadline: deadline.toISOString(),
      ...(draft.includeBondChange && Number.isFinite(currentValue) && Number.isFinite(proposedValue)
        ? { parameterChange: { parameter: "minSolverBondUsd", currentValue, proposedValue } }
        : {}),
    };
  }, [draft]);

  const titleLength = draft.title.length;
  const titleRemaining = PROPOSAL_TITLE_MAX_LENGTH - titleLength;
  const titleTooLong = titleLength > PROPOSAL_TITLE_MAX_LENGTH;

  const valid = proposal.title.length > 0 && !titleTooLong && proposal.description.length > 0 && proposal.category.length > 0
    && (!draft.includeBondChange || (Number(draft.currentBond) >= 0 && Number(draft.proposedBond) >= 0));

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setPreviewing(false);
  }

  const saveErrorMessage = saveError && (
    <p role="alert" className="text-xs text-red-400">{t(SAVE_ERROR_KEYS[saveError])}</p>
  );

  if (previewing) {
    return (
      <div className="space-y-5">
        <ProposalPreviewCard proposal={proposal} />
        <div className="flex flex-wrap gap-3">
          <button type="button" className="rounded-lg border border-vx-border px-4 py-2 text-sm text-vx-text" onClick={() => setPreviewing(false)}>
            Edit draft
          </button>
          <button type="button" disabled className="rounded-lg bg-vx-sage px-4 py-2 text-sm font-semibold text-vx-ink opacity-50">
            Sign and submit
          </button>
        </div>
        <p role="status" className="text-xs text-vx-muted">
On-chain proposal submission is not available yet.{" "}
          {saveError
            ? "Your draft could not be saved on this device."
            : "Your draft remains saved on this device."}
        </p>
        {saveErrorMessage}
      </div>
    );
  }

  return (
    <form className="card space-y-5 p-5 sm:p-6" onSubmit={(event) => { event.preventDefault(); if (valid) setPreviewing(true); }}>
      <label className="block space-y-2 text-sm text-vx-text">
        <span className="font-semibold">Title</span>
        <input
          required
          value={draft.title}
          onChange={(event) => update("title", event.target.value)}
          aria-describedby="proposal-title-count"
          aria-invalid={titleTooLong}
          className="w-full rounded-lg border border-vx-border bg-vx-surface px-3 py-2"
        />
        <span
          id="proposal-title-count"
          role="status"
          aria-live="polite"
          className={`block text-xs ${titleTooLong ? "text-vx-danger" : "text-vx-muted"}`}
        >
          {titleTooLong
            ? `${Math.abs(titleRemaining)} character${Math.abs(titleRemaining) === 1 ? "" : "s"} over the ${PROPOSAL_TITLE_MAX_LENGTH} character limit`
            : `${titleRemaining} character${titleRemaining === 1 ? "" : "s"} remaining (max ${PROPOSAL_TITLE_MAX_LENGTH})`}
        </span>
      </label>
      <label className="block space-y-2 text-sm text-vx-text">
        <span className="font-semibold">Description</span>
        <textarea required rows={6} value={draft.description} onChange={(event) => update("description", event.target.value)} className="w-full rounded-lg border border-vx-border bg-vx-surface px-3 py-2" />
      </label>
      <label className="block space-y-2 text-sm text-vx-text">
        <span className="font-semibold">Category</span>
        <input required value={draft.category} onChange={(event) => update("category", event.target.value)} className="w-full rounded-lg border border-vx-border bg-vx-surface px-3 py-2" />
      </label>
      <label className="flex items-center gap-2 text-sm text-vx-text">
        <input type="checkbox" checked={draft.includeBondChange} onChange={(event) => update("includeBondChange", event.target.checked)} />
        Change the minimum solver bond
      </label>
      {draft.includeBondChange && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm text-vx-text"><span>Current bond (USD)</span><input type="number" min="0" required value={draft.currentBond} onChange={(event) => update("currentBond", event.target.value)} className="w-full rounded-lg border border-vx-border bg-vx-surface px-3 py-2" /></label>
          <label className="space-y-2 text-sm text-vx-text"><span>Proposed bond (USD)</span><input type="number" min="0" required value={draft.proposedBond} onChange={(event) => update("proposedBond", event.target.value)} className="w-full rounded-lg border border-vx-border bg-vx-surface px-3 py-2" /></label>
        </div>
      )}
      {saveErrorMessage}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={!valid} className="rounded-lg bg-vx-sage px-4 py-2 text-sm font-semibold text-vx-ink disabled:opacity-50">Preview proposal</button>
        <button type="button" className="rounded-lg border border-vx-border px-4 py-2 text-sm text-vx-muted" onClick={() => { setDraft(EMPTY_DRAFT); clearDraft(); }}>Clear draft</button>
      </div>
      {saveError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-vx-border px-3 py-2 text-xs text-vx-text">
          <span>{saveError}</span>
          <button
            type="button"
            className="rounded-lg border border-vx-border px-3 py-1 text-xs font-semibold text-vx-text"
            onClick={() => void persistDraft(draft)}
          >
            Retry save
          </button>
        </div>
      ) : saved && !saving ? (
        <p role="status" className="text-xs text-vx-muted">Draft saved on this device.</p>
      ) : null}
    </form>
  );
}
