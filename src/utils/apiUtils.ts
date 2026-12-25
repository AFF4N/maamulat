/**
 * Safely parses a Fetch Response body as JSON.
 *
 * If the response body cannot be parsed as JSON (e.g. Vercel plain-text 500
 * error "A server error has occurred" or HTML error pages), this falls back
 * gracefully to an object with an `error` property containing the text or default message.
 */
export async function parseJsonResponse<T = any>(
  res: Response,
  fallbackError: string = 'Invalid server response'
): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const trimmed = text?.trim() || '';
    const isHtmlOrOversized = !trimmed || trimmed.startsWith('<') || trimmed.length > 200;
    return { error: isHtmlOrOversized ? fallbackError : trimmed } as T;
  }
}

/**
 * Shared POST helper for authenticated /api/admin actions.
 * Sends the Admin PIN exclusively via the `x-admin-pin` header.
 */
export async function adminPost<T = any>(
  pin: string,
  body: Record<string, unknown>,
  fallbackError: string
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-pin': pin
    },
    body: JSON.stringify(body)
  });
  const data = await parseJsonResponse<T>(res, fallbackError);
  return { ok: res.ok, status: res.status, data };
}
