/**
 * Customer order normalization & status helpers for the storefront Profile page.
 * Handles both canonical (`quantity`, `image_url`) and legacy (`qty`, `img`) items.
 */

export interface CustomerOrderItem {
  id?: string;
  name: string;
  category?: string;
  price: number;
  quantity: number;
  image_url?: string | null;
}

export interface CustomerOrder {
  id: string;
  user_id: string;
  items: CustomerOrderItem[];
  total_amount: number;
  delivery_address: string;
  phone_number: string;
  status: string;
  paystack_reference: string | null;
  created_at: string;
}

interface RawOrderItem {
  id?: string | number;
  name?: string;
  category?: string;
  price?: number | string;
  quantity?: number | string;
  qty?: number | string;
  image_url?: string | null;
  img?: string | null;
}

export function normalizeCustomerOrderItem(raw: RawOrderItem): CustomerOrderItem {
  const rawQty = raw.quantity ?? raw.qty ?? 1;
  const parsedQty = Number(rawQty);
  const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.floor(parsedQty) : 1;

  const parsedPrice = Number(raw.price ?? 0);
  const price = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;

  return {
    id: raw.id !== undefined && raw.id !== null ? String(raw.id) : undefined,
    name: raw.name || 'Vizid Piece',
    category: raw.category || undefined,
    price,
    quantity,
    image_url: raw.image_url ?? raw.img ?? null,
  };
}

export function normalizeCustomerOrder(raw: Record<string, any>): CustomerOrder {
  const rawItems = Array.isArray(raw.items) ? (raw.items as RawOrderItem[]) : [];
  return {
    id: String(raw.id || ''),
    user_id: String(raw.user_id || ''),
    items: rawItems.map(normalizeCustomerOrderItem),
    total_amount: Number(raw.total_amount) || 0,
    delivery_address: String(raw.delivery_address || ''),
    phone_number: String(raw.phone_number || ''),
    status: String(raw.status || 'pending').toLowerCase(),
    paystack_reference: raw.paystack_reference ? String(raw.paystack_reference) : null,
    created_at: String(raw.created_at || ''),
  };
}

export function getCustomerOrderStatusMeta(status: string): {
  label: string;
  className: string;
} {
  switch ((status || '').toLowerCase()) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'processing':
      return {
        label: 'Processing',
        className: 'bg-blue-50 text-blue-800 border-blue-200',
      };
    case 'shipped':
      return {
        label: 'Shipped',
        className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    case 'delivered':
      return {
        label: 'Delivered',
        className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      };
    case 'failed':
      return {
        label: 'Payment Failed',
        className: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'bg-stone-100 text-stone-600 border-stone-300',
      };
    case 'pending':
    default:
      return {
        label: 'Pending Payment',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
  }
}
