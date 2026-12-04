/** Canonical order line item shared between storefront, Edge Functions, and admin. */
export interface CanonicalOrderItem {
  id: string;
  name: string;
  category: string;
  price: number;
  quantity: number;
  image_url: string | null;
}

export interface CreateOrderRequestItem {
  product_id: string;
  quantity: number;
}

export interface CreateOrderResponse {
  order_id: string;
  reference: string;
  total_amount: number;
  amount_kobo: number;
  currency: string;
  items: CanonicalOrderItem[];
}

export type PaystackConfigResult =
  | { configured: true; publicKey: string; mode: 'test' | 'live' }
  | { configured: false; error: string };

/**
 * Validate VITE_PAYSTACK_PUBLIC_KEY at runtime.
 * Rejects missing keys, secret keys (sk_*), and malformed values without
 * depending on any hardcoded placeholder string.
 */
export function validatePaystackPublicKey(rawKey: unknown): PaystackConfigResult {
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';

  if (!key) {
    return {
      configured: false,
      error: 'Online payments are temporarily unavailable. Please try again later or contact support.',
    };
  }

  if (key.startsWith('sk_')) {
    return {
      configured: false,
      error: 'Payment configuration error. Please contact support.',
    };
  }

  if (/^pk_test_[A-Za-z0-9]{20,}$/.test(key)) {
    return { configured: true, publicKey: key, mode: 'test' };
  }

  if (/^pk_live_[A-Za-z0-9]{20,}$/.test(key)) {
    return { configured: true, publicKey: key, mode: 'live' };
  }

  return {
    configured: false,
    error: 'Online payments are temporarily unavailable. Please try again later or contact support.',
  };
}

export function createCheckoutIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Build the minimal server-side order creation payload.
 * Only product IDs and quantities are sent; prices and totals are computed on the server.
 */
export function buildCreateOrderPayload(args: {
  items: Array<{ id: string | number; qty: number }>;
  deliveryAddress: string;
  phoneNumber: string;
  idempotencyKey?: string;
}): {
  items: CreateOrderRequestItem[];
  delivery_address: string;
  phone_number: string;
  idempotency_key?: string;
} {
  return {
    items: args.items.map((item) => ({
      product_id: String(item.id),
      quantity: item.qty,
    })),
    delivery_address: args.deliveryAddress.trim(),
    phone_number: args.phoneNumber.trim(),
    ...(args.idempotencyKey ? { idempotency_key: args.idempotencyKey } : {}),
  };
}
