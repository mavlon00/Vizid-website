-- Admin authorization, product/storage protection, studio inquiries, and newsletter RLS.
-- Review and apply in Supabase SQL Editor.

-- 1. Helper function to check admin role safely (SECURITY DEFINER avoids recursive RLS on profiles)
CREATE OR REPLACE FUNCTION public.is_vizid_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- 2. Profiles RLS: users may read their own profile; only admins/service role may change roles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_vizid_admin());

DROP POLICY IF EXISTS "Users cannot escalate role" ON public.profiles;
CREATE POLICY "Users cannot escalate role"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
  );

-- 3. Products RLS: public read, admin-only write
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view products" ON public.products;
CREATE POLICY "Public can view products"
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins can insert products" ON public.products;
CREATE POLICY "Admins can insert products"
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_vizid_admin());

DROP POLICY IF EXISTS "Admins can update products" ON public.products;
CREATE POLICY "Admins can update products"
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (public.is_vizid_admin())
  WITH CHECK (public.is_vizid_admin());

DROP POLICY IF EXISTS "Admins can delete products" ON public.products;
CREATE POLICY "Admins can delete products"
  ON public.products
  FOR DELETE
  TO authenticated
  USING (public.is_vizid_admin());

-- 4. Product Images Storage Bucket RLS: public read, admin-only write/delete
DROP POLICY IF EXISTS "Public can view product images" ON storage.objects;
CREATE POLICY "Public can view product images"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Admins can upload product images" ON storage.objects;
CREATE POLICY "Admins can upload product images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_vizid_admin());

DROP POLICY IF EXISTS "Admins can update product images" ON storage.objects;
CREATE POLICY "Admins can update product images"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_vizid_admin());

DROP POLICY IF EXISTS "Admins can delete product images" ON storage.objects;
CREATE POLICY "Admins can delete product images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_vizid_admin());

-- 5. Studio Inquiries table (replaces Netlify Forms for Work With Us)
CREATE TABLE IF NOT EXISTS public.studio_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_type text NOT NULL,
  city text NOT NULL,
  state text NOT NULL,
  sqft text NOT NULL,
  start_timeline text NOT NULL,
  completion_timeline text NOT NULL,
  portfolio_alignment text,
  pinterest_url text,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_inquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can submit studio inquiries" ON public.studio_inquiries;
CREATE POLICY "Anyone can submit studio inquiries"
  ON public.studio_inquiries
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can read studio inquiries" ON public.studio_inquiries;
CREATE POLICY "Admins can read studio inquiries"
  ON public.studio_inquiries
  FOR SELECT
  TO authenticated
  USING (public.is_vizid_admin());

DROP POLICY IF EXISTS "Admins can update studio inquiries" ON public.studio_inquiries;
CREATE POLICY "Admins can update studio inquiries"
  ON public.studio_inquiries
  FOR UPDATE
  TO authenticated
  USING (public.is_vizid_admin())
  WITH CHECK (public.is_vizid_admin());

-- 6. Newsletter Subscribers RLS: allow public subscribe, restrict reads to admins
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can subscribe to newsletter" ON public.newsletter_subscribers;
CREATE POLICY "Anyone can subscribe to newsletter"
  ON public.newsletter_subscribers
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can read newsletter subscribers" ON public.newsletter_subscribers;
CREATE POLICY "Admins can read newsletter subscribers"
  ON public.newsletter_subscribers
  FOR SELECT
  TO authenticated
  USING (public.is_vizid_admin());
