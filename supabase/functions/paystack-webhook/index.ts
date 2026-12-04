import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createHmac } from 'https://deno.land/std@0.168.0/node/crypto.ts';
import { decidePaymentOutcome } from '../_shared/orderLogic.ts';

function timingSafeHexEqual(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

serve(async (req) => {
  // Paystack sends POST only; reject anything else
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const paystackSecretKey = Deno.env.get('PAYSTACK_SECRET_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!paystackSecretKey || !supabaseUrl || !supabaseServiceRoleKey) {
    return new Response(JSON.stringify({ error: 'Webhook not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── 1. Read raw body for signature verification ────────────────
  const rawBody = await req.text();

  // ── 2. Verify HMAC-SHA512 signature (constant-time) ────────────
  const paystackSig = req.headers.get('x-paystack-signature');
  if (!paystackSig) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const expectedSig = createHmac('sha512', paystackSecretKey)
    .update(rawBody)
    .digest('hex');

  if (!timingSafeHexEqual(paystackSig, expectedSig)) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── 3. Parse event ─────────────────────────────────────────────
  let event: { event?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Only handle charge.success; acknowledge all other events
  if (event.event !== 'charge.success' || !event.data) {
    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const txn = event.data;
  const reference = typeof txn.reference === 'string' ? txn.reference.trim() : '';
  if (!reference) {
    return new Response(JSON.stringify({ received: true, ignored: 'missing_reference' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── 4. Fetch order via service role ────────────────────────────
  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

  const { data: order, error: orderError } = await supabaseAdmin
    .from('orders')
    .select('id, total_amount, status')
    .eq('paystack_reference', reference)
    .maybeSingle();

  if (orderError) {
    // Return 500 so Paystack retries transient DB failures
    return new Response(JSON.stringify({ error: 'DB lookup failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!order) {
    // Acknowledge to stop Paystack retries for unknown references
    return new Response(JSON.stringify({ received: true, note: 'order_not_found' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── 5. Evaluate transition against authoritative order total ───
  const outcome = decidePaymentOutcome({
    orderStatus: order.status,
    orderTotalNaira: order.total_amount,
    txnStatus: typeof txn.status === 'string' ? txn.status : 'success',
    txnAmountKobo: Number(txn.amount),
    txnCurrency: typeof txn.currency === 'string' ? txn.currency : undefined,
  });

  if (outcome.action === 'noop_already_paid') {
    return new Response(JSON.stringify({ received: true, already_paid: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (outcome.action === 'reject') {
    return new Response(JSON.stringify({ received: true, note: outcome.reason }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (outcome.action === 'mark_failed') {
    const { error: failErr } = await supabaseAdmin
      .from('orders')
      .update({ status: 'failed' })
      .eq('paystack_reference', reference)
      .eq('status', 'pending');

    if (failErr) {
      return new Response(JSON.stringify({ error: 'DB update failed' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ received: true, error: outcome.reason }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ── 6. Mark paid idempotently via service role ─────────────────
  const { error: updateError } = await supabaseAdmin
    .from('orders')
    .update({ status: 'paid' })
    .eq('paystack_reference', reference)
    .eq('status', 'pending');

  if (updateError) {
    // Return 500 so Paystack retries
    return new Response(JSON.stringify({ error: 'DB update failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
