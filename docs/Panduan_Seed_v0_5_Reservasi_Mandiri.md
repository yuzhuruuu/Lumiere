# Panduan Seed Data Lumière Bar & Resto — v0.5 (reservasi mandiri)

## File yang digunakan
- Semua migration berurutan menurut nama file, **termasuk** `20261124000001_reservation_status_self_service.sql` (file terpisah) dan `20261124000002_self_service_booking.sql`.
- `seed.sql` (menggantikan seed sebelumnya).
- PRD `v0.5` sebagai sumber aturan bisnis.

## Urutan menjalankan
1. Jalankan semua migration di project **development** Supabase, berurutan menurut nama file.
2. Jalankan `seed.sql` lewat Supabase SQL Editor / koneksi tepercaya (bukan dari browser aplikasi).
3. Periksa hasilnya dengan query di bagian akhir `seed.sql`.

Seed boleh dijalankan ulang pada database yang masih kosong. Untuk mengulang dari awal, reset database development, jalankan ulang migration, lalu seed.

## Akun demo
Password semua akun: `LumiereDemo#2026`

| Peran | Email |
|---|---|
| Pelanggan (28 akun) | `pelanggan01@lumiere.test` … `pelanggan28@lumiere.test` |
| Staf | `staf1@lumiere.test`, `staf2@lumiere.test` |
| Admin | `admin@lumiere.test` |

Ganti atau hapus akun ini sebelum produksi.

## Bagaimana data reservasi dibuat
Reservasi, tagihan, pembayaran, pesanan dapur, dan riwayat status dibuat lewat **fungsi yang sama dengan aplikasi** (`create_reservation`, `submit_payment`, `verify_payment`, `record_payment_at_restaurant`, `settle_refund`, `staff_edit_reservation`, `staff_replace_items`, `block_table`). Dengan begitu seed ikut menguji aturan database, dan nominal tagihan, kunci meja, DP hangus, serta refund terbentuk otomatis. Tanggal semua fixture **relatif terhadap hari seed dijalankan** (WIB), sehingga data tetap masuk akal kapan pun seed dijalankan.

## Distribusi data (30 reservasi)
| Status | Jumlah | Contoh yang tersedia |
|---|---|---|
| Menunggu Pembayaran (draft) | 4 | dua draft di meja dan jam yang sama (draft tidak mengunci meja); satu draft yang menunya diubah staf |
| Menunggu Verifikasi | 3 | DP menunggu verifikasi (2) dan pembayaran penuh menunggu verifikasi (1); meja terkunci |
| Dikonfirmasi | 7 | DP saja dan bayar penuh; **dua reservasi multi-meja** (8 tamu = T07+T08, 12 tamu = O01+O02); satu jadwalnya digeser staf |
| Check-in (hari ini) | 3 | DP saja; bayar penuh siap diselesaikan; satu dengan **pelunasan transfer menunggu verifikasi** |
| Selesai | 7 | pelunasan tunai/debit di restoran dan bayar penuh; satu multi-meja |
| Tidak hadir | 2 | DP hangus (bayar DP); DP hangus + kelebihan menunggu refund (bayar penuh) |
| Dibatalkan | 4 | draft dibatalkan; refund menunggu (pembatalan pelanggan); refund sudah dikembalikan; dibatalkan staf dengan alasan |

Tambahan: 2 penutupan meja (VIP01 besok malam "acara private", T05 minggu depan "perbaikan"), 2 catatan edit staf, 20 meja (kapasitas 2, 4, 6, dan 10 di area Indoor, Outdoor, VIP), 32 menu (satu tidak tersedia).

## Konfigurasi pembayaran demo
- Bank: BCA, nomor rekening `0000000000`, nama `Lumière Bar & Resto (DUMMY)`.
- `qris_path` kosong, sehingga **pembayaran QRIS ditolak** sampai admin mengunggah QRIS resmi; transfer tetap bisa dipakai.
- Ganti rekening, nama, instruksi, dan unggah QRIS resmi sebelum demo. Jangan pakai data dummy untuk transaksi nyata.

## Catatan penting
- **Bukti pembayaran fixture tidak nyata.** Pengajuan fixture memakai path penanda (`<id-pelanggan>/demo-bukti-N.png`) dan berkasnya tidak ada di Storage. Tampilan staf sebaiknya menangani berkas yang tidak ditemukan. Untuk mencoba verifikasi dengan gambar sungguhan, buat pengajuan baru lewat aplikasi atau unggah berkas bernama sama ke bucket `payment-proofs`.
- Fixture "selesai", "tidak hadir", dan "check-in hari ini" dibuat dengan tanggal sementara lalu **digeser ke masa lalu/hari ini** oleh seed (trigger aturan jam dimatikan sebentar khusus untuk langkah itu, lalu dinyalakan lagi).
- Seed dijalankan sebagai `postgres`, sehingga pagar status untuk klien dilewati; urutan transisi tetap divalidasi trigger.

## Status pengujian
Migration dan seed sudah dijalankan pada PostgreSQL 16 lokal dengan skema `auth`/`storage`/`cron` tiruan dan menghasilkan distribusi di atas tanpa error. **Belum** dijalankan pada project Supabase maupun diuji end-to-end lewat aplikasi.
