const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000').replace(/\/$/, '');

const TOKEN_KEY = 'smartcart.token';

/**
 * The bearer token lives in localStorage.
 *
 * Trade-off, stated plainly: localStorage is readable by any script on the
 * page, so an XSS bug becomes token theft. An httpOnly cookie removes that
 * risk but needs SameSite=None plus CSRF protection to work across the
 * Vercel/Render origin split. For this project the simpler option is the right
 * call; a production build should revisit it.
 */
export const tokenStore = {
  get: (): string | null => localStorage.getItem(TOKEN_KEY),
  set: (token: string): void => localStorage.setItem(TOKEN_KEY, token),
  clear: (): void => localStorage.removeItem(TOKEN_KEY),
};

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

/** Carries the server's error envelope so callers can branch on `code`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }

  /** Field-level messages from the zod validation middleware, if any. */
  get fieldErrors(): { field: string; message: string }[] {
    return Array.isArray(this.details)
      ? (this.details as { field: string; message: string }[])
      : [];
  }
}

/** Called when the server rejects our token, so the app can log itself out. */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Skip the Authorization header (used by login and register). */
  anonymous?: boolean;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, anonymous = false } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const token = tokenStore.get();
  if (!anonymous && token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;

    // Network-level failure: server down, CORS blocked, or offline.
    throw new ApiError(0, {
      code: 'NETWORK_ERROR',
      message: 'Could not reach the SmartCart API. Is the backend running?',
    });
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload: unknown = text ? safeJsonParse(text) : null;

  if (!response.ok) {
    const envelope: ApiErrorBody =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? (payload as { error: ApiErrorBody }).error
        : { code: 'UNKNOWN', message: response.statusText || 'Request failed' };

    // An expired or tampered token drops us back to the login screen.
    if (response.status === 401) onUnauthorized?.();

    throw new ApiError(response.status, envelope);
  }

  return payload as T;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Builds a query string, omitting empty values so URLs stay readable. */
export function toQuery(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }

  const qs = search.toString();
  return qs ? `?${qs}` : '';
}
