import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { preflight, json } from '../_shared/http.ts';
import { InquiryValidationError, validateInquiryPayload } from '../_shared/inquiryLogic.ts';

// Simple per-instance IP rate limiter (max 5 inquiries per 10 minutes per IP)
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  return false;
}

serve(async (req) => {
  const blocked = preflight(req);
  if (blocked) return blocked;

  const clientIp =
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';

  if (isRateLimited(clientIp)) {
    return json(
      req,
      { error: 'Too many inquiries submitted recently. Please wait a few minutes and try again.' },
      429,
    );
  }

  try {
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return json(req, { error: 'Invalid JSON request body.' }, 400);
    }

    const validated = validateInquiryPayload(rawBody);

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseServiceRoleKey) {
      return json(req, { error: 'Inquiry service is not configured.' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);
    const { data, error } = await supabaseAdmin
      .from('studio_inquiries')
      .insert(validated)
      .select('id, service_type, created_at')
      .single();

    if (error || !data) {
      return json(req, { error: 'Unable to save your inquiry right now. Please try again.' }, 500);
    }

    return json(
      req,
      {
        success: true,
        inquiry_id: data.id,
        service_type: data.service_type,
      },
      201,
    );
  } catch (err) {
    if (err instanceof InquiryValidationError) {
      return json(req, { error: err.message }, 400);
    }
    return json(req, { error: 'Internal server error.' }, 500);
  }
});
