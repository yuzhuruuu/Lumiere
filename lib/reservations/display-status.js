// lib/reservations/display-status.js
// Label status tampilan sesuai PRD v0.5 bagian 4.5.

const TERMINAL_STATUS = {
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
  tidak_hadir: 'Tidak Hadir',
  selesai: 'Selesai',
}

export function getDisplayStatus({ status }) {
  if (TERMINAL_STATUS[status]) return TERMINAL_STATUS[status]

  if (status === 'menunggu_pembayaran' || status === 'menunggu_validasi') {
    return 'Menunggu Pembayaran'
  }
  if (status === 'menunggu_verifikasi') return 'Menunggu Verifikasi'
  if (status === 'dikonfirmasi') return 'Terkonfirmasi'
  if (status === 'check_in') return 'Check-in'

  return status || 'Menunggu Pembayaran'
}
