import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { preflight, json } from '../_shared/http.ts';
import { decidePaymentOutcome, REVENUE_STATUSES, OrderStatus } from '../_shared/orderLogic.ts';

const REFERENCE_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

serve(async (req) => {
  const blocked = preflight(req);
  if (blocked) return blocked;

  try {
    // ── 1. Parse & validate body ───────────────────────────────────
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json(req, { error: 'Invalid JSON body' }, 400);
    }

    const reference =
      body && typeof body === 'object' && typeof (body as Record<string, unknown>).reference === 'string'
        ? ((body as Record<string, unknown>).reference as string).trim()
        : '';

    if (!reference || !REFERENCE_PATTERN.test(reference)) {
      return json(req, { error: 'Invalid or missing payment reference' }, 400);
    }

    // ── 2. Authenticate caller ─────────────────────────────────────
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return json(req, { error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return json(req, { error: 'Payment verification service not configured' }, 500);
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return json(req, { error: 'Unauthorized' }, 401);
    }

    // ── 3. Fetch order via service role ────────────────────────────
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select('id, user_id, total_amount, status')
      .eq('paystack_reference', reference)
      .maybeSingle();

    if (orderError || !order) {
      return json(req, { error: 'Order not found for this reference' }, 404);
    }

    if (order.user_id !== user.id) {
      return json(req, { error: 'Order does not belong to this user' }, 403);
    }

    // Idempotent — any paid/post-paid fulfillment state succeeds without modifying status
    if (REVENUE_STATUSES.includes(order.status as OrderStatus)) {
      return json(req, { success: true, order_id: order.id, already_paid: true }, 200);
    }

    if (order.status !== 'pending') {
      return json(req, { error: `Order is in terminal state: ${order.status}` }, 409);
    }

    // ── 4. Verify with Paystack server-side ────────────────────────
    const paystackSecretKey = Deno.env.get('PAYSTACK_SECRET_KEY');
    if (!paystackSecretKey) {
      return json(req, { error: 'Payment verification service not configured' }, 500);
    }

    const paystackRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
      },
    );

    const paystackData = await paystackRes.json();

    if (!paystackRes.ok || !paystackData.status || !paystackData.data) {
      return json(req, { error: 'Paystack verification failed' }, 502);
    }

    const txn = paystackData.data;

    if (txn.reference !== reference) {
      return json(req, { error: 'Transaction reference mismatch' }, 422);
    }

    // ── 5. Evaluate transition against authoritative order total ───
    const outcome = decidePaymentOutcome({
      orderStatus: order.status,
      orderTotalNaira: order.total_amount,
      txnStatus: String(txn.status || ''),
      txnAmountKobo: Number(txn.amount),
      txnCurrency: typeof txn.currency === 'string' ? txn.currency : undefined,
    });

    if (outcome.action === 'noop_already_paid') {
      return json(req, { success: true, order_id: order.id, already_paid: true }, 200);
    }

    if (outcome.action === 'reject') {
      return json(req, { error: outcome.reason }, 402);
    }

    if (outcome.action === 'mark_failed') {
      await supabaseAdmin
        .from('orders')
        .update({ status: 'failed' })
        .eq('paystack_reference', reference)
        .eq('status', 'pending');

      const statusCode = outcome.reason.includes('mismatch') ? 422 : 402;
      return json(req, { error: outcome.reason }, statusCode);
    }

    // ── 6. Mark paid atomically & idempotently (pending -> paid) ───
    const { data: updated, error: updateError } = await supabaseAdmin
      .from('orders')
      .update({ status: 'paid' })
      .eq('paystack_reference', reference)
      .eq('status', 'pending')
      .select('id, status')
      .maybeSingle();

    if (updateError) {
      return json(
        req,
        { error: 'Failed to record payment. Contact support with ref: ' + reference },
        500,
      );
    }

    // Handle concurrent webhook race: if 0 rows were updated, re-check status
    if (!updated) {
      const { data: latest } = await supabaseAdmin
        .from('orders')
        .select('id, status')
        .eq('paystack_reference', reference)
        .maybeSingle();

      if (latest && REVENUE_STATUSES.includes(latest.status as OrderStatus)) {
        return json(req, { success: true, order_id: latest.id, already_paid: true }, 200);
      }

      return json(
        req,
        { error: `Order status changed concurrently: ${latest?.status || 'unknown'}` },
        409,
      );
    }

    return json(req, { success: true, order_id: updated.id }, 200);
  } catch {
    return json(req, { error: 'Internal server error' }, 500);
  }
});
