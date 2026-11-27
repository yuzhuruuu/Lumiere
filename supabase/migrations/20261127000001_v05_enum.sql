-- 20261127000001_v05_enum.sql
-- PRD v0.5: status reservasi mandiri.
-- Dipisah dari migration berikutnya karena nilai enum baru belum bisa dipakai
-- dalam transaksi yang sama saat ALTER TYPE dijalankan.

ALTER TYPE public.reservation_status
  ADD VALUE IF NOT EXISTS 'menunggu_pembayaran' BEFORE 'dikonfirmasi';

ALTER TYPE public.reservation_status
  ADD VALUE IF NOT EXISTS 'menunggu_verifikasi' BEFORE 'dikonfirmasi';
