// app/api/admin/table-closures/route.js
// GET/POST /api/admin/table-closures — pengelolaan penutupan meja (FR-41)

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'

const schema = z.object({
  table_id: z.number().int().positive(),
  start_at: z.string().datetime('Format waktu tidak valid'),
  end_at: z.string().datetime('Format waktu tidak valid'),
  reason: z.string().trim().min(3, 'Alasan minimal 3 karakter').max(500),
})

export async function GET() {
  const supabase = await createClient()
  const auth = await requireRole(supabase, ['admin', 'staf', 'pelanggan'])
  if (auth.error) return auth.error

  const { data, error } = await supabase
    .from('table_closures')
    .select('id, table_id, start_at, end_at, reason, reopened_at, created_at, dining_tables(code, area)')
    .order('start_at', { ascending: false })
    .limit(100)

  if (error) {
    return NextResponse.json({ error: 'Gagal mengambil penutupan meja' }, { status: 500 })
  }

  return NextResponse.json({ closures: data || [], total: data?.length || 0 })
}

export async function POST(request) {
  const supabase = await createClient()
  const auth = await requireRole(supabase, ['admin'])
  if (auth.error) return auth.error

  const body = await request.json().catch(() => null)
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Data tidak valid', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { data, error } = await supabase.rpc('close_table', {
    p_table_id: parsed.data.table_id,
    p_start_at: parsed.data.start_at,
    p_end_at: parsed.data.end_at,
    p_reason: parsed.data.reason,
  })

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Gagal menutup meja' },
      { status: error.code === '23P01' ? 409 : 422 }
    )
  }

  return NextResponse.json({ message: 'Meja ditutup', closure: data }, { status: 201 })
}
