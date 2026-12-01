// src/app/api/payments/gateway/webhook/route.js
// POST /api/payments/gateway/webhook
// Endpoint webhook resmi Midtrans Notification untuk verifikasi signature & update status otomatis.

import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from '@/lib/supabase/admin'
import { settleGatewayPayment } from '@/lib/payments/gateway-settlement'

export async function POST(request) {
  try {
    const payload = await request.json().catch(() => null)
    if (!payload || !payload.order_id) {
      return NextResponse.json({ error: 'Payload tidak valid' }, { status: 400 })
    }

    const serverKey = process.env.MIDTRANS_SERVER_KEY
    if (serverKey) {
      const expectedSig = createHash('sha512')
        .update(
          `${payload.order_id}${payload.status_code}${payload.gross_amount}${serverKey}`
        )
        .digest('hex')

      if (payload.signature_key !== expectedSig) {
        return NextResponse.json({ error: 'Signature tidak valid' }, { status: 403 })
      }
    }

    const txStatus = payload.transaction_status
    if (txStatus !== 'settlement' && txStatus !== 'capture') {
      return NextResponse.json({ received: true, ignored_status: txStatus })
    }
    if (txStatus === 'capture' && payload.fraud_status && payload.fraud_status !== 'accept') {
      return NextResponse.json({
        received: true,
        ignored_status: txStatus,
        fraud_status: payload.fraud_status,
      })
    }

    const invoiceId = payload.custom_field1
    const choice = ['dp_50', 'penuh', 'pelunasan'].includes(payload.custom_field2)
      ? payload.custom_field2
      : 'dp_50'

    if (!invoiceId) {
      return NextResponse.json({ received: true, note: 'Missing custom_field1 invoice_id' })
    }

    const idempotencyKey = String(payload.order_id).slice(0, 64)
    const admin = getSupabaseAdmin()

    const { data: existing } = await admin
      .from('payments')
      .select('id, status')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existing) {
      return NextResponse.json({ received: true, duplicate: true })
    }

    const { data: invoice, error: invoiceErr } = await admin
      .from('invoices')
      .select(
        'id, reservation_id, total_amount, dp_amount, payment_status, reservations(id, status, reservation_date, start_time, duration_minutes, table_id)'
      )
      .eq('id', invoiceId)
      .single()

    if (invoiceErr || !invoice) {
      return NextResponse.json({ error: 'Invoice tidak ditemukan' }, { status: 404 })
    }

    const { data: paidRows } = await admin
      .from('payments')
      .select('amount')
      .eq('invoice_id', invoice.id)
      .eq('status', 'berhasil')

    const paidTotal = (paidRows || []).reduce((sum, row) => sum + Number(row.amount), 0)
    const webhookAmount = Number(payload.gross_amount)
    if (!Number.isFinite(webhookAmount) || webhookAmount <= 0) {
      return NextResponse.json({ error: 'Nominal webhook tidak valid' }, { status: 400 })
    }
    if (paidTotal + webhookAmount > Number(invoice.total_amount)) {
      return NextResponse.json(
        { error: 'Pembayaran melebihi sisa tagihan', overpayment: true },
        { status: 422 }
      )
    }

    const paymentType = String(payload.payment_type || '').toLowerCase()
    const method =
      paymentType.includes('qris') || paymentType.includes('gopay')
        ? 'qris'
        : paymentType.includes('credit_card')
        ? 'kartu_debit'
        : 'transfer'

    const settled = await settleGatewayPayment({
      admin,
      invoice,
      orderId: String(payload.order_id),
      choice,
      method,
      channel: payload.payment_type || null,
      amount: webhookAmount,
      actorUserId: null,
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
      received: true,
      settled: true,
      payment_id: settled.payment_id,
    })
  } catch (err) {
    console.error('Webhook error:', err)
    return NextResponse.json({ error: 'Webhook error' }, { status: 500 })
  }
}
