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

  // Call the official v0.5 RPC get_table_availability(p_date, p_start, p_duration)
  const { data, error } = await client.rpc("get_table_availability", {
    p_date: date,
    p_start: startTime,
    p_duration: duration,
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
    is_available?: boolean;
    status?: "available" | "reserved";
    state?: "tersedia" | "reserved";
  }

  const rows = data as AvailRow[];

  let excludedTableIds: number[] = [];
  if (excludeReservation) {
    const { data: ownTables } = await client
      .from("reservation_tables")
      .select("table_id")
      .eq("reservation_id", excludeReservation);
    if (ownTables) {
      excludedTableIds = ownTables.map((row) => row.table_id);
    }
  }

  const occupiedTableIds = rows
    .filter((r) => {
      const reserved =
        r.is_available === false ||
        r.status === "reserved" ||
        r.state === "reserved";
      return reserved && !excludedTableIds.includes(r.table_id);
    })
    .map((r) => r.table_id);

  return NextResponse.json({
    tables: rows,
    occupiedTableIds,
  });
}
