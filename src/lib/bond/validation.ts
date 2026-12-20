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
}
