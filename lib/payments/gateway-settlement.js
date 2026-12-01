// lib/payments/gateway-settlement.js
// Helper bersama untuk mencatat pembayaran dari Payment Gateway (Confirm / Webhook)
// secara aman: kunci meja lebih dulu untuk mencegah double-booking sebelum mencatat
// pembayaran berhasil, serta rollback status jika langkah berikutnya gagal.

/**
 * Hitung rentang waktu [startIso, endIso) dalam zona WIB untuk pengecekan table_closures.
 */
function jakartaSlotRange(reservationDate, startTime, durationMinutes) {
  const hhmmss = String(startTime).length === 5 ? `${startTime}:00` : String(startTime).slice(0, 8)
  const startMs = Date.parse(`${reservationDate}T${hhmmss}+07:00`)
  const endMs = startMs + Number(durationMinutes || 120) * 60_000
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  }
}

/**
 * Jalankan penyelesaian pembayaran gateway dan transisi status reservasi.
 * @param {{
 *   admin: any,
 *   invoice: any,
 *   orderId: string,
 *   choice: 'dp_50' | 'penuh' | 'pelunasan',
 *   method: 'qris' | 'transfer' | 'kartu_debit',
 *   channel: string | null,
 *   amount: number,
 *   actorUserId?: string | null,
 * }} params
 */
export async function settleGatewayPayment({
  admin,
  invoice,
  orderId,
  choice,
  method,
  channel,
  amount,
  actorUserId = null,
}) {
  const reservation = Array.isArray(invoice.reservations)
    ? invoice.reservations[0]
    : invoice.reservations

  if (!reservation) {
    return { ok: false, status: 404, error: 'Data reservasi tidak ditemukan.' }
  }

  if (
    invoice.payment_status === 'dibatalkan' ||
    ['dibatalkan', 'ditolak', 'selesai', 'tidak_hadir'].includes(reservation.status)
  ) {
    return {
      ok: false,
      status: 422,
      error: 'Reservasi atau tagihan sudah dibatalkan/selesai dan tidak dapat dibayar.',
    }
  }

  if (choice !== 'pelunasan' && reservation.status !== 'menunggu_pembayaran') {
    if (reservation.status === 'dikonfirmasi') {
      return {
        ok: false,
        status: 422,
        error: 'Reservasi ini sudah dikonfirmasi sebelumnya. Gunakan pelunasan untuk sisa tagihan.',
      }
    }
    return {
      ok: false,
      status: 422,
      error: `Status reservasi (${reservation.status}) tidak dapat diproses untuk pembayaran ini.`,
    }
  }

  if (choice === 'pelunasan' && !['dikonfirmasi', 'check_in'].includes(reservation.status)) {
    return {
      ok: false,
      status: 422,
      error: 'Pelunasan hanya dapat dilakukan setelah DP terkonfirmasi.',
    }
  }

  const idempotencyKey = String(orderId).slice(0, 64)

  // Cek apakah ada pengajuan manual yang masih menunggu verifikasi staf
  const { data: pendingManual } = await admin
    .from('payments')
    .select('id')
    .eq('invoice_id', invoice.id)
    .eq('status', 'menunggu')
    .maybeSingle()

  if (pendingManual) {
    return {
      ok: false,
      status: 422,
      error: 'Masih ada pembayaran manual yang sedang menunggu verifikasi staf.',
    }
  }

  // Cek penutupan meja aktif oleh admin sebelum mengunci meja
  if (reservation.status === 'menunggu_pembayaran' && reservation.reservation_date && reservation.start_time) {
    const { data: resTables } = await admin
      .from('reservation_tables')
      .select('table_id')
      .eq('reservation_id', reservation.id)

    const tableIds = (resTables && resTables.length > 0)
      ? resTables.map((rt) => rt.table_id)
      : reservation.table_id
      ? [reservation.table_id]
      : []

    if (tableIds.length > 0) {
      const { startIso, endIso } = jakartaSlotRange(
        reservation.reservation_date,
        reservation.start_time,
        reservation.duration_minutes
      )
      const { data: closedRows } = await admin
        .from('table_closures')
        .select('id, table_id')
        .in('table_id', tableIds)
        .is('reopened_at', null)
        .lt('start_at', endIso)
        .gt('end_at', startIso)
        .limit(1)

      if (closedRows && closedRows.length > 0) {
        return {
          ok: false,
          status: 409,
          code: '23P01',
          error: 'Meja pilihan Anda ditutup oleh administrator pada jam tersebut. Silakan pilih meja lain.',
        }
      }
    }
  }

  const nowIso = new Date().toISOString()
  let currentStatus = reservation.status
  let lockedByUs = false

  // Langkah 1: Kunci meja terlebih dahulu (menunggu_pembayaran -> menunggu_verifikasi)
  // agar GIST exclusion constraint no_double_booking menolak benturan sebelum payment dicatat.
  if (currentStatus === 'menunggu_pembayaran') {
    const { error: lockErr } = await admin
      .from('reservations')
      .update({ status: 'menunggu_verifikasi' })
      .eq('id', reservation.id)

    if (lockErr) {
      if (lockErr.code === '23P01' || lockErr.message?.includes('no_double_booking')) {
        return {
          ok: false,
          status: 409,
          code: '23P01',
          error: 'Meja pilihan Anda sudah dipesan pelanggan lain sebelum pembayaran selesai. Silakan ganti meja.',
        }
      }
      return {
        ok: false,
        status: 422,
        error: lockErr.message || 'Gagal mengunci meja reservasi.',
      }
    }
    currentStatus = 'menunggu_verifikasi'
    lockedByUs = true
  }

  const revertLockIfNeeded = async () => {
    if (lockedByUs) {
      await admin
        .from('reservations')
        .update({ status: 'menunggu_pembayaran' })
        .eq('id', reservation.id)
    }
  }

  // Langkah 2: Catat pembayaran berstatus 'berhasil'
  const type = choice === 'dp_50' ? 'dp' : choice === 'pelunasan' ? 'pelunasan' : 'penuh'
  const insertPayload = {
    invoice_id: invoice.id,
    type,
    payment_choice: choice,
    method,
    amount,
    status: 'berhasil',
    reference_no: orderId,
    idempotency_key: idempotencyKey,
    gateway_order_id: orderId,
    gateway_channel: channel,
    selected_by: actorUserId,
    recorded_by: actorUserId,
    verified_by: actorUserId,
    submitted_at: nowIso,
    paid_at: nowIso,
    verified_at: nowIso,
  }

  const { data: payRow, error: payErr } = await admin
    .from('payments')
    .insert(insertPayload)
    .select('id')
    .single()

  if (payErr || !payRow) {
    await revertLockIfNeeded()
    return {
      ok: false,
      status: 422,
      error: payErr?.message || 'Gagal mencatat pembayaran gateway.',
    }
  }

  // Langkah 3: Konfirmasi otomatis reservasi (menunggu_verifikasi -> dikonfirmasi)
  if (currentStatus === 'menunggu_verifikasi') {
    const { error: confirmErr } = await admin
      .from('reservations')
      .update({
        status: 'dikonfirmasi',
        validated_at: nowIso,
      })
      .eq('id', reservation.id)

    if (confirmErr) {
      // Rollback payment agar trigger sync_invoice_payment_status mengembalikan status tagihan
      await admin
        .from('payments')
        .update({ status: 'gagal', verification_note: 'Auto-rollback: gagal konfirmasi reservasi' })
        .eq('id', payRow.id)
      await revertLockIfNeeded()
      return {
        ok: false,
        status: 422,
        error: confirmErr.message || 'Gagal mengonfirmasi reservasi.',
      }
    }
  }

  return {
    ok: true,
    payment_id: payRow.id,
    order_id: orderId,
    amount,
  }
}
