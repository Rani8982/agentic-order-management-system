import type { Role } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      /** Populated by requireAuth from a verified JWT. */
      user?: { id: string; email: string; role: Role };
      /** Populated by the validate() middleware. */
      validated?: { body?: unknown; query?: unknown; params?: unknown };
      /** Correlation id attached to every request and echoed in error responses. */
      requestId?: string;
    }
  }
}

export {};
