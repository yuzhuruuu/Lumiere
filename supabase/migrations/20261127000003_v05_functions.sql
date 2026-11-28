-- =====================================================================
-- 20261127000003_v05_functions.sql
-- PRD v0.5: reservasi mandiri, invoice otomatis, kunci meja saat bukti
-- diunggah, hapus approval staf, edit terbatas, tutup meja, refund kelebihan.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. HAPUS FUNGSI/ROUTE LAMA
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.approve_reservation(uuid);
DROP FUNCTION IF EXISTS public.create_reservation_for_customer(
  uuid, varchar, varchar, varchar, date, time, integer, integer, integer, jsonb, text
);
DROP FUNCTION IF EXISTS public.submit_payment_request(
  uuid, text, public.payment_method, varchar, text
);
DROP FUNCTION IF EXISTS public.create_reservation(
  varchar, varchar, varchar, date, time, integer, integer, integer, jsonb, text
);

REVOKE ALL ON FUNCTION public.generate_invoice(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. ATURAN RESERVASI (kapasitas total dicek di reservation_tables)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_reservation_rules() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  t dining_tables%ROWTYPE;
  h operating_hours%ROWTYPE;
  slot_start timestamp;
  slot_end timestamp;
  v_today date;
  v_now_time time;
  v_check_time boolean := false;
BEGIN
  SELECT * INTO t FROM dining_tables WHERE id = NEW.table_id;

  IF TG_OP = 'UPDATE' AND NEW.table_id IS DISTINCT FROM OLD.table_id
     AND NEW.status NOT IN ('menunggu_pembayaran', 'menunggu_verifikasi', 'dikonfirmasi', 'check_in') THEN
    RAISE EXCEPTION 'Meja hanya dapat dipindahkan untuk reservasi yang masih aktif'
      USING ERRCODE = '23514';
  END IF;

  IF NOT t.is_active THEN
    RAISE EXCEPTION 'Meja % sedang tidak aktif', t.code USING ERRCODE = '23514';
  END IF;

  SELECT * INTO h FROM operating_hours
   WHERE day_of_week = extract(dow FROM NEW.reservation_date)::smallint;

  IF NOT FOUND OR h.is_closed THEN
    RAISE EXCEPTION 'Restoran tutup pada tanggal tersebut' USING ERRCODE = '23514';
  END IF;

  slot_start := NEW.reservation_date + NEW.start_time;
  slot_end := slot_start + make_interval(mins => NEW.duration_minutes);

  IF NEW.start_time < h.open_time OR slot_end > (NEW.reservation_date + h.close_time) THEN
    RAISE EXCEPTION 'Waktu reservasi di luar jam operasional (% - %)', h.open_time, h.close_time
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_check_time := true;
  ELSIF TG_OP = 'UPDATE' AND (
    NEW.reservation_date IS DISTINCT FROM OLD.reservation_date OR
    NEW.start_time IS DISTINCT FROM OLD.start_time
  ) THEN
    v_check_time := true;
  END IF;

  IF v_check_time THEN
    v_today := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    v_now_time := (now() AT TIME ZONE 'Asia/Jakarta')::time;

    IF NEW.reservation_date < v_today THEN
      RAISE EXCEPTION 'Tanggal reservasi tidak boleh di masa lalu' USING ERRCODE = '23514';
    END IF;
    IF NEW.reservation_date = v_today AND NEW.start_time <= v_now_time THEN
      RAISE EXCEPTION 'Waktu reservasi hari ini sudah lewat' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 2. TRANSISI STATUS v0.5
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_reservation_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;

  IF NOT (
       (OLD.status = 'menunggu_pembayaran' AND NEW.status IN ('menunggu_verifikasi', 'dibatalkan'))
    OR (OLD.status = 'menunggu_verifikasi' AND NEW.status IN ('dikonfirmasi', 'menunggu_pembayaran', 'dibatalkan'))
    OR (OLD.status = 'dikonfirmasi'       AND NEW.status IN ('check_in', 'dibatalkan', 'tidak_hadir'))
    OR (OLD.status = 'check_in'           AND NEW.status IN ('selesai'))
  ) THEN
    RAISE EXCEPTION 'Transisi status reservasi % -> % tidak diizinkan', OLD.status, NEW.status
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 3. INVOCE OTOMATIS (dipanggil oleh create_reservation)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_invoice_auto(p_reservation_id uuid)
RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.reservations%ROWTYPE;
  cfg public.restaurant_profile%ROWTYPE;
  sub numeric(12,2);
  tax numeric(12,2);
  tot numeric(12,2);
  result public.invoices;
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

  tax := round(sub * cfg.tax_percentage / 100, 2);
  tot := sub + tax;

  INSERT INTO public.invoices (
    reservation_id, subtotal, tax_amount, total_amount, dp_amount,
    issued_by, dp_due_at
  )
  VALUES (
    p_reservation_id, sub, tax, tot, round(tot * cfg.dp_percentage / 100, 2),
    r.customer_id, NULL
  )
  RETURNING * INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.generate_invoice_auto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_invoice_auto(uuid) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. CREATE RESERVATION: mandiri + multi-meja + invoice otomatis
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_reservation(
  p_contact_name     varchar,
  p_contact_phone    varchar,
  p_contact_email    varchar,
  p_reservation_date date,
  p_start_time       time,
  p_duration_minutes integer,
  p_guest_count      integer,
  p_table_ids        integer[],
  p_items            jsonb,
  p_notes            text DEFAULT NULL
) RETURNS public.reservations
LANGUAGE plpgsql AS $$
DECLARE
  r public.reservations;
  v_total integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Anda harus login' USING ERRCODE = '28000';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu menu' USING ERRCODE = '23514';
  END IF;

  IF p_table_ids IS NULL OR cardinality(p_table_ids) = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu meja' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.dining_tables
     WHERE id = ANY(p_table_ids) AND NOT is_active
  ) THEN
    RAISE EXCEPTION 'Ada meja yang tidak aktif' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(SUM(capacity), 0) INTO v_total
    FROM public.dining_tables WHERE id = ANY(p_table_ids);

  IF v_total < p_guest_count THEN
    RAISE EXCEPTION 'Kapasitas total meja tidak cukup untuk % tamu', p_guest_count
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.dining_tables d
     WHERE d.id = ANY(p_table_ids) AND (v_total - d.capacity) >= p_guest_count
  ) THEN
    RAISE EXCEPTION 'Pilihan meja berlebihan: satu meja masih bisa dikurangi'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.reservations (
    customer_id, contact_name, contact_phone, contact_email,
    reservation_date, start_time, duration_minutes, guest_count,
    table_id, status, notes
  )
  VALUES (
    auth.uid(), p_contact_name, p_contact_phone, p_contact_email,
    p_reservation_date, p_start_time, p_duration_minutes, p_guest_count,
    p_table_ids[1], 'menunggu_pembayaran', p_notes
  )
  RETURNING * INTO r;

  INSERT INTO public.reservation_tables (
    reservation_id, table_id, reservation_date, start_time, duration_minutes, lock_status
  )
  SELECT r.id, t, p_reservation_date, p_start_time, p_duration_minutes, 'tidak_aktif'
    FROM unnest(p_table_ids) AS t;

  INSERT INTO public.reservation_items (reservation_id, menu_item_id, quantity, unit_price)
  SELECT r.id, (e ->> 'menu_item_id')::integer, (e ->> 'quantity')::smallint, 0
    FROM jsonb_array_elements(p_items) AS e;

  PERFORM public.generate_invoice_auto(r.id);

  RETURN r;
END $$;

GRANT EXECUTE ON FUNCTION public.create_reservation(
  varchar, varchar, varchar, date, time, integer, integer, integer[], jsonb, text
) TO authenticated;

-- ---------------------------------------------------------------------
-- 5. RLS: pelanggan hanya bisa membuat draft menunggu_pembayaran
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS reservations_insert_own ON public.reservations;
DROP POLICY IF EXISTS reservations_insert_own_v04 ON public.reservations;
DROP POLICY IF EXISTS reservations_insert_own_v05 ON public.reservations;
CREATE POLICY reservations_insert_own_v05 ON public.reservations FOR INSERT TO authenticated
  WITH CHECK (
    customer_id = auth.uid()
    AND status = 'menunggu_pembayaran'
    AND public.current_user_role() = 'pelanggan'
  );

DROP POLICY IF EXISTS reservation_items_insert_own ON public.reservation_items;
CREATE POLICY reservation_items_insert_own ON public.reservation_items FOR INSERT TO authenticated
  WITH CHECK (
    public.owns_reservation(reservation_id)
    AND EXISTS (SELECT 1 FROM public.reservations r
                 WHERE r.id = reservation_id AND r.status = 'menunggu_pembayaran')
  );

-- ---------------------------------------------------------------------
-- 6. PENGAJUAN PEMBAYARAN: kunci meja, tanpa deadline
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_payment_request(
  p_invoice_id      uuid,
  p_choice          text,
  p_method          public.payment_method,
  p_idempotency_key varchar(64),
  p_proof_path      text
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

-- ---------------------------------------------------------------------
-- 7. VERIFIKASI PEMBAYARAN: terima -> dikonfirmasi, tolak -> draft
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_payment(
  p_payment_id uuid, p_decision text, p_note text DEFAULT NULL
) RETURNS public.payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  pay public.payments%ROWTYPE;
  inv public.invoices%ROWTYPE;
  res public.reservations%ROWTYPE;
BEGIN
  IF NOT public.is_staff_or_admin() THEN
    RAISE EXCEPTION 'Hanya staf atau admin yang boleh memverifikasi pembayaran' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('terima', 'tolak') THEN
    RAISE EXCEPTION 'Keputusan harus "terima" atau "tolak"' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pembayaran tidak ditemukan' USING ERRCODE = 'P0002'; END IF;
  IF pay.status <> 'menunggu' THEN
    RAISE EXCEPTION 'Pembayaran ini sudah diproses (status: %)', pay.status USING ERRCODE = '23514';
  END IF;

  SELECT * INTO inv FROM public.invoices WHERE id = pay.invoice_id FOR UPDATE;
  SELECT * INTO res FROM public.reservations WHERE id = inv.reservation_id;

  IF p_decision = 'terima' THEN
    UPDATE public.payments
       SET status = 'berhasil', paid_at = now(), verified_at = now(),
           verified_by = auth.uid(), recorded_by = auth.uid(),
           verification_note = NULLIF(btrim(p_note), '')
     WHERE id = p_payment_id
     RETURNING * INTO pay;

    SELECT * INTO inv FROM public.invoices WHERE id = pay.invoice_id;
    IF res.status = 'menunggu_verifikasi'
       AND inv.payment_status IN ('dp_dibayar', 'lunas') THEN
      UPDATE public.reservations
         SET status = 'dikonfirmasi'
       WHERE id = res.id;
    END IF;
  ELSE
    IF p_note IS NULL OR char_length(btrim(p_note)) < 5 THEN
      RAISE EXCEPTION 'Alasan penolakan wajib diisi (minimal 5 karakter)' USING ERRCODE = '23514';
    END IF;

    UPDATE public.payments
       SET status = 'gagal', verified_at = now(), verified_by = auth.uid(),
           verification_note = btrim(p_note)
     WHERE id = p_payment_id
     RETURNING * INTO pay;

    -- Tolak bukti → meja dilepas, kembali ke draft menunggu pembayaran.
    IF res.status = 'menunggu_verifikasi' THEN
      UPDATE public.reservations
         SET status = 'menunggu_pembayaran', dp_due_at = NULL
       WHERE id = res.id;
    END IF;
  END IF;

  RETURN pay;
END $$;

REVOKE ALL ON FUNCTION public.verify_payment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_payment(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------
-- 8. PEMBERSIHAN DRAFT: jam mulai terlewat tanpa pembayaran
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_pending_reservations() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  affected integer;
BEGIN
  PERFORM set_config('app.status_note',
    'Dibatalkan otomatis: jam mulai terlewat tanpa pembayaran', true);

  UPDATE public.reservations
     SET status = 'dibatalkan'
   WHERE status = 'menunggu_pembayaran'
     AND ((reservation_date + start_time) AT TIME ZONE 'Asia/Jakarta') < now();

  GET DIAGNOSTICS affected = ROW_COUNT;
  PERFORM set_config('app.status_note', '', true);
  RETURN affected;
END $$;

-- Batas bayar DP dihapus. Job mungkin tidak pernah terdaftar di project
-- production, jadi cek dulu sebelum unschedule.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'expire-unpaid-dp') THEN
    PERFORM cron.unschedule('expire-unpaid-dp');
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 9. EFEK UANG: refund kelebihan pada no-show pembayaran penuh
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_reservation_money_effects() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_paid numeric(12,2);
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE reservation_id = NEW.id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
    FROM public.payments WHERE invoice_id = v_inv.id AND status = 'berhasil';

  IF NEW.status = 'dibatalkan' THEN
    IF v_paid > 0 THEN
      UPDATE public.invoices
         SET refund_status = 'menunggu_refund', refund_amount = v_paid
       WHERE id = v_inv.id AND refund_status = 'tidak_ada';
    ELSIF v_inv.payment_status = 'belum_dibayar'
          AND NOT EXISTS (SELECT 1 FROM public.payments
                           WHERE invoice_id = v_inv.id AND status = 'menunggu') THEN
      UPDATE public.invoices SET payment_status = 'dibatalkan' WHERE id = v_inv.id;
    END IF;

  ELSIF NEW.status = 'tidak_hadir' THEN
    IF v_paid > 0 THEN
      UPDATE public.invoices
         SET dp_forfeited_at = COALESCE(dp_forfeited_at, now()),
             refund_status = CASE
               WHEN v_paid > dp_amount THEN 'menunggu_refund'
               ELSE refund_status
             END,
             refund_amount = CASE
               WHEN v_paid > dp_amount THEN v_paid - dp_amount
               ELSE refund_amount
             END
       WHERE id = v_inv.id;
    END IF;
  END IF;

  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------
-- 10. PAGAR STATUS: check-in, selesai, batal, no-show
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_reservation_payment_guards() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_paid numeric(12,2);
  v_cutoff smallint;
  v_grace smallint;
BEGIN
  IF current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE reservation_id = NEW.id;

  IF NEW.status = 'check_in' THEN
    IF NOT FOUND OR v_inv.payment_status NOT IN ('dp_dibayar', 'lunas') THEN
      RAISE EXCEPTION 'Check-in ditolak: DP belum terverifikasi.' USING ERRCODE = '23514';
    END IF;

  ELSIF NEW.status = 'selesai' THEN
    IF NOT FOUND OR v_inv.payment_status <> 'lunas' THEN
      RAISE EXCEPTION 'Reservasi belum dapat diselesaikan: tagihan belum lunas.' USING ERRCODE = '23514';
    END IF;

  ELSIF NEW.status = 'tidak_hadir' THEN
    SELECT no_show_grace_minutes INTO v_grace FROM public.restaurant_profile WHERE id = 1;
    IF now() < ((NEW.reservation_date + NEW.start_time) AT TIME ZONE 'Asia/Jakarta')
                 + make_interval(mins => COALESCE(v_grace, 30)) THEN
      RAISE EXCEPTION 'Belum bisa menandai tidak hadir sebelum batas toleransi.' USING ERRCODE = '23514';
    END IF;

  ELSIF NEW.status = 'dibatalkan'
        AND auth.uid() IS NOT NULL
        AND auth.uid() = OLD.customer_id
        AND NOT public.is_staff_or_admin()
        AND OLD.status IN ('menunggu_pembayaran', 'dikonfirmasi') THEN
    IF FOUND THEN
      IF EXISTS (SELECT 1 FROM public.payments WHERE invoice_id = v_inv.id AND status = 'menunggu') THEN
        RAISE EXCEPTION 'Pembayaran Anda sedang diverifikasi. Pembatalan dapat dilakukan setelah verifikasi selesai.'
          USING ERRCODE = '23514';
      END IF;
      SELECT COALESCE(SUM(amount), 0) INTO v_paid
        FROM public.payments WHERE invoice_id = v_inv.id AND status = 'berhasil';
      SELECT cancel_cutoff_days INTO v_cutoff FROM public.restaurant_profile WHERE id = 1;
      IF v_paid > 0
         AND (now() AT TIME ZONE 'Asia/Jakarta')::date
             > (OLD.reservation_date - COALESCE(v_cutoff, 1)::int) THEN
        RAISE EXCEPTION 'Batas pembatalan online sudah lewat (maksimal H-%). Silakan hubungi restoran.',
          COALESCE(v_cutoff, 1) USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 11. EDIT TERBATAS OLEH STAF
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.edit_reservation_request(
  p_reservation_id uuid,
  p_reservation_date date DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_duration_minutes integer DEFAULT NULL,
  p_guest_count integer DEFAULT NULL,
  p_table_ids integer[] DEFAULT NULL,
  p_items jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  r public.reservations%ROWTYPE;
  before_state jsonb;
  after_state jsonb;
BEGIN
  IF NOT public.is_staff_or_admin() THEN
    RAISE EXCEPTION 'Hanya staf atau admin yang boleh mengubah permintaan' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Alasan perubahan wajib diisi' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reservasi tidak ditemukan' USING ERRCODE = 'P0002'; END IF;
  IF r.status IN ('check_in', 'selesai', 'dibatalkan', 'tidak_hadir', 'ditolak') THEN
    RAISE EXCEPTION 'Reservasi ini tidak bisa diubah lagi' USING ERRCODE = '23514';
  END IF;

  SELECT jsonb_build_object(
    'reservation_date', r.reservation_date, 'start_time', r.start_time,
    'duration_minutes', r.duration_minutes, 'guest_count', r.guest_count,
    'table_ids', ARRAY(SELECT table_id FROM public.reservation_tables WHERE reservation_id = r.id)
  ) INTO before_state;

  IF p_items IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.invoices i
     WHERE i.reservation_id = r.id
       AND EXISTS (SELECT 1 FROM public.payments p WHERE p.invoice_id = i.id)
  ) THEN
    RAISE EXCEPTION 'Menu tidak dapat diubah setelah pembayaran dikirim' USING ERRCODE = '23514';
  END IF;

  UPDATE public.reservations
     SET reservation_date = COALESCE(p_reservation_date, reservation_date),
         start_time       = COALESCE(p_start_time, start_time),
         duration_minutes = COALESCE(p_duration_minutes, duration_minutes),
         guest_count      = COALESCE(p_guest_count, guest_count),
         table_id         = COALESCE(p_table_ids[1], table_id)
   WHERE id = p_reservation_id
   RETURNING * INTO r;

  IF p_table_ids IS NOT NULL THEN
    DELETE FROM public.reservation_tables WHERE reservation_id = p_reservation_id;
    INSERT INTO public.reservation_tables (reservation_id, table_id)
      SELECT p_reservation_id, t FROM unnest(p_table_ids) AS t;
  END IF;

  IF p_items IS NOT NULL THEN
    DELETE FROM public.reservation_items WHERE reservation_id = p_reservation_id;
    INSERT INTO public.reservation_items (reservation_id, menu_item_id, quantity, unit_price)
      SELECT p_reservation_id, (e ->> 'menu_item_id')::integer,
             (e ->> 'quantity')::smallint, 0
        FROM jsonb_array_elements(p_items) AS e;

    -- Hitung ulang tagihan, tetap tanpa batas bayar.
    UPDATE public.invoices i
       SET subtotal = s.sub,
           tax_amount = round(s.sub * rp.tax_percentage / 100, 2),
           total_amount = s.sub + round(s.sub * rp.tax_percentage / 100, 2),
           dp_amount = round((s.sub + round(s.sub * rp.tax_percentage / 100, 2))
                             * rp.dp_percentage / 100, 2),
           payment_status = 'belum_dibayar',
           dp_due_at = NULL
      FROM (SELECT COALESCE(SUM(subtotal), 0) AS sub
              FROM public.reservation_items WHERE reservation_id = p_reservation_id) s,
           public.restaurant_profile rp
     WHERE i.reservation_id = p_reservation_id AND rp.id = 1;
  END IF;

  SELECT jsonb_build_object(
    'reservation_date', r.reservation_date, 'start_time', r.start_time,
    'duration_minutes', r.duration_minutes, 'guest_count', r.guest_count,
    'table_ids', ARRAY(SELECT table_id FROM public.reservation_tables WHERE reservation_id = r.id)
  ) INTO after_state;

  INSERT INTO public.reservation_edit_logs (reservation_id, changed_by, reason, changes)
  VALUES (p_reservation_id, auth.uid(), btrim(p_reason),
          jsonb_build_object('before', before_state, 'after', after_state));

  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.edit_reservation_request(
  uuid, date, time, integer, integer, integer[], jsonb, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_reservation_request(
  uuid, date, time, integer, integer, integer[], jsonb, text
) TO authenticated;

-- ---------------------------------------------------------------------
-- 12. GANTI MEJA OLEH PELANGGAN SAAT DRAFT
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.change_reservation_table(
  p_reservation_id uuid,
  p_table_ids integer[]
) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  r public.reservations%ROWTYPE;
  v_total integer;
  v_start timestamptz;
  v_end timestamptz;
BEGIN
  SELECT * INTO r FROM public.reservations
   WHERE id = p_reservation_id AND customer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservasi tidak ditemukan atau bukan milik Anda.' USING ERRCODE = '42501';
  END IF;
  IF r.status <> 'menunggu_pembayaran' THEN
    RAISE EXCEPTION 'Meja hanya bisa diganti sebelum pembayaran dikirim' USING ERRCODE = '23514';
  END IF;
  IF p_table_ids IS NULL OR cardinality(p_table_ids) = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu meja' USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(SUM(capacity), 0) INTO v_total
    FROM public.dining_tables WHERE id = ANY(p_table_ids) AND is_active;
  IF v_total < r.guest_count THEN
    RAISE EXCEPTION 'Kapasitas total meja tidak cukup' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.dining_tables d
     WHERE d.id = ANY(p_table_ids) AND (v_total - d.capacity) >= r.guest_count
  ) THEN
    RAISE EXCEPTION 'Pilihan meja berlebihan' USING ERRCODE = '23514';
  END IF;

  v_start := (r.reservation_date + r.start_time) AT TIME ZONE 'Asia/Jakarta';
  v_end := v_start + make_interval(mins => r.duration_minutes);

  IF EXISTS (
    SELECT 1 FROM public.reservation_tables rt
     WHERE rt.table_id = ANY(p_table_ids)
       AND rt.reservation_id <> r.id
       AND rt.lock_status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')
       AND ((rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta',
            ((rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta')
              + make_interval(mins => rt.duration_minutes)) OVERLAPS (v_start, v_end)
  ) THEN
    RAISE EXCEPTION 'Meja sudah dikunci pelanggan lain' USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.table_closures tc
     WHERE tc.table_id = ANY(p_table_ids) AND tc.reopened_at IS NULL
       AND (tc.start_at, tc.end_at) OVERLAPS (v_start, v_end)
  ) THEN
    RAISE EXCEPTION 'Meja ditutup administrator' USING ERRCODE = '23P01';
  END IF;

  UPDATE public.reservations SET table_id = p_table_ids[1] WHERE id = r.id;
  DELETE FROM public.reservation_tables WHERE reservation_id = r.id;
  INSERT INTO public.reservation_tables (reservation_id, table_id)
    SELECT r.id, t FROM unnest(p_table_ids) AS t;

  SELECT * INTO r FROM public.reservations WHERE id = r.id;
  RETURN r;
END $$;

REVOKE ALL ON FUNCTION public.change_reservation_table(uuid, integer[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_reservation_table(uuid, integer[]) TO authenticated;

-- ---------------------------------------------------------------------
-- 13. TUTUP / BUKA MEJA OLEH ADMIN
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_table(
  p_table_id integer, p_start_at timestamptz, p_end_at timestamptz, p_reason text
) RETURNS public.table_closures
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  c public.table_closures;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang boleh menutup meja' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.table_closures (table_id, start_at, end_at, reason, created_by)
  VALUES (p_table_id, p_start_at, p_end_at, p_reason, auth.uid())
  RETURNING * INTO c;
  RETURN c;
END $$;

CREATE OR REPLACE FUNCTION public.reopen_table(p_closure_id bigint)
RETURNS public.table_closures
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  c public.table_closures;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya admin yang boleh membuka meja' USING ERRCODE = '42501';
  END IF;
  UPDATE public.table_closures SET reopened_at = now()
   WHERE id = p_closure_id AND reopened_at IS NULL
   RETURNING * INTO c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Penutupan meja tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  RETURN c;
END $$;

REVOKE ALL ON FUNCTION public.close_table(integer, timestamptz, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_table(integer, timestamptz, timestamptz, text) TO authenticated;
REVOKE ALL ON FUNCTION public.reopen_table(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_table(bigint) TO authenticated;
