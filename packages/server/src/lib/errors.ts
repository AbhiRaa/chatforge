/** Operational error with HTTP status code and machine-readable error code. */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;

    // Restore prototype chain (needed when extending builtins in TS)
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown inside `emitContactFormPrompt`'s atomic claim when another concurrent
 * caller already won the race (updateMany returned count === 0). Caught
 * silently at the top of `emitContactFormPrompt` and surfaced as a `null`
 * return to the caller — no log spam, no user-visible fallout.
 *
 * Distinguished from `FormEmitError` so callers don't accidentally fall back
 * to the plain-text handoff path on a race that the winning writer has
 * already handled.
 */
export class FormAlreadyShownError extends Error {
  constructor() {
    super('Contact form already shown for this conversation');
    this.name = 'FormAlreadyShownError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when the transaction that inserts the form prompt row + merges
 * conversation metadata fails for any non-race reason (DB hiccup, constraint
 * violation, connection drop). Callers at handoff Sites 1/3/4 catch this and
 * fall back to the existing plain-text handoff message so the visitor still
 * sees a response — the alternative is a phantom form row with no state
 * invariant or silent handoff drop.
 */
export class FormEmitError extends Error {
  public readonly cause: unknown;

  constructor(message: string, options?: { cause: unknown }) {
    super(message);
    this.name = 'FormEmitError';
    this.cause = options?.cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
