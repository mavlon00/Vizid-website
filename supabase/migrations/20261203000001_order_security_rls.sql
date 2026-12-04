-- Reference RLS hardening migration for Vizid Decor orders.
-- Review and apply in Supabase SQL Editor AFTER deploying the `create-order` Edge Function.
-- Do NOT allow browser clients to insert or update `orders` directly:
--   * Order creation happens exclusively in `create-order` (service role).
--   * Payment status transitions (`pending` -> `paid` / `failed`) happen exclusively in
--     `verify-payment` and `paystack-webhook` (service role).
--   * Fulfillment transitions (`paid` -> `processing` -> `shipped` -> `delivered` / `cancelled`)
--     are restricted to admin users (`profiles.role = 'admin'`).

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Remove permissive customer insert/update policies if present (adjust names to match live DB)
DROP POLICY IF EXISTS "Users can insert own orders" ON public.orders;
DROP POLICY IF EXISTS "Users can update own orders" ON public.orders;
DROP POLICY IF EXISTS "Customers can create orders" ON public.orders;

-- Customers may read only their own orders
DROP POLICY IF EXISTS "Users can read own orders" ON public.orders;
CREATE POLICY "Users can read own orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Admins may read all orders
DROP POLICY IF EXISTS "Admins can read all orders" ON public.orders;
CREATE POLICY "Admins can read all orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
    )
  );

-- Admins may update order fulfillment status
DROP POLICY IF EXISTS "Admins can update orders" ON public.orders;
CREATE POLICY "Admins can update orders"
  ON public.orders
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
    )
  );
