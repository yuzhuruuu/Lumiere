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

    const { data: invoice } = await admin
      .from('invoices')
      .select('id, reservation_id, reservations(id, status)')
      .eq('id', invoiceId)
      .single()

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice tidak ditemukan' }, { status: 404 })
    }

    if (
      invoice.reservations?.status === 'menunggu_pembayaran' ||
      invoice.reservations?.status === 'menunggu_verifikasi'
    ) {
      await admin
        .from('reservations')
        .update({ status: 'dikonfirmasi', validated_at: new Date().toISOString() })
        .eq('id', invoice.reservation_id)
    }

    const type = choice === 'dp_50' ? 'dp' : choice === 'pelunasan' ? 'pelunasan' : 'penuh'
    const paymentType = String(payload.payment_type || '').toLowerCase()
    const method = paymentType.includes('qris') || paymentType.includes('gopay')
      ? 'qris'
      : paymentType.includes('credit_card')
      ? 'kartu_debit'
      : 'transfer'

    await admin.from('payments').insert({
      invoice_id: invoice.id,
      type,
      method,
      amount: Number(payload.gross_amount),
      status: 'berhasil',
      reference_no: payload.order_id,
      idempotency_key: payload.order_id,
      paid_at: new Date().toISOString(),
    })

    return NextResponse.json({ received: true, settled: true })
  } catch (err) {
    console.error('Webhook error:', err)
    return NextResponse.json({ error: 'Webhook error' }, { status: 500 })
  }
}
