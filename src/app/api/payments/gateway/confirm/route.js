// src/app/api/payments/gateway/confirm/route.js
// POST /api/payments/gateway/confirm
// Mengonfirmasi pembayaran dari Payment Gateway (Sandbox Simulator atau verifikasi Midtrans),
// mengunci meja, mencatat pembayaran berstatus 'berhasil', dan mengonfirmasi reservasi secara otomatis.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import { settleGatewayPayment } from '@/lib/payments/gateway-settlement'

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
    const idempotencyKey = order_id.slice(0, 64)
    const admin = getSupabaseAdmin()

    // Idempotency check
    const { data: existingPay } = await admin
      .from('payments')
      .select('id, status, amount')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existingPay) {
      if (existingPay.status === 'berhasil') {
        return NextResponse.json({
          message: 'Pembayaran sudah tercatat sebelumnya.',
          payment_id: existingPay.id,
          order_id,
          amount: Number(existingPay.amount || 0),
        })
      }
      return NextResponse.json(
        { error: 'Sesi pembayaran ini sudah tidak berlaku. Silakan buat sesi pembayaran baru.' },
        { status: 409 }
      )
    }

    const { data: invoice, error: invErr } = await admin
      .from('invoices')
      .select(
        '*, reservations(id, customer_id, status, reservation_date, start_time, duration_minutes, table_id)'
      )
      .eq('id', invoice_id)
      .single()

    const resObj = invoice
      ? Array.isArray(invoice.reservations)
        ? invoice.reservations[0]
        : invoice.reservations
      : null

    if (invErr || !invoice || !resObj) {
      return NextResponse.json({ error: 'Invoice tidak ditemukan' }, { status: 404 })
    }

    if (resObj.customer_id !== auth.user.id) {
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

    const settled = await settleGatewayPayment({
      admin,
      invoice: { ...invoice, reservations: resObj },
      orderId: order_id,
      choice,
      method: mapChannelToMethod(channel),
      channel,
      amount,
      actorUserId: auth.user.id,
    })

    if (!settled.ok) {
      return NextResponse.json(
        {
          ...(settled.code ? { code: settled.code } : {}),
          error: settled.error,
        },
        { status: settled.status || 422 }
      )
    }

    return NextResponse.json({
      message: 'Pembayaran Payment Gateway berhasil dikonfirmasi otomatis!',
      payment_id: settled.payment_id,
      order_id,
      amount: settled.amount,
    })
  } catch (err) {
    console.error('Gateway confirm error:', err)
    return NextResponse.json(
      { error: 'Terjadi kesalahan server saat mengonfirmasi pembayaran.' },
      { status: 500 }
    )
  }
}
