// app/api/admin/table-closures/[id]/reopen/route.js
// PATCH /api/admin/table-closures/[id]/reopen

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { requireRole } from '@/lib/auth/require-role'

export async function PATCH(request, { params }) {
  const supabase = await createClient()
  const { id } = await params

  const auth = await requireRole(supabase, ['admin'])
  if (auth.error) return auth.error

  const closureId = Number(id)
  if (!Number.isInteger(closureId) || closureId <= 0) {
    return NextResponse.json({ error: 'ID penutupan tidak valid' }, { status: 400 })
  }

  const { data, error } = await supabase.rpc('reopen_table', {
    p_closure_id: closureId,
  })

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Gagal membuka meja' },
      { status: 422 }
    )
  }

  return NextResponse.json({ message: 'Meja dibuka kembali', closure: data })
}
