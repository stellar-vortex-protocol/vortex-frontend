import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ProposalDraftClient from './ProposalDraftClient';
import { PROPOSAL_TITLE_MAX_LENGTH } from '@/lib/contractSpecs';

describe('ProposalDraftClient', () => {
  it('disables submission and announces the over-limit state when the title exceeds the contract limit', () => {
    render(<ProposalDraftClient />);

    const titleInput = screen.getByLabelText(/title/i);
    const overLimitTitle = 'a'.repeat(PROPOSAL_TITLE_MAX_LENGTH + 1);

    fireEvent.change(titleInput, { target: { value: overLimitTitle } });

    const submitButton = screen.getByRole('button', { name: /submit|preview/i });
    expect(submitButton).toBeDisabled();

    const remaining = PROPOSAL_TITLE_MAX_LENGTH - overLimitTitle.length;
    expect(
      screen.getByText(new RegExp(`${Math.abs(remaining)}\\s*(characters?\\s*)?over`, 'i')),
    ).toBeInTheDocument();
  });
});