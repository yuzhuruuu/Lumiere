-- =====================================================================
-- 20261128000001_pm_v05_compat.sql
-- Compatibility layer untuk rancangan teknis PM (database-design_v0_5)
-- di atas implementasi v0.5 yang sudah terpasang (20261127000001..04).
-- Tidak mengubah/menghapus migration lama.
-- =====================================================================

-- 1. Enum & kolom baru -------------------------------------------------
ALTER TYPE public.reservation_status
  ADD VALUE IF NOT EXISTS 'menunggu_pembayaran' BEFORE 'dikonfirmasi';
ALTER TYPE public.reservation_status
  ADD VALUE IF NOT EXISTS 'menunggu_verifikasi' BEFORE 'dikonfirmasi';

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS cancellation_reason text;

-- PM: refund_status memakai 'sudah_dikembalikan'; kita sebelumnya 'sudah_refund'.
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_refund_status_valid;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_refund_status_valid
  CHECK (refund_status IN
    ('tidak_ada', 'menunggu_refund', 'sudah_refund', 'sudah_dikembalikan'));

-- PM: reservation_tables.is_locked boolean. Kita pakai lock_status text;
-- kolom ini mengikuti otomatis.
ALTER TABLE public.reservation_tables
  ADD COLUMN IF NOT EXISTS is_locked boolean
  GENERATED ALWAYS AS
    (lock_status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')) STORED;

-- PM: reservation_edit_logs.edited_by.
ALTER TABLE public.reservation_edit_logs
  ADD COLUMN IF NOT EXISTS edited_by uuid GENERATED ALWAYS AS (changed_by) STORED;

-- 2. Tabel table_blocks (alias table_closures) --------------------------
CREATE TABLE IF NOT EXISTS public.table_blocks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  table_id integer NOT NULL REFERENCES public.dining_tables(id) ON DELETE CASCADE,
  starts_at timestamp NOT NULL,
  ends_at timestamp NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 3),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reopened_at timestamptz,
  closure_id bigint,
  time_range tsrange GENERATED ALWAYS AS (
    tsrange(starts_at, ends_at, '[)')
  ) STORED,
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_table_blocks_table
  ON public.table_blocks (table_id)
  WHERE id IS NOT NULL;

ALTER TABLE public.table_blocks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS table_blocks_read ON public.table_blocks;
CREATE POLICY table_blocks_read ON public.table_blocks FOR SELECT TO authenticated
  USING (true);
DROP POLICY IF EXISTS table_blocks_admin_write ON public.table_blocks;
CREATE POLICY table_blocks_admin_write ON public.table_blocks FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT SELECT ON public.table_blocks TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.table_blocks TO authenticated;

-- 3. Perbaiki submit_payment_request: pelunasan boleh saat check_in -----
CREATE OR REPLACE FUNCTION public.submit_payment_request(
  p_invoice_id uuid, p_choice text, p_method public.payment_method,
  p_idempotency_key varchar(64), p_proof_path text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_reservation public.reservations%ROWTYPE;
  v_table_ids integer[];
  v_paid numeric(12,2);
  v_amount numeric(12,2);
  v_type text;
  v_payment_id uuid;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  SELECT i.* INTO v_invoice
    FROM public.invoices i
    JOIN public.reservations r ON r.id = i.reservation_id
   WHERE i.id = p_invoice_id AND r.customer_id = auth.uid()
   FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice tidak ditemukan atau bukan milik pengguna ini.';
  END IF;

  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Idempotency key wajib diisi.';
  END IF;

  SELECT id INTO v_payment_id FROM public.payments
   WHERE idempotency_key = p_idempotency_key AND invoice_id = p_invoice_id AND selected_by = auth.uid();
  IF FOUND THEN RETURN v_payment_id; END IF;

  SELECT * INTO v_reservation FROM public.reservations WHERE id = v_invoice.reservation_id;

  IF p_method NOT IN ('transfer', 'qris') THEN
    RAISE EXCEPTION 'Pembayaran tunai atau kartu debit dilakukan langsung di restoran dan dicatat oleh staf.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.restaurant_profile rp
     WHERE rp.id = 1 AND p_method::text = ANY (rp.available_payment_methods)
  ) THEN
    RAISE EXCEPTION 'Metode pembayaran sedang tidak tersedia.';
  END IF;

  IF p_proof_path IS NULL
     OR (storage.foldername(p_proof_path))[1] IS DISTINCT FROM auth.uid()::text THEN
    RAISE EXCEPTION 'Bukti pembayaran wajib diunggah untuk transfer/QRIS.';
  END IF;

  IF v_invoice.payment_status = 'dibatalkan'
     OR (p_choice = 'pelunasan'
         AND v_reservation.status NOT IN ('check_in', 'dikonfirmasi'))
     OR (p_choice <> 'pelunasan'
         AND v_reservation.status <> 'menunggu_pembayaran') THEN
    RAISE EXCEPTION 'Reservasi/invoice tidak dapat dibayar.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.payments WHERE invoice_id = p_invoice_id AND status = 'menunggu') THEN
    RAISE EXCEPTION 'Masih ada pengajuan pembayaran yang menunggu verifikasi.';
  END IF;

  SELECT ARRAY(SELECT table_id FROM public.reservation_tables WHERE reservation_id = v_reservation.id)
    INTO v_table_ids;
  IF cardinality(v_table_ids) = 0 THEN
    v_table_ids := ARRAY[v_reservation.table_id];
  END IF;

  v_start := (v_reservation.reservation_date + v_reservation.start_time) AT TIME ZONE 'Asia/Jakarta';
  v_end := v_start + make_interval(mins => v_reservation.duration_minutes);

  IF EXISTS (
    SELECT 1 FROM public.reservation_tables rt
     WHERE rt.table_id = ANY(v_table_ids)
       AND rt.reservation_id <> v_reservation.id
       AND rt.lock_status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')
       AND ((rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta',
            ((rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta')
              + make_interval(mins => rt.duration_minutes)) OVERLAPS (v_start, v_end)
  ) THEN
    RAISE EXCEPTION 'Meja sudah dikunci pelanggan lain pada jam tersebut. Pilih meja lain pada draft yang sama.'
      USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.table_closures tc
     WHERE tc.table_id = ANY(v_table_ids)
       AND tc.reopened_at IS NULL
       AND (tc.start_at, tc.end_at) OVERLAPS (v_start, v_end)
  ) THEN
    RAISE EXCEPTION 'Meja ditutup administrator pada jam tersebut. Pilih meja lain.'
      USING ERRCODE = '23P01';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
    FROM public.payments WHERE invoice_id = p_invoice_id AND status = 'berhasil';

  SELECT o_amount, o_type INTO v_amount, v_type
    FROM public.payment_amount_for(v_invoice.dp_amount, v_invoice.total_amount, v_paid, p_choice);

  INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status,
    idempotency_key, selected_by, submitted_at, proof_path, paid_at, verified_at, recorded_by
  )
  VALUES (
    p_invoice_id, v_type, p_choice, p_method, v_amount, 'menunggu',
    p_idempotency_key, auth.uid(), now(), p_proof_path, NULL, NULL, NULL
  )
  RETURNING id INTO v_payment_id;

  IF p_choice <> 'pelunasan' THEN
    UPDATE public.reservations
       SET status = 'menunggu_verifikasi'
     WHERE id = v_reservation.id;
  END IF;

  RETURN v_payment_id;
END $$;

REVOKE ALL ON FUNCTION public.submit_payment_request(uuid, text, public.payment_method, varchar, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_payment_request(uuid, text, public.payment_method, varchar, text)
  TO authenticated;

-- 4. Alias submit_payment ----------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_payment(
  p_invoice_id uuid,
  p_choice text,
  p_method public.payment_method,
  p_idempotency_key varchar(64),
  p_proof_path text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
BEGIN
  RETURN public.submit_payment_request(
    p_invoice_id, p_choice, p_method, p_idempotency_key, p_proof_path
  );
END $$;

REVOKE ALL ON FUNCTION public.submit_payment(uuid, text, public.payment_method, varchar, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_payment(uuid, text, public.payment_method, varchar, text)
  TO authenticated;

-- 4. Alias ganti meja ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.change_my_reservation_tables(
  p_reservation_id uuid,
  p_table_ids integer[]
) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  RETURN public.change_reservation_table(p_reservation_id, p_table_ids);
END $$;

REVOKE ALL ON FUNCTION public.change_my_reservation_tables(uuid, integer[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_my_reservation_tables(uuid, integer[])
  TO authenticated;

-- 5. Alias edit staf ----------------------------------------------------
CREATE OR REPLACE FUNCTION public.staff_edit_reservation(
  p_reservation_id uuid,
  p_reason text,
  p_date date DEFAULT NULL,
  p_start time DEFAULT NULL,
  p_duration integer DEFAULT NULL,
  p_guests integer DEFAULT NULL,
  p_table_ids integer[] DEFAULT NULL
) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  RETURN public.edit_reservation_request(
    p_reservation_id, p_date, p_start, p_duration, p_guests, p_table_ids, NULL, p_reason
  );
END $$;

CREATE OR REPLACE FUNCTION public.staff_replace_items(
  p_reservation_id uuid,
  p_reason text,
  p_items jsonb
) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  RETURN public.edit_reservation_request(
    p_reservation_id, NULL, NULL, NULL, NULL, NULL, p_items, p_reason
  );
END $$;

REVOKE ALL ON FUNCTION public.staff_edit_reservation(uuid, text, date, time, integer, integer, integer[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_edit_reservation(uuid, text, date, time, integer, integer, integer[])
  TO authenticated;
REVOKE ALL ON FUNCTION public.staff_replace_items(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_replace_items(uuid, text, jsonb) TO authenticated;

-- 6. Alias block/unblock meja -------------------------------------------
CREATE OR REPLACE FUNCTION public.block_table(
  p_table_id integer,
  p_starts_at timestamp,
  p_ends_at timestamp,
  p_reason text
) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  v_block_id bigint;
  v_closure_id bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang boleh menutup meja' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.table_closures (table_id, start_at, end_at, reason, created_by)
  VALUES (
    p_table_id,
    p_starts_at AT TIME ZONE 'Asia/Jakarta',
    p_ends_at AT TIME ZONE 'Asia/Jakarta',
    p_reason,
    auth.uid()
  )
  RETURNING id INTO v_closure_id;

  INSERT INTO public.table_blocks (table_id, starts_at, ends_at, reason, created_by, closure_id)
  VALUES (p_table_id, p_starts_at, p_ends_at, p_reason, auth.uid(), v_closure_id)
  RETURNING id INTO v_block_id;

  RETURN v_block_id;
END $$;

CREATE OR REPLACE FUNCTION public.unblock_table(p_block_id bigint)
RETURNS public.table_blocks
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  b public.table_blocks;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang boleh membuka meja' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO b FROM public.table_blocks
   WHERE id = p_block_id AND closure_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Penutupan meja tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.reopen_table(b.closure_id);

  UPDATE public.table_blocks SET reopened_at = now() WHERE id = p_block_id
   RETURNING * INTO b;
  RETURN b;
END $$;

REVOKE ALL ON FUNCTION public.block_table(integer, timestamp, timestamp, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_table(integer, timestamp, timestamp, text) TO authenticated;
REVOKE ALL ON FUNCTION public.unblock_table(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unblock_table(bigint) TO authenticated;

-- 7. record_payment_at_restaurant signature PM (4 arg) ------------------
CREATE OR REPLACE FUNCTION public.record_payment_at_restaurant(
  p_invoice_id uuid,
  p_method public.payment_method,
  p_reference_no text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  inv public.invoices%ROWTYPE;
  v_paid numeric(12,2);
  v_choice text;
  v_key varchar(64);
BEGIN
  SELECT * INTO inv FROM public.invoices WHERE id = p_invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
    FROM public.payments WHERE invoice_id = p_invoice_id AND status = 'berhasil';

  v_choice := CASE WHEN v_paid >= inv.dp_amount THEN 'pelunasan' ELSE 'dp_50' END;
  v_key := md5(p_invoice_id::text || coalesce(p_reference_no, '') || coalesce(p_note, ''));

  RETURN public.record_payment_at_restaurant(
    p_invoice_id, v_choice, p_method, v_key, p_reference_no
  );
END $$;

REVOKE ALL ON FUNCTION public.record_payment_at_restaurant(uuid, public.payment_method, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment_at_restaurant(uuid, public.payment_method, text, text)
  TO authenticated;

-- 8. settle_refund: pakai nilai status PM -------------------------------
CREATE OR REPLACE FUNCTION public.settle_refund(
  p_invoice_id uuid, p_action text, p_note text
) RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  inv public.invoices%ROWTYPE;
BEGIN
  IF NOT public.is_staff_or_admin() THEN
    RAISE EXCEPTION 'Hanya staf atau admin yang boleh memproses refund' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('sudah_dikembalikan', 'dp_hangus') THEN
    RAISE EXCEPTION 'Aksi harus "sudah_dikembalikan" atau "dp_hangus"' USING ERRCODE = '23514';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) < 3 THEN
    RAISE EXCEPTION 'Catatan wajib diisi (no. referensi atau alasan)' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice tidak ditemukan' USING ERRCODE = 'P0002'; END IF;
  IF inv.refund_status <> 'menunggu_refund' THEN
    RAISE EXCEPTION 'Invoice ini tidak sedang menunggu refund' USING ERRCODE = '23514';
  END IF;

  IF p_action = 'sudah_dikembalikan' THEN
    UPDATE public.invoices
       SET refund_status = 'sudah_dikembalikan', refunded_at = now(),
           refunded_by = auth.uid(), refund_note = btrim(p_note)
     WHERE id = p_invoice_id RETURNING * INTO inv;
  ELSE
    UPDATE public.invoices
       SET refund_status = 'tidak_ada', refund_amount = NULL,
           dp_forfeited_at = now(), refund_note = btrim(p_note)
     WHERE id = p_invoice_id RETURNING * INTO inv;
  END IF;

  RETURN inv;
END $$;

-- 9. get_table_availability --------------------------------------------
CREATE OR REPLACE FUNCTION public.get_table_availability(
  p_date date,
  p_start time,
  p_duration integer
) RETURNS TABLE (
  table_id integer,
  code varchar(10),
  capacity smallint,
  area varchar(40),
  is_available boolean,
  status text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  v_start := (p_date + p_start) AT TIME ZONE 'Asia/Jakarta';
  v_end := v_start + make_interval(mins => p_duration);

  RETURN QUERY
  SELECT d.id, d.code, d.capacity, d.area,
         NOT EXISTS (
           SELECT 1
             FROM public.reservation_tables rt
            WHERE rt.table_id = d.id
              AND rt.is_locked
              AND rt.time_range && tsrange(
                    p_date + p_start,
                    p_date + p_start + make_interval(mins => p_duration),
                    '[)'
                  )
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.table_blocks tb
            WHERE tb.table_id = d.id
              AND tb.reopened_at IS NULL
              AND (tb.starts_at, tb.ends_at) OVERLAPS (v_start, v_end)
         ) AS is_available,
         CASE WHEN EXISTS (
           SELECT 1 FROM public.reservation_tables rt
            WHERE rt.table_id = d.id AND rt.is_locked
              AND rt.time_range && tsrange(
                    p_date + p_start,
                    p_date + p_start + make_interval(mins => p_duration),
                    '[)'
                  )
         ) OR EXISTS (
           SELECT 1 FROM public.table_blocks tb
            WHERE tb.table_id = d.id
              AND tb.reopened_at IS NULL
              AND (tb.starts_at, tb.ends_at) OVERLAPS (v_start, v_end)
         ) THEN 'reserved' ELSE 'available' END AS status
    FROM public.dining_tables d
   WHERE d.is_active
   ORDER BY d.code;
END $$;

GRANT EXECUTE ON FUNCTION public.get_table_availability(date, time, integer) TO authenticated;
