// app/api/staff/reservations/[id]/validate/route.js
// PRD v0.5: FR-15/FR-16 dihapus. Staf tidak menyetujui/menolak reservasi.
// Endpoint dipertahankan hanya untuk mengembalikan pesan jelas ke klien lama.

import { NextResponse } from 'next/server'

const GONE = {
  error:
    'Persetujuan reservasi tidak tersedia lagi. Reservasi dibuat otomatis oleh sistem; staf hanya memverifikasi pembayaran.',
}

export async function PATCH() {
  return NextResponse.json(GONE, { status: 410 })
}
