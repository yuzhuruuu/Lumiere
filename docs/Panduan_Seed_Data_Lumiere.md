# Panduan Seed Data — Lumière Bar & Resto

## File
`supabase/seed.sql`

File ini berisi data dummy yang mengikuti rancangan 12 tabel database dan aturan **PRD v0.5 (Reservasi Mandiri)**. Jalankan setelah seluruh migration Supabase berhasil diterapkan.

> **Jangan jalankan seed di production.** Seed ini hanya untuk project lokal/demo.

## Ringkasan dataset

| Entitas | Jumlah data yang disiapkan |
|---|---:|
| Akun/profile pelanggan | 28 |
| Akun/profile staf | 2 |
| Akun/profile admin | 1 |
| **Total profile** | **31** |
| Restaurant profile | 1 (dibatasi desain database) |
| Operating hours | 7 (Minggu–Sabtu) |
| Menu categories | 8 |
| Menu items | 32 |
| Dining tables | 20 |
| Reservations | 30 (dibuat lewat RPC yang sama dengan aplikasi) |
| Reservation tables | 33 (termasuk reservasi multi-meja) |
| Reservation items | 60 |
| Orders | 10 (dibuat saat check-in) |
| Invoices | 30 (dibuat otomatis saat reservasi) |
| Payments | sesuai alur (DP/penuh/pelunasan, menunggu/gagal) |
| Table blocks | 2 |
| Reservation edit logs | 2 |
| Reservation status logs | Dibuat otomatis oleh trigger |

Tabel `profiles`, `menu_items`, `dining_tables`, `reservations`, `reservation_items`, `orders`, `invoices`, dan `payments` memiliki 20 atau lebih data dummy. Tabel konfigurasi restoran dan jam operasional mengikuti jumlah baris yang diwajibkan oleh desainnya.

## Variasi status yang dicakup

**Reservasi (30):**
- menunggu_pembayaran: 4
- menunggu_verifikasi: 3
- dibatalkan: 4
- dikonfirmasi: 7
- tidak_hadir: 2
- check_in: 3
- selesai: 7

**Pesanan (10):**
- menunggu, disiapkan, disajikan, selesai.

**Invoice (30):**
- belum_dibayar, dp_dibayar, lunas, dibatalkan.
- Semua `dp_due_at = NULL` (v0.5 tidak mengenal batas bayar DP).

**Pembayaran:**
- menunggu, berhasil, gagal.
- Metode: tunai, transfer, QRIS, dan kartu debit.
- Jenis: dp, penuh, dan pelunasan.

## Akun untuk pengujian login

Semua akun demo memakai kata sandi yang sama:

`LumiereDemo#2026`

Akun administrator:
- Email: `admin@lumiere.test`

Akun staf:
- Email: `staf1@lumiere.test`
- Email: `staf2@lumiere.test`

Akun pelanggan:
- Email: `pelanggan01@lumiere.test` sampai `pelanggan28@lumiere.test`

Akun dibuat sebagai user Supabase Auth dengan email terkonfirmasi untuk kebutuhan pengujian lokal/demo. Jangan gunakan kredensial ini di produksi.

## Cara menjalankan

1. Pastikan **semua** migration sudah dijalankan dan tidak ada error (1–4,
   `20261118000001`, `20261119000001`, `20261119000005`, `20261119000006`,
   `20261121000001`, `20261121000002`, keempat `20261127...`, dan
   `20261128000001_pm_v05_compat.sql`).
2. Buka **Supabase Dashboard → SQL Editor**.
3. Buat query baru, lalu buka dan salin seluruh isi file `supabase/seed.sql`.
4. Jalankan query menggunakan koneksi tepercaya/SQL Editor, bukan dari browser atau client aplikasi.
5. Periksa hasil dengan query pemeriksaan yang tersedia di bagian akhir file SQL.
6. Uji login memakai salah satu akun demo di atas.

## Catatan penting

- `restaurant_profile.address`, nomor telepon, email kontak, dan seluruh identitas pelanggan merupakan data dummy. Ganti informasi profil restoran sebelum demonstrasi final.
- `photo_path` menu dibiarkan `NULL` karena foto belum diunggah ke Supabase Storage. Unggah gambar ke bucket `restaurant-assets` lalu isi path-nya jika ingin menampilkan foto.
- `pending_timeout_minutes` pada konfigurasi restoran diatur ke `0` agar fixture draft tidak otomatis dibatalkan saat cron berjalan. Ini hanya untuk mempertahankan dataset demo.
- Data menu, meja, dan akun memakai ID/UUID khusus seed. Script menghapus dan membuat ulang hanya reservasi fixture dengan UUID khusus tersebut saat dijalankan kembali; tidak menghapus reservasi pengguna lain.
- Karena seed membuat akun langsung melalui `auth.users`, jalankan sebagai admin/SQL Editor. Jangan menjalankan file ini dari endpoint publik aplikasi.
- `reservation_status_logs` dihasilkan oleh trigger sehingga tidak diinsert manual.
- Tanggal reservasi contoh mulai **besok** agar seed tetap bisa dijalankan kapan pun. Trigger database menolak reservasi hari ini yang jamnya sudah lewat.
- Seed v0.5 memuat konfigurasi rekening/QRIS dummy, pengajuan pembayaran, bukti, verifikasi, DP hangus, refund, penutupan meja, dan log edit staf. Di akhir seed dipanggil `SELECT public.backfill_money_flags();`.
- Nomor rekening `0000000000` dan `qris_path = NULL` adalah dummy. Ganti dengan data resmi sebelum demo.
- `reservation_items.unit_price` diisi otomatis oleh trigger dari harga menu yang tersimpan, sehingga snapshot harga konsisten dengan database.
- `orders` dibuat otomatis oleh trigger saat reservasi berstatus `check_in`, bukan saat seed insert manual.
- Pada aplikasi yang berjalan, reservasi tetap dibuat melalui RPC `create_reservation(...)`; invoice dibuat otomatis oleh sistem dalam transaksi yang sama. Staf hanya memverifikasi pembayaran, bukan menyetujui reservasi.
