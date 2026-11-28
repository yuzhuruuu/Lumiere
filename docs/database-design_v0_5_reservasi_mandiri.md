# Dokumentasi Database — Lumière Bar & Resto (v0.5 · reservasi mandiri)

Sistem Informasi Restoran dan Reservasi · Supabase (PostgreSQL) · 15 tabel

Dokumen ini menggantikan `database-design_revisi_payment_workflow_v2.md`. Alur yang didokumentasikan sudah mengikuti PRD v0.5: **tanpa validasi staf, pemilihan meja ala bioskop, meja terkunci saat pembayaran**.

## 0. Urutan migration

Jalankan berurutan menurut nama file (timestamp), di project **development** terlebih dahulu:

| # | File | Isi |
|---|---|---|
| 1 | `20261031000001_init_schema.sql` | tabel, constraint, trigger, fungsi bisnis dasar |
| 2 | `20261031000002_rls_policies.sql` | Row Level Security |
| 3 | `20261031000003_storage.sql` | bucket foto menu/restoran |
| 4 | `20261031000004_auto_cancel_cron.sql` | jadwal pg_cron lama (dibersihkan oleh migration 7b) |
| 5 | `20261118000001_reservation_same_day_time_guard.sql` | jam hari ini tidak boleh lewat |
| 6 | `20261119000001_admin_create_reservation_for_customer.sql` | fungsi admin membuat reservasi (**dihapus** oleh migration 7b) |
| 7 | `20261119000005_payment_workflow.sql` | rekening/QRIS, pilihan pembayaran, bukti, bucket `payment-proofs` |
| 8 | `20261124000001_reservation_status_self_service.sql` | dua nilai enum baru. **File terpisah**, harus selesai sebelum file berikutnya |
| 9 | `20261124000002_self_service_booking.sql` | seluruh alur reservasi mandiri (dokumen ini) |

Lalu jalankan `supabase/seed.sql`.

Percobaan sebelumnya (`20261119000006_dp_deadline_and_payment_guards.sql` dan `business_flow_alignment`) **tidak dipakai lagi**. Bila salah satunya sudah pernah dijalankan di database development, file nomor 9 membersihkan fungsi, trigger, dan jadwal cron lamanya; kolom tambahan yang tidak terpakai (misalnya `dp_deadline_minutes`, `dp_due_at`) dibiarkan dan diabaikan.

> **Keputusan stack:** Next.js + Supabase Auth + Supabase Database + Supabase Storage. Web Push dan background worker tidak dirancang.

---

## 1. Alur dalam satu paragraf

Pelanggan memilih tanggal, jam, durasi, dan jumlah tamu, lalu aplikasi memanggil `get_table_availability` untuk menggambar peta meja (tersedia / reserved). Pelanggan memilih satu atau beberapa meja dan menu, lalu `create_reservation` menyimpan reservasi, meja, menu, dan tagihan dalam **satu transaksi** dengan status `menunggu_pembayaran`. Status ini **belum mengunci meja**. Pelanggan membayar (transfer/QRIS) dengan mengunggah bukti lewat `submit_payment`; saat itu meja **dikunci** dan status menjadi `menunggu_verifikasi`. Staf memeriksa bukti lewat `verify_payment`: diterima → `dikonfirmasi`; ditolak → kembali ke `menunggu_pembayaran` dan meja dilepas. Hari-H staf melakukan check-in (hanya jika DP terverifikasi), mencatat pelunasan, lalu menyelesaikan reservasi (hanya jika lunas).

## 2. ERD

```mermaid
erDiagram
    profiles ||--o{ reservations : "membuat (customer_id)"
    reservations ||--|{ reservation_tables : "memakai"
    dining_tables ||--o{ reservation_tables : "dipakai"
    dining_tables ||--o{ table_blocks : "ditutup"
    reservations ||--|{ reservation_items : "berisi"
    menu_items ||--o{ reservation_items : "dipesan"
    menu_categories ||--o{ menu_items : "mengelompokkan"
    reservations ||--o| orders : "memiliki (dibuat saat check-in)"
    reservations ||--o| invoices : "ditagih (otomatis)"
    invoices ||--o{ payments : "dibayar lewat"
    reservations ||--o{ reservation_status_logs : "riwayat status"
    reservations ||--o{ reservation_edit_logs : "riwayat edit staf"
    profiles ||--o{ payments : "memverifikasi"
    profiles ||--o{ table_blocks : "menutup"

    reservation_tables { uuid reservation_id PK }
    table_blocks { bigint id PK }
    reservation_edit_logs { bigint id PK }
```

## 3. Ringkasan relasi

| Relasi | Jenis | Penjelasan |
|---|---|---|
| `reservations` — `dining_tables` | **N : M** | Satu reservasi bisa memakai beberapa meja; satu meja dipakai banyak reservasi di waktu berbeda. Dipecah oleh `reservation_tables`. |
| `reservations` — `invoices` | 1 : 1 | Tagihan otomatis dibuat bersamaan dengan reservasi. |
| `invoices` — `payments` | 1 : N | DP lalu pelunasan, atau pembayaran penuh. Pembayaran ditolak tetap tersimpan (`gagal`). |
| `dining_tables` — `table_blocks` | 1 : N | Admin menutup meja pada rentang waktu tertentu. |
| `reservations` — `reservation_edit_logs` | 1 : N | Setiap edit staf (jadwal, meja, menu) tercatat beserta alasan. |
| relasi lain | | tidak berubah dari rancangan awal (profil, menu, pesanan, riwayat status). |

## 4. Detail tabel

### 3.1 `profiles`
| Kolom | Tipe | Key / Constraint | Keterangan |
|---|---|---|---|
| id | uuid | PK, FK → auth.users, ON DELETE CASCADE | Sama dengan id akun Supabase Auth |
| full_name | varchar(100) | NN, CHECK ≥ 2 karakter | |
| email | varchar(255) | NN, UQ, CHECK format email | |
| phone | varchar(20) | CHECK format nomor Indonesia | |
| role | user_role (enum) | NN, default `pelanggan` | `pelanggan` / `staf` / `admin` |
| is_active | boolean | NN, default true | |
| created_at, updated_at | timestamptz | NN | |

Role **tidak bisa diubah sendiri**: trigger `protect_profile_role` menolak perubahan `role`/`is_active` kecuali oleh admin atau service_role. Trigger `handle_new_user` membuat profil otomatis saat daftar dan **selalu** memberi role `pelanggan`, apa pun isi metadata dari client.

### 3.2 `restaurant_profile` (tepat 1 baris)
| Kolom | Tipe | Constraint |
|---|---|---|
| id | smallint | PK, CHECK id = 1 |
| name | varchar(100) | NN |
| tagline | varchar(200) | |
| description | text | |
| address | text | NN |
| latitude / longitude | numeric(9,6) | CHECK rentang -90..90 / -180..180 |
| phone, email | varchar | |
| logo_path, cover_photo_path | text | Path di Supabase Storage (bukan Base64) |
| min_order_amount | numeric(12,2) | NN, default 300000, CHECK ≥ 0 |
| dp_percentage | smallint | NN, default 50, CHECK 0..100 |
| tax_percentage | numeric(5,2) | NN, default 10, CHECK 0..100 |
| pending_timeout_minutes | smallint | NN, **default 0 sejak v0.5** (kolom lama untuk batas validasi staf; tidak dipakai karena validasi ditiadakan) |
| no_show_grace_minutes | smallint | NN, default 30, CHECK 0..1440. Toleransi keterlambatan sebelum staf boleh menandai tidak hadir |
| cancel_cutoff_days | smallint | NN, default 1, CHECK 0..30. Pelanggan boleh membatalkan sendiri sampai H-n (23.59 WIB) jika pembayaran sudah diterima |
| bank_name, bank_account_number, bank_account_name | text | Informasi rekening transfer; dummy pada seed |
| qris_path | text | Path QRIS di Storage; NULL sampai QRIS diunggah |
| available_payment_methods | text[] | NN; default tunai, transfer, qris, kartu_debit; hanya metode aktif |
| payment_instructions | text | Instruksi pembayaran pelanggan |
| updated_at | timestamptz | NN |

Minimal pembelian, persentase DP, dan pajak disimpan di sini agar admin bisa mengubahnya tanpa mengubah kode.

### 3.3 `operating_hours`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | smallint (identity) | PK |
| day_of_week | smallint | NN, UQ, CHECK 0..6 (0 = Minggu) |
| open_time | time | NN |
| close_time | time | NN; `24:00:00` berarti tengah malam |
| is_closed | boolean | NN, default false |

CHECK: jika tidak libur, `open_time < close_time`. Isi awal: 7 baris, 10:00–24:00.

### 3.4 `menu_categories`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | integer (identity) | PK |
| name | varchar(60) | NN, UQ |
| sort_order | smallint | NN, default 0 |
| created_at | timestamptz | NN |

### 3.5 `menu_items`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | integer (identity) | PK |
| category_id | integer | NN, FK → menu_categories, ON DELETE RESTRICT |
| name | varchar(120) | NN |
| description | text | |
| price | numeric(12,2) | NN, CHECK ≥ 0 |
| photo_path | text | Path Supabase Storage |
| is_available | boolean | NN, default true |
| created_at, updated_at | timestamptz | NN |

UNIQUE (category_id, name). Index: `category_id`, `lower(name)` untuk pencarian.

### 3.6 `dining_tables`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | integer (identity) | PK |
| code | varchar(10) | NN, UQ (mis. T1, VIP-1) |
| capacity | smallint | NN, CHECK 1..50 |
| area | varchar(40) | Indoor / Outdoor / VIP |
| is_active | boolean | NN, default true |
| created_at, updated_at | timestamptz | NN |

### 3.7 `reservations` (tabel inti, berubah)
| Kolom | Tipe | Catatan v0.5 |
|---|---|---|
| id, reservation_code, customer_id, contact_*, reservation_date, start_time, duration_minutes, guest_count, notes, time_range | | tidak berubah |
| table_id | integer | FK → dining_tables. Sekarang **"meja utama"** (meja dengan id terkecil) agar tampilan lama tetap berfungsi. Sumber kebenaran adalah `reservation_tables`. Tidak bisa diubah langsung oleh klien |
| status | reservation_status | default **`menunggu_pembayaran`** |
| cancellation_reason | text | baru. Wajib diisi bila staf/admin yang membatalkan |
| validated_by, validated_at, rejection_reason | | kolom lama; tidak dipakai alur baru |
| checked_in_at | timestamptz | waktu check-in |

Nilai enum `menunggu_validasi` dan `ditolak` masih ada demi data lama, tetapi tidak dipakai. Data lama berstatus `menunggu_validasi` dikonversi menjadi `menunggu_pembayaran` oleh migration.

Perubahan `table_id`, `reservation_date`, `start_time`, `duration_minutes`, dan `guest_count` **hanya lewat fungsi** (`staff_edit_reservation`, `change_my_reservation_tables`). Pembaruan langsung dari klien ditolak trigger `protect_reservation_edits`.

### 3.7a `reservation_tables` (baru)
| Kolom | Tipe | Constraint |
|---|---|---|
| reservation_id | uuid | PK (bersama table_id), FK → reservations, ON DELETE CASCADE |
| table_id | integer | PK, FK → dining_tables, RESTRICT |
| time_range | tsrange | NN. Salinan `reservations.time_range`, dijaga trigger |
| is_locked | boolean | NN. `true` bila status reservasi `menunggu_verifikasi`, `dikonfirmasi`, atau `check_in` |
| created_at | timestamptz | NN |

**Constraint benturan:** `EXCLUDE USING gist ((int4range(table_id, table_id, '[]')) WITH &&, time_range WITH &&) WHERE (is_locked)`. Satu meja tidak boleh dikunci dua reservasi pada rentang waktu yang tumpang tindih. Bentuk `int4range` dipakai agar **tidak membutuhkan ekstensi `btree_gist`**. Draft (`menunggu_pembayaran`) tidak terkunci, sehingga beberapa draft boleh menunjuk meja yang sama.

Trigger: `reservation_tables_fill` (isi time_range/is_locked, tolak meja nonaktif), `sync_reservation_tables_state` (ikuti perubahan status/jadwal reservasi), `sync_reservation_primary_table` (isi `reservations.table_id`), dan dua constraint trigger tertunda (`assert_reservation_tables`) yang memastikan saat COMMIT: minimal satu meja dan total kapasitas ≥ jumlah tamu.

### 3.7b `table_blocks` (baru)
| Kolom | Tipe | Constraint |
|---|---|---|
| id | bigint (identity) | PK |
| table_id | integer | NN, FK → dining_tables, CASCADE |
| starts_at, ends_at | timestamp | NN, CHECK ends_at > starts_at (waktu lokal WIB, sama seperti `time_range`) |
| reason | text | NN, minimal 3 karakter |
| created_by, created_at | | admin yang menutup |
| time_range | tsrange | generated |

Hanya admin yang menulis, lewat `block_table` / `unblock_table`.

### 3.7c `reservation_edit_logs` (baru)
`id`, `reservation_id` (FK, CASCADE), `edited_by`, `reason` (NN), `changes` (jsonb berisi nilai sebelum dan sesudah), `created_at`. Hanya diisi oleh fungsi edit staf.

### 3.9 `orders`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | uuid | PK |
| reservation_id | uuid | NN, **UQ**, FK → reservations, CASCADE (inilah yang membuatnya 1:1) |
| status | order_status | NN, default `menunggu` (`menunggu`/`disiapkan`/`disajikan`/`selesai`/`dibatalkan`) |
| handled_by | uuid | FK → profiles, SET NULL |
| notes | text | |
| created_at, updated_at | timestamptz | NN |

Baris dibuat otomatis oleh trigger saat **check-in** (bukan saat reservasi dibuat).

### 3.10 `invoices` (berubah)
| Kolom | Tipe | Catatan v0.5 |
|---|---|---|
| id, invoice_number, reservation_id (UQ), subtotal, tax_amount, total_amount, dp_amount, payment_status, issued_by | | tidak berubah. Tagihan dibuat **otomatis oleh `create_reservation`** |
| refund_status | text | NN, default `tidak_ada`. Nilai: `tidak_ada`, `menunggu_refund`, `sudah_dikembalikan` |
| refund_amount | numeric(12,2) | NN, default 0. Nominal yang harus/sudah dikembalikan |
| refund_reference, refund_note | | nomor referensi transfer balik / catatan keputusan |
| refunded_at, refunded_by | | waktu dan staf yang mengembalikan dana |
| forfeited_amount | numeric(12,2) | NN, default 0. Nominal DP yang hangus |
| forfeited_at | timestamptz | waktu DP ditetapkan hangus |

Tagihan dihitung ulang (`_issue_invoice`) hanya selama **belum ada pembayaran** (staf mengganti menu pada draft). Invoice berstatus `dibatalkan` saat reservasi dibatalkan atau tidak hadir; rincian uang ada di kolom refund/forfeit.

### 3.11 `payments` (berubah)
| Kolom | Catatan v0.5 |
|---|---|
| type | `dp`, `penuh`, `pelunasan` |
| payment_choice | `dp_50`, `penuh`, `pelunasan` |
| method | `transfer` / `qris` untuk pengajuan pelanggan; `tunai` / `kartu_debit` / lainnya hanya dicatat staf di restoran |
| amount | selalu dihitung database; DP parsial tidak ada |
| status | `menunggu`, `berhasil`, `gagal` |
| proof_path | wajib untuk pengajuan pelanggan; bucket private `payment-proofs/{user_id}/...` |
| verified_by, verified_at, verification_note | baru/dipakai: staf yang memeriksa, waktunya, dan alasan penolakan (terlihat pelanggan) |

Aturan: CHECK `payments_success_has_timestamps` (berhasil wajib punya `paid_at` dan `verified_at`; diisi otomatis oleh trigger `payments_fill_verification`), indeks unik parsial `uq_payments_one_pending_per_invoice` (satu pengajuan `menunggu` per invoice), dan trigger `sync_invoice_payment_status` (hanya pembayaran `berhasil` dihitung).

### 3.12 `reservation_status_logs`
| Kolom | Tipe | Constraint |
|---|---|---|
| id | bigint (identity) | PK |
| reservation_id | uuid | NN, FK → reservations, CASCADE |
| from_status | reservation_status | null untuk entri pertama |
| to_status | reservation_status | NN |
| changed_by | uuid | FK → profiles, SET NULL |
| note | text | |
| created_at | timestamptz | NN |

Diisi otomatis oleh trigger, tidak ditulis dari aplikasi.

## 5. Mesin status reservasi

```
menunggu_pembayaran ──(unggah bukti)──▶ menunggu_verifikasi ──(staf terima)──▶ dikonfirmasi ──(check-in)──▶ check_in ──(lunas)──▶ selesai
        ▲                                       │                                   │
        └───────────(staf tolak bukti)──────────┘                                   └──▶ tidak_hadir
menunggu_pembayaran / menunggu_verifikasi / dikonfirmasi ──▶ dibatalkan
```

| Status | Meja terkunci? | Keterangan |
|---|---|---|
| `menunggu_pembayaran` | tidak | draft; tagihan sudah ada |
| `menunggu_verifikasi` | **ya** | bukti terunggah; pelanggan tidak bisa membatalkan sampai staf memutuskan |
| `dikonfirmasi` | ya | DP atau pembayaran penuh terverifikasi |
| `check_in` | ya | tamu hadir; pesanan dapur dibuat |
| `selesai`, `tidak_hadir`, `dibatalkan` | tidak | akhir |

**Pagar (trigger `guard_reservation_status_change`, berlaku untuk klien):**
- `menunggu_verifikasi` hanya jika ada pembayaran `menunggu` berbukti.
- `dikonfirmasi` dan `check_in` hanya jika pembayaran berhasil ≥ DP.
- `selesai` hanya jika pembayaran berhasil ≥ total tagihan.
- `check_in`, `selesai`, `tidak_hadir` hanya oleh staf/admin; `tidak_hadir` hanya setelah jam mulai + `no_show_grace_minutes`.
- `dibatalkan`: ditahan selama ada pembayaran `menunggu`; staf/admin wajib mengisi `cancellation_reason`; pelanggan yang sudah membayar hanya sampai H-`cancel_cutoff_days` (23.59 WIB).

Fungsi (RPC) dan koneksi SQL tepercaya (pemilik fungsi `postgres`, mis. SQL Editor/seed) dikecualikan dari pagar karena sudah memvalidasi sendiri.

**Dampak uang (trigger `apply_reservation_money_effects`):**
- `dibatalkan` dengan dana diterima → `refund_status = menunggu_refund`, `refund_amount` = seluruh dana.
- `tidak_hadir` → `forfeited_amount = LEAST(dibayar, dp_amount)`; kelebihan (bila bayar penuh) menjadi `refund_amount` menunggu refund.

## 6. Pemetaan alur ke fungsi database

| Langkah | Fungsi / mekanisme | Pemanggil |
|---|---|---|
| Peta meja | `get_table_availability(p_date, p_start, p_duration_minutes, p_exclude_reservation)` → `table_id, code, area, capacity, state` | pelanggan, staf |
| Buat reservasi | `create_reservation(nama, telepon, email, tanggal, jam, durasi, tamu, p_table_ids int[], p_items jsonb, catatan)` | **hanya pelanggan aktif** |
| Ganti meja (draft) | `change_my_reservation_tables(p_reservation_id, p_table_ids)` | pelanggan |
| Bayar / unggah bukti | `submit_payment(p_invoice_id, p_choice, p_method, p_idempotency_key, p_proof_path)` | pelanggan |
| Verifikasi bukti | `verify_payment(p_payment_id, 'terima' \| 'tolak', p_note)` | staf, admin |
| Pelunasan di restoran | `record_payment_at_restaurant(p_invoice_id, p_method, p_reference_no, p_note)` | staf, admin |
| Batal | `cancel_reservation(p_reservation_id, p_reason)` (SECURITY INVOKER; RLS dan pagar berlaku) | pelanggan, staf |
| Refund / DP hangus | `settle_refund(p_invoice_id, 'sudah_dikembalikan' \| 'dp_hangus', p_note)` | staf, admin |
| Edit jadwal/tamu/meja | `staff_edit_reservation(p_reservation_id, p_reason, p_date, p_start, p_duration, p_guests, p_table_ids)` | staf, admin |
| Edit menu (sebelum bayar) | `staff_replace_items(p_reservation_id, p_reason, p_items)` | staf, admin |
| Tutup / buka meja | `block_table(p_table_id, p_starts_at, p_ends_at, p_reason)` / `unblock_table(p_block_id)` | admin |
| Check-in, tidak hadir, selesai | `UPDATE reservations SET status = ...` (dijaga trigger) | staf, admin |
| Bersihkan draft kedaluwarsa | `cancel_stale_unpaid_reservations()` (pg_cron tiap 10 menit) | sistem |

Fungsi internal `_issue_invoice`, `_tables_unavailable`, dan `_validate_table_selection` tidak dapat dipanggil klien.

**Aturan pilihan meja** (`_validate_table_selection`): meja ada dan aktif; total kapasitas ≥ jumlah tamu; dan bila lebih dari satu meja, pilihan **tidak berlebihan** (jika meja berkapasitas terkecil dibuang total masih cukup, pilihan ditolak) agar pelanggan tidak menahan meja berlebih.

**Contoh pemanggilan:**

```js
// 1) peta meja
const { data: tables } = await supabase.rpc('get_table_availability', {
  p_date: '2026-12-05', p_start: '19:00', p_duration_minutes: 120,
})                       // [{ table_id, code, area, capacity, state: 'tersedia' | 'reserved' }]

// 2) buat reservasi (tagihan otomatis)
const { data: reservation, error } = await supabase.rpc('create_reservation', {
  p_contact_name: 'Budi', p_contact_phone: '081234567890', p_contact_email: 'budi@mail.com',
  p_reservation_date: '2026-12-05', p_start_time: '19:00', p_duration_minutes: 120,
  p_guest_count: 7, p_table_ids: [7, 8],
  p_items: [{ menu_item_id: 9101, quantity: 4 }, { menu_item_id: 9102, quantity: 1 }],
})

// 3) unggah bukti ke storage dulu, lalu bayar
await supabase.storage.from('payment-proofs').upload(`${user.id}/bukti-1.png`, file)
const { data: paymentId, error: payError } = await supabase.rpc('submit_payment', {
  p_invoice_id: invoiceId, p_choice: 'dp_50', p_method: 'transfer',
  p_idempotency_key: crypto.randomUUID(), p_proof_path: `${user.id}/bukti-1.png`,
})
```

## 7. Pemetaan galat database ke tampilan

| SQLSTATE | Arti | Tindakan UI |
|---|---|---|
| `23P01` | meja sudah reserved / baru dipesan orang lain / ditutup | tampilkan pesan, muat ulang peta, sarankan pilih meja lain (`change_my_reservation_tables`) |
| `23514` | aturan bisnis tidak terpenuhi (kapasitas, minimal pembelian, bukti wajib, di luar batas H-1, dll.) | tampilkan `message` apa adanya; pesan sudah berbahasa Indonesia |
| `42501` | tidak berwenang (mis. staf mencoba membuat reservasi) | tampilkan "Anda tidak memiliki akses" |
| `P0002` | data tidak ditemukan | tampilkan "Data tidak ditemukan" |
| `28000` | belum login | arahkan ke halaman login |

## 8. Validasi berlapis

Database adalah lapisan terakhir yang tidak bisa dilewati; frontend dan backend (Zod) tetap mengulang aturan dengan pesan ramah.

| Aturan | Database |
|---|---|
| Field wajib, format email/telepon, durasi, jumlah tamu | NOT NULL, CHECK, validasi di `create_reservation` |
| Jam operasional, tanggal tidak lampau, jam hari ini belum lewat | trigger `check_reservation_rules` |
| Kapasitas dan pilihan meja tidak berlebihan | `_validate_table_selection` + constraint trigger tertunda |
| Tidak ada benturan meja | **EXCLUDE constraint** `reservation_tables_no_double_booking` + kunci advisory per meja |
| Minimal pembelian | `_issue_invoice` dan constraint trigger `check_min_order` |
| Harga tidak bisa dimanipulasi klien | trigger harga dari `menu_items` |
| Transisi dan pagar status | `check_reservation_transition`, `guard_reservation_status_change` |
| Pembayaran: nominal, bukti, satu pengajuan menunggu, tidak ganda | `_payment_amount_for`, `submit_payment`, indeks unik parsial, UNIQUE `idempotency_key` |
| Staf tidak bisa mengubah jadwal/meja langsung | trigger `protect_reservation_edits` |

### Konkurensi: dua pelanggan membayar meja yang sama
`submit_payment` mengambil kunci advisory per meja (`pg_advisory_xact_lock(7001, table_id)`), memeriksa ulang ketersediaan, lalu mengunci meja dengan mengubah status. Pembayar kedua menunggu sebentar, lalu ditolak dengan pesan jelas (`23P01`) **tanpa kehilangan draft**-nya. Bila ada jalur lain yang lolos, EXCLUDE constraint tetap menjadi pengaman terakhir. Penutupan meja oleh admin dan edit staf memakai kunci yang sama.

## 9. Keamanan dan RLS

| Tabel | Pelanggan | Staf | Admin |
|---|---|---|---|
| restaurant_profile, operating_hours, menu_*, dining_tables | baca | baca | baca + tulis |
| reservations | baca milik sendiri; batalkan milik sendiri (via fungsi/pagar) | baca semua; ubah status (dijaga pagar) | sama dengan staf |
| reservation_tables, reservation_edit_logs | baca milik sendiri | baca semua | baca semua |
| table_blocks | — | baca | baca |
| reservation_items, invoices, payments | baca milik sendiri | baca | baca |

**Tidak ada policy INSERT pelanggan** pada `reservations`/`reservation_items`, dan tidak ada policy tulis langsung untuk staf pada `invoices`/`payments`: semua penulisan lewat fungsi SECURITY DEFINER yang memeriksa peran. Pelanggan memakai `get_table_availability` (bukan membaca tabel reservasi orang lain), sehingga data reservasi pelanggan lain tidak pernah terlihat.

Pengingat: `service_role` melewati RLS dan hanya boleh ada di server. RLS adalah lapis kedua; Route Handler tetap memeriksa login, peran, dan kepemilikan data.

## 10. Pengujian yang sudah dijalankan

Migration 1–9 dan seed dijalankan pada **PostgreSQL 16 lokal** dengan skema `auth`, `storage`, `cron` tiruan, memakai peran `authenticated` untuk meniru klien. Yang diuji:

- draft tidak mengunci meja; dua draft untuk meja yang sama diizinkan; tagihan otomatis dan benar (subtotal, pajak, DP)
- kapasitas kurang, pilihan berlebihan, di bawah minimal, admin tidak boleh membuat reservasi, multi-meja (7 tamu → 2 meja)
- bayar mengunci meja; peta menampilkan reserved; pelanggan kedua ditolak lalu berhasil ganti meja; klik ganda dengan key yang sama tidak menggandakan
- tunai ditolak untuk pembayaran daring; bukti wajib; pembatalan ditahan saat verifikasi
- verifikasi: tolak butuh alasan, meja dilepas, catatan terlihat; terima → dikonfirmasi
- pagar: staf tidak bisa konfirmasi/check-in tanpa DP, tidak bisa ubah jadwal/meja langsung, selesai butuh lunas; pelunasan saat ada transfer pelanggan menunggu ditolak (mencegah data tersangkut)
- pembatalan: draft kapan saja; DP dibayar sampai H-1 (refund menunggu); lewat batas ditolak untuk pelanggan; staf wajib beralasan; refund butuh referensi dan tidak bisa dua kali; DP hangus oleh keputusan staf
- tidak hadir: ditolak sebelum toleransi; DP hangus; bayar penuh → DP hangus + kelebihan menunggu refund
- edit staf: alasan wajib, menu hanya sebelum bayar dan tagihan dihitung ulang, konflik meja ditolak, kapasitas diperiksa, log tercatat
- tutup meja: hanya admin, tampil reserved, ditolak bila bentrok dengan meja terkunci
- balapan: dua sesi membayar meja yang sama bersamaan → satu menang, satu ditolak dengan pesan jelas
- constraint benturan di database menolak penguncian paksa tanpa lewat fungsi
- seed berjalan tanpa error dan menghasilkan distribusi status sesuai rencana

**Belum diuji:** pada project Supabase sebenarnya (RLS lewat PostgREST, `pg_cron` asli, policy Storage), dan end-to-end lewat aplikasi karena halamannya belum diubah. Jalankan dulu di project development.

## 11. Keputusan dan asumsi yang masih perlu dikonfirmasi

1. **Meja dikunci saat bukti diunggah** (bukan saat staf memverifikasi). Ini tafsiran dari "meja baru terkunci setelah pelanggan melakukan pembayaran"; mengunci saat verifikasi akan membuat dua pelanggan bisa membayar meja yang sama.
2. **Pembayaran penuh lalu tidak hadir:** hanya sebesar DP yang hangus, kelebihan dikembalikan. Alternatif: seluruh pembayaran hangus.
3. **Toleransi tidak hadir 30 menit** (`no_show_grace_minutes`).
4. **Pembatalan dengan bukti sedang diverifikasi ditahan** sampai staf memutuskan.
5. **QRIS ditolak selama `qris_path` kosong**; transfer tetap tersedia.
6. **Bukti pada fixture seed** hanya path penanda; berkas tidak ada di Storage.
7. `reservations.table_id` dipertahankan sebagai meja utama demi kompatibilitas tampilan lama.
8. `menunggu_validasi` dan `ditolak` tetap ada di enum (data lama), tidak dipakai alur baru.

## 12. Perubahan yang harus diikuti aplikasi

| Bagian aplikasi | Perubahan |
|---|---|
| Form reservasi pelanggan | Panggil `get_table_availability` setiap tanggal/jam/durasi berubah; tampilkan meja per area (tersedia/reserved/kapasitas kurang), pilih satu atau beberapa meja, tampilkan total kapasitas; kirim `p_table_ids`. Tangani `23P01` dengan memuat ulang peta |
| Halaman pembayaran pelanggan | Info rekening/QRIS (QRIS nonaktif bila `qris_path` kosong), unggah bukti ke `payment-proofs/{user_id}/...`, lalu `submit_payment`. Bila `23P01`, arahkan ke ganti meja (`change_my_reservation_tables`) lalu ulangi. Tampilkan `verification_note` bila ditolak |
| Riwayat/detail pelanggan | Tahap: Menunggu Pembayaran / Menunggu Verifikasi / Terkonfirmasi / Check-in / Selesai. Tombol Batal memanggil `cancel_reservation`; tampilkan kebijakan H-1 dan nominal yang kembali |
| Dashboard staf | Antrean: pembayaran menunggu (`verify_payment`), refund menunggu (`settle_refund`), reservasi lewat jam mulai tanpa check-in (tidak hadir). Form Ubah: `staff_edit_reservation` / `staff_replace_items` dengan alasan. Tombol check-in nonaktif bila DP belum terverifikasi |
| Halaman staf lama | Hapus tombol Setujui/Tolak. Ganti insert pembayaran langsung dengan `verify_payment` dan `record_payment_at_restaurant` |
| Admin | Hapus fitur "buat reservasi untuk pelanggan". Tambah Tutup Meja (`block_table` / `unblock_table`) dan daftar penutupan |
| API route yang dipensiunkan | `/api/staff/reservations/[id]/validate`, `/invoice`, dan semua pemanggil `generate_invoice`, `approve_reservation`, `submit_payment_request`, `attach_payment_proof`, `create_reservation_for_customer` (fungsinya sudah dihapus database) |
| Pesanan dapur | Baris `orders` baru ada setelah check-in; sembunyikan blok pesanan untuk reservasi yang belum check-in |
