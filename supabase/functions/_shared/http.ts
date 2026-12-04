// CORS + JSON helpers for browser-facing Edge Functions.
// Trusted origins come from the ALLOWED_ORIGINS secret (comma-separated).

const DEFAULT_ORIGINS = ['https://viziddecors.com', 'https://www.viziddecors.com'];

function allowedOrigins(): string[] {
  const env = Deno.env.get('ALLOWED_ORIGINS');
  if (!env) return DEFAULT_ORIGINS;
  return env.split(',').map((o) => o.trim()).filter(Boolean);
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowedOrigins().includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.get('Origin');
  // Non-browser callers send no Origin; they still need a valid user JWT.
  return !origin || allowedOrigins().includes(origin);
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

/** Common preamble: OPTIONS, method and origin checks. Returns a Response to short-circuit. */
export function preflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: isOriginAllowed(req) ? 204 : 403, headers: corsHeaders(req) });
  }
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);
  if (!isOriginAllowed(req)) return json(req, { error: 'Origin not allowed' }, 403);
  return null;
}
