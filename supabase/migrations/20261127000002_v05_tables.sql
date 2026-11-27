-- 20261127000002_v05_tables.sql
-- PRD v0.5: multi-meja, penutupan meja, log edit, dan aturan kunci meja.

-- 1. MEJA PADA RESERVASI (bisa lebih dari satu)
CREATE TABLE IF NOT EXISTS public.reservation_tables (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id uuid NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  table_id integer NOT NULL REFERENCES public.dining_tables(id) ON DELETE RESTRICT,
  reservation_date date NOT NULL,
  start_time time NOT NULL,
  duration_minutes integer NOT NULL
    CHECK (duration_minutes BETWEEN 30 AND 240 AND duration_minutes % 30 = 0),
  lock_status text NOT NULL DEFAULT 'tidak_aktif',
  time_range tsrange GENERATED ALWAYS AS (
    tsrange(
      (reservation_date + start_time),
      (reservation_date + start_time + make_interval(mins => duration_minutes)),
      '[)'
    )
  ) STORED,
  UNIQUE (reservation_id, table_id),
  CONSTRAINT reservation_tables_no_double_booking EXCLUDE USING gist
    (table_id WITH =, time_range WITH &&)
    WHERE (lock_status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in'))
);

CREATE INDEX IF NOT EXISTS idx_reservation_tables_reservation
  ON public.reservation_tables (reservation_id);
CREATE INDEX IF NOT EXISTS idx_reservation_tables_table
  ON public.reservation_tables (table_id);

-- 2. PENUTUPAN MEJA OLEH ADMIN
CREATE TABLE IF NOT EXISTS public.table_closures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  table_id integer NOT NULL REFERENCES public.dining_tables(id) ON DELETE RESTRICT,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 3),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reopened_at timestamptz,
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_table_closures_table
  ON public.table_closures (table_id)
  WHERE reopened_at IS NULL;

-- 3. LOG PERUBAHAN PERMINTAAN OLEH STAF
CREATE TABLE IF NOT EXISTS public.reservation_edit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reservation_id uuid NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 3),
  changes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reservation_edit_logs_reservation
  ON public.reservation_edit_logs (reservation_id, created_at);

-- 4. UPDATE CONSTRAINT BENTURAN PADA reservations
-- Draft menunggu_pembayaran TIDAK mengunci meja. Kunci mulai saat bukti
-- dikirim (menunggu_verifikasi).
ALTER TABLE public.reservations
  DROP CONSTRAINT IF EXISTS no_double_booking;

ALTER TABLE public.reservations
  ADD CONSTRAINT no_double_booking EXCLUDE USING gist
    (table_id WITH =, time_range WITH &&)
    WHERE (status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in'));

-- 5. TRIGGER SINKRONISASI jadwal & status ke reservation_tables
CREATE OR REPLACE FUNCTION public.sync_reservation_tables() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.reservation_tables rt
     SET reservation_date   = NEW.reservation_date,
         start_time        = NEW.start_time,
         duration_minutes  = NEW.duration_minutes,
         lock_status       = CASE
           WHEN NEW.status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')
             THEN NEW.status::text
           ELSE 'tidak_aktif'
         END
   WHERE rt.reservation_id = NEW.id;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_reservations_sync_tables ON public.reservations;
CREATE TRIGGER trg_reservations_sync_tables
  AFTER INSERT OR UPDATE OF reservation_date, start_time, duration_minutes, status
  ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.sync_reservation_tables();

-- Isi jadwal & lock_status dari reservasi induk saat baris meja dibuat.
CREATE OR REPLACE FUNCTION public.fill_reservation_table_from_parent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r public.reservations%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = NEW.reservation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservasi tidak ditemukan' USING ERRCODE = '23503';
  END IF;

  NEW.reservation_date  := COALESCE(NEW.reservation_date, r.reservation_date);
  NEW.start_time        := COALESCE(NEW.start_time, r.start_time);
  NEW.duration_minutes  := COALESCE(NEW.duration_minutes, r.duration_minutes);
  NEW.lock_status       := CASE
    WHEN r.status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')
      THEN r.status::text
    ELSE 'tidak_aktif'
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_reservation_tables_fill ON public.reservation_tables;
CREATE TRIGGER trg_reservation_tables_fill
  BEFORE INSERT OR UPDATE OF reservation_id
  ON public.reservation_tables
  FOR EACH ROW EXECUTE FUNCTION public.fill_reservation_table_from_parent();

-- 6. VALIDASI KAPASITAS TOTAL & PILIHAN BERLEBIHAN (deferrable)
CREATE OR REPLACE FUNCTION public.validate_reservation_tables_capacity() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_reservation_id uuid;
  v_guest_count integer;
  v_total integer;
BEGIN
  v_reservation_id := COALESCE(NEW.reservation_id, OLD.reservation_id);

  SELECT guest_count INTO v_guest_count
    FROM public.reservations WHERE id = v_reservation_id;

  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(SUM(dt.capacity), 0) INTO v_total
    FROM public.reservation_tables rt
    JOIN public.dining_tables dt ON dt.id = rt.table_id
   WHERE rt.reservation_id = v_reservation_id;

  IF v_total < v_guest_count THEN
    RAISE EXCEPTION 'Kapasitas total meja tidak cukup untuk % tamu', v_guest_count
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.reservation_tables rt
      JOIN public.dining_tables dt ON dt.id = rt.table_id
     WHERE rt.reservation_id = v_reservation_id
       AND (v_total - dt.capacity) >= v_guest_count
  ) THEN
    RAISE EXCEPTION 'Pilihan meja berlebihan: satu meja masih bisa dikurangi'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_reservation_tables_capacity ON public.reservation_tables;
CREATE CONSTRAINT TRIGGER trg_reservation_tables_capacity
  AFTER INSERT OR UPDATE OR DELETE ON public.reservation_tables
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.validate_reservation_tables_capacity();

-- 7. PENUTUPAN MEJA TIDAK BOLEH MENIMPA RESERVASI YANG SUDAH DIKUNCI
CREATE OR REPLACE FUNCTION public.check_table_closure_conflict() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reopened_at IS NOT NULL THEN RETURN NEW; END IF;

  IF EXISTS (
    SELECT 1
      FROM public.reservation_tables rt
     WHERE rt.table_id = NEW.table_id
       AND rt.lock_status IN ('menunggu_verifikasi', 'dikonfirmasi', 'check_in')
       AND (
         (NEW.start_at, NEW.end_at) OVERLAPS (
           (rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta',
           ((rt.reservation_date + rt.start_time) AT TIME ZONE 'Asia/Jakarta')
             + make_interval(mins => rt.duration_minutes)
         )
       )
  ) THEN
    RAISE EXCEPTION 'Meja sudah dikunci reservasi pada rentang waktu tersebut'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_table_closures_conflict ON public.table_closures;
CREATE TRIGGER trg_table_closures_conflict
  BEFORE INSERT OR UPDATE OF table_id, start_at, end_at, reopened_at
  ON public.table_closures
  FOR EACH ROW EXECUTE FUNCTION public.check_table_closure_conflict();

-- 8. RLS
ALTER TABLE public.reservation_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_edit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reservation_tables_select ON public.reservation_tables;
CREATE POLICY reservation_tables_select ON public.reservation_tables FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.reservations r
             WHERE r.id = reservation_id AND r.customer_id = auth.uid())
    OR public.is_staff_or_admin()
  );

DROP POLICY IF EXISTS reservation_tables_insert_own ON public.reservation_tables;
CREATE POLICY reservation_tables_insert_own ON public.reservation_tables FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.reservations r
             WHERE r.id = reservation_id
               AND r.customer_id = auth.uid()
               AND r.status = 'menunggu_pembayaran')
  );

DROP POLICY IF EXISTS reservation_tables_delete_own ON public.reservation_tables;
CREATE POLICY reservation_tables_delete_own ON public.reservation_tables FOR DELETE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.reservations r
             WHERE r.id = reservation_id
               AND r.customer_id = auth.uid()
               AND r.status = 'menunggu_pembayaran')
  );

DROP POLICY IF EXISTS table_closures_read ON public.table_closures;
CREATE POLICY table_closures_read ON public.table_closures FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS table_closures_admin_write ON public.table_closures;
CREATE POLICY table_closures_admin_write ON public.table_closures FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS reservation_edit_logs_select ON public.reservation_edit_logs;
CREATE POLICY reservation_edit_logs_select ON public.reservation_edit_logs FOR SELECT TO authenticated
  USING (
    public.is_staff_or_admin()
    OR EXISTS (SELECT 1 FROM public.reservations r
                WHERE r.id = reservation_id AND r.customer_id = auth.uid())
  );
