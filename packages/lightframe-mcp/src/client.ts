/**
 * Thin HTTP client for LightFrame API v1.
 */

export class LightframeClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    init?: RequestInit
  ): Promise<T> {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${this.apiKey}`);
    if (body !== undefined && !(body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(this.url(path), {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      ...init
    });

    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }

    if (!res.ok) {
      const msg =
        typeof data === 'object' && data && 'message' in data
          ? String((data as { message: unknown }).message)
          : text || res.statusText;
      throw new Error(`${method} ${path} → ${res.status}: ${msg}`);
    }

    return data as T;
  }

  get<T = unknown>(path: string) {
    return this.request<T>('GET', path);
  }

  post<T = unknown>(path: string, body?: unknown) {
    return this.request<T>('POST', path, body);
  }

  put<T = unknown>(path: string, body?: unknown) {
    return this.request<T>('PUT', path, body);
  }

  patch<T = unknown>(path: string, body?: unknown) {
    return this.request<T>('PATCH', path, body);
  }

  delete<T = unknown>(path: string, body?: unknown) {
    return this.request<T>('DELETE', path, body);
  }

  async uploadFile(path: string, file: Blob, filename: string) {
    const form = new FormData();
    form.append('file', file, filename);
    return this.request('POST', path, form);
  }
}

export function createClientFromEnv(): LightframeClient {
  const baseUrl = process.env.LIGHTFRAME_URL?.trim();
  const apiKey = process.env.LIGHTFRAME_API_KEY?.trim();
  if (!baseUrl) throw new Error('LIGHTFRAME_URL is required');
  if (!apiKey) throw new Error('LIGHTFRAME_API_KEY is required');
  return new LightframeClient(baseUrl, apiKey);
}
