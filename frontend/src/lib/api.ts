const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

type TokenAccessor = () => {
  accessToken: string | null;
  refreshSession: () => Promise<string | null>;
  liteMode: boolean;
  recordBytes?: (bytes: number) => void;
};

let accessor: TokenAccessor = () => ({
  accessToken: null,
  refreshSession: async () => null,
  liteMode: false,
});

export function configureApiClient(fn: TokenAccessor) {
  accessor = fn;
}

export class ApiError extends Error {
  status: number;
  details?: Array<{ field: string; message: string }>;
  constructor(status: number, message: string, details?: Array<{ field: string; message: string }>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; retries?: number } = {}
): Promise<T> {
  const { skipAuth = false, retries = 1, headers: customHeaders, ...rest } = options;
  const ctx = accessor();

  const buildHeaders = (token: string | null): Record<string, string> => {
    const h: Record<string, string> = {};
    if (!(rest.body instanceof FormData)) {
      h['Content-Type'] = 'application/json';
    }
    if (ctx.liteMode) {
      h['X-Lite-Mode'] = '1';
    }
    if (!skipAuth && token) {
      h['Authorization'] = `Bearer ${token}`;
    }
    if (customHeaders) {
      Object.assign(h, customHeaders);
    }
    return h;
  };

  let attempt = 0;
  let currentToken = ctx.accessToken;

  while (true) {
    try {
      const resp = await fetch(`${API_BASE}${path}`, {
        ...rest,
        headers: buildHeaders(currentToken),
      });

      if (resp.status === 401 && !skipAuth && attempt === 0) {
        const refreshed = await ctx.refreshSession();
        if (refreshed) {
          currentToken = refreshed;
          attempt++;
          continue;
        }
      }

      const rawText = await resp.text();
      if (ctx.recordBytes) {
        ctx.recordBytes(new Blob([rawText]).size);
      }

      const data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      if (!resp.ok) {
        throw new ApiError(
          resp.status,
          String(data.error || `Request failed (${resp.status})`),
          data.details as Array<{ field: string; message: string }> | undefined
        );
      }
      return data as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (attempt < retries) {
        attempt++;
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      throw err;
    }
  }
}
