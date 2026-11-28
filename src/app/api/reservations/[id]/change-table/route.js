// app/api/reservations/[id]/change-table/route.js
// PATCH /api/reservations/[id]/change-table
// Pelanggan mengganti meja selama reservasi masih draft menunggu pembayaran.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'

const schema = z.object({
  table_ids: z
    .array(z.number().int().positive())
    .min(1, 'Pilih minimal satu meja')
    .refine((ids) => new Set(ids).size === ids.length, 'Meja tidak boleh ganda'),
})

export async function PATCH(request, { params }) {
  const supabase = await createClient()
  const { id } = await params

  const auth = await requireRole(supabase, ['pelanggan'])
  if (auth.error) return auth.error

  const body = await request.json().catch(() => null)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Data tidak valid', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { data, error } = await supabase.rpc('change_reservation_table', {
    p_reservation_id: id,
    p_table_ids: parsed.data.table_ids,
  })

  if (error) {
    const conflict = error.code === '23P01'
    return NextResponse.json(
      { error: error.message || 'Gagal mengganti meja' },
      { status: conflict ? 409 : 422 }
    )
  }

  return NextResponse.json({
    message: 'Meja berhasil diganti',
    reservation: data,
  })
}
