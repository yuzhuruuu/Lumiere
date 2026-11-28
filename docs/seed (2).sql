-- =====================================================================
-- SEED DATA — LUMIÈRE BAR & RESTO (alur reservasi mandiri)
-- Dataset demo untuk Supabase / PostgreSQL
--
-- Jalankan SETELAH seluruh migration selesai, berurutan menurut nama file:
--   20261031000001 init_schema, 20261031000002 rls_policies, 20261031000003 storage,
--   20261031000004 auto_cancel_cron, 20261118000001 same_day_time_guard,
--   20261119000001 admin_create_reservation_for_customer, 20261119000005 payment_workflow,
--   20261124000001 reservation_status_self_service  (file terpisah),
--   20261124000002 self_service_booking
--
-- Jalankan melalui Supabase SQL Editor atau koneksi database tepercaya
-- (postgres/service role), BUKAN melalui browser/client aplikasi.
--
-- Akun demo: password seluruh akun = LumiereDemo#2026
-- Dataset ini hanya untuk development/demo, jangan dipakai di produksi.
--
-- Catatan:
-- - restaurant_profile tepat 1 baris; operating_hours 7 baris; 20 meja multi-kapasitas.
-- - Reservasi, tagihan, pembayaran, pesanan, dan riwayat status dibuat lewat RPC aplikasi
--   (bagian 7), sehingga seed ikut menguji aturan database.
-- - Nomor rekening dan nama pemilik adalah dummy; QRIS belum diunggah (qris_path NULL),
--   sehingga pembayaran QRIS ditolak sampai admin mengunggah QRIS resmi.
-- - Berkas bukti pembayaran fixture tidak ada di Storage (lihat catatan bagian 7).
-- =====================================================================

BEGIN;
SET LOCAL search_path TO public, extensions;

-- Dibutuhkan untuk hash password akun demo Supabase Auth.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- 0. TEMPORARY DATA USERS
-- 28 pelanggan + 2 staf + 1 admin = 31 akun/profile.
-- UUID deterministik membuat seed dapat dijalankan ulang.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE _seed_users (
    id         uuid PRIMARY KEY,
    full_name  text NOT NULL,
    email      text NOT NULL UNIQUE,
    phone      text NOT NULL,
    role_name  text NOT NULL
) ON COMMIT DROP;

INSERT INTO _seed_users (id, full_name, email, phone, role_name)
SELECT
    ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
    name,
    'pelanggan' || lpad(n::text, 2, '0') || '@lumiere.test',
    '08123456' || lpad(n::text, 4, '0'),
    'pelanggan'
FROM (VALUES
    (1,'Alya Putri'), (2,'Bima Pratama'), (3,'Citra Maharani'),
    (4,'Daffa Ramadhan'), (5,'Eka Saputra'), (6,'Farah Nabila'),
    (7,'Galih Wicaksono'), (8,'Hana Safitri'), (9,'Intan Permata'),
    (10,'Joko Santoso'), (11,'Keisya Amalia'), (12,'Luthfi Akbar'),
    (13,'Maya Anggraini'), (14,'Naufal Hidayat'), (15,'Olivia Azzahra'),
    (16,'Putra Aditya'), (17,'Qonita Rahma'), (18,'Raka Firmansyah'),
    (19,'Salsa Oktavia'), (20,'Tegar Maulana'), (21,'Ulya Khairunnisa'),
    (22,'Vino Alfarizi'), (23,'Wulan Puspita'), (24,'Yusuf Kurniawan'),
    (25,'Zahra Amelia'), (26,'Arif Nugroho'), (27,'Bella Anjani'),
    (28,'Candra Wijaya')
) AS customer_names(n, name);

INSERT INTO _seed_users (id, full_name, email, phone, role_name)
VALUES
('10000000-0000-4000-8000-000000000901','Andika Pratama','staf1@lumiere.test','081299990901','staf'),
('10000000-0000-4000-8000-000000000902','Sinta Maharani','staf2@lumiere.test','081299990902','staf'),
('10000000-0000-4000-8000-000000000999','Admin Lumiere','admin@lumiere.test','081299990999','admin');

-- ---------------------------------------------------------------------
-- 1. SUPABASE AUTH USERS + PROFILES
-- Trigger handle_new_user() akan membuat profiles otomatis.
-- Role staf/admin kemudian ditetapkan lewat koneksi SQL tepercaya.
-- ---------------------------------------------------------------------
INSERT INTO auth.users AS existing_user (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token,
    email_change, email_change_token_new, recovery_token
)
SELECT
    u.id,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated',
    'authenticated',
    u.email,
    crypt('LumiereDemo#2026', gen_salt('bf')),
    now(),
    jsonb_build_object('provider','email','providers',jsonb_build_array('email')),
    jsonb_build_object('full_name',u.full_name,'phone',u.phone),
    now(), now(), '', '', '', ''
FROM _seed_users u
ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    encrypted_password = EXCLUDED.encrypted_password,
    email_confirmed_at = COALESCE(existing_user.email_confirmed_at, now()),
    raw_app_meta_data = EXCLUDED.raw_app_meta_data,
    raw_user_meta_data = EXCLUDED.raw_user_meta_data,
    updated_at = now();

-- Identitas email diperlukan agar akun demo dapat digunakan untuk login.
INSERT INTO auth.identities (
    user_id, identity_data, provider, provider_id, created_at, updated_at
)
SELECT
    u.id,
    jsonb_build_object(
        'sub', u.id::text,
        'email', u.email,
        'email_verified', true
    ),
    'email',
    u.email,
    now(),
    now()
FROM _seed_users u
ON CONFLICT (provider_id, provider) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    identity_data = EXCLUDED.identity_data,
    updated_at = now();

-- Pastikan profil ada dan role mengikuti daftar akun seed.
INSERT INTO public.profiles (id, full_name, email, phone, role, is_active)
SELECT
    id, full_name, email, phone, role_name::public.user_role, true
FROM _seed_users
ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    role = EXCLUDED.role,
    is_active = true;

-- ---------------------------------------------------------------------
-- 2. RESTAURANT PROFILE
-- Satu baris saja sesuai constraint id = 1.
-- Alamat dan kontak di bawah adalah DATA DUMMY, ganti sebelum demo final.
-- pending_timeout_minutes = 0 menjaga reservasi dummy pending tidak
-- terhapus otomatis saat pg_cron berjalan.
-- ---------------------------------------------------------------------
INSERT INTO public.restaurant_profile (
    id, name, tagline, description, address, phone, email,
    min_order_amount, dp_percentage, tax_percentage,
    pending_timeout_minutes, bank_name, bank_account_number, bank_account_name,
    qris_path, available_payment_methods, payment_instructions, updated_at
)
VALUES (
    1,
    'Lumière Bar & Resto',
    'A Refined Dining Experience',
    'Restoran dengan pilihan hidangan utama, pasta, dessert, kopi, dan minuman signature.',
    'Jl. Contoh No. 10, Semarang, Jawa Tengah (alamat dummy untuk pengujian)',
    '081234567890',
    'hello@lumiere.test',
    300000,
    50,
    10,
    0,
    'BCA',
    '0000000000',
    'Lumière Bar & Resto (DUMMY)',
    NULL,
    ARRAY['tunai','transfer','qris','kartu_debit']::text[],
    'Informasi pembayaran ini hanya data dummy untuk pengujian. Ganti dengan rekening dan QRIS resmi sebelum demo.',
    now()
)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    tagline = EXCLUDED.tagline,
    description = EXCLUDED.description,
    address = EXCLUDED.address,
    phone = EXCLUDED.phone,
    email = EXCLUDED.email,
    min_order_amount = EXCLUDED.min_order_amount,
    dp_percentage = EXCLUDED.dp_percentage,
    tax_percentage = EXCLUDED.tax_percentage,
    pending_timeout_minutes = EXCLUDED.pending_timeout_minutes,
    bank_name = EXCLUDED.bank_name,
    bank_account_number = EXCLUDED.bank_account_number,
    bank_account_name = EXCLUDED.bank_account_name,
    qris_path = EXCLUDED.qris_path,
    available_payment_methods = EXCLUDED.available_payment_methods,
    payment_instructions = EXCLUDED.payment_instructions,
    updated_at = now();

-- ---------------------------------------------------------------------
-- 3. OPERATING HOURS
-- day_of_week: 0 Minggu, 1 Senin, ..., 6 Sabtu.
-- ---------------------------------------------------------------------
INSERT INTO public.operating_hours (day_of_week, open_time, close_time, is_closed)
VALUES
(0,'10:00','24:00',false),
(1,'10:00','24:00',false),
(2,'10:00','24:00',false),
(3,'10:00','24:00',false),
(4,'10:00','24:00',false),
(5,'10:00','24:00',false),
(6,'10:00','24:00',false)
ON CONFLICT (day_of_week) DO UPDATE SET
    open_time = EXCLUDED.open_time,
    close_time = EXCLUDED.close_time,
    is_closed = EXCLUDED.is_closed;

-- ---------------------------------------------------------------------
-- 4. MENU CATEGORIES (8 kategori)
-- ---------------------------------------------------------------------
INSERT INTO public.menu_categories (id, name, sort_order)
OVERRIDING SYSTEM VALUE
VALUES
(9001,'Main Course',1),
(9002,'Pasta & Rice',2),
(9003,'Appetizer',3),
(9004,'Dessert',4),
(9005,'Coffee',5),
(9006,'Non-Coffee',6),
(9007,'Signature Mocktail',7),
(9008,'Sharing & Sides',8)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------
-- 5. MENU ITEMS (32 menu)
-- photo_path sengaja NULL karena file foto belum diunggah ke Storage.
-- ---------------------------------------------------------------------
INSERT INTO public.menu_items (
    id, category_id, name, description, price, photo_path, is_available
)
OVERRIDING SYSTEM VALUE
VALUES
(9101,9001,'Wagyu Beef Steak','Steak daging sapi dengan saus khas Lumiere.',225000,NULL,true),
(9102,9001,'Grilled Salmon','Salmon panggang dengan sayuran dan saus lemon.',185000,NULL,true),
(9103,9001,'Chicken Parmigiana','Ayam crispy dengan saus tomat dan keju.',155000,NULL,true),
(9104,9001,'BBQ Beef Short Ribs','Iga sapi dengan saus barbeque.',210000,NULL,true),
(9105,9002,'Truffle Mushroom Pasta','Pasta krim jamur dengan aroma truffle.',165000,NULL,true),
(9106,9002,'Seafood Aglio Olio','Pasta dengan udang, cumi, dan bawang putih.',155000,NULL,true),
(9107,9002,'Chicken Teriyaki Rice','Nasi dengan ayam teriyaki dan sayuran.',125000,NULL,true),
(9108,9002,'Beef Bulgogi Rice','Nasi dengan irisan daging sapi bulgogi.',145000,NULL,true),
(9109,9003,'Calamari Rings','Cumi goreng tepung dengan saus tartar.',75000,NULL,true),
(9110,9003,'Crispy Chicken Wings','Sayap ayam dengan saus pilihan.',85000,NULL,true),
(9111,9003,'Tomato Bruschetta','Roti panggang dengan tomat dan herbs.',65000,NULL,true),
(9112,9003,'Creamy Mushroom Soup','Sup krim jamur hangat.',55000,NULL,true),
(9113,9004,'Chocolate Lava Cake','Kue cokelat dengan bagian tengah lumer.',65000,NULL,true),
(9114,9004,'Classic Tiramisu','Dessert kopi dengan krim mascarpone.',70000,NULL,true),
(9115,9004,'Creme Brulee','Custard lembut dengan lapisan karamel.',68000,NULL,true),
(9116,9004,'New York Cheesecake','Cheesecake klasik dengan saus buah.',62000,NULL,true),
(9117,9005,'Espresso','Kopi espresso single shot.',35000,NULL,true),
(9118,9005,'Cappuccino','Espresso dengan steamed milk dan foam.',42000,NULL,true),
(9119,9005,'Cafe Latte','Espresso dengan susu steamed.',45000,NULL,true),
(9120,9005,'Caramel Macchiato','Kopi susu dengan sentuhan karamel.',48000,NULL,true),
(9121,9006,'Matcha Latte','Minuman matcha dengan susu.',52000,NULL,true),
(9122,9006,'Lychee Tea','Teh dingin dengan rasa leci.',38000,NULL,true),
(9123,9006,'Iced Chocolate','Cokelat dingin dengan susu.',45000,NULL,true),
(9124,9006,'Fresh Orange Juice','Jus jeruk segar.',42000,NULL,true),
(9125,9007,'Lumiere Sunset','Mocktail buah dengan perpaduan rasa citrus.',65000,NULL,true),
(9126,9007,'Citrus Garden','Mocktail citrus dan mint.',62000,NULL,true),
(9127,9007,'Berry Bloom','Mocktail stroberi dan buah beri.',68000,NULL,true),
(9128,9007,'Tropical Spark','Mocktail nanas dan markisa.',60000,NULL,true),
(9129,9008,'Premium Cheese Board','Pilihan keju dan pelengkap untuk sharing.',195000,NULL,true),
(9130,9008,'Signature Sharing Platter','Platter pilihan untuk dinikmati bersama.',285000,NULL,true),
(9131,9008,'French Fries','Kentang goreng dengan bumbu ringan.',45000,NULL,true),
(9132,9008,'Onion Rings','Bawang bombai goreng tepung.',52000,NULL,true)
ON CONFLICT (id) DO UPDATE SET
    category_id = EXCLUDED.category_id,
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    price = EXCLUDED.price,
    photo_path = EXCLUDED.photo_path,
    is_available = EXCLUDED.is_available;

-- ---------------------------------------------------------------------
-- 6. DINING TABLES (20 meja)
-- ---------------------------------------------------------------------
INSERT INTO public.dining_tables (id, code, capacity, area, is_active)
OVERRIDING SYSTEM VALUE
VALUES
(9201,'T01',2,'Indoor',true),
(9202,'T02',2,'Indoor',true),
(9203,'T03',2,'Indoor',true),
(9204,'T04',2,'Indoor',true),
(9205,'T05',2,'Indoor',true),
(9206,'T06',2,'Indoor',true),
(9207,'T07',4,'Indoor',true),
(9208,'T08',4,'Indoor',true),
(9209,'T09',4,'Indoor',true),
(9210,'T10',4,'Indoor',true),
(9211,'T11',4,'Indoor',true),
(9212,'T12',4,'Indoor',true),
(9213,'T13',4,'Outdoor',true),
(9214,'O01',6,'Outdoor',true),
(9215,'O02',6,'Outdoor',true),
(9216,'O03',6,'Outdoor',true),
(9217,'O04',6,'Outdoor',true),
(9218,'VIP01',10,'VIP',true),
(9219,'VIP02',10,'VIP',true),
(9220,'VIP03',10,'VIP',true)
ON CONFLICT (id) DO UPDATE SET
    code = EXCLUDED.code,
    capacity = EXCLUDED.capacity,
    area = EXCLUDED.area,
    is_active = EXCLUDED.is_active;


-- ---------------------------------------------------------------------
-- 7. RESERVASI DEMO (30 reservasi) — dibuat lewat RPC yang SAMA dengan aplikasi
-- create_reservation -> submit_payment -> verify_payment -> check-in -> pelunasan -> selesai.
-- Dengan begitu tagihan, kunci meja, riwayat status, pesanan dapur, dan perhitungan
-- refund/DP hangus terbentuk oleh aturan database, bukan diisi manual.
--
-- Distribusi akhir:
--   7 selesai | 2 tidak hadir | 4 dibatalkan (1 draft, 1 oleh staf, 2 dengan refund)
--   3 check-in hari ini (satu dengan pelunasan transfer menunggu verifikasi)
--   7 dikonfirmasi (termasuk 2 reservasi multi-meja)
--   3 menunggu verifikasi (bukti dianggap sudah diunggah) | 4 draft menunggu pembayaran
--
-- CATATAN BUKTI PEMBAYARAN: berkas bukti TIDAK dibuat di Storage. Pengajuan fixture memakai
-- path penanda (<id-pelanggan>/demo-bukti-N.png). Untuk mencoba verifikasi dengan gambar nyata,
-- unggah berkas bernama sama ke bucket payment-proofs atau buat pengajuan baru lewat aplikasi.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE _fx (
    no          int PRIMARY KEY,
    cust_no     int  NOT NULL,
    day_offset  int  NOT NULL,          -- hari relatif terhadap hari ini (WIB)
    start_time  time NOT NULL,
    guests      int  NOT NULL,
    tables      text[] NOT NULL,
    script      text NOT NULL,
    rid         uuid,
    iid         uuid
) ON COMMIT DROP;

INSERT INTO _fx (no, cust_no, day_offset, start_time, guests, tables, script) VALUES
-- selesai
( 1,  1, -12, '12:00',  2, ARRAY['T01'],            'S'),
( 2,  2, -10, '13:00',  4, ARRAY['T07'],            'SF'),
( 3,  3,  -9, '18:00',  6, ARRAY['O01'],            'S'),
( 4,  4,  -8, '19:00',  3, ARRAY['T08'],            'SF'),
( 5,  5,  -6, '12:00',  8, ARRAY['T09','T10'],      'S'),
( 6,  6,  -5, '20:00', 10, ARRAY['VIP01'],          'S'),
( 7,  7,  -4, '14:00',  4, ARRAY['T11'],            'SF'),
-- tidak hadir
( 8,  8,  -7, '19:00',  4, ARRAY['T12'],            'N'),
( 9,  9,  -3, '18:00',  6, ARRAY['O02'],            'NF'),
-- dibatalkan
(10, 10,   5, '12:00',  4, ARRAY['T07'],            'XR'),
(11, 11,   6, '19:00',  2, ARRAY['T01'],            'XD'),
(12, 12,   4, '13:00',  3, ARRAY['T08'],            'X'),
(13, 13,   2, '18:00',  4, ARRAY['T09'],            'XS'),
-- check-in hari ini
(14, 14,   0, '12:00',  4, ARRAY['T13'],            'I'),
(15, 15,   0, '13:00',  6, ARRAY['O03'],            'I+'),
(16, 16,   0, '14:00', 10, ARRAY['VIP02'],          'IF'),
-- dikonfirmasi
(17, 17,   1, '12:00',  2, ARRAY['T03'],            'C'),
(18, 18,   1, '18:00',  4, ARRAY['T10'],            'F'),
(19, 19,   2, '19:00',  8, ARRAY['T07','T08'],      'C'),
(20, 20,   3, '12:00', 12, ARRAY['O01','O02'],      'C'),
(21, 21,   3, '20:00',  6, ARRAY['O04'],            'F'),
(22, 22,   4, '18:00',  2, ARRAY['T04'],            'C'),
(23, 23,   7, '19:00', 10, ARRAY['VIP03'],          'C'),
-- menunggu verifikasi
(24, 24,   1, '19:00',  4, ARRAY['T11'],            'V'),
(25, 25,   2, '12:00',  6, ARRAY['O03'],            'VF'),
(26, 26,   5, '18:00',  2, ARRAY['T05'],            'V'),
-- draft menunggu pembayaran (dua draft di meja+jam yang sama: draft tidak mengunci meja)
(27, 27,   1, '20:00',  4, ARRAY['T12'],            'D'),
(28, 28,   3, '19:00',  4, ARRAY['T12'],            'D'),
(29,  1,   3, '19:00',  4, ARRAY['T12'],            'D'),
(30,  2,   6, '12:00',  2, ARRAY['T06'],            'D');

-- Helper: set identitas sesi (auth.uid()) untuk RPC.
CREATE OR REPLACE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS
$$ SELECT set_config('request.jwt.claim.sub', p_user::text, true) $$;

DO $seed$
DECLARE
    f        record;
    v_uid    uuid;
    v_name   text;
    v_phone  text;
    v_email  text;
    v_rid    uuid;
    v_iid    uuid;
    v_pid    uuid;
    v_staff  constant uuid := '10000000-0000-4000-8000-000000000901';
    v_far    date;
    v_tables integer[];
    v_qty    integer;
    v_proof  text;
BEGIN
    FOR f IN SELECT * FROM _fx ORDER BY no LOOP
        v_uid := ('10000000-0000-4000-8000-' || lpad(f.cust_no::text, 12, '0'))::uuid;
        SELECT full_name, phone, email INTO v_name, v_phone, v_email FROM _seed_users WHERE id = v_uid;
        SELECT array_agg(id ORDER BY id) INTO v_tables FROM public.dining_tables WHERE code = ANY (f.tables);
        v_far := (now() AT TIME ZONE 'Asia/Jakarta')::date + 40 + f.no;   -- tanggal sementara, digeser di akhir
        v_qty := GREATEST(2, ceil(f.guests / 2.0))::int;
        v_proof := v_uid::text || '/demo-bukti-' || f.no || '.png';

        -- 1. pelanggan membuat reservasi (tagihan otomatis)
        PERFORM pg_temp.act_as(v_uid);
        v_rid := (public.create_reservation(
            v_name, v_phone, v_email, v_far, f.start_time, 120, f.guests, v_tables,
            jsonb_build_array(
                jsonb_build_object('menu_item_id', 9101, 'quantity', v_qty),
                jsonb_build_object('menu_item_id', 9102, 'quantity', 1)),
            'Fixture demo #' || f.no)).id;
        SELECT id INTO v_iid FROM public.invoices WHERE reservation_id = v_rid;
        UPDATE _fx SET rid = v_rid, iid = v_iid WHERE no = f.no;

        -- 2. pembayaran awal (DP 50% atau penuh) oleh pelanggan, memakai bukti
        IF f.script IN ('C','F','I','IF','I+','S','SF','N','NF','XR','XD','XS','V','VF') THEN
            PERFORM pg_temp.act_as(v_uid);
            v_pid := public.submit_payment(
                v_iid,
                CASE WHEN f.script IN ('F','IF','SF','NF','VF') THEN 'penuh' ELSE 'dp_50' END,
                'transfer', 'seed-lumiere-pay-' || f.no || '-1', v_proof);
            -- 3. staf memverifikasi (kecuali yang sengaja dibiarkan menunggu verifikasi)
            IF f.script NOT IN ('V','VF') THEN
                PERFORM pg_temp.act_as(v_staff);
                PERFORM public.verify_payment(v_pid, 'terima', NULL);
            END IF;
        END IF;

        -- 4. kelanjutan alur
        IF f.script IN ('I','IF','I+','S','SF') THEN
            UPDATE public.reservations SET status = 'check_in', checked_in_at = now() WHERE id = v_rid;
        END IF;
        IF f.script = 'I+' THEN   -- pelanggan mengajukan pelunasan transfer, menunggu verifikasi staf
            PERFORM pg_temp.act_as(v_uid);
            PERFORM public.submit_payment(v_iid, 'pelunasan', 'transfer',
                                          'seed-lumiere-pay-' || f.no || '-2', v_proof);
        END IF;
        IF f.script = 'S' THEN    -- pelunasan di restoran dicatat staf
            PERFORM pg_temp.act_as(v_staff);
            PERFORM public.record_payment_at_restaurant(
                v_iid, (CASE WHEN f.no % 2 = 1 THEN 'tunai' ELSE 'kartu_debit' END)::public.payment_method,
                'KASIR-' || f.no, 'Pelunasan demo');
        END IF;
        IF f.script IN ('S','SF') THEN
            UPDATE public.reservations SET status = 'selesai' WHERE id = v_rid;
        END IF;
        IF f.script IN ('N','NF') THEN
            UPDATE public.reservations SET status = 'tidak_hadir' WHERE id = v_rid;
        END IF;
        IF f.script IN ('X','XR','XD') THEN
            UPDATE public.reservations
               SET status = 'dibatalkan',
                   cancellation_reason = CASE f.script WHEN 'X' THEN 'Salah memilih jadwal' ELSE 'Berhalangan hadir' END
             WHERE id = v_rid;
        END IF;
        IF f.script = 'XS' THEN
            UPDATE public.reservations
               SET status = 'dibatalkan', cancellation_reason = 'Restoran ditutup untuk perawatan (contoh pembatalan oleh staf)'
             WHERE id = v_rid;
        END IF;
        IF f.script = 'XD' THEN   -- dana sudah dikembalikan oleh staf
            PERFORM pg_temp.act_as(v_staff);
            PERFORM public.settle_refund(v_iid, 'sudah_dikembalikan', 'TF-BCA-DEMO-' || f.no);
        END IF;
    END LOOP;
END
$seed$;

-- Geser fixture ke tanggal sebenarnya (masa lalu, hari ini, atau mendatang). Trigger aturan reservasi
-- dimatikan sementara karena riwayat lampau tidak boleh dibuat lewat RPC; pengecekan tertunda dijalankan
-- lebih dulu agar ALTER TABLE diizinkan.
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.reservations DISABLE TRIGGER trg_reservations_rules;
UPDATE public.reservations r
   SET reservation_date = (now() AT TIME ZONE 'Asia/Jakarta')::date + x.day_offset,
       start_time       = x.start_time
  FROM _fx x
 WHERE r.id = x.rid;
ALTER TABLE public.reservations ENABLE TRIGGER trg_reservations_rules;
SET CONSTRAINTS ALL DEFERRED;

-- Status pesanan dapur untuk fixture yang sudah check-in.
UPDATE public.orders o SET status = 'selesai'
  FROM _fx x JOIN public.reservations r ON r.id = x.rid
 WHERE o.reservation_id = x.rid AND r.status = 'selesai';
UPDATE public.orders o SET status = 'disiapkan'
  FROM _fx x WHERE o.reservation_id = x.rid AND x.script = 'I';
UPDATE public.orders o SET status = 'disajikan'
  FROM _fx x WHERE o.reservation_id = x.rid AND x.script IN ('I+','IF');

-- ---------------------------------------------------------------------
-- 8. CONTOH PERUBAHAN OLEH STAF DAN PENUTUPAN MEJA OLEH ADMIN
-- ---------------------------------------------------------------------
-- Staf menggeser jam reservasi #22 atas permintaan pelanggan (tercatat di reservation_edit_logs).
SELECT pg_temp.act_as('10000000-0000-4000-8000-000000000901'::uuid);
SELECT public.staff_edit_reservation(
    (SELECT rid FROM _fx WHERE no = 22), 'Pelanggan minta geser satu jam', NULL, '19:00'::time);
-- Staf mengubah menu draft #30 sebelum pembayaran (tagihan dihitung ulang, tercatat).
SELECT public.staff_replace_items(
    (SELECT rid FROM _fx WHERE no = 30), 'Pelanggan minta tambah porsi',
    jsonb_build_array(jsonb_build_object('menu_item_id', 9101, 'quantity', 3)));

-- Admin menutup meja pada rentang tertentu (tampil "reserved" untuk pelanggan).
SELECT pg_temp.act_as('10000000-0000-4000-8000-000000000999'::uuid);
SELECT public.block_table(
    (SELECT id FROM public.dining_tables WHERE code = 'VIP01'),
    ((now() AT TIME ZONE 'Asia/Jakarta')::date + 1) + time '18:00',
    ((now() AT TIME ZONE 'Asia/Jakarta')::date + 1) + time '22:00',
    'Acara private (contoh)');
SELECT public.block_table(
    (SELECT id FROM public.dining_tables WHERE code = 'T05'),
    ((now() AT TIME ZONE 'Asia/Jakarta')::date + 8) + time '10:00',
    ((now() AT TIME ZONE 'Asia/Jakarta')::date + 8) + time '23:00',
    'Perbaikan meja (contoh)');

-- Satu menu dibuat tidak tersedia sebagai contoh pengujian katalog.
-- Item tersebut tetap muncul pada riwayat reservasi lama karena harga disimpan sebagai snapshot.
UPDATE public.menu_items SET is_available = false WHERE id = 9132;

-- Identitas transaksi dikosongkan kembali; konteks ini hanya untuk seed.
SELECT set_config('request.jwt.claim.sub', '', true);

COMMIT;

-- ---------------------------------------------------------------------
-- PEMERIKSAAN HASIL SEED (jalankan terpisah setelah seed berhasil)
--
-- Status reservasi:
-- SELECT status, count(*) FROM public.reservations GROUP BY status ORDER BY status;
-- Status pembayaran per invoice:
-- SELECT payment_status, refund_status, count(*) FROM public.invoices GROUP BY 1,2 ORDER BY 1,2;
-- DP hangus dan refund:
-- SELECT invoice_number, forfeited_amount, refund_status, refund_amount FROM public.invoices
--  WHERE forfeited_amount > 0 OR refund_status <> 'tidak_ada';
-- Ketersediaan meja contoh (besok 18:00-20:00):
-- SELECT * FROM public.get_table_availability(current_date + 1, '18:00', 120);
--
-- Untuk mencoba alur pelanggan sebagai akun demo, login: pelanggan01@lumiere.test / LumiereDemo#2026
