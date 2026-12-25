export interface BondValidationErrors {
  amount?: string;
  duration?: string;
  maturity?: string;
}

export interface BondValidationParams {
  amount: number;
  duration: number;
  maturity: number;
}

  if (trimmed.length === 0) {
    return { ok: false, error: "Amount is required." };
  }

  if (!AMOUNT_PATTERN.test(trimmed)) {
    return { ok: false, error: "Amount must be a decimal number with at most 7 decimal places." };
  }

export function validateBondParams(
  params: BondValidationParams,
  now: number = Date.now(),
): BondValidationErrors {
  const errors: BondValidationErrors = {};

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    errors.amount = "Amount must be a positive number";
  }

  if (!Number.isFinite(params.duration) || params.duration <= 0) {
    errors.duration = "Duration must be a positive number";
  }

if (!Number.isFinite(params.maturity) || params.maturity <= 0) {
    errors.maturity = "Maturity must be a positive timestamp";
  } else if (params.maturity <= now) {
    errors.maturity = "Maturity date must be in the future";
  }

  return errors;
  return { ok: true, amount: trimmed };
}

export function checkBondAmount(kind: BondOperationKind, input: string, state: BondState): BondAmountCheck {
  const amount = parseAmount(input);
  if (amount === null) return { error: "invalid", dropsBelowMinimum: false };
  // Reject NaN, Infinity and -Infinity before any range comparison.
  if (!Number.isFinite(Number(amount))) return { error: "invalid", dropsBelowMinimum: false };
  if (amount === ZERO) return { error: "zero", dropsBelowMinimum: false };
  if (amount < ZERO) return { error: "invalid", dropsBelowMinimum: false };
  if (kind === "top-up") {
    return { error: amount > (parseAmount(MAX_TOP_UP) ?? ZERO) ? "tooLarge" : null, dropsBelowMinimum: false };
  }
}
