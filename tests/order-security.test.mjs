import test from 'node:test';
import assert from 'node:assert/strict';

import {
  OrderValidationError,
  parseCreateOrderPayload,
  priceOrder,
  decidePaymentOutcome,
  generateReference,
  toKobo,
} from '../supabase/functions/_shared/orderLogic.ts';
import {
  validatePaystackPublicKey,
  buildCreateOrderPayload,
} from '../src/orders/checkout.ts';

test('parseCreateOrderPayload merges duplicate product IDs and validates inputs', () => {
  const parsed = parseCreateOrderPayload({
    items: [
      { product_id: 'prod-1', quantity: 2 },
      { product_id: 'prod-1', quantity: 3 },
      { product_id: 'prod-2', quantity: 1 },
    ],
    delivery_address: '14 Admiralty Way, Lekki Phase 1, Lagos',
    phone_number: '+234 803 123 4567',
  });

  assert.deepEqual(parsed.items, [
    { product_id: 'prod-1', quantity: 5 },
    { product_id: 'prod-2', quantity: 1 },
  ]);
  assert.equal(parsed.delivery_address, '14 Admiralty Way, Lekki Phase 1, Lagos');
  assert.equal(parsed.phone_number, '+234 803 123 4567');
});

test('parseCreateOrderPayload rejects invalid quantities, empty carts, and bad contact info', () => {
  assert.throws(
    () => parseCreateOrderPayload({ items: [], delivery_address: '123 Street Lagos', phone_number: '08031234567' }),
    OrderValidationError,
  );
  assert.throws(
    () =>
      parseCreateOrderPayload({
        items: [{ product_id: 'p1', quantity: 0 }],
        delivery_address: '123 Street Lagos',
        phone_number: '08031234567',
      }),
    OrderValidationError,
  );
  assert.throws(
    () =>
      parseCreateOrderPayload({
        items: [{ product_id: 'p1', quantity: 1.5 }],
        delivery_address: '123 Street Lagos',
        phone_number: '08031234567',
      }),
    OrderValidationError,
  );
  assert.throws(
    () =>
      parseCreateOrderPayload({
        items: [{ product_id: 'p1', quantity: 1 }],
        delivery_address: '123 Street Lagos',
        phone_number: 'abc',
      }),
    OrderValidationError,
  );
});

test('priceOrder computes authoritative totals from DB rows and outputs canonical items', () => {
  const { items, total } = priceOrder(
    [
      { product_id: 'p1', quantity: 2 },
      { product_id: 'p2', quantity: 1 },
    ],
    [
      {
        id: 'p1',
        name: 'Velvet Accent Chair',
        category: 'Furniture',
        price: 150000,
        image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/chair.jpg',
      },
      {
        id: 'p2',
        name: 'Travertine Lamp',
        category: 'Lighting',
        price: 45500.5,
        image_url: null,
      },
    ],
  );

  assert.equal(total, 345500.5);
  assert.equal(toKobo(total), 34550050);
  assert.deepEqual(items[0], {
    id: 'p1',
    name: 'Velvet Accent Chair',
    category: 'Furniture',
    price: 150000,
    quantity: 2,
    image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/chair.jpg',
  });
  assert.equal(items[1].image_url, null);
});

test('priceOrder rejects unavailable or missing products', () => {
  assert.throws(
    () => priceOrder([{ product_id: 'missing', quantity: 1 }], []),
    OrderValidationError,
  );
  assert.throws(
    () =>
      priceOrder(
        [{ product_id: 'p1', quantity: 1 }],
        [{ id: 'p1', name: 'Draft Item', category: 'New', price: null, image_url: null }],
      ),
    OrderValidationError,
  );
});

test('decidePaymentOutcome enforces idempotency, exact kobo match, and safe transitions', () => {
  // Exact match on pending order -> mark_paid
  assert.deepEqual(
    decidePaymentOutcome({
      orderStatus: 'pending',
      orderTotalNaira: 150000,
      txnStatus: 'success',
      txnAmountKobo: 15000000,
      txnCurrency: 'NGN',
    }),
    { action: 'mark_paid' },
  );

  // Underpayment (tampered amount) -> mark_failed
  assert.equal(
    decidePaymentOutcome({
      orderStatus: 'pending',
      orderTotalNaira: 150000,
      txnStatus: 'success',
      txnAmountKobo: 10000,
      txnCurrency: 'NGN',
    }).action,
    'mark_failed',
  );

  // Wrong currency -> mark_failed
  assert.equal(
    decidePaymentOutcome({
      orderStatus: 'pending',
      orderTotalNaira: 150000,
      txnStatus: 'success',
      txnAmountKobo: 15000000,
      txnCurrency: 'USD',
    }).action,
    'mark_failed',
  );

  // Already paid or fulfilled -> idempotent noop
  for (const status of ['paid', 'processing', 'shipped', 'delivered']) {
    assert.deepEqual(
      decidePaymentOutcome({
        orderStatus: status,
        orderTotalNaira: 150000,
        txnStatus: 'success',
        txnAmountKobo: 15000000,
        txnCurrency: 'NGN',
      }),
      { action: 'noop_already_paid' },
    );
  }

  // Terminal non-paid statuses cannot be overwritten
  for (const status of ['cancelled', 'failed']) {
    assert.equal(
      decidePaymentOutcome({
        orderStatus: status,
        orderTotalNaira: 150000,
        txnStatus: 'success',
        txnAmountKobo: 15000000,
        txnCurrency: 'NGN',
      }).action,
      'reject',
    );
  }
});

test('generateReference produces unique high-entropy references', () => {
  const a = generateReference();
  const b = generateReference();
  assert.match(a, /^VIZID-\d+-[0-9A-F]{24}$/);
  assert.notEqual(a, b);
});

test('validatePaystackPublicKey rejects missing, malformed, and secret keys', () => {
  const fakeSecretTestKey = ['sk', 'test', '0'.repeat(24)].join('_');
  const fakeSecretLiveKey = ['sk', 'live', '0'.repeat(24)].join('_');
  assert.equal(validatePaystackPublicKey(undefined).configured, false);
  assert.equal(validatePaystackPublicKey('').configured, false);
  assert.equal(validatePaystackPublicKey('pk_test_short').configured, false);
  assert.equal(validatePaystackPublicKey(fakeSecretTestKey).configured, false);
  assert.equal(validatePaystackPublicKey(fakeSecretLiveKey).configured, false);

  const testCfg = validatePaystackPublicKey('pk_test_1234567890abcdef12345678');
  assert.equal(testCfg.configured, true);
  if (testCfg.configured) assert.equal(testCfg.mode, 'test');

  const liveCfg = validatePaystackPublicKey('pk_live_1234567890abcdef12345678');
  assert.equal(liveCfg.configured, true);
  if (liveCfg.configured) assert.equal(liveCfg.mode, 'live');
});

test('buildCreateOrderPayload strips client-side prices and totals', () => {
  const payload = buildCreateOrderPayload({
    items: [{ id: 'abc', qty: 2 }],
    deliveryAddress: '  10 Victoria Island  ',
    phoneNumber: '  08030000000  ',
  });

  assert.deepEqual(payload, {
    items: [{ product_id: 'abc', quantity: 2 }],
    delivery_address: '10 Victoria Island',
    phone_number: '08030000000',
  });
  assert.equal('total_amount' in payload, false);
  assert.equal('price' in payload.items[0], false);
});
