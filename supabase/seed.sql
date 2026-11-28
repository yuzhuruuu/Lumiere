-- =====================================================================
-- SEED DATA — LUMIÈRE BAR & RESTO
-- Dataset demo untuk Supabase / PostgreSQL
--
-- Jalankan SETELAH seluruh migration database selesai:
-- 1) init_schema
-- 2) rls_policies
-- 3) storage
-- 4) auto_cancel_cron
-- 5) payment_workflow (migration tambahan)
-- 6) dp_deadline_and_payment_guards (batas bayar DP, pagar check-in/selesai, refund)
-- (jalankan semua file migration berurutan menurut nama/timestamp-nya, termasuk 20261118 dan 20261119000001)
--
-- Jalankan melalui Supabase SQL Editor atau koneksi database tepercaya
-- (postgres/service role), BUKAN melalui browser/client aplikasi.
--
-- Akun demo: password seluruh akun = LumiereDemo#2026
-- Dataset ini hanya untuk development/demo, jangan dipakai di produksi.
--
-- Catatan:
-- - restaurant_profile tepat 1 baris sesuai constraint.
-- - operating_hours tepat 7 baris (Minggu–Sabtu).
-- - 20+ data disediakan untuk tabel multi-record utama.
-- - reservation_status_logs dibuat otomatis oleh trigger.
-- - reservation_items.unit_price diisi trigger dari harga menu.
-- - invoice/order/payment dibuat langsung sebagai fixture demo; payment-choice, selected_by,
--   verified_at, proof_path, dan payment settings mengikuti migration tambahan.
-- - nomor rekening dan nama pemilik adalah dummy; QRIS belum diunggah (qris_path NULL).
--   Aplikasi
--   tetap harus memakai RPC dan aturan akses yang sudah dirancang.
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
-- ---------------------------------------------------------------------
-- 7. RESERVASI MANDIRI v0.5 (28 fixture)
-- Distribusi akhir:
--   #1–4   menunggu_pembayaran (draft, meja belum dikunci)
--   #5–6   menunggu_verifikasi (bukti diunggah, meja terkunci)
--   #7–8   dibatalkan dari draft
--   #9–10  dikonfirmasi (DP terverifikasi)
--   #11–12 tidak_hadir (DP hangus)
--   #13–14 check_in (DP terverifikasi)
--   #15–28 selesai (tagihan lunas)
-- Semua reservasi awal dibuat menunggu_pembayaran agar log status terbentuk.
-- ---------------------------------------------------------------------
CREATE TEMP TABLE _seed_reservations (
    reservation_no integer PRIMARY KEY,
    id uuid NOT NULL UNIQUE,
    customer_id uuid NOT NULL,
    table_id integer NOT NULL,
    guest_count smallint NOT NULL,
    reservation_date date NOT NULL,
    start_time time NOT NULL
) ON COMMIT DROP;

INSERT INTO _seed_reservations (
    reservation_no, id, customer_id, table_id, guest_count, reservation_date, start_time
)
SELECT
    n,
    ('20000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
    ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
    CASE WHEN n = 28 THEN 9201 ELSE 9200 + (((n - 1) % 20) + 1) END,
    CASE
        WHEN (((n - 1) % 20) + 1) BETWEEN 1 AND 6 THEN 2
        WHEN (((n - 1) % 20) + 1) BETWEEN 7 AND 13 THEN 4
        WHEN (((n - 1) % 20) + 1) BETWEEN 14 AND 17 THEN 6
        ELSE 8
    END,
    (now() AT TIME ZONE 'Asia/Jakarta')::date + 1 + ((n - 1) / 20),
    TIME '10:00' + (((n - 1) % 3) * INTERVAL '4 hours')
FROM generate_series(1,28) AS gs(n);

-- Hapus hanya fixture dengan UUID khusus seed ini.
DELETE FROM public.table_closures WHERE reason LIKE 'SEED:%';
DELETE FROM public.payments
WHERE invoice_id IN (
    SELECT id FROM public.invoices
    WHERE reservation_id IN (SELECT id FROM _seed_reservations)
);
DELETE FROM public.invoices
WHERE reservation_id IN (SELECT id FROM _seed_reservations);
DELETE FROM public.orders
WHERE reservation_id IN (SELECT id FROM _seed_reservations);
DELETE FROM public.reservation_tables
WHERE reservation_id IN (SELECT id FROM _seed_reservations);
DELETE FROM public.reservations
WHERE id IN (SELECT id FROM _seed_reservations);

INSERT INTO public.reservations (
    id, customer_id, contact_name, contact_phone, contact_email,
    reservation_date, start_time, duration_minutes, guest_count,
    table_id, status, notes
)
SELECT
    sr.id,
    sr.customer_id,
    u.full_name,
    u.phone,
    u.email,
    sr.reservation_date,
    sr.start_time,
    120,
    sr.guest_count,
    sr.table_id,
    'menunggu_pembayaran'::public.reservation_status,
    'Data dummy reservasi mandiri Lumiere.'
FROM _seed_reservations sr
JOIN _seed_users u ON u.id = sr.customer_id;

-- Detail menu: 3 item per reservasi, melewati minimum Rp300.000.
INSERT INTO public.reservation_items (reservation_id, menu_item_id, quantity, unit_price)
SELECT id, 9101 + ((reservation_no - 1) % 8), 2, 0 FROM _seed_reservations
UNION ALL
SELECT id, 9129 + ((reservation_no - 1) % 4), 1, 0 FROM _seed_reservations
UNION ALL
SELECT id, 9117 + ((reservation_no - 1) % 12), 1, 0 FROM _seed_reservations;

-- Setiap reservasi punya satu baris meja; jadwal & lock_status diisi trigger.
INSERT INTO public.reservation_tables (reservation_id, table_id)
SELECT sr.id, sr.table_id
FROM _seed_reservations sr;

-- Satu reservasi memakai dua meja (#28): 2 + 2 = 4 kursi untuk 4 tamu.
INSERT INTO public.reservation_tables (reservation_id, table_id)
SELECT sr.id, 9206
FROM _seed_reservations sr
WHERE sr.reservation_no = 28;

-- ---------------------------------------------------------------------
-- 8. INVOICE OTOMATIS (dibuat sistem saat reservasi dibuat)
-- ---------------------------------------------------------------------
INSERT INTO public.invoices (
    reservation_id, subtotal, tax_amount, total_amount, dp_amount,
    issued_by, dp_due_at
)
SELECT
    r.id,
    totals.subtotal,
    round(totals.subtotal * 10 / 100, 2),
    totals.subtotal + round(totals.subtotal * 10 / 100, 2),
    round((totals.subtotal + round(totals.subtotal * 10 / 100, 2)) * 50 / 100, 2),
    '10000000-0000-4000-8000-000000000999'::uuid,
    NULL
FROM public.reservations r
JOIN _seed_reservations sr ON sr.id = r.id
JOIN LATERAL (
    SELECT COALESCE(SUM(ri.subtotal),0)::numeric(12,2) AS subtotal
    FROM public.reservation_items ri WHERE ri.reservation_id = r.id
) totals ON true;

-- ---------------------------------------------------------------------
-- 9. TRANSISI STATUS (berurutan agar log status terbentuk)
-- ---------------------------------------------------------------------
SELECT set_config(
    'request.jwt.claim.sub',
    '10000000-0000-4000-8000-000000000901',
    true
);

-- Bukti diunggah → meja terkunci (#5–6 dan #9–28).
UPDATE public.reservations
   SET status = 'menunggu_verifikasi'
 WHERE id IN (SELECT id FROM _seed_reservations
              WHERE reservation_no BETWEEN 5 AND 6
                 OR reservation_no BETWEEN 9 AND 28);

-- Draft dibatalkan sebelum pembayaran (#7–8).
UPDATE public.reservations
   SET status = 'dibatalkan',
       notes = 'Dibatalkan pelanggan sebelum pembayaran.'
 WHERE id IN (SELECT id FROM _seed_reservations
              WHERE reservation_no BETWEEN 7 AND 8);

-- DP diverifikasi staf (#9–28).
UPDATE public.reservations
   SET status = 'dikonfirmasi',
       validated_by = '10000000-0000-4000-8000-000000000901'::uuid,
       validated_at = now()
 WHERE id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 9 AND 28);

-- Tidak hadir setelah DP (#11–12).
UPDATE public.reservations
   SET status = 'tidak_hadir',
       notes = 'Pelanggan tidak hadir; DP hangus.'
 WHERE id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 11 AND 12);

-- Check-in (#13–28).
UPDATE public.reservations
   SET status = 'check_in',
       checked_in_at = now() - interval '30 minutes'
 WHERE id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 13 AND 28);

-- Selesai (#15–28).
UPDATE public.reservations
   SET status = 'selesai'
 WHERE id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 15 AND 28);

-- ---------------------------------------------------------------------
-- 10. PESANAN DAPUR
-- Dibuat otomatis oleh trigger saat status menjadi check-in (#13–28).
-- ---------------------------------------------------------------------
UPDATE public.orders
   SET status = CASE
         WHEN (reservation_id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 15 AND 18))
           THEN 'disiapkan'::public.order_status
         WHEN (reservation_id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 19 AND 21))
           THEN 'disajikan'::public.order_status
         ELSE 'selesai'::public.order_status
       END,
       handled_by = '10000000-0000-4000-8000-000000000901'::uuid,
       notes = 'Status pesanan dummy untuk pengujian.'
 WHERE reservation_id IN (SELECT id FROM _seed_reservations WHERE reservation_no BETWEEN 13 AND 28);

-- ---------------------------------------------------------------------
-- 11. PEMBAYARAN
-- #5–6  : menunggu verifikasi (+ satu bukti ditolak di #5)
-- #9–14 : DP terverifikasi
-- #19–21: pembayaran penuh 100%
-- #15–18, #22–28: DP + pelunasan
-- ---------------------------------------------------------------------
-- Pengajuan menunggu verifikasi.
INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status, reference_no,
    idempotency_key, selected_by, submitted_at, proof_path,
    paid_at, verified_at, recorded_by, verified_by
)
SELECT
    i.id, 'dp', 'dp_50', 'transfer', i.dp_amount, 'menunggu',
    'SEED-PENDING-' || i.invoice_number,
    'seed-v05-pending-' || i.invoice_number,
    r.customer_id, now(), NULL,
    NULL, NULL, NULL, NULL
FROM public.invoices i
JOIN public.reservations r ON r.id = i.reservation_id
JOIN _seed_reservations sr ON sr.id = r.id
WHERE sr.reservation_no BETWEEN 5 AND 6;

-- Satu bukti ditolak dengan alasan (tidak dihitung ke invoice).
INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status, reference_no,
    idempotency_key, selected_by, submitted_at, proof_path,
    paid_at, verified_at, recorded_by, verified_by, verification_note
)
SELECT
    i.id, 'dp', 'dp_50', 'qris', i.dp_amount, 'gagal',
    'SEED-GAGAL-' || i.invoice_number,
    'seed-v05-gagal-' || i.invoice_number,
    r.customer_id, now() - interval '40 minutes', NULL,
    NULL, now(), '10000000-0000-4000-8000-000000000901'::uuid,
    '10000000-0000-4000-8000-000000000901'::uuid,
    'Bukti transfer tidak terbaca. Silakan unggah ulang.'
FROM public.invoices i
JOIN public.reservations r ON r.id = i.reservation_id
JOIN _seed_reservations sr ON sr.id = r.id
WHERE sr.reservation_no = 5;

-- DP terverifikasi (#9–18 dan #22–28).
INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status, reference_no,
    idempotency_key, selected_by, submitted_at, proof_path,
    paid_at, verified_at, recorded_by, verified_by
)
SELECT
    i.id, 'dp', 'dp_50',
    CASE (sr.reservation_no % 4)
        WHEN 0 THEN 'tunai'::public.payment_method
        WHEN 1 THEN 'transfer'::public.payment_method
        WHEN 2 THEN 'qris'::public.payment_method
        ELSE 'kartu_debit'::public.payment_method
    END,
    i.dp_amount, 'berhasil',
    'SEED-DP-' || i.invoice_number,
    'seed-v05-dp-' || i.invoice_number,
    r.customer_id, now() - interval '2 hours', NULL,
    now() - interval '2 hours', now() - interval '2 hours',
    '10000000-0000-4000-8000-000000000901'::uuid,
    '10000000-0000-4000-8000-000000000901'::uuid
FROM public.invoices i
JOIN public.reservations r ON r.id = i.reservation_id
JOIN _seed_reservations sr ON sr.id = r.id
WHERE sr.reservation_no BETWEEN 9 AND 18
   OR sr.reservation_no BETWEEN 22 AND 28;

-- Pembayaran penuh 100% (#19–21).
INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status, reference_no,
    idempotency_key, selected_by, submitted_at, proof_path,
    paid_at, verified_at, recorded_by, verified_by
)
SELECT
    i.id, 'penuh', 'penuh',
    CASE (sr.reservation_no % 3)
        WHEN 0 THEN 'transfer'::public.payment_method
        WHEN 1 THEN 'qris'::public.payment_method
        ELSE 'tunai'::public.payment_method
    END,
    i.total_amount, 'berhasil',
    'SEED-FULL-' || i.invoice_number,
    'seed-v05-full-' || i.invoice_number,
    r.customer_id, now() - interval '3 hours', NULL,
    now() - interval '3 hours', now() - interval '3 hours',
    '10000000-0000-4000-8000-000000000902'::uuid,
    '10000000-0000-4000-8000-000000000902'::uuid
FROM public.invoices i
JOIN public.reservations r ON r.id = i.reservation_id
JOIN _seed_reservations sr ON sr.id = r.id
WHERE sr.reservation_no BETWEEN 19 AND 21;

-- Pelunasan (#15–18 dan #22–28).
INSERT INTO public.payments (
    invoice_id, type, payment_choice, method, amount, status, reference_no,
    idempotency_key, selected_by, submitted_at, proof_path,
    paid_at, verified_at, recorded_by, verified_by
)
SELECT
    i.id, 'pelunasan', 'pelunasan',
    CASE (sr.reservation_no % 4)
        WHEN 0 THEN 'tunai'::public.payment_method
        WHEN 1 THEN 'transfer'::public.payment_method
        WHEN 2 THEN 'qris'::public.payment_method
        ELSE 'kartu_debit'::public.payment_method
    END,
    i.total_amount - i.dp_amount, 'berhasil',
    'SEED-LUNAS-' || i.invoice_number,
    'seed-v05-lunas-' || i.invoice_number,
    r.customer_id, now() - interval '1 hour', NULL,
    now() - interval '1 hour', now() - interval '1 hour',
    '10000000-0000-4000-8000-000000000901'::uuid,
    '10000000-0000-4000-8000-000000000901'::uuid
FROM public.invoices i
JOIN public.reservations r ON r.id = i.reservation_id
JOIN _seed_reservations sr ON sr.id = r.id
WHERE sr.reservation_no BETWEEN 15 AND 18
   OR sr.reservation_no BETWEEN 22 AND 28;

-- ---------------------------------------------------------------------
-- 12. FITUR v0.5 TAMBAHAN: penutupan meja & log edit staf
-- ---------------------------------------------------------------------
INSERT INTO public.table_closures (table_id, start_at, end_at, reason, created_by)
VALUES (
    9211,
    (((now() AT TIME ZONE 'Asia/Jakarta')::date + 2) + TIME '12:00:00') AT TIME ZONE 'Asia/Jakarta',
    (((now() AT TIME ZONE 'Asia/Jakarta')::date + 2) + TIME '14:00:00') AT TIME ZONE 'Asia/Jakarta',
    'SEED: meja ditutup untuk perbaikan.',
    '10000000-0000-4000-8000-000000000999'::uuid
);

INSERT INTO public.reservation_edit_logs (reservation_id, changed_by, reason, changes)
SELECT
    id,
    '10000000-0000-4000-8000-000000000901'::uuid,
    'SEED: jadwal diubah atas permintaan pelanggan.',
    jsonb_build_object(
        'before', jsonb_build_object('start_time', '18:00'),
        'after', jsonb_build_object('start_time', sr.start_time)
    )
FROM _seed_reservations sr
WHERE sr.reservation_no = 9;

-- Tandai DP hangus / refund dari fixture yang sudah ada.
SELECT public.backfill_money_flags();

-- ---------------------------------------------------------------------
-- 13. PEMERIKSAAN CEPAT
-- ---------------------------------------------------------------------
-- SELECT status, count(*) FROM public.reservations GROUP BY status ORDER BY status;
-- SELECT payment_status, count(*) FROM public.invoices GROUP BY payment_status ORDER BY payment_status;
-- SELECT status, count(*) FROM public.payments GROUP BY status ORDER BY status;
-- SELECT jobname, schedule FROM cron.job WHERE jobname IN ('expire-unpaid-dp','expire-no-show');
