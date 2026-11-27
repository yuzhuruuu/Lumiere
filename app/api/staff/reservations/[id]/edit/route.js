// app/api/staff/reservations/[id]/edit/route.js
// PATCH /api/staff/reservations/[id]/edit
// Edit terbatas oleh staf/admin sesuai PRD v0.5 FR-40. Alasan wajib.

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'
import { timeStringSchema, dateStringSchema } from '@/lib/validations/datetime'

const schema = z
  .object({
    reservation_date: dateStringSchema.optional(),
    start_time: timeStringSchema.optional(),
    duration_minutes: z.number().int().min(30).max(240).refine((v) => v % 30 === 0).optional(),
    guest_count: z.number().int().min(1).max(50).optional(),
    table_ids: z.array(z.number().int().positive()).min(1).optional(),
    items: z
      .array(
        z.object({
          menu_item_id: z.number().int().positive(),
          quantity: z.number().int().min(1).max(99),
        })
      )
      .min(1)
      .optional(),
    reason: z.string().trim().min(3, 'Alasan wajib diisi minimal 3 karakter').max(500),
  })
  .refine((data) => Object.keys(data).some((key) => key !== 'reason'), {
    message: 'Minimal satu field perubahan harus dikirim',
  })

export async function PATCH(request, { params }) {
  const supabase = await createClient()
  const { id } = await params

  const auth = await requireRole(supabase, ['staf', 'admin'])
  if (auth.error) return auth.error

  const body = await request.json().catch(() => null)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Data tidak valid', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const d = parsed.data
  const { data, error } = await supabase.rpc('edit_reservation_request', {
    p_reservation_id: id,
    p_reservation_date: d.reservation_date || null,
    p_start_time: d.start_time || null,
    p_duration_minutes: d.duration_minutes || null,
    p_guest_count: d.guest_count || null,
    p_table_ids: d.table_ids || null,
    p_items: d.items || null,
    p_reason: d.reason,
  })

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Gagal mengubah reservasi' },
      { status: 422 }
    )
  }

  return NextResponse.json({
    message: 'Perubahan reservasi tersimpan dan tercatat',
    reservation: data,
  })
}
