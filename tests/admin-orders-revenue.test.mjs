import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeOrderItem,
  normalizeOrder,
  getOrderItemLineTotal,
  getOrderItemsSubtotal,
  getPaymentStatus,
  getFulfillmentStatus,
  computeRevenueMetrics,
} from '../admin/src/lib/orders.ts';

test('normalizeOrderItem reads both canonical and legacy historical schemas', () => {
  const canonical = normalizeOrderItem({
    id: 'p-1',
    name: 'Marble Console',
    category: 'Furniture',
    price: 250000,
    quantity: 2,
    image_url: 'https://example.com/console.jpg',
  });
  assert.deepEqual(canonical, {
    id: 'p-1',
    name: 'Marble Console',
    category: 'Furniture',
    price: 250000,
    quantity: 2,
    image_url: 'https://example.com/console.jpg',
  });
  assert.equal(getOrderItemLineTotal(canonical), 500000);

  // Legacy storefront historical order payload (qty + img)
  const legacy = normalizeOrderItem({
    id: 42,
    name: 'Brass Sconce',
    category: 'Lighting',
    price: 60000,
    qty: 3,
    img: 'https://example.com/sconce.jpg',
  });
  assert.deepEqual(legacy, {
    id: '42',
    name: 'Brass Sconce',
    category: 'Lighting',
    price: 60000,
    quantity: 3,
    image_url: 'https://example.com/sconce.jpg',
  });
  assert.equal(getOrderItemLineTotal(legacy), 180000);
});

test('normalizeOrder preserves order total and computes accurate item subtotal', () => {
  const order = normalizeOrder({
    id: 'ord-1',
    user_id: 'usr-1',
    items: [
      { id: '1', name: 'Chair', price: 100000, qty: 2, img: '/chair.jpg' },
      { id: '2', name: 'Rug', price: 75000, quantity: 1, image_url: '/rug.jpg' },
    ],
    total_amount: 275000,
    delivery_address: 'Lagos',
    phone_number: '08031234567',
    status: 'paid',
    paystack_reference: 'VIZID-1',
    created_at: '2026-10-01T00:00:00Z',
  });

  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.items[0].image_url, '/chair.jpg');
  assert.equal(getOrderItemsSubtotal(order.items), 275000);
});

test('computeRevenueMetrics includes paid, processing, shipped, delivered and excludes unpaid/cancelled/failed without double counting', () => {
  const mk = (id, status, total_amount) => ({
    id,
    user_id: 'u1',
    items: [],
    total_amount,
    delivery_address: 'Lagos',
    phone_number: '08030000000',
    status,
    paystack_reference: `REF-${id}`,
    created_at: '2026-10-01T00:00:00Z',
  });

  const orders = [
    mk('1', 'paid', 100000),
    mk('2', 'processing', 200000),
    mk('3', 'shipped', 300000),
    mk('4', 'delivered', 400000),
    mk('4', 'delivered', 400000), // duplicate ID must not be double counted
    mk('5', 'pending', 500000),
    mk('6', 'cancelled', 600000),
    mk('7', 'failed', 700000),
  ];

  const metrics = computeRevenueMetrics(orders);
  assert.equal(metrics.totalOrders, 7);
  assert.equal(metrics.pendingOrders, 1);
  assert.equal(metrics.recognizedOrderCount, 4);
  assert.equal(metrics.totalRevenue, 1000000);
});

test('payment and fulfillment status mappings stay consistent across all statuses', () => {
  assert.equal(getPaymentStatus('pending'), 'unpaid');
  assert.equal(getFulfillmentStatus('pending'), 'unfulfilled');

  assert.equal(getPaymentStatus('paid'), 'paid');
  assert.equal(getFulfillmentStatus('paid'), 'unfulfilled');

  assert.equal(getPaymentStatus('processing'), 'paid');
  assert.equal(getFulfillmentStatus('processing'), 'processing');

  assert.equal(getPaymentStatus('shipped'), 'paid');
  assert.equal(getFulfillmentStatus('shipped'), 'shipped');

  assert.equal(getPaymentStatus('delivered'), 'paid');
  assert.equal(getFulfillmentStatus('delivered'), 'delivered');

  assert.equal(getPaymentStatus('failed'), 'failed');
  assert.equal(getFulfillmentStatus('failed'), 'unfulfilled');

  assert.equal(getPaymentStatus('cancelled'), 'cancelled');
  assert.equal(getFulfillmentStatus('cancelled'), 'cancelled');
});
