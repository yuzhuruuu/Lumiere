import { describe, expect, it } from 'vitest'
import { settleGatewayPayment } from '@/lib/payments/gateway-settlement'

function makeFakeAdmin({
  pendingManual = null,
  resTables = [{ table_id: 1 }],
  closedRows = [],
  lockError = null,
  insertError = null,
  confirmError = null,
} = {}) {
  const ops = []

  const admin = {
    ops,
    from(table) {
      return {
        select() {
          const filters = {}
          const chain = {
            eq(col, val) {
              filters[col] = val
              return chain
            },
            in(col, val) {
              filters[col] = val
              return chain
            },
            is(col, val) {
              filters[col] = val
              return chain
            },
            lt() {
              return chain
            },
            gt() {
              return chain
            },
            limit() {
              if (table === 'table_closures') {
                return Promise.resolve({ data: closedRows, error: null })
              }
              return Promise.resolve({ data: [], error: null })
            },
            maybeSingle() {
              if (table === 'payments' && filters.status === 'menunggu') {
                return Promise.resolve({ data: pendingManual, error: null })
              }
              return Promise.resolve({ data: null, error: null })
            },
            then(resolve) {
              if (table === 'reservation_tables') {
                return Promise.resolve({ data: resTables, error: null }).then(resolve)
              }
              return Promise.resolve({ data: [], error: null }).then(resolve)
            },
          }
          return chain
        },
        insert(payload) {
          ops.push({ table, action: 'insert', payload })
          return {
            select() {
              return {
                single() {
                  if (insertError) {
                    return Promise.resolve({ data: null, error: insertError })
                  }
                  return Promise.resolve({ data: { id: 'pay-1' }, error: null })
                },
              }
            },
          }
        },
        update(payload) {
          return {
            eq(col, val) {
              ops.push({ table, action: 'update', payload, col, val })
              if (table === 'reservations' && payload.status === 'menunggu_verifikasi' && lockError) {
                return Promise.resolve({ error: lockError })
              }
              if (table === 'reservations' && payload.status === 'dikonfirmasi' && confirmError) {
                return Promise.resolve({ error: confirmError })
              }
              return Promise.resolve({ error: null })
            },
          }
        },
      }
    },
  }

  return admin
}

const baseInvoice = {
  id: 'inv-1',
  payment_status: 'belum_dibayar',
  reservations: {
    id: 'res-1',
    status: 'menunggu_pembayaran',
    reservation_date: '2026-12-05',
    start_time: '19:00:00',
    duration_minutes: 120,
    table_id: 1,
  },
}

describe('settleGatewayPayment', () => {
  it('mengunci meja, mencatat pembayaran berhasil, dan mengonfirmasi reservasi', async () => {
    const admin = makeFakeAdmin()
    const res = await settleGatewayPayment({
      admin,
      invoice: baseInvoice,
      orderId: 'LMR-INV-001',
      choice: 'dp_50',
      method: 'qris',
      channel: 'qris',
      amount: 250000,
      actorUserId: 'user-1',
    })

    expect(res).toEqual({
      ok: true,
      payment_id: 'pay-1',
      order_id: 'LMR-INV-001',
      amount: 250000,
    })

    expect(admin.ops).toHaveLength(3)
    expect(admin.ops[0]).toMatchObject({
      table: 'reservations',
      action: 'update',
      payload: { status: 'menunggu_verifikasi' },
    })
    expect(admin.ops[1]).toMatchObject({
      table: 'payments',
      action: 'insert',
    })
    expect(admin.ops[1].payload.status).toBe('berhasil')
    expect(admin.ops[2]).toMatchObject({
      table: 'reservations',
      action: 'update',
      payload: { status: 'dikonfirmasi' },
    })
  })

  it('menolak 409 jika terjadi benturan meja (23P01) tanpa mencatat pembayaran', async () => {
    const admin = makeFakeAdmin({
      lockError: { code: '23P01', message: 'no_double_booking' },
    })
    const res = await settleGatewayPayment({
      admin,
      invoice: baseInvoice,
      orderId: 'LMR-INV-002',
      choice: 'dp_50',
      method: 'qris',
      channel: 'qris',
      amount: 250000,
    })

    expect(res.ok).toBe(false)
    expect(res.status).toBe(409)
    expect(res.code).toBe('23P01')
    expect(admin.ops.some((op) => op.table === 'payments')).toBe(false)
  })

  it('melakukan rollback payment dan status reservasi jika konfirmasi gagal', async () => {
    const admin = makeFakeAdmin({
      confirmError: { message: 'Trigger error' },
    })
    const res = await settleGatewayPayment({
      admin,
      invoice: baseInvoice,
      orderId: 'LMR-INV-003',
      choice: 'penuh',
      method: 'transfer',
      channel: 'va_bca',
      amount: 500000,
    })

    expect(res.ok).toBe(false)
    expect(res.status).toBe(422)
    expect(admin.ops.some((op) => op.table === 'payments' && op.action === 'update' && op.payload.status === 'gagal')).toBe(true)
    expect(admin.ops.some((op) => op.table === 'reservations' && op.payload.status === 'menunggu_pembayaran')).toBe(true)
  })

  it('menolak pembayaran jika reservasi sudah dibatalkan', async () => {
    const admin = makeFakeAdmin()
    const res = await settleGatewayPayment({
      admin,
      invoice: {
        ...baseInvoice,
        payment_status: 'dibatalkan',
        reservations: { ...baseInvoice.reservations, status: 'dibatalkan' },
      },
      orderId: 'LMR-INV-004',
      choice: 'dp_50',
      method: 'qris',
      channel: 'qris',
      amount: 250000,
    })

    expect(res.ok).toBe(false)
    expect(res.status).toBe(422)
    expect(admin.ops).toHaveLength(0)
  })
})
