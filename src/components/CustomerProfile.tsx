import React, { useState, useEffect, useCallback } from 'react';
import {
  User,
  ShoppingBag,
  Heart,
  ChevronRight,
  AlertCircle,
  CheckCircle,
} from 'lucide-react';
import { supabase } from '../supabase';
import { StoredShopProduct } from '../store/shopStore';
import {
  CustomerOrder,
  normalizeCustomerOrder,
  getCustomerOrderStatusMeta,
} from '../orders/customerOrders';

const formatNaira = (n: number) => '₦' + n.toLocaleString('en-NG');

interface CustomerProfileProps {
  session: any;
  headingFont: React.CSSProperties;
  setCurrentPage: (page: string) => void;
  onLogout?: () => void;
  wishlistItems: StoredShopProduct[];
  onRemoveFromWishlist: (id: string | number) => void;
  onAddToCart: (product: StoredShopProduct) => void;
}

export const CustomerProfile: React.FC<CustomerProfileProps> = ({
  session,
  headingFont,
  setCurrentPage,
  onLogout,
  wishlistItems,
  onRemoveFromWishlist,
  onAddToCart,
}) => {
  const [activeTab, setActiveTab] = useState<'orders' | 'wishlist' | 'account'>('orders');
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const user = session.user;
  const name = user.user_metadata?.full_name || 'Valued Client';
  const userEmail = user.email || '';
  const createdDate = user.created_at
    ? new Date(user.created_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : 'Recent';

  const fetchMyOrders = useCallback(async () => {
    if (!user?.id) return;
    setIsLoadingOrders(true);
    setOrdersError(null);
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, user_id, items, total_amount, delivery_address, phone_number, status, paystack_reference, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }

      const normalized = (data || [])
        .map((row) => normalizeCustomerOrder(row))
        .filter((order) => order.user_id === user.id);

      setOrders(normalized);
      if (normalized.length > 0 && !expandedOrderId) {
        setExpandedOrderId(normalized[0].id);
      }
    } catch (err: any) {
      setOrdersError(err?.message || 'Unable to load your order history right now.');
    } finally {
      setIsLoadingOrders(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchMyOrders();
  }, [fetchMyOrders]);

  const showFeedback = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 2500);
  };

  return (
    <div className="w-full bg-[#FAF9F7] min-h-[85vh] py-12 sm:py-16 px-4 sm:px-6 lg:px-12">
      <div className="max-w-5xl mx-auto">
        {/* Top account banner */}
        <div className="bg-white border border-stone-200 shadow-sm p-6 sm:p-8 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-[#FAF9F7] border border-[#8B6F47]/30 text-[#8B6F47] rounded-full flex items-center justify-center shrink-0">
              <User size={24} />
            </div>
            <div>
              <p className="text-[10px] tracking-[0.25em] uppercase font-bold text-[#8B6F47] mb-1">
                Vizid Client Account
              </p>
              <h1 style={headingFont} className="text-3xl sm:text-4xl text-[#2C2C2C] font-light">
                Welcome, {name.split(' ')[0]}
              </h1>
              <p className="text-xs text-stone-500 mt-0.5">{userEmail}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setCurrentPage('shop')}
              className="bg-[#2C2C2C] text-white text-[11px] uppercase tracking-[0.2em] px-6 py-3 font-semibold hover:bg-[#8B6F47] transition-colors"
            >
              Continue Shopping
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="border border-stone-300 text-stone-700 text-[11px] uppercase tracking-[0.2em] px-5 py-3 font-semibold hover:bg-stone-50 hover:text-rose-600 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>

        {actionFeedback && (
          <div className="mb-6 p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
            <CheckCircle size={15} className="text-emerald-700 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex border-b border-stone-200 mb-8 gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`pb-3 text-xs uppercase tracking-[0.18em] font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'orders'
                ? 'border-[#2C2C2C] text-[#2C2C2C]'
                : 'border-transparent text-stone-400 hover:text-stone-700'
            }`}
          >
            <ShoppingBag size={14} />
            Order History ({orders.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('wishlist')}
            className={`pb-3 text-xs uppercase tracking-[0.18em] font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'wishlist'
                ? 'border-[#2C2C2C] text-[#2C2C2C]'
                : 'border-transparent text-stone-400 hover:text-stone-700'
            }`}
          >
            <Heart size={14} />
            Saved Wishlist ({wishlistItems.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`pb-3 text-xs uppercase tracking-[0.18em] font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'account'
                ? 'border-[#2C2C2C] text-[#2C2C2C]'
                : 'border-transparent text-stone-400 hover:text-stone-700'
            }`}
          >
            <User size={14} />
            Account Details
          </button>
        </div>

        {/* ── TAB 1: ORDER HISTORY ── */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            {isLoadingOrders ? (
              <div className="bg-white border border-stone-200 p-10 text-center space-y-3">
                <div className="w-7 h-7 border-2 border-stone-200 border-t-[#8B6F47] rounded-full animate-spin mx-auto" />
                <p className="text-xs text-stone-500">Loading your order history…</p>
              </div>
            ) : ordersError ? (
              <div className="bg-white border border-rose-200 p-8 text-center space-y-4">
                <AlertCircle size={24} className="text-rose-500 mx-auto" />
                <p className="text-sm text-rose-800">{ordersError}</p>
                <button
                  type="button"
                  onClick={fetchMyOrders}
                  className="bg-[#2C2C2C] text-white text-[11px] uppercase tracking-[0.2em] px-6 py-2.5 font-semibold hover:bg-[#8B6F47] transition-colors"
                >
                  Retry
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white border border-stone-200 p-12 text-center">
                <div className="w-14 h-14 rounded-full bg-[#FAF9F7] border border-stone-200 flex items-center justify-center mx-auto mb-4 text-stone-400">
                  <ShoppingBag size={22} />
                </div>
                <h2 style={headingFont} className="text-2xl text-[#2C2C2C] font-light mb-2">
                  No Orders Yet
                </h2>
                <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed mb-6">
                  Once you place an order in the Vizid Shop, your receipts, payment references, and delivery status will appear here.
                </p>
                <button
                  type="button"
                  onClick={() => setCurrentPage('shop')}
                  className="bg-[#2C2C2C] text-white text-[11px] uppercase tracking-[0.2em] px-8 py-3 font-semibold hover:bg-[#8B6F47] transition-colors"
                >
                  Explore the Shop
                </button>
              </div>
            ) : (
              orders.map((order) => {
                const statusMeta = getCustomerOrderStatusMeta(order.status);
                const isExpanded = expandedOrderId === order.id;
                const formattedDate = order.created_at
                  ? new Date(order.created_at).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '';

                return (
                  <div
                    key={order.id}
                    className="bg-white border border-stone-200 shadow-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOrderId(isExpanded ? null : order.id)
                      }
                      className="w-full px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left hover:bg-[#FAF9F7]/60 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-mono text-xs font-semibold text-[#2C2C2C]">
                            Order #{order.id.slice(0, 8).toUpperCase()}
                          </span>
                          <span
                            className={`text-[10px] uppercase tracking-[0.14em] font-semibold px-2.5 py-0.5 border ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500">
                          Placed {formattedDate} · {order.items.length}{' '}
                          {order.items.length === 1 ? 'item' : 'items'}
                        </p>
                      </div>

                      <div className="flex items-center gap-4">
                        <span className="text-sm font-semibold text-[#2C2C2C]">
                          {formatNaira(order.total_amount)}
                        </span>
                        <ChevronRight
                          size={16}
                          className={`text-stone-400 transition-transform ${
                            isExpanded ? 'rotate-90' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-stone-200 px-6 py-5 bg-[#FAF9F7]/50 space-y-5">
                        {/* Order Metadata */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.15em] text-stone-400 font-semibold mb-1">
                              Payment Reference
                            </p>
                            <p className="font-mono text-stone-700 break-all">
                              {order.paystack_reference || 'Pending'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.15em] text-stone-400 font-semibold mb-1">
                              Delivery Address
                            </p>
                            <p className="text-stone-700">
                              {order.delivery_address || 'Not provided'}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-[0.15em] text-stone-400 font-semibold mb-1">
                              Contact Phone
                            </p>
                            <p className="text-stone-700">
                              {order.phone_number || 'Not provided'}
                            </p>
                          </div>
                        </div>

                        {/* Line Items */}
                        <div className="bg-white border border-stone-200 divide-y divide-stone-100">
                          {order.items.map((item, idx) => (
                            <div
                              key={item.id || idx}
                              className="p-3.5 flex items-center justify-between gap-4"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {item.image_url ? (
                                  <img
                                    src={item.image_url}
                                    alt={item.name}
                                    className="w-12 h-12 object-cover bg-stone-100 shrink-0"
                                  />
                                ) : (
                                  <div className="w-12 h-12 bg-stone-100 flex items-center justify-center text-stone-400 shrink-0">
                                    <ShoppingBag size={16} />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-medium text-[#2C2C2C] truncate">
                                    {item.name}
                                  </p>
                                  <p className="text-[11px] text-stone-500">
                                    {formatNaira(item.price)} × {item.quantity}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs sm:text-sm font-semibold text-[#2C2C2C] shrink-0">
                                {formatNaira(item.price * item.quantity)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ── TAB 2: SAVED WISHLIST ── */}
        {activeTab === 'wishlist' && (
          <div>
            {wishlistItems.length === 0 ? (
              <div className="bg-white border border-stone-200 p-12 text-center">
                <div className="w-14 h-14 rounded-full bg-[#FAF9F7] border border-stone-200 flex items-center justify-center mx-auto mb-4 text-stone-400">
                  <Heart size={22} />
                </div>
                <h2 style={headingFont} className="text-2xl text-[#2C2C2C] font-light mb-2">
                  No Saved Favourites
                </h2>
                <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed mb-6">
                  Save your favourite furnishings and architectural pieces while browsing the shop.
                </p>
                <button
                  type="button"
                  onClick={() => setCurrentPage('shop')}
                  className="bg-[#2C2C2C] text-white text-[11px] uppercase tracking-[0.2em] px-8 py-3 font-semibold hover:bg-[#8B6F47] transition-colors"
                >
                  Browse Shop
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {wishlistItems.map((product) => (
                  <div
                    key={product.id}
                    className="bg-white border border-stone-200 overflow-hidden flex flex-col"
                  >
                    <div className="aspect-square bg-[#f5f3f0] overflow-hidden">
                      <img
                        src={product.img}
                        alt={product.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.14em] text-stone-400 font-medium">
                          {product.category}
                        </p>
                        <h3 className="text-sm text-[#2C2C2C] mt-1 font-normal">
                          {product.name}
                        </h3>
                        <p className="text-xs font-semibold text-[#2C2C2C] mt-1">
                          {formatNaira(product.priceNaira)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onAddToCart(product);
                            showFeedback(`${product.name} added to your cart.`);
                          }}
                          className="flex-1 bg-[#2C2C2C] text-white text-[10px] uppercase tracking-[0.16em] py-2.5 font-semibold hover:bg-[#8B6F47] transition-colors"
                        >
                          Add to Cart
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveFromWishlist(product.id);
                            showFeedback(`Removed ${product.name} from saved items.`);
                          }}
                          className="border border-stone-300 text-stone-600 hover:text-rose-600 text-[10px] uppercase tracking-[0.14em] px-3 py-2.5 transition-colors"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── TAB 3: ACCOUNT DETAILS ── */}
        {activeTab === 'account' && (
          <div className="bg-white border border-stone-200 p-6 sm:p-8 max-w-xl">
            <h2 style={headingFont} className="text-2xl text-[#2C2C2C] font-light mb-6">
              Client Information
            </h2>
            <div className="space-y-4 text-xs">
              <div className="flex justify-between border-b border-stone-200 pb-3">
                <span className="text-stone-500">Full Name</span>
                <span className="font-semibold text-stone-800">{name}</span>
              </div>
              <div className="flex justify-between border-b border-stone-200 pb-3">
                <span className="text-stone-500">Email Address</span>
                <span className="font-semibold text-stone-800">{userEmail}</span>
              </div>
              <div className="flex justify-between border-b border-stone-200 pb-3">
                <span className="text-stone-500">Member Since</span>
                <span className="font-semibold text-stone-800">{createdDate}</span>
              </div>
              <div className="flex justify-between pt-1">
                <span className="text-stone-500">Total Orders Placed</span>
                <span className="font-semibold text-stone-800">{orders.length}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
