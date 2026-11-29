-- 20261129000001_vip_fee_and_payment_gateway.sql
-- Menambahkan biaya layanan kursi/meja VIP & kolom metadata payment gateway.

-- 1. Biaya layanan VIP pada profil restoran (default Rp50.000 per meja VIP)
ALTER TABLE public.restaurant_profile
  ADD COLUMN IF NOT EXISTS vip_service_fee numeric(12,2) NOT NULL DEFAULT 50000
  CHECK (vip_service_fee >= 0);

-- 2. Biaya layanan VIP pada invoices
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS vip_service_fee numeric(12,2) NOT NULL DEFAULT 0
  CHECK (vip_service_fee >= 0);

-- Perbarui CHECK total_amount agar mengakomodasi vip_service_fee
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
    FROM pg_constraint
   WHERE conrelid = 'public.invoices'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%total_amount = (subtotal + tax_amount)%';

  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.invoices DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_total_amount_check_vip;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_total_amount_check_vip
  CHECK (total_amount = subtotal + tax_amount + vip_service_fee);

-- 3. Metadata payment gateway pada tabel payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS gateway_order_id varchar(100),
  ADD COLUMN IF NOT EXISTS gateway_channel varchar(50);

CREATE INDEX IF NOT EXISTS idx_payments_gateway_order_id
  ON public.payments (gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

-- 4. Perbarui generate_invoice_auto untuk menghitung biaya layanan VIP
CREATE OR REPLACE FUNCTION public.generate_invoice_auto(p_reservation_id uuid)
RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r         public.reservations%ROWTYPE;
  cfg       public.restaurant_profile%ROWTYPE;
  sub       numeric(12,2);
  tax       numeric(12,2);
  vip_count integer;
  vip_fee   numeric(12,2);
  tot       numeric(12,2);
  result    public.invoices;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservasi tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO result FROM public.invoices WHERE reservation_id = p_reservation_id;
  IF FOUND THEN RETURN result; END IF;

  SELECT * INTO cfg FROM public.restaurant_profile WHERE id = 1;
  SELECT COALESCE(SUM(subtotal), 0) INTO sub
    FROM public.reservation_items WHERE reservation_id = p_reservation_id;

  SELECT COUNT(*) INTO vip_count
    FROM public.reservation_tables rt
    JOIN public.dining_tables dt ON dt.id = rt.table_id
   WHERE rt.reservation_id = p_reservation_id
     AND lower(COALESCE(dt.area, '')) = 'vip';

  IF vip_count = 0 THEN
    SELECT COUNT(*) INTO vip_count
      FROM public.dining_tables dt
     WHERE dt.id = r.table_id
       AND lower(COALESCE(dt.area, '')) = 'vip';
  END IF;

  vip_fee := round(vip_count * COALESCE(cfg.vip_service_fee, 50000), 2);
  tax := round(sub * cfg.tax_percentage / 100, 2);
  tot := sub + tax + vip_fee;

  INSERT INTO public.invoices (
    reservation_id, subtotal, tax_amount, vip_service_fee, total_amount, dp_amount,
    issued_by, dp_due_at
  )
  VALUES (
    p_reservation_id, sub, tax, vip_fee, tot, round(tot * cfg.dp_percentage / 100, 2),
    r.customer_id, NULL
  )
  RETURNING * INTO result;

  RETURN result;
END $$;
