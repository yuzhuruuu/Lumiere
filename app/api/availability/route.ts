import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/auth/require-role";
import { timeToMinutes } from "@/lib/utils";

const BLOCKING_STATUSES = ["menunggu_verifikasi", "dikonfirmasi", "check_in"];

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const auth = await requireRole(supabase, ["pelanggan", "staf", "admin"]);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const startTime = searchParams.get("startTime");
  const duration = Number(searchParams.get("duration") || "120");

  if (!date || !startTime || Number.isNaN(duration)) {
    return NextResponse.json({ occupiedTableIds: [] });
  }

  const reqStart = timeToMinutes(startTime);
  const reqEnd = reqStart + duration;

  // PRD v0.5: draft menunggu_pembayaran belum mengunci meja.
  const client = getSupabaseAdmin();
  const [legacyBookings, tableBookings, closures] = await Promise.all([
    client
      .from("reservations")
      .select("table_id, start_time, duration_minutes")
      .eq("reservation_date", date)
      .in("status", BLOCKING_STATUSES),
    client
      .from("reservation_tables")
      .select("table_id, start_time, duration_minutes")
      .eq("reservation_date", date)
      .in("lock_status", BLOCKING_STATUSES),
    client
      .from("table_closures")
      .select("table_id, start_at, end_at")
      .is("reopened_at", null),
  ]);

  if (legacyBookings.error || tableBookings.error || closures.error) {
    return NextResponse.json({ occupiedTableIds: [] });
  }

  const occupied = new Set<number>();
  for (const row of [...(legacyBookings.data || []), ...(tableBookings.data || [])]) {
    const rStart = timeToMinutes(row.start_time);
    const rEnd = rStart + Number(row.duration_minutes);
    if (reqStart < rEnd && reqEnd > rStart) occupied.add(row.table_id);
  }

  const requestStart = new Date(`${date}T${startTime}:00+07:00`);
  const requestEnd = new Date(requestStart.getTime() + duration * 60000);
  for (const closure of closures.data || []) {
    if (
      new Date(closure.start_at) < requestEnd &&
      new Date(closure.end_at) > requestStart
    ) {
      occupied.add(closure.table_id);
    }
  }

  return NextResponse.json({ occupiedTableIds: Array.from(occupied) });
}
