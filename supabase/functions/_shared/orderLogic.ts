// Pure, dependency-free order/payment logic shared by Edge Functions.
// Kept free of Deno/npm imports so it can be unit-tested with Node.

export const ORDER_STATUSES = [
  'pending',
  'paid',
  'processing',
  'shipped',
  'delivered',
  'failed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses representing money actually received (recognised revenue). */
export const REVENUE_STATUSES: readonly OrderStatus[] = ['paid', 'processing', 'shipped', 'delivered'];

/** Canonical order line item stored in orders.items (JSONB). */
export interface CanonicalOrderItem {
  id: string;
  name: string;
  category: string;
  price: number; // unit price in Naira, taken from the products table
  quantity: number;
  image_url: string | null;
}

export interface RequestedItem {
  product_id: string;
  quantity: number;
}

export interface ProductRow {
  id: string;
  name: string;
  category: string | null;
  price: number | string | null;
  image_url: string | null;
}

export const MAX_LINE_ITEMS = 50;
export const MAX_QTY_PER_ITEM = 100;

export class OrderValidationError extends Error {}

const isNonEmptyString = (v: unknown, max = 500): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;

export interface CreateOrderPayload {
  items: RequestedItem[];
  delivery_address: string;
  phone_number: string;
  idempotency_key?: string;
}

/** Validate and normalise the untrusted create-order request body. */
export function parseCreateOrderPayload(body: unknown): CreateOrderPayload {
  if (!body || typeof body !== 'object') throw new OrderValidationError('Invalid request body');
  const b = body as Record<string, unknown>;

  if (!Array.isArray(b.items) || b.items.length === 0) {
    throw new OrderValidationError('Your cart is empty');
  }
  if (b.items.length > MAX_LINE_ITEMS) throw new OrderValidationError('Too many items in cart');

  // Merge duplicate product lines so quantities cannot be split to evade limits.
  const merged = new Map<string, number>();
  for (const raw of b.items) {
    if (!raw || typeof raw !== 'object') throw new OrderValidationError('Invalid cart item');
    const r = raw as Record<string, unknown>;
    const productId = typeof r.product_id === 'number' ? String(r.product_id) : r.product_id;
    if (!isNonEmptyString(productId, 100)) throw new OrderValidationError('Invalid product id');
    const qty = r.quantity;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1) {
      throw new OrderValidationError('Invalid quantity');
    }
    const total = (merged.get(productId.trim()) || 0) + qty;
    if (total > MAX_QTY_PER_ITEM) throw new OrderValidationError('Quantity exceeds the allowed maximum');
    merged.set(productId.trim(), total);
  }

  if (!isNonEmptyString(b.delivery_address, 500) || (b.delivery_address as string).trim().length < 5) {
    throw new OrderValidationError('Please enter a valid delivery address');
  }
  const phone = typeof b.phone_number === 'string' ? b.phone_number.trim() : '';
  if (!/^\+?[0-9][0-9\s()-]{6,19}$/.test(phone)) {
    throw new OrderValidationError('Please enter a valid phone number');
  }

  let idempotency_key: string | undefined;
  if (b.idempotency_key !== undefined && b.idempotency_key !== null && b.idempotency_key !== '') {
    if (typeof b.idempotency_key !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(b.idempotency_key.trim())) {
      throw new OrderValidationError('Invalid checkout idempotency key');
    }
    idempotency_key = b.idempotency_key.trim();
  }

  return {
    items: [...merged].map(([product_id, quantity]) => ({ product_id, quantity })),
    delivery_address: (b.delivery_address as string).trim(),
    phone_number: phone,
    ...(idempotency_key ? { idempotency_key } : {}),
  };
}

/**
 * Build canonical line items and the authoritative total from DB product rows.
 * Throws if any product is missing or has no valid price (unavailable).
 */
export function priceOrder(
  requested: RequestedItem[],
  products: ProductRow[],
): { items: CanonicalOrderItem[]; total: number } {
  const byId = new Map(products.map((p) => [String(p.id), p]));
  const items: CanonicalOrderItem[] = requested.map((r) => {
    const p = byId.get(r.product_id);
    if (!p) throw new OrderValidationError('One or more products are no longer available');
    const price = Number(p.price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new OrderValidationError(`"${p.name}" is currently unavailable`);
    }
    return {
      id: String(p.id),
      name: p.name,
      category: p.category || '',
      price,
      quantity: r.quantity,
      image_url: p.image_url || null,
    };
  });
  // Work in kobo to avoid floating point drift.
  const totalKobo = items.reduce((s, i) => s + Math.round(i.price * 100) * i.quantity, 0);
  return { items, total: totalKobo / 100 };
}

export const toKobo = (naira: number) => Math.round(Number(naira) * 100);

/** Payment-driven transitions only ever move an order out of `pending`. */
export type PaymentOutcome =
  | { action: 'mark_paid' }
  | { action: 'mark_failed'; reason: string }
  | { action: 'noop_already_paid' }
  | { action: 'reject'; reason: string };

export function decidePaymentOutcome(args: {
  orderStatus: string;
  orderTotalNaira: number | string;
  txnStatus: string;
  txnAmountKobo: number;
  txnCurrency?: string;
}): PaymentOutcome {
  const { orderStatus, orderTotalNaira, txnStatus, txnAmountKobo, txnCurrency } = args;

  if (REVENUE_STATUSES.includes(orderStatus as OrderStatus)) return { action: 'noop_already_paid' };
  if (orderStatus !== 'pending') return { action: 'reject', reason: `Order is ${orderStatus}` };

  if (txnStatus !== 'success') {
    // Abandoned/ongoing transactions can still be retried; only hard failures are terminal.
    if (txnStatus === 'failed' || txnStatus === 'reversed') {
      return { action: 'mark_failed', reason: `Payment ${txnStatus}` };
    }
    return { action: 'reject', reason: `Payment not completed (status: ${txnStatus})` };
  }
  if (txnCurrency && txnCurrency !== 'NGN') return { action: 'mark_failed', reason: 'Currency mismatch' };
  if (txnAmountKobo !== toKobo(Number(orderTotalNaira))) {
    return { action: 'mark_failed', reason: 'Amount mismatch' };
  }
  return { action: 'mark_paid' };
}

/** Generate an unguessable payment reference. */
export function generateReference(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `VIZID-${Date.now()}-${hex}`;
}

/**
 * Derive a deterministic payment reference for a (user, idempotencyKey) pair
 * so retried checkout submissions reuse the same pending order rather than creating duplicates.
 */
export async function generateIdempotentReference(
  userId: string,
  idempotencyKey: string,
): Promise<string> {
  const data = new TextEncoder().encode(`${userId}:${idempotencyKey}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(hashBuffer).slice(0, 12), (b) =>
    b.toString(16).padStart(2, '0'),
  )
    .join('')
    .toUpperCase();
  return `VIZID-IDEM-${hex}`;
}
