// src/app/api/payments/gateway/webhook/route.js
// POST /api/payments/gateway/webhook
// Endpoint webhook resmi Midtrans Notification untuk verifikasi signature & update status otomatis.

import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from '@/lib/supabase/admin'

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
      return NextResponse.json({ received: true, ignored_status: txStatus, fraud_status: payload.fraud_status })
    }

    const invoiceId = payload.custom_field1
    const choice = payload.custom_field2 || 'dp_50'
    if (!invoiceId) {
      return NextResponse.json({ received: true, note: 'Missing custom_field1 invoice_id' })
    }

    const admin = getSupabaseAdmin()
    const { data: existing } = await admin
      .from('payments')
      .select('id')
      .eq('idempotency_key', payload.order_id)
      .maybeSingle()

    if (existing) {
      return NextResponse.json({ received: true, duplicate: true })
    }

    const { data: invoice, error: invoiceErr } = await admin
      .from('invoices')
      .select('id, reservation_id, total_amount, dp_amount, reservations(id, status)')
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
      return NextResponse.json({ error: 'Pembayaran melebihi sisa tagihan', overpayment: true }, { status: 422 })
    }

    const type = choice === 'dp_50' ? 'dp' : choice === 'pelunasan' ? 'pelunasan' : 'penuh'
    const paymentType = String(payload.payment_type || '').toLowerCase()
    const method = paymentType.includes('qris') || paymentType.includes('gopay')
      ? 'qris'
      : paymentType.includes('credit_card')
      ? 'kartu_debit'
      : 'transfer'

    const { error: paymentErr } = await admin.from('payments').insert({
      invoice_id: invoice.id,
      type,
      payment_choice: choice,
      method,
      amount: webhookAmount,
      status: 'berhasil',
      reference_no: payload.order_id,
      idempotency_key: payload.order_id,
      gateway_order_id: payload.order_id,
      gateway_channel: payload.payment_type || null,
      paid_at: new Date().toISOString(),
    })

    if (paymentErr) {
      return NextResponse.json({ error: paymentErr.message || 'Gagal mencatat pembayaran' }, { status: 422 })
    }

    // Transisi harus berurutan: draft -> menunggu_verifikasi -> dikonfirmasi.
    let currentStatus = invoice.reservations?.status
    if (currentStatus === 'menunggu_pembayaran') {
      const { error: lockErr } = await admin
        .from('reservations')
        .update({ status: 'menunggu_verifikasi' })
        .eq('id', invoice.reservation_id)
      if (lockErr) {
        return NextResponse.json({ error: lockErr.message || 'Gagal mengunci meja' }, { status: 422 })
      }
      currentStatus = 'menunggu_verifikasi'
    }
    if (currentStatus === 'menunggu_verifikasi') {
      const { error: confirmErr } = await admin
        .from('reservations')
        .update({ status: 'dikonfirmasi', validated_at: new Date().toISOString() })
        .eq('id', invoice.reservation_id)
      if (confirmErr) {
        return NextResponse.json({ error: confirmErr.message || 'Gagal mengonfirmasi reservasi' }, { status: 422 })
      }
    }

    return NextResponse.json({ received: true, settled: true })
  } catch (err) {
    console.error('Webhook error:', err)
    return NextResponse.json({ error: 'Webhook error' }, { status: 500 })
  }
}
