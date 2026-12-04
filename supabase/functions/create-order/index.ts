import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { preflight, json } from '../_shared/http.ts';
import {
  OrderValidationError,
  REVENUE_STATUSES,
  OrderStatus,
  generateReference,
  generateIdempotentReference,
  parseCreateOrderPayload,
  priceOrder,
  toKobo,
} from '../_shared/orderLogic.ts';

serve(async (req) => {
  const blocked = preflight(req);
  if (blocked) return blocked;

  try {
    // ── 1. Authenticate caller ────────────────────────────────────
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return json(req, { error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return json(req, { error: 'Order service is not configured' }, 500);
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return json(req, { error: 'Unauthorized' }, 401);
    }

    // ── 2. Validate request payload ───────────────────────────────
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return json(req, { error: 'Invalid JSON request body' }, 400);
    }

    const payload = parseCreateOrderPayload(rawBody);

    // ── 3. Fetch authoritative product prices from Supabase ───────
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);
    const productIds = payload.items.map((item) => item.product_id);

    const { data: products, error: productsError } = await supabaseAdmin
      .from('products')
      .select('id, name, category, price, image_url')
      .in('id', productIds);

    if (productsError) {
      return json(req, { error: 'Failed to load product catalog' }, 500);
    }

    // ── 4. Validate availability & calculate authoritative totals ─
    const { items: canonicalItems, total } = priceOrder(payload.items, products || []);
    const amountKobo = toKobo(total);

    if (amountKobo <= 0) {
      return json(req, { error: 'Order total must be greater than zero' }, 400);
    }

    // ── 5. Idempotency check & pending order creation ─────────────
    const reference = payload.idempotency_key
      ? await generateIdempotentReference(user.id, payload.idempotency_key)
      : generateReference();

    if (payload.idempotency_key) {
      const { data: existingOrder } = await supabaseAdmin
        .from('orders')
        .select('id, user_id, paystack_reference, total_amount, status, items')
        .eq('paystack_reference', reference)
        .eq('user_id', user.id)
        .maybeSingle();

      if (existingOrder) {
        if (REVENUE_STATUSES.includes(existingOrder.status as OrderStatus)) {
          return json(
            req,
            {
              error: 'This order has already been paid.',
              already_paid: true,
              order_id: existingOrder.id,
              reference: existingOrder.paystack_reference,
            },
            409,
          );
        }

        if (
          existingOrder.status === 'pending' &&
          toKobo(Number(existingOrder.total_amount)) === amountKobo
        ) {
          return json(
            req,
            {
              order_id: existingOrder.id,
              reference: existingOrder.paystack_reference,
              total_amount: Number(existingOrder.total_amount),
              amount_kobo: amountKobo,
              currency: 'NGN',
              items: existingOrder.items || canonicalItems,
              reused: true,
            },
            200,
          );
        }
      }
    }

    const { data: createdOrder, error: insertError } = await supabaseAdmin
      .from('orders')
      .insert({
        user_id: user.id,
        items: canonicalItems,
        total_amount: total,
        delivery_address: payload.delivery_address,
        phone_number: payload.phone_number,
        status: 'pending',
        paystack_reference: reference,
      })
      .select('id, paystack_reference, total_amount, status')
      .single();

    if (insertError || !createdOrder) {
      return json(req, { error: 'Failed to create order' }, 500);
    }

    // ── 6. Return server-authorized payment intent ────────────────
    return json(
      req,
      {
        order_id: createdOrder.id,
        reference: createdOrder.paystack_reference,
        total_amount: Number(createdOrder.total_amount),
        amount_kobo: amountKobo,
        currency: 'NGN',
        items: canonicalItems,
      },
      201,
    );
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return json(req, { error: err.message }, 400);
    }
    return json(req, { error: 'Internal server error' }, 500);
  }
});
