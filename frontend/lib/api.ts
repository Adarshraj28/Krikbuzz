export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

let currentToken: string | null = null;

export function setApiToken(token: string | null): void {
  currentToken = token;
}

export function getApiToken(): string | null {
  return currentToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;
  issues?: Array<{ path: string; message: string }>;
  constructor(status: number, message: string, code?: string, details?: Record<string, unknown>, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.issues = issues;
  }
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body, signal } = options;
  const token = options.token !== undefined ? options.token : currentToken;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      cache: 'no-store',
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'Cannot reach the Krikbuzz server. Check your connection and try again.', 'NETWORK_ERROR');
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const code = typeof data?.error === 'string' ? data.error : undefined;
    const message =
      typeof data?.message === 'string'
        ? data.message
        : res.status === 404
          ? 'Not found'
          : 'Something went wrong. Please try again.';
    throw new ApiError(res.status, message, code, data?.details as Record<string, unknown> | undefined, data?.issues as Array<{ path: string; message: string }> | undefined);
  }
  return data as T;
}

export function wsUrl(): string {
  return API_URL;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.issues && err.issues.length > 0) return err.issues.map((i) => i.message).join('. ');
    return err.message;
  }
  return err instanceof Error ? err.message : 'Something went wrong';
}
