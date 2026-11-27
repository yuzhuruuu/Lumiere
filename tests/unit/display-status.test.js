import { describe, it, expect } from 'vitest'
import { getDisplayStatus } from '../../lib/reservations/display-status'

describe('getDisplayStatus (PRD v0.5)', () => {
  it('menampilkan Menunggu Pembayaran untuk draft', () => {
    expect(getDisplayStatus({ status: 'menunggu_pembayaran' })).toBe(
      'Menunggu Pembayaran'
    )
  })

  it('menampilkan Menunggu Verifikasi saat bukti diunggah', () => {
    expect(getDisplayStatus({ status: 'menunggu_verifikasi' })).toBe(
      'Menunggu Verifikasi'
    )
  })

  it('menampilkan Terkonfirmasi setelah DP diverifikasi', () => {
    expect(getDisplayStatus({ status: 'dikonfirmasi' })).toBe('Terkonfirmasi')
  })

  it('menampilkan Check-in dan Selesai', () => {
    expect(getDisplayStatus({ status: 'check_in' })).toBe('Check-in')
    expect(getDisplayStatus({ status: 'selesai' })).toBe('Selesai')
  })

  it('memakai status akhir untuk dibatalkan/tidak hadir/ditolak', () => {
    expect(getDisplayStatus({ status: 'dibatalkan' })).toBe('Dibatalkan')
    expect(getDisplayStatus({ status: 'tidak_hadir' })).toBe('Tidak Hadir')
    expect(getDisplayStatus({ status: 'ditolak' })).toBe('Ditolak')
  })

  it('status lama menunggu_validasi dibaca sebagai Menunggu Pembayaran', () => {
    expect(getDisplayStatus({ status: 'menunggu_validasi' })).toBe(
      'Menunggu Pembayaran'
    )
  })
})
