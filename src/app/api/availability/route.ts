import { NextRequest, NextResponse } from "next/server";
import { createClient as createSupabaseJs } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date");
  const startTime = searchParams.get("startTime");
  const duration = Number(searchParams.get("duration") || "120");
  const excludeReservation = searchParams.get("excludeReservation") || null;

  if (!date || !startTime || Number.isNaN(duration)) {
    return NextResponse.json({ tables: [], occupiedTableIds: [] });
  }

  // Use service_role if available for global availability, fallback to authenticated server client
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const client = serviceKey
    ? createSupabaseJs(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey)
    : await createClient();

  // Call the official v0.5 RPC get_table_availability
  const { data, error } = await client.rpc("get_table_availability", {
    p_date: date,
    p_start: startTime,
    p_duration_minutes: duration,
    p_exclude_reservation: excludeReservation,
  });

  if (error || !data) {
    console.error("Availability RPC error:", error);
    return NextResponse.json({ tables: [], occupiedTableIds: [] });
  }

  interface AvailRow {
    table_id: number;
    code: string;
    area: string;
    capacity: number;
    state: "tersedia" | "reserved";
  }

  const rows = data as AvailRow[];
  const occupiedTableIds = rows
    .filter((r) => r.state === "reserved")
    .map((r) => r.table_id);

  return NextResponse.json({
    tables: rows,
    occupiedTableIds,
  });
}
