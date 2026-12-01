# Laporan Revisi Backend & Integrasi — PRD v0.5

**Tanggal:** 1 Desember 2026  
**Topik:** Payment Gateway, limitasi pemilihan meja, biaya VIP, preview gambar menu, dan ekspor rekap.

## Ringkasan

Seluruh revisi di bawah sudah diterapkan di kode dan akan terdeploy ke Vercel setelah perubahan di-push ke `main`. Perilaku yang berubah terutama ada pada halaman reservasi pelanggan, halaman detail pembayaran, halaman admin, dan mekanisme settlement pembayaran gateway.

---

## 1. Payment Gateway: kenapa klik bayar langsung berhasil?

### Kondisi saat ini

Aplikasi membaca variabel:

```text
MIDTRANS_SERVER_KEY
```

Jika variabel itu **kosong**, backend otomatis memakai **Sandbox Simulator**:

```text
/api/payments/gateway/create
  → menghasilkan order_id + daftar kanal (QRIS, VA, GoPay, Kartu)
  → tidak menghubungi Midtrans

/api/payments/gateway/confirm
  → langsung mencatat pembayaran berstatus "berhasil"
  → mengunci meja
  → status reservasi menjadi "dikonfirmasi"
```

Jadi perilaku yang terlihat seperti "kelakuan aneh" sebenarnya **sesuai desain simulator**:

- tidak ada QRIS yang discan,
- tidak ada nomor VA yang dibayar,
- tidak ada popup Midtrans,
- kanal yang ditampilkan hanya label simulasi,
- klik **Simulasikan Bayar & Konfirmasi** langsung mengubah status.

Ini **bukan error**. UI sudah diperjelas dengan label:

```text
Simulasi Payment Gateway (Mode Demo)
Mode demo: tidak ada QRIS/VA sungguhan dan tidak ada dana yang dipindahkan.
Simulasikan Bayar & Konfirmasi
```

### Mode Midtrans sungguhan

Jika ingin kelihatan seperti payment gateway industri, isi di Vercel:

```text
MIDTRANS_SERVER_KEY=<server key sandbox>
NEXT_PUBLIC_MIDTRANS_CLIENT_KEY=<client key sandbox>
MIDTRANS_IS_PRODUCTION=false
```

Lalu daftarkan webhook di dashboard Midtrans:

```text
https://lumiere-barnresto.vercel.app/api/payments/gateway/webhook
```

Alurnya berubah menjadi:

```text
klik bayar
→ jendela/redirect Midtrans Snap
→ pilih QRIS / VA / E-Wallet / Kartu
→ bayar sesuai instruksi Midtrans
→ Midtrans mengirim notifikasi ke webhook
→ backend mencatat pembayaran & mengonfirmasi reservasi
```

Dalam mode ini tombol simulasi tidak dipakai; Midtrans yang memproses pembayaran.

**Catatan:** webhook URL didaftarkan di dashboard Midtrans, bukan dimasukkan ke `.env`.

### Perbaikan teknis settlement

Sekarang `confirm` dan `webhook` memakai helper bersama:

```text
lib/payments/gateway-settlement.js
```

Perbaikannya:

- meja dikunci lebih dulu sebelum pembayaran dicatat,
- transisi status lewat urutan sah:
  ```text
  menunggu_pembayaran → menunggu_verifikasi → dikonfirmasi
  ```
- rollback status & pembayaran jika langkah berikutnya gagal,
- idempotency key dipotong maksimal 64 karakter,
- penutupan meja admin dicek sebelum mengunci,
- pembayaran duplikat tidak dibuat ulang.

---

## 2. Logic limitasi + if-else pemilihan meja

Aturan baru di peta meja:

1. Pelanggan mengisi jumlah tamu, misalnya **2 orang**.
2. Sistem mencari kapasitas meja terkecil yang masih tersedia dan cukup:
   ```text
   kapasitas 2 → tersedia → hanya meja 2 kursi yang bisa diklik
   ```
3. Meja 4, 6, dan 10 kursi tetap ditampilkan, tetapi **disabled** dengan label:
   ```text
   Too Large / Kapasitas Lebih Besar
   ```
4. Meja yang kapasitasnya kurang dari jumlah tamu tetap ditampilkan, tetapi **disabled** dengan label:
   ```text
   Too Small / Kapasitas Kurang
   ```
5. Jika semua meja 2 kursi sudah **Reserved** pada jam tersebut, sistem naik ke kapasitas terdekat berikutnya:
   ```text
   2 penuh → 4 tersedia → meja 4 kursi yang bisa diklik
   ```
6. Sistem **tidak memilih otomatis**. Meja yang paling sesuai hanya diberi penanda **Recommended**; pelanggan tetap memilih sendiri sesuai posisi meja (tengah, pinggir, dekat piano, dll.).
7. Berlaku **single-select**: setelah satu meja dipilih, meja lain tidak bisa diklik.

Contoh kasus:

| Jumlah tamu | Meja 2 tersedia | Yang bisa diklik |
|---:|---|---|
| 2 | Ya | Meja 2 kursi saja |
| 2 | Tidak | Meja 4 kursi (fallback terdekat) |
| 6 | Ya | Meja 6 kursi |
| 6 | Tidak | Meja 10 kursi (VIP) |

Di database, reservasi tetap mengirim array `p_table_ids` dengan **satu ID meja**. Tidak perlu mengubah schema multi-meja.

---

## 3. "based on kursinya aja?" — klarifikasi

Implementasi saat ini **berbasis meja dan kapasitasnya**, bukan kursi individual.

Artinya:

- meja T01 berkapasitas 2 → dipilih sebagai satu unit,
- meja T07 berkapasitas 4 → dipilih sebagai satu unit,
- pelanggan belum bisa memilih "kursi nomor berapa" di dalam meja.

Jika PM menginginkan pemilihan **kursi per orang** (misalnya T01-Kiri, T01-Kanan), itu perlu rancangan tambahan:

- tabel baru `dining_table_seats`,
- `seat_id` pada reservasi,
- UI peta kursi yang lebih detail,
- validasi benturan per kursi.

**Status:** menunggu konfirmasi PM. Saat ini yang dipakai adalah **pilih meja berdasarkan kapasitas kursi**.

---

## 4. Biaya layanan tambahan untuk kursi/meja VIP

Sudah diterapkan:

- kolom baru:
  ```text
  restaurant_profile.vip_service_fee  (default Rp50.000 per meja VIP)
  invoices.vip_service_fee
  ```
- migration:
  ```text
  supabase/migrations/20261129000001_vip_fee_and_payment_gateway.sql
  ```
- perhitungan dilakukan database di `generate_invoice_auto()`:
  ```text
  total = subtotal + pajak 10% + biaya layanan VIP
  DP    = 50% dari total
  ```
- biaya VIP dihitung dari jumlah meja VIP pada reservasi,
- tampil di detail tagihan pelanggan dan rekap admin.

Admin bisa mengubah nominalnya lewat `restaurant_profile.vip_service_fee`.

---

## 5. Payment gateway untuk praktik industri nyata

Untuk keperluan akademik, disarankan memakai **Midtrans Sandbox**, bukan Production.

Alasan:

- gratis,
- tidak memakai uang sungguhan,
- tersedia kanal QRIS, VA, GoPay, dan kartu,
- alurnya sama seperti production.

Yang dibutuhkan:

1. Akun Midtrans Sandbox.
2. Server Key & Client Key Sandbox.
3. Environment variable di Vercel.
4. Webhook URL terdaftar di dashboard Midtrans.
5. `MIDTRANS_IS_PRODUCTION=false`.

Untuk pengujian:

- kartu uji Visa:
  ```text
  4811 1111 1111 1114
  Exp 01/25
  CVV 123
  ```
- atau pilih VA lalu lakukan **Simulate Payment** dari dashboard Midtrans Sandbox.

Jika tidak ingin membuat akun, Sandbox Simulator bawaan sudah cukup untuk menguji alur reservasi, kunci meja, dan verifikasi staf.

---

## 6. Preview gambar saat edit menu

Sebelumnya admin berisiko melihat gambar hardcode dari frontend. Sekarang:

- saat edit menu, preview memakai `photo_path` dari database Supabase,
- URL dibuat lewat `getStoragePublicUrl(photo_path)`,
- status ditampilkan:
  ```text
  Memuat gambar...
  Gambar berhasil dimuat (Link aktif)
  Gambar gagal dimuat (Link rusak / tidak ditemukan)
  ```
- jika admin memilih file baru, preview langsung memakai `URL.createObjectURL(file)`,
- `key` preview diperbarui supaya gambar benar-benar reload saat menu diganti.

Prasyarat:

- bucket Supabase Storage `restaurant-assets` harus ada,
- path di `menu_items.photo_path` harus sesuai, misalnya:
  ```text
  menu/wagyu-steak.jpg
  ```

Fallback gambar katalog publik tetap ada untuk menu yang belum punya `photo_path`, tetapi **tidak dipakai saat edit menu**.

---

## 7. Ekspor rekap `.xlsx`

Ekspor rekap admin sekarang hanya menghasilkan file Excel:

```text
rekap-transaksi-lumiere-<tanggal>.xlsx
```

Dibuat dengan SheetJS (`xlsx`) di halaman admin. Tidak ada lagi ekspor CSV yang membingungkan.

---

## Verifikasi

- `npm run lint` → 0 error
- `npm test` → 56/56 lulus
- `npm run build` → sukses, 43 route
- Endpoint produksi:
  ```text
  POST /api/payments/gateway/create  → 401 tanpa login
  POST /api/payments/gateway/webhook → 400 untuk payload invalid
  ```
  Artinya route gateway sudah aktif di Vercel.

Integration test database belum dijalankan ulang karena Docker lokal sedang tidak tersedia.

---

## Yang perlu diputuskan PM

1. **Pilih meja atau pilih kursi?**
   - Saat ini: pilih meja berdasarkan kapasitas.
   - Jika ingin per kursi, perlu migration & UI tambahan.

2. **Pakai Midtrans Sandbox atau cukup simulator?**
   - Simulator: lebih cepat untuk testing dosen.
   - Midtrans Sandbox: lebih realistis, perlu akun & env.

3. **Konfigurasi produksi**
   - Nomor rekening resmi.
   - Nama pemilik rekening.
   - QRIS resmi diunggah ke `restaurant-assets`.
   - `vip_service_fee` final.

4. **Migration production**
   - Pastikan `20261129000001_vip_fee_and_payment_gateway.sql` sudah dijalankan.
