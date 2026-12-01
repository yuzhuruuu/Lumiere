// src/app/api/payments/gateway/create/route.js
// POST /api/payments/gateway/create
// Membuat sesi transaksi Payment Gateway (Midtrans Snap atau Sandbox Simulator).

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'
import { getSupabaseAdmin } from '@/lib/supabase/admin'

const createGatewaySchema = z.object({
  invoice_id: z.string().uuid('ID invoice tidak valid'),
  choice: z.enum(['dp_50', 'penuh', 'pelunasan']),
})

export async function POST(request) {
  const supabase = await createClient()
  const auth = await requireRole(supabase, ['pelanggan'])
  if (auth.error) return auth.error

  try {
    const body = await request.json().catch(() => null)
    const parsed = createGatewaySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Data tidak valid', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const { invoice_id, choice } = parsed.data
    const admin = getSupabaseAdmin()

    const { data: invoice, error: invErr } = await admin
      .from('invoices')
      .select('*, reservations(id, customer_id, reservation_code, contact_name, contact_email, contact_phone, status)')
      .eq('id', invoice_id)
      .single()

    const resObj = Array.isArray(invoice?.reservations)
      ? invoice.reservations[0]
      : invoice?.reservations

    if (invErr || !invoice || !resObj) {
      return NextResponse.json({ error: 'Invoice tidak ditemukan' }, { status: 404 })
    }

    if (resObj.customer_id !== auth.user.id) {
      return NextResponse.json({ error: 'Akses ditolak' }, { status: 403 })
    }

    if (
      invoice.payment_status === 'lunas' ||
      invoice.payment_status === 'dibatalkan' ||
      ['dibatalkan', 'ditolak', 'selesai', 'tidak_hadir'].includes(resObj.status)
    ) {
      return NextResponse.json(
        { error: 'Invoice sudah lunas atau reservasi telah dibatalkan/selesai.' },
        { status: 422 }
      )
    }

    const { data: paidRows } = await admin
      .from('payments')
      .select('amount')
      .eq('invoice_id', invoice_id)
      .eq('status', 'berhasil')

    const paidTotal = (paidRows || []).reduce((s, p) => s + Number(p.amount), 0)
    const remaining = Math.max(0, Number(invoice.total_amount) - paidTotal)

    let amount = 0
    if (choice === 'dp_50') {
      amount = Math.max(0, Number(invoice.dp_amount) - paidTotal)
    } else if (choice === 'penuh') {
      if (paidTotal > 0) {
        return NextResponse.json(
          { error: 'Pembayaran penuh hanya tersedia sebelum ada pembayaran yang tercatat.' },
          { status: 422 }
        )
      }
      amount = Number(invoice.total_amount)
    } else {
      amount = remaining
    }

    if (amount <= 0) {
      return NextResponse.json(
        { error: 'Tidak ada sisa tagihan yang perlu dibayar.' },
        { status: 422 }
      )
    }

    const orderId = `LMR-${invoice.invoice_number}-${Date.now()}`
    const midtransServerKey = process.env.MIDTRANS_SERVER_KEY

    if (midtransServerKey) {
      const isProd = process.env.MIDTRANS_IS_PRODUCTION === 'true'
      const snapUrl = isProd
        ? 'https://app.midtrans.com/snap/v1/transactions'
        : 'https://app.sandbox.midtrans.com/snap/v1/transactions'

      const authHeader = Buffer.from(`${midtransServerKey}:`).toString('base64')
      const snapRes = await fetch(snapUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          transaction_details: {
            order_id: orderId,
            gross_amount: Math.round(amount),
          },
          customer_details: {
            first_name: resObj.contact_name,
            email: resObj.contact_email,
            phone: resObj.contact_phone,
          },
          custom_field1: invoice.id,
          custom_field2: choice,
        }),
      })

      const snapJson = await snapRes.json()
      if (!snapRes.ok || !snapJson.token) {
        return NextResponse.json(
          { error: snapJson.error_messages?.[0] || 'Gagal membuat sesi Midtrans Snap.' },
          { status: 502 }
        )
      }

      return NextResponse.json({
        mode: 'midtrans',
        order_id: orderId,
        amount: Math.round(amount),
        snap_token: snapJson.token,
        redirect_url: snapJson.redirect_url,
        client_key: process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY || null,
      })
    }

    // Fallback: Sandbox Payment Gateway Simulator (siap dipakai langsung untuk demo/praktek)
    return NextResponse.json({
      mode: 'sandbox_simulator',
      order_id: orderId,
      amount: Math.round(amount),
      invoice_number: invoice.invoice_number,
      reservation_code: resObj.reservation_code,
      customer_name: resObj.contact_name,
      channels: [
        { id: 'qris', label: 'QRIS Dinamis (Instan)', group: 'QRIS / E-Wallet' },
        { id: 'gopay', label: 'GoPay / OVO / ShopeePay', group: 'QRIS / E-Wallet' },
        { id: 'va_bca', label: 'BCA Virtual Account', group: 'Virtual Account' },
        { id: 'va_mandiri', label: 'Mandiri Virtual Account', group: 'Virtual Account' },
        { id: 'credit_card', label: 'Kartu Kredit / Debit Online', group: 'Kartu' },
      ],
    })
  } catch (err) {
    console.error('Gateway create error:', err)
    return NextResponse.json(
      { error: 'Terjadi kesalahan saat membuat sesi payment gateway.' },
      { status: 500 }
    )
  }
}
