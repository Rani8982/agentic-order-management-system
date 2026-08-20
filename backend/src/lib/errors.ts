/**
 * Application errors carry an HTTP status and a stable machine-readable code.
 * Anything thrown that is NOT an AppError is treated as an unexpected 500 and
 * its message is never leaked to the client (see middleware/errorHandler.ts).
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, statusCode: number, code: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: unknown) {
    super(message, 400, 'BAD_REQUEST', details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: unknown) {
    super(message, 422, 'VALIDATION_ERROR', details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(resource = 'Resource') {
    super(`${resource} not found`, 404, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', details?: unknown) {
    super(message, 409, 'CONFLICT', details);
  }
}

/** Raised when an order would take stock below zero. */
export class InsufficientStockError extends AppError {
  constructor(productName: string, requested: number, available: number) {
    super(
      `Insufficient stock for "${productName}": requested ${requested}, only ${available} available`,
      409,
      'INSUFFICIENT_STOCK',
      { productName, requested, available },
    );
  }
}

/** Raised when a status transition is not allowed by the order state machine. */
export class InvalidStatusTransitionError extends AppError {
  constructor(from: string, to: string) {
    super(`Cannot change order status from ${from} to ${to}`, 409, 'INVALID_STATUS_TRANSITION', {
      from,
      to,
    });
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests, please slow down') {
    super(message, 429, 'RATE_LIMITED');
  }
}

/** The upstream LLM provider failed. Callers should degrade gracefully. */
export class AgentProviderError extends AppError {
  constructor(message = 'The AI assistant is temporarily unavailable', details?: unknown) {
    super(message, 503, 'AGENT_UNAVAILABLE', details);
  }
}
