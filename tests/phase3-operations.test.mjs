import test from 'node:test';
import assert from 'node:assert/strict';

import {
  serviceKeyToLabel,
  serviceLabelToKey,
  validateInquiryPayload,
  InquiryValidationError,
} from '../supabase/functions/_shared/inquiryLogic.ts';
import { computeRevenueMetrics } from '../admin/src/lib/orders.ts';

test('Work With Us service key/label mapping stays synchronized', () => {
  assert.equal(serviceKeyToLabel('virtual'), 'Virtual Design');
  assert.equal(serviceKeyToLabel('full'), 'Full Service');
  assert.equal(serviceKeyToLabel(undefined), 'Full Service');
  assert.equal(serviceLabelToKey('Virtual Design'), 'virtual');
  assert.equal(serviceLabelToKey('Full Service'), 'full');
});

test('validateInquiryPayload preserves serviceType and validates required fields', () => {
  const valid = validateInquiryPayload({
    serviceType: 'Virtual Design',
    city: 'Lagos',
    state: 'Lagos',
    sqft: '200–400 sqm',
    start: 'Within 1 month',
    completion: '3–6 months',
    portfolio: 'Living room / lounge projects',
    pinterest: 'https://pinterest.com/vizid-board',
    reason: 'Looking for a cohesive warm minimalist living room redesign.',
    company: '',
  });

  assert.equal(valid.service_type, 'Virtual Design');
  assert.equal(valid.city, 'Lagos');
  assert.equal(valid.pinterest_url, 'https://pinterest.com/vizid-board');

  // Honeypot must be rejected
  assert.throws(
    () =>
      validateInquiryPayload({
        ...valid,
        company: 'Spam Corp',
      }),
    InquiryValidationError,
  );

  // Invalid Pinterest URL must be rejected
  assert.throws(
    () =>
      validateInquiryPayload({
        ...valid,
        pinterest: 'javascript:alert(1)',
      }),
    InquiryValidationError,
  );

  // Short reason must be rejected
  assert.throws(
    () =>
      validateInquiryPayload({
        ...valid,
        reason: 'Hi',
      }),
    InquiryValidationError,
  );
});

test('admin dashboard metrics preserve revenue across paid -> processing -> shipped -> delivered', () => {
  const baseOrder = {
    id: 'ord-100',
    user_id: 'u-1',
    items: [],
    total_amount: 450000,
    delivery_address: 'Lagos',
    phone_number: '08031234567',
    paystack_reference: 'VIZID-100',
    created_at: '2026-12-01T00:00:00Z',
  };

  for (const status of ['paid', 'processing', 'shipped', 'delivered']) {
    const metrics = computeRevenueMetrics([{ ...baseOrder, status }]);
    assert.equal(metrics.totalRevenue, 450000);
    assert.equal(metrics.recognizedOrderCount, 1);
  }

  for (const status of ['pending', 'cancelled', 'failed']) {
    const metrics = computeRevenueMetrics([{ ...baseOrder, status }]);
    assert.equal(metrics.totalRevenue, 0);
    assert.equal(metrics.recognizedOrderCount, 0);
  }

  const mixed = computeRevenueMetrics([
    { ...baseOrder, id: '1', status: 'paid', total_amount: 100000 },
    { ...baseOrder, id: '2', status: 'processing', total_amount: 200000 },
    { ...baseOrder, id: '3', status: 'shipped', total_amount: 300000 },
    { ...baseOrder, id: '4', status: 'delivered', total_amount: 400000 },
    { ...baseOrder, id: '5', status: 'pending', total_amount: 500000 },
    { ...baseOrder, id: '6', status: 'cancelled', total_amount: 600000 },
  ]);

  assert.equal(mixed.totalRevenue, 1000000);
  assert.equal(mixed.processingOrders, 1);
  assert.equal(mixed.shippedOrders, 1);
  assert.equal(mixed.deliveredOrders, 1);
  assert.equal(mixed.pendingOrders, 1);
  assert.equal(mixed.cancelledOrFailedOrders, 1);
});
