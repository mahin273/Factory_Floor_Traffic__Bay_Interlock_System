export const API_BASE_URL =
  import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

export interface ValidationIssue {
  path?: Array<string | number>;
  message?: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly issues?: ValidationIssue[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      err instanceof Error ? err.message : 'Unable to reach backend API',
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof parsed.code === 'string' ? parsed.code : `HTTP_${res.status}`,
      typeof parsed.message === 'string'
        ? parsed.message
        : `Request failed (${res.status})`,
      Array.isArray(parsed.issues) ? (parsed.issues as ValidationIssue[]) : undefined,
    );
  }

  return parsed as unknown as T;
}
