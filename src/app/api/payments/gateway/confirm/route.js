// src/app/api/payments/gateway/confirm/route.js
// POST /api/payments/gateway/confirm
// Mengonfirmasi pembayaran dari Payment Gateway (Sandbox Simulator atau verifikasi Midtrans),
// mencatat pembayaran berstatus 'berhasil', dan mengunci + mengonfirmasi reservasi secara otomatis.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'
import { getSupabaseAdmin } from '@/lib/supabase/admin'

const confirmGatewaySchema = z.object({
  invoice_id: z.string().uuid('ID invoice tidak valid'),
  order_id: z.string().min(5).max(100),
  choice: z.enum(['dp_50', 'penuh', 'pelunasan']),
  channel: z.enum(['qris', 'gopay', 'va_bca', 'va_mandiri', 'credit_card']).default('qris'),
})

function mapChannelToMethod(channel) {
  if (channel === 'qris' || channel === 'gopay') return 'qris'
  if (channel === 'credit_card') return 'kartu_debit'
  return 'transfer'
}

function mapChoiceToType(choice) {
  if (choice === 'dp_50') return 'dp'
  if (choice === 'pelunasan') return 'pelunasan'
  return 'penuh'
}

export async function POST(request) {
  const supabase = await createClient()
  const auth = await requireRole(supabase, ['pelanggan'])
  if (auth.error) return auth.error

  try {
    const body = await request.json().catch(() => null)
    const parsed = confirmGatewaySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Data tidak valid', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const { invoice_id, order_id, choice, channel } = parsed.data
    const admin = getSupabaseAdmin()

    // Idempotency check
    const { data: existingPay } = await admin
      .from('payments')
      .select('id, status')
      .eq('idempotency_key', order_id)
      .maybeSingle()

    if (existingPay) {
      return NextResponse.json({
        message: 'Pembayaran sudah tercatat sebelumnya.',
        payment_id: existingPay.id,
        order_id,
      })
    }

    const { data: invoice, error: invErr } = await admin
      .from('invoices')
      .select('*, reservations(id, customer_id, status)')
      .eq('id', invoice_id)
      .single()

    if (invErr || !invoice || !invoice.reservations) {
      return NextResponse.json({ error: 'Invoice tidak ditemukan' }, { status: 404 })
    }

    if (invoice.reservations.customer_id !== auth.user.id) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 })
    }

    const { data: paidRows } = await admin
      .from('payments')
      .select('amount')
      .eq('invoice_id', invoice_id)
      .eq('status', 'berhasil')

    const paidTotal = (paidRows || []).reduce((s, p) => s + Number(p.amount), 0)
    const remaining = Math.max(0, Number(invoice.total_amount) - paidTotal)

    let amount = 0
    if (choice === 'dp_50') amount = Math.max(0, Number(invoice.dp_amount) - paidTotal)
    else if (choice === 'penuh') {
      if (paidTotal > 0) {
        return NextResponse.json(
          { error: 'Pembayaran penuh hanya tersedia sebelum ada pembayaran yang tercatat.' },
          { status: 422 }
        )
      }
      amount = Number(invoice.total_amount)
    } else amount = remaining

    if (amount <= 0) {
      return NextResponse.json(
        { error: 'Tagihan sudah lunas atau pilihan pembayaran tidak lagi tersedia.' },
        { status: 422 }
      )
    }

    const insertPayload = {
      invoice_id,
      type: mapChoiceToType(choice),
      payment_choice: choice,
      method: mapChannelToMethod(channel),
      amount,
      status: 'berhasil',
      reference_no: order_id,
      idempotency_key: order_id,
      gateway_order_id: order_id,
      gateway_channel: channel,
      recorded_by: auth.user.id,
      paid_at: new Date().toISOString(),
    }

    const { data: payRow, error: payErr } = await admin
      .from('payments')
      .insert(insertPayload)
      .select('id')
      .single()

    if (payErr) {
      return NextResponse.json(
        { error: payErr.message || 'Gagal mencatat pembayaran gateway.' },
        { status: 422 }
      )
    }

    // Pembayaran tercatat lebih dulu. Transisi status harus lewat
    // menunggu_verifikasi dulu (trigger check_reservation_transition).
    let currentStatus = invoice.reservations.status
    if (currentStatus === 'menunggu_pembayaran') {
      const { error: lockErr } = await admin
        .from('reservations')
        .update({ status: 'menunggu_verifikasi' })
        .eq('id', invoice.reservations.id)

      if (lockErr) {
        if (lockErr.code === '23P01' || lockErr.message?.includes('no_double_booking')) {
          return NextResponse.json(
            {
              code: '23P01',
              error: 'Meja pilihan Anda sudah dipesan pelanggan lain sebelum pembayaran selesai. Silakan ganti meja.',
            },
            { status: 409 }
          )
        }
        return NextResponse.json(
          { error: lockErr.message || 'Gagal mengunci meja reservasi.' },
          { status: 422 }
        )
      }
      currentStatus = 'menunggu_verifikasi'
    }

    if (currentStatus === 'menunggu_verifikasi') {
      const { error: confirmErr } = await admin
        .from('reservations')
        .update({
          status: 'dikonfirmasi',
          validated_at: new Date().toISOString(),
        })
        .eq('id', invoice.reservations.id)

      if (confirmErr) {
        return NextResponse.json(
          { error: confirmErr.message || 'Gagal mengonfirmasi reservasi.' },
          { status: 422 }
        )
      }
    }

    return NextResponse.json({
      message: 'Pembayaran Payment Gateway berhasil dikonfirmasi otomatis!',
      payment_id: payRow.id,
      order_id,
      amount,
    })
  } catch (err) {
    console.error('Gateway confirm error:', err)
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat mengonfirmasi pembayaran.' },
      { status: 500 }
    )
  }
}
