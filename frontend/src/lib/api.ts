import { env } from './env';
import { supabase } from './supabase';

/** RFC 7807 problem from the FastAPI backend. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Init = { method?: string; body?: unknown; headers?: Record<string, string> };

export async function api<T>(path: string, init: Init = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${env.apiUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
      ...init.headers,
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(res.status, String(problem.detail ?? problem.title ?? res.status));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
