"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  formatDateID,
  formatIDR,
  formatTimeShort,
  getEndTime,
} from "@/lib/utils";
import {
  ReservationStatusBadge,
  InvoiceStatusBadge,
} from "@/components/StatusBadge";
import type { Reservation, Invoice, ReservationTable } from "@/types/database";
import {
  CalendarPlus,
  QrCode,
  Users,
  Clock,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import ItalianCrest from "@/components/ItalianCrest";

type ReservationWithRelations = Reservation & {
  invoices?: Invoice[] | Invoice | null;
  reservation_tables?: ReservationTable[];
};

export default function RiwayatPage() {
  const supabase = createClient();
  const [reservations, setReservations] = useState<ReservationWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  useEffect(() => {
    async function loadHistory() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) return;

      const { data } = await supabase
        .from("reservations")
        .select(
          "*, dining_tables(code, area), reservation_tables(*, dining_tables(code, area)), invoices(*)"
        )
        .eq("customer_id", user.id)
        .order("reservation_date", { ascending: false })
        .order("start_time", { ascending: false });

      setReservations((data as ReservationWithRelations[]) || []);
      setLoading(false);
    }
    loadHistory();
  }, []);

  const filtered =
    statusFilter === "all"
      ? reservations
      : reservations.filter((r) => r.status === statusFilter);

  return (
    <div className="min-h-screen bg-[#071F1A] py-12 relative overflow-hidden">
      {/* Deep Moody Ambient Glows */}
      <div className="absolute top-10 right-1/4 w-[450px] h-[450px] rounded-full bg-[#134E43]/20 blur-[140px] pointer-events-none -z-10" />
      <div className="absolute bottom-10 left-10 w-[450px] h-[450px] rounded-full bg-[#C8A96A]/8 blur-[130px] pointer-events-none -z-10" />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 relative z-10">
        {/* Editorial Header */}
        <div className="relative rounded-3xl p-6 sm:p-10 bg-gradient-to-br from-[#09251F] via-[#071F1A] to-[#04120F] border border-[#C8A96A]/30 shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 relative z-10">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#071F1A] border border-[#C8A96A]/35 text-[#C8A96A] text-xs font-serif uppercase tracking-[0.25em]">
                <ItalianCrest className="w-3.5 h-3.5" />
                <span>My Reservations · Guest Registry</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#F7F6F1]">
                Reservation History
              </h1>
              <p className="text-xs sm:text-sm text-[#A2B8AF] font-light max-w-xl leading-relaxed">
                Track status updates from our Concierge, view your digital barcode pass for seamless arrival,
                and review your pre-ordered menu selections.
              </p>
            </div>
            <Link
              href="/reservasi"
              className="btn-primary text-sm px-6 py-3.5 shadow-xl shadow-[#C8A96A]/20 shrink-0 font-serif tracking-wide"
            >
              <CalendarPlus className="w-4 h-4 text-[#0F3D34]" />
              <span>New Reservation</span>
            </Link>
          </div>
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-none">
          {[
            { val: "all", label: "All" },
            { val: "menunggu_pembayaran", label: "Awaiting Payment" },
            { val: "menunggu_verifikasi", label: "Awaiting Verification" },
            { val: "dikonfirmasi", label: "Confirmed" },
            { val: "check_in", label: "Checked In" },
            { val: "selesai", label: "Completed" },
            { val: "dibatalkan", label: "Cancelled" },
            { val: "tidak_hadir", label: "No Show" },
          ].map((tab) => (
            <button
              key={tab.val}
              onClick={() => setStatusFilter(tab.val)}
              className={`px-4 py-2 rounded-2xl text-xs font-serif whitespace-nowrap transition-all duration-200 active:scale-95 ${
                statusFilter === tab.val
                  ? "bg-[#C8A96A] text-[#071F1A] font-bold shadow-md shadow-[#C8A96A]/20"
                  : "bg-[#051511] text-[#A2B8AF] hover:text-[#F7F6F1] border border-[#E6F0E9]/10 hover:border-[#C8A96A]/30"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* List of reservations */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-28 rounded-2xl bg-[#09251F]/40 border border-[#E6F0E9]/10 animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl p-12 bg-gradient-to-b from-[#09251F]/60 to-[#051511]/80 border border-[#E6F0E9]/10 text-center space-y-4">
            <ItalianCrest className="w-12 h-12 mx-auto text-[#C8A96A]/50" />
            <h3 className="font-serif text-xl font-bold text-[#F7F6F1]">
              No reservations found
            </h3>
            <p className="text-xs sm:text-sm text-[#A2B8AF] font-light max-w-sm mx-auto">
              You haven&apos;t made any reservations under this status category yet.
            </p>
            <div className="pt-2">
              <Link href="/reservasi" className="btn-primary text-xs px-5 py-2.5">
                Reserve a Table
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((res) => {
              const inv = Array.isArray(res.invoices)
                ? res.invoices[0]
                : res.invoices;

              const tableCodes =
                res.reservation_tables && res.reservation_tables.length > 0
                  ? res.reservation_tables
                      .map((rt) => rt.dining_tables?.code)
                      .filter(Boolean)
                      .join(", ")
                  : res.dining_tables?.code || "Meja";

              const areaName =
                (res.reservation_tables &&
                  res.reservation_tables[0]?.dining_tables?.area) ||
                res.dining_tables?.area ||
                "Indoor";

              return (
                <Link
                  key={res.id}
                  href={`/riwayat/${res.id}`}
                  className="block p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-[#09251F]/80 via-[#071F1A]/80 to-[#04120F]/90 border border-[#C8A96A]/20 hover:border-[#C8A96A]/60 transition-all duration-300 hover:shadow-xl hover:shadow-[#C8A96A]/10 group"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#C8A96A] bg-[#071F1A] px-2.5 py-0.5 rounded-lg border border-[#C8A96A]/30">
                          #{res.reservation_code}
                        </span>
                        <ReservationStatusBadge status={res.status} />
                        {inv && (
                          <InvoiceStatusBadge status={inv.payment_status} />
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-[#A2B8AF] pt-1">
                        <span className="flex items-center gap-1.5 text-[#F7F6F1] font-medium">
                          <Clock className="w-3.5 h-3.5 text-[#C8A96A]" />
                          {formatDateID(res.reservation_date)} ·{" "}
                          {formatTimeShort(res.start_time)} –{" "}
                          {getEndTime(res.start_time, res.duration_minutes)} WIB
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#C8A96A]" />
                          {res.guest_count} Guests
                        </span>
                        <span className="text-[#C8A96A] font-serif">
                          Table: <strong>{tableCodes}</strong> ({areaName})
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5">
                      {inv && (
                        <div className="text-left sm:text-right">
                          <span className="text-[10px] text-[#A2B8AF] block">
                            Total Tagihan
                          </span>
                          <span className="text-sm font-bold font-serif text-[#F7F6F1]">
                            {formatIDR(inv.total_amount)}
                          </span>
                        </div>
                      )}
                      <div className="w-9 h-9 rounded-xl bg-[#09251F] border border-[#C8A96A]/30 group-hover:bg-[#C8A96A] group-hover:text-[#071F1A] text-[#C8A96A] flex items-center justify-center transition-colors">
                        <ChevronRight className="w-5 h-5" />
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
