import React from 'react';
import { Heart, ShoppingBag, X } from 'lucide-react';
import { StoredShopProduct } from '../store/shopStore';

const formatNaira = (n: number) => '₦' + n.toLocaleString('en-NG');

interface WishlistDrawerProps {
  open: boolean;
  onClose: () => void;
  items: StoredShopProduct[];
  onRemove: (id: string | number) => void;
  onAddToCart: (product: StoredShopProduct) => void;
  onExploreShop?: () => void;
  headingFont: React.CSSProperties;
}

export const WishlistDrawer: React.FC<WishlistDrawerProps> = ({
  open,
  onClose,
  items,
  onRemove,
  onAddToCart,
  onExploreShop,
  headingFont,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-md bg-white h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-stone-200">
          <div className="flex items-center gap-2.5">
            <Heart size={18} className="text-[#8B6F47]" />
            <h2 style={headingFont} className="text-2xl text-[#2C2C2C] font-light">
              Saved Favourites
            </h2>
            <span className="text-[11px] text-stone-400 font-medium">
              ({items.length})
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-stone-400 hover:text-stone-900 transition-colors p-1"
            aria-label="Close wishlist"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 px-4">
              <div className="w-14 h-14 rounded-full bg-[#FAF9F7] border border-stone-200 flex items-center justify-center mb-4 text-stone-400">
                <Heart size={22} />
              </div>
              <h3 style={headingFont} className="text-2xl text-[#2C2C2C] font-light mb-2">
                Your Wishlist is Empty
              </h3>
              <p className="text-xs text-stone-500 max-w-xs leading-relaxed mb-6">
                Tap the heart icon on any piece in the Vizid Shop to save it here for later.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onExploreShop?.();
                }}
                className="bg-[#2C2C2C] text-white text-[11px] uppercase tracking-[0.2em] px-8 py-3 font-semibold hover:bg-[#8B6F47] transition-colors"
              >
                Explore Shop
              </button>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {items.map((product) => (
                <div key={product.id} className="py-4 flex gap-4">
                  <div className="w-20 h-20 bg-[#f5f3f0] shrink-0 overflow-hidden">
                    <img
                      src={product.img}
                      alt={product.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.14em] text-stone-400 font-medium">
                        {product.category}
                      </p>
                      <h4 className="text-sm text-[#2C2C2C] font-normal truncate mt-0.5">
                        {product.name}
                      </h4>
                      <p className="text-xs font-semibold text-[#2C2C2C] mt-1">
                        {formatNaira(product.priceNaira)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 mt-3">
                      <button
                        type="button"
                        onClick={() => onAddToCart(product)}
                        className="flex items-center gap-1.5 bg-[#2C2C2C] text-white text-[10px] uppercase tracking-[0.16em] px-3.5 py-2 font-semibold hover:bg-[#8B6F47] transition-colors"
                      >
                        <ShoppingBag size={12} />
                        Add to Cart
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemove(product.id)}
                        className="text-[10px] uppercase tracking-[0.14em] text-stone-400 hover:text-rose-600 transition-colors"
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
      </div>
    </div>
  );
};
