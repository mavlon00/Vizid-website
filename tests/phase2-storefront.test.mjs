import test from 'node:test';
import assert from 'node:assert/strict';

import {
  loadCart,
  saveCart,
  loadWishlist,
  saveWishlist,
  addCartItem,
  removeCartItem,
  updateCartQty,
  toggleWishlistItem,
  removeWishlistItem,
  isProductWishlisted,
  reconcileShopStateOnAuthChange,
} from '../src/store/shopStore.ts';
import {
  normalizeCustomerOrder,
  getCustomerOrderStatusMeta,
} from '../src/orders/customerOrders.ts';
import {
  parseCreateOrderPayload,
  generateIdempotentReference,
  OrderValidationError,
} from '../supabase/functions/_shared/orderLogic.ts';
import {
  buildCreateOrderPayload,
  createCheckoutIdempotencyKey,
} from '../src/orders/checkout.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const sampleChair = {
  id: 'prod-chair',
  name: 'Afro-Minimalist Lounge Chair',
  category: 'Furniture',
  priceNaira: 185000,
  img: '/chair.jpg',
};

const sampleLamp = {
  id: 'prod-lamp',
  name: 'Brass Pendant Lamp',
  category: 'Lighting',
  priceNaira: 75000,
  img: '/lamp.jpg',
};

test('cart and wishlist persist across browser refreshes', () => {
  const storage = createMemoryStorage();

  let cart = addCartItem([], sampleChair);
  cart = addCartItem(cart, sampleChair);
  cart = updateCartQty(cart, sampleChair.id, 1);
  saveCart(cart, 'user-1', storage);

  const { next: wishlist, added } = toggleWishlistItem([], sampleLamp);
  assert.equal(added, true);
  saveWishlist(wishlist, 'user-1', storage);

  // Simulate browser refresh by loading fresh from storage
  const reloadedCart = loadCart('user-1', storage);
  const reloadedWishlist = loadWishlist('user-1', storage);

  assert.equal(reloadedCart.length, 1);
  assert.equal(reloadedCart[0].qty, 3);
  assert.equal(reloadedWishlist.length, 1);
  assert.equal(isProductWishlisted(reloadedWishlist, sampleLamp.id), true);

  const afterRemove = removeCartItem(reloadedCart, sampleChair.id);
  assert.equal(afterRemove.length, 0);
  const afterWishlistRemove = removeWishlistItem(reloadedWishlist, sampleLamp.id);
  assert.equal(afterWishlistRemove.length, 0);
});

test('auth transitions merge guest items on sign-in and preserve user items across sign-out', () => {
  const storage = createMemoryStorage();

  // Pre-existing saved items for user-42
  saveCart([{ ...sampleChair, qty: 1 }], 'user-42', storage);
  saveWishlist([sampleChair], 'user-42', storage);

  // Guest adds items before signing in
  const guestCart = [{ ...sampleChair, qty: 2 }, { ...sampleLamp, qty: 1 }];
  const guestWishlist = [sampleLamp];
  saveCart(guestCart, null, storage);
  saveWishlist(guestWishlist, null, storage);

  // Guest -> Signed in
  const afterSignIn = reconcileShopStateOnAuthChange({
    previousUserId: null,
    nextUserId: 'user-42',
    currentCart: guestCart,
    currentWishlist: guestWishlist,
    storage,
  });

  assert.equal(afterSignIn.cart.length, 2);
  assert.equal(afterSignIn.cart.find((i) => i.id === 'prod-chair').qty, 3);
  assert.equal(afterSignIn.wishlist.length, 2);

  // Signed in -> Signed out
  const afterSignOut = reconcileShopStateOnAuthChange({
    previousUserId: 'user-42',
    nextUserId: null,
    currentCart: afterSignIn.cart,
    currentWishlist: afterSignIn.wishlist,
    storage,
  });

  assert.equal(afterSignOut.cart.length, 0);
  assert.equal(afterSignOut.wishlist.length, 0);

  // Re-sign-in restores user's saved items without double-merging
  const afterReSignIn = reconcileShopStateOnAuthChange({
    previousUserId: null,
    nextUserId: 'user-42',
    currentCart: afterSignOut.cart,
    currentWishlist: afterSignOut.wishlist,
    storage,
  });

  assert.equal(afterReSignIn.cart.find((i) => i.id === 'prod-chair').qty, 3);
  assert.equal(afterReSignIn.wishlist.length, 2);
});

test('customer order normalization handles both canonical and legacy items and status badges', () => {
  const normalized = normalizeCustomerOrder({
    id: 'ord-abc12345',
    user_id: 'user-42',
    items: [
      { id: '1', name: 'Legacy Sofa', price: 320000, qty: 2, img: '/sofa.jpg' },
      { id: '2', name: 'Modern Rug', price: 95000, quantity: 1, image_url: '/rug.jpg' },
    ],
    total_amount: 735000,
    delivery_address: 'Lekki, Lagos',
    phone_number: '08031234567',
    status: 'shipped',
    paystack_reference: 'VIZID-IDEM-1234',
    created_at: '2026-12-01T10:00:00Z',
  });

  assert.equal(normalized.items[0].quantity, 2);
  assert.equal(normalized.items[0].image_url, '/sofa.jpg');
  assert.equal(normalized.items[1].quantity, 1);
  assert.equal(normalized.items[1].image_url, '/rug.jpg');

  assert.equal(getCustomerOrderStatusMeta('shipped').label, 'Shipped');
  assert.equal(getCustomerOrderStatusMeta('delivered').label, 'Delivered');
  assert.equal(getCustomerOrderStatusMeta('pending').label, 'Pending Payment');
  assert.equal(getCustomerOrderStatusMeta('failed').label, 'Payment Failed');
});

test('checkout idempotency key produces deterministic server reference per user', async () => {
  const key = createCheckoutIdempotencyKey();
  const payload = buildCreateOrderPayload({
    items: [{ id: 'prod-chair', qty: 1 }],
    deliveryAddress: '14 Admiralty Way, Lagos',
    phoneNumber: '+2348031234567',
    idempotencyKey: key,
  });

  const parsed = parseCreateOrderPayload(payload);
  assert.equal(parsed.idempotency_key, key);

  const refA = await generateIdempotentReference('user-1', key);
  const refB = await generateIdempotentReference('user-1', key);
  const refOtherUser = await generateIdempotentReference('user-2', key);

  assert.equal(refA, refB);
  assert.notEqual(refA, refOtherUser);
  assert.match(refA, /^VIZID-IDEM-[0-9A-F]{24}$/);

  assert.throws(
    () =>
      parseCreateOrderPayload({
        ...payload,
        idempotency_key: 'bad key with spaces!',
      }),
    OrderValidationError,
  );
});
