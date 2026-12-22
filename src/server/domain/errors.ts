export type TwiggyErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "RESTAURANT_CLOSED"
  | "CART_RESTAURANT_CONFLICT"
  | "CART_EMPTY"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_REUSED"
  | "CONFIRMATION_CART_CHANGED"
  | "HIGH_VALUE_ACK_REQUIRED"
  | "ORDER_CANNOT_CANCEL";

export class TwiggyError extends Error {
  readonly code: TwiggyErrorCode;
  readonly status: number;
  readonly hint: string;
  readonly details?: Record<string, unknown>;

  constructor(
    code: TwiggyErrorCode,
    message: string,
    options: {
      status?: number;
      hint: string;
      details?: Record<string, unknown>;
    },
  ) {
    super(message);
    this.name = "TwiggyError";
    this.code = code;
    this.status = options.status ?? 400;
    this.hint = options.hint;
    this.details = options.details;
  }

  toPayload() {
    return {
      error: {
        code: this.code,
        message: this.message,
        hint: this.hint,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function isTwiggyError(err: unknown): err is TwiggyError {
  return err instanceof TwiggyError;
}
