import type { Order, OrderItem, OrderStatus, PaymentStatus, FulfillmentStatus } from '../types';

/**
 * Statuses that represent confirmed, recognized revenue.
 * Cancelled, failed, and pending (unpaid) orders are strictly excluded.
 */
export const REVENUE_ORDER_STATUSES: readonly OrderStatus[] = [
  'paid',
  'processing',
  'shipped',
  'delivered',
] as const;

const REVENUE_STATUS_SET = new Set<string>(REVENUE_ORDER_STATUSES);

/** Raw item shape as stored in orders.items (canonical or legacy historical format). */
export interface RawOrderItem {
  id?: string | number;
  name?: string;
  category?: string;
  price?: number | string;
  quantity?: number | string;
  qty?: number | string;
  image_url?: string | null;
  img?: string | null;
}

/**
 * Normalize a single order line item into the canonical OrderItem schema.
 * Supports both canonical (`quantity`, `image_url`) and legacy (`qty`, `img`) fields
 * so historical orders remain completely readable.
 */
export function normalizeOrderItem(raw: RawOrderItem): OrderItem {
  const rawQty = raw.quantity ?? raw.qty ?? 1;
  const parsedQty = Number(rawQty);
  const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.floor(parsedQty) : 1;

  const parsedPrice = Number(raw.price ?? 0);
  const price = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;

  const imageUrl = (raw.image_url ?? raw.img ?? undefined) || undefined;

  return {
    id: raw.id !== undefined && raw.id !== null ? String(raw.id) : undefined,
    name: raw.name || 'Unnamed Item',
    category: raw.category || undefined,
    price,
    quantity,
    image_url: imageUrl,
  };
}

/** Normalize an Order row so its items array always uses the canonical OrderItem schema. */
export function normalizeOrder(rawOrder: Order): Order {
  const rawItems = Array.isArray(rawOrder.items) ? (rawOrder.items as unknown as RawOrderItem[]) : [];
  return {
    ...rawOrder,
    items: rawItems.map(normalizeOrderItem),
  };
}

/** Compute the line total for a single canonical order item. */
export function getOrderItemLineTotal(item: OrderItem): number {
  return (Number(item.price) || 0) * (Number(item.quantity) || 0);
}

/** Compute the sum of all line totals for an order. */
export function getOrderItemsSubtotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + getOrderItemLineTotal(item), 0);
}

/** Derive the payment status from the unified order status. */
export function getPaymentStatus(status: OrderStatus | string): PaymentStatus {
  const normalized = (status || '').toLowerCase();
  if (REVENUE_STATUS_SET.has(normalized)) return 'paid';
  if (normalized === 'failed') return 'failed';
  if (normalized === 'cancelled') return 'cancelled';
  return 'unpaid';
}

/** Derive the fulfillment status from the unified order status. */
export function getFulfillmentStatus(status: OrderStatus | string): FulfillmentStatus {
  const normalized = (status || '').toLowerCase();
  if (normalized === 'processing') return 'processing';
  if (normalized === 'shipped') return 'shipped';
  if (normalized === 'delivered') return 'delivered';
  if (normalized === 'cancelled') return 'cancelled';
  return 'unfulfilled';
}

/** Whether an order contributes to recognized revenue. */
export function isRecognizedRevenueOrder(order: Pick<Order, 'status'>): boolean {
  return REVENUE_STATUS_SET.has((order.status || '').toLowerCase());
}

/**
 * Compute recognized revenue and order counts without double counting.
 * Deduplicates by order ID in case real-time updates or refetches overlap.
 */
export function computeRevenueMetrics(orders: Order[]): {
  totalOrders: number;
  pendingOrders: number;
  recognizedOrderCount: number;
  processingOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  cancelledOrFailedOrders: number;
  totalRevenue: number;
} {
  const uniqueById = new Map<string, Order>();
  for (const order of orders) {
    if (order && order.id && !uniqueById.has(order.id)) {
      uniqueById.set(order.id, order);
    }
  }

  const deduped = Array.from(uniqueById.values());
  let pendingOrders = 0;
  let recognizedOrderCount = 0;
  let processingOrders = 0;
  let shippedOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrFailedOrders = 0;
  let totalRevenue = 0;

  for (const order of deduped) {
    const status = (order.status || '').toLowerCase();
    if (status === 'pending') pendingOrders += 1;
    if (status === 'processing') processingOrders += 1;
    if (status === 'shipped') shippedOrders += 1;
    if (status === 'delivered') deliveredOrders += 1;
    if (status === 'cancelled' || status === 'failed') cancelledOrFailedOrders += 1;

    if (REVENUE_STATUS_SET.has(status)) {
      recognizedOrderCount += 1;
      const amount = Number(order.total_amount);
      if (Number.isFinite(amount) && amount > 0) {
        totalRevenue += amount;
      }
    }
  }

  return {
    totalOrders: deduped.length,
    pendingOrders,
    recognizedOrderCount,
    processingOrders,
    shippedOrders,
    deliveredOrders,
    cancelledOrFailedOrders,
    totalRevenue,
  };
}
