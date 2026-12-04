/**
 * Centralized, dependency-free cart and wishlist state + persistence helpers.
 * Persists across page navigation, browser refreshes, and auth transitions
 * without losing customer items.
 */

export interface StoredShopProduct {
  id: string | number;
  name: string;
  category: string;
  priceNaira: number;
  img: string;
  badge?: string;
  secondaryBadge?: string;
  description?: string;
  height?: 'short' | 'tall' | 'medium';
}

export interface StoredCartItem extends StoredShopProduct {
  qty: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const GUEST_CART_KEY = 'vizid_cart_v1';
const GUEST_WISHLIST_KEY = 'vizid_wishlist_v1';

export const cartStorageKey = (userId?: string | null): string =>
  userId ? `vizid_cart_user_${userId}` : GUEST_CART_KEY;

export const wishlistStorageKey = (userId?: string | null): string =>
  userId ? `vizid_wishlist_user_${userId}` : GUEST_WISHLIST_KEY;

const safeStorage = (storage?: StorageLike | null): StorageLike | null => {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
};

const normalizeId = (id: string | number): string => String(id);

export function loadCart(userId?: string | null, storage?: StorageLike | null): StoredCartItem[] {
  const store = safeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(cartStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.id !== undefined && item.name)
      .map((item) => ({
        ...item,
        priceNaira: Number(item.priceNaira) || 0,
        qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
      }));
  } catch {
    return [];
  }
}

export function saveCart(
  items: StoredCartItem[],
  userId?: string | null,
  storage?: StorageLike | null,
): void {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    store.setItem(cartStorageKey(userId), JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

export function loadWishlist(
  userId?: string | null,
  storage?: StorageLike | null,
): StoredShopProduct[] {
  const store = safeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(wishlistStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.id !== undefined && item.name)
      .map((item) => ({
        ...item,
        priceNaira: Number(item.priceNaira) || 0,
      }));
  } catch {
    return [];
  }
}

export function saveWishlist(
  items: StoredShopProduct[],
  userId?: string | null,
  storage?: StorageLike | null,
): void {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    store.setItem(wishlistStorageKey(userId), JSON.stringify(items));
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

export function addCartItem(
  items: StoredCartItem[],
  product: StoredShopProduct,
): StoredCartItem[] {
  const targetId = normalizeId(product.id);
  const existing = items.find((i) => normalizeId(i.id) === targetId);
  if (existing) {
    return items.map((i) =>
      normalizeId(i.id) === targetId ? { ...i, qty: i.qty + 1 } : i,
    );
  }
  return [...items, { ...product, qty: 1 }];
}

export function removeCartItem(
  items: StoredCartItem[],
  id: string | number,
): StoredCartItem[] {
  const targetId = normalizeId(id);
  return items.filter((i) => normalizeId(i.id) !== targetId);
}

export function updateCartQty(
  items: StoredCartItem[],
  id: string | number,
  delta: number,
): StoredCartItem[] {
  const targetId = normalizeId(id);
  return items
    .map((i) => (normalizeId(i.id) === targetId ? { ...i, qty: i.qty + delta } : i))
    .filter((i) => i.qty > 0);
}

export function isProductWishlisted(
  wishlist: StoredShopProduct[],
  id: string | number,
): boolean {
  const targetId = normalizeId(id);
  return wishlist.some((i) => normalizeId(i.id) === targetId);
}

export function toggleWishlistItem(
  wishlist: StoredShopProduct[],
  product: StoredShopProduct,
): { next: StoredShopProduct[]; added: boolean } {
  const targetId = normalizeId(product.id);
  if (wishlist.some((i) => normalizeId(i.id) === targetId)) {
    return {
      next: wishlist.filter((i) => normalizeId(i.id) !== targetId),
      added: false,
    };
  }
  return {
    next: [product, ...wishlist],
    added: true,
  };
}

export function removeWishlistItem(
  wishlist: StoredShopProduct[],
  id: string | number,
): StoredShopProduct[] {
  const targetId = normalizeId(id);
  return wishlist.filter((i) => normalizeId(i.id) !== targetId);
}

export function mergeCarts(
  primary: StoredCartItem[],
  secondary: StoredCartItem[],
): StoredCartItem[] {
  const map = new Map<string, StoredCartItem>();
  for (const item of primary) {
    map.set(normalizeId(item.id), { ...item });
  }
  for (const item of secondary) {
    const key = normalizeId(item.id);
    const existing = map.get(key);
    if (existing) {
      map.set(key, { ...existing, qty: existing.qty + item.qty });
    } else {
      map.set(key, { ...item });
    }
  }
  return Array.from(map.values());
}

export function mergeWishlists(
  primary: StoredShopProduct[],
  secondary: StoredShopProduct[],
): StoredShopProduct[] {
  const map = new Map<string, StoredShopProduct>();
  for (const item of primary) {
    map.set(normalizeId(item.id), item);
  }
  for (const item of secondary) {
    const key = normalizeId(item.id);
    if (!map.has(key)) {
      map.set(key, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Reconcile persisted cart & wishlist when authentication state changes.
 * - Guest -> Signed in: merges any guest items into the user's saved items and clears guest bucket.
 * - Signed in -> Signed out: keeps user's saved items intact under their user key, restores guest bucket.
 */
export function reconcileShopStateOnAuthChange(args: {
  previousUserId: string | null;
  nextUserId: string | null;
  currentCart: StoredCartItem[];
  currentWishlist: StoredShopProduct[];
  storage?: StorageLike | null;
}): { cart: StoredCartItem[]; wishlist: StoredShopProduct[] } {
  const { previousUserId, nextUserId, currentCart, currentWishlist, storage } = args;
  const store = safeStorage(storage);

  if (previousUserId === nextUserId) {
    return { cart: currentCart, wishlist: currentWishlist };
  }

  // Signing in (guest -> authenticated)
  if (!previousUserId && nextUserId) {
    const savedUserCart = loadCart(nextUserId, store);
    const savedUserWishlist = loadWishlist(nextUserId, store);
    const guestCart = currentCart.length > 0 ? currentCart : loadCart(null, store);
    const guestWishlist = currentWishlist.length > 0 ? currentWishlist : loadWishlist(null, store);

    const mergedCart = mergeCarts(savedUserCart, guestCart);
    const mergedWishlist = mergeWishlists(savedUserWishlist, guestWishlist);

    saveCart(mergedCart, nextUserId, store);
    saveWishlist(mergedWishlist, nextUserId, store);
    // Clear guest bucket once merged so next sign-in won't double-merge
    saveCart([], null, store);
    saveWishlist([], null, store);

    return { cart: mergedCart, wishlist: mergedWishlist };
  }

  // Signing out (authenticated -> guest)
  if (previousUserId && !nextUserId) {
    // Persist user's latest state under their user key before switching to guest
    saveCart(currentCart, previousUserId, store);
    saveWishlist(currentWishlist, previousUserId, store);

    return {
      cart: loadCart(null, store),
      wishlist: loadWishlist(null, store),
    };
  }

  // Switching directly between two authenticated users
  saveCart(currentCart, previousUserId, store);
  saveWishlist(currentWishlist, previousUserId, store);
  return {
    cart: loadCart(nextUserId, store),
    wishlist: loadWishlist(nextUserId, store),
  };
}
