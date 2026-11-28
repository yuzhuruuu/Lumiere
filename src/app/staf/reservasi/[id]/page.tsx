"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  formatDateID,
  formatDateTimeID,
  formatIDR,
  formatTimeShort,
  getEndTime,
  translateDbError,
  getStoragePublicUrl,
} from "@/lib/utils";
import {
  ReservationStatusBadge,
  OrderStatusBadge,
  InvoiceStatusBadge,
  PaymentStatusBadge,
  RefundStatusBadge,
} from "@/components/StatusBadge";
import type {
  DiningTable,
  Invoice,
  Order,
  OrderStatus,
  Payment,
  PaymentMethod,
  Reservation,
  ReservationItem,
  ReservationStatus,
  ReservationStatusLog,
  ReservationTable,
} from "@/types/database";
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Receipt,
  Utensils,
  CreditCard,
  History,
  ShieldCheck,
  Eye,
  Edit3,
  Calendar,
  Clock,
  Users,
  XCircle,
} from "lucide-react";

export default function StaffReservationDetailPage() {
  const params = useParams<{ id: string }>();
  const supabase = createClient();

  const [staffId, setStaffId] = useState<string | null>(null);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [reservationTables, setReservationTables] = useState<ReservationTable[]>([]);
  const [items, setItems] = useState<ReservationItem[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [logs, setLogs] = useState<ReservationStatusLog[]>([]);
  const [allTables, setAllTables] = useState<DiningTable[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Verification Rejection Modal state
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectPaymentId, setRejectPaymentId] = useState<string | null>(null);
  const [rejectionNote, setRejectionNote] = useState("");

  // Settlement at restaurant form state
  const [restPayMethod, setRestPayMethod] = useState<PaymentMethod>("tunai");
  const [restPayRef, setRestPayRef] = useState("");
  const [restPayNote, setRestPayNote] = useState("");

  // Refund Settlement state
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundAction, setRefundAction] = useState<"sudah_dikembalikan" | "dp_hangus">("sudah_dikembalikan");
  const [refundNote, setRefundNote] = useState("");

  // Staff Edit Reservation modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editReason, setEditReason] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editDuration, setEditDuration] = useState(120);
  const [editGuests, setEditGuests] = useState(2);
  const [editTableIds, setEditTableIds] = useState<number[]>([]);

  const loadData = async () => {
    const id = params.id;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) setStaffId(user.id);

    const [resQ, rtQ, itemsQ, orderQ, invQ, logsQ, tablesQ] = await Promise.all([
      supabase
        .from("reservations")
        .select("*, dining_tables(id, code, capacity, area)")
        .eq("id", id)
        .single(),
      supabase
        .from("reservation_tables")
        .select("*, dining_tables(*)")
        .eq("reservation_id", id),
      supabase
        .from("reservation_items")
        .select("*, menu_items(name)")
        .eq("reservation_id", id)
        .order("id", { ascending: true }),
      supabase.from("orders").select("*").eq("reservation_id", id).maybeSingle(),
      supabase
        .from("invoices")
        .select("*")
        .eq("reservation_id", id)
        .maybeSingle(),
      supabase
        .from("reservation_status_logs")
        .select("*")
        .eq("reservation_id", id)
        .order("created_at", { ascending: true }),
      supabase
        .from("dining_tables")
        .select("*")
        .eq("is_active", true)
        .order("code", { ascending: true }),
    ]);

    if (resQ.data) {
      const r = resQ.data as Reservation;
      setReservation(r);
      setEditDate(r.reservation_date);
      setEditTime(r.start_time);
      setEditDuration(r.duration_minutes);
      setEditGuests(r.guest_count);
    }
    if (rtQ.data) {
      const rts = rtQ.data as ReservationTable[];
      setReservationTables(rts);
      setEditTableIds(rts.map((rt) => rt.table_id));
    }
    if (itemsQ.data) setItems(itemsQ.data as ReservationItem[]);
    if (orderQ.data) setOrder(orderQ.data as Order);
    if (logsQ.data) setLogs(logsQ.data as ReservationStatusLog[]);
    if (tablesQ.data) setAllTables(tablesQ.data as DiningTable[]);

    if (invQ.data) {
      const inv = invQ.data as Invoice;
      setInvoice(inv);
      const { data: payData } = await supabase
        .from("payments")
        .select("*")
        .eq("invoice_id", inv.id)
        .order("created_at", { ascending: false });
      setPayments((payData as Payment[]) || []);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [params.id]);

  // STAF VERIFIKASI BUKTI PEMBAYARAN (v0.5 verify_payment RPC)
  const handleVerifyDecision = async (
    paymentId: string,
    decision: "terima" | "tolak",
    note?: string
  ) => {
    setBusy(true);
    setFeedback(null);

    const { error: rpcErr } = await supabase.rpc("verify_payment", {
      p_payment_id: paymentId,
      p_decision: decision,
      p_note: note || null,
    });

    if (rpcErr) {
      setFeedback({ type: "error", text: translateDbError(rpcErr) });
    } else {
      setShowRejectBox(false);
      setRejectionNote("");
      setFeedback({
        type: "success",
        text:
          decision === "terima"
            ? "Pembayaran berhasil diverifikasi! Reservasi kini berstatus DIKONFIRMASI."
            : "Bukti pembayaran ditolak. Reservasi dikembalikan ke status Menunggu Pembayaran dan meja dilepas.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Check-In
  const handleCheckIn = async () => {
    if (!reservation) return;
    setBusy(true);
    setFeedback(null);

    const { error } = await supabase
      .from("reservations")
      .update({
        status: "check_in",
        checked_in_at: new Date().toISOString(),
      })
      .eq("id", reservation.id);

    if (error) {
      setFeedback({ type: "error", text: translateDbError(error) });
    } else {
      setFeedback({
        type: "success",
        text: "Tamu berhasil Check-In! Pesanan otomatis diteruskan ke dapur.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Selesaikan Reservasi
  const handleFinishReservation = async () => {
    if (!reservation) return;
    setBusy(true);
    setFeedback(null);

    const { error } = await supabase
      .from("reservations")
      .update({ status: "selesai" })
      .eq("id", reservation.id);

    if (error) {
      setFeedback({ type: "error", text: translateDbError(error) });
    } else {
      setFeedback({
        type: "success",
        text: "Reservasi berhasil diselesaikan.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Tandai Tidak Hadir (No Show)
  const handleMarkNoShow = async () => {
    if (!reservation) return;
    if (
      !window.confirm(
        "Tandai reservasi ini sebagai TIDAK HADIR? DP akan otomatis dihanguskan sesuai ketentuan sistem."
      )
    ) {
      return;
    }

    setBusy(true);
    setFeedback(null);

    const { error } = await supabase
      .from("reservations")
      .update({ status: "tidak_hadir" })
      .eq("id", reservation.id);

    if (error) {
      setFeedback({ type: "error", text: translateDbError(error) });
    } else {
      setFeedback({
        type: "success",
        text: "Reservasi ditandai Tidak Hadir. Dampak keuangan & hangus DP telah diproses.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Catat Pelunasan di Restoran (v0.5 record_payment_at_restaurant RPC)
  const handleRecordRestaurantPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setBusy(true);
    setFeedback(null);

    const { error: rpcErr } = await supabase.rpc(
      "record_payment_at_restaurant",
      {
        p_invoice_id: invoice.id,
        p_method: restPayMethod,
        p_reference_no: restPayRef.trim() || null,
        p_note: restPayNote.trim() || null,
      }
    );

    if (rpcErr) {
      setFeedback({ type: "error", text: translateDbError(rpcErr) });
    } else {
      setRestPayRef("");
      setRestPayNote("");
      setFeedback({
        type: "success",
        text: "Pelunasan di restoran berhasil dicatat! Tagihan kini Lunas.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Settle Refund (v0.5 settle_refund RPC)
  const handleSettleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice || !refundNote.trim()) return;
    setBusy(true);
    setFeedback(null);

    const { error: rpcErr } = await supabase.rpc("settle_refund", {
      p_invoice_id: invoice.id,
      p_action: refundAction,
      p_note: refundNote.trim(),
    });

    if (rpcErr) {
      setFeedback({ type: "error", text: translateDbError(rpcErr) });
    } else {
      setShowRefundModal(false);
      setRefundNote("");
      setFeedback({
        type: "success",
        text: "Keputusan refund / DP hangus berhasil disimpan.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Update Status Pesanan Dapur
  const handleUpdateOrderStatus = async (nextStatus: OrderStatus) => {
    if (!order) return;
    setBusy(true);
    setFeedback(null);

    const { error } = await supabase
      .from("orders")
      .update({
        status: nextStatus,
        handled_by: staffId,
      })
      .eq("id", order.id);

    if (error) {
      setFeedback({ type: "error", text: translateDbError(error) });
    } else {
      setFeedback({
        type: "success",
        text: `Status pesanan dapur diperbarui menjadi "${nextStatus}".`,
      });
      await loadData();
    }
    setBusy(false);
  };

  // Staf Edit Reservasi (v0.5 staff_edit_reservation RPC)
  const handleStaffEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservation || !editReason.trim() || editTableIds.length === 0) return;
    setBusy(true);
    setFeedback(null);

    const { error: rpcErr } = await supabase.rpc("staff_edit_reservation", {
      p_reservation_id: reservation.id,
      p_reason: editReason.trim(),
      p_reservation_date: editDate || null,
      p_start_time: editTime || null,
      p_duration_minutes: Number(editDuration) || null,
      p_guest_count: Number(editGuests) || null,
      p_table_ids: editTableIds,
    });

    if (rpcErr) {
      setFeedback({ type: "error", text: translateDbError(rpcErr) });
    } else {
      setShowEditModal(false);
      setEditReason("");
      setFeedback({
        type: "success",
        text: "Perubahan jadwal dan meja berhasil disimpan serta dicatat di log audit.",
      });
      await loadData();
    }
    setBusy(false);
  };

  // Helper View Proof
  const handleViewProof = async (proofPath: string) => {
    const { data } = await supabase.storage
      .from("payment-proofs")
      .createSignedUrl(proofPath, 3600);
    if (data?.signedUrl) {
      window.open(data.signedUrl, "_blank");
    } else {
      window.open(getStoragePublicUrl(proofPath) || "", "_blank");
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12 space-y-4">
        <div className="glass-card h-48 animate-pulse" />
        <div className="glass-card h-72 animate-pulse" />
      </div>
    );
  }

  if (!reservation) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-lg font-semibold">Reservasi tidak ditemukan.</p>
        <Link href="/staf" className="btn-secondary">
          Kembali ke Dashboard Staf
        </Link>
      </div>
    );
  }

  const paidTotal = payments
    .filter((p) => p.status === "berhasil")
    .reduce((s, p) => s + Number(p.amount), 0);

  const remainingAmount = invoice
    ? Math.max(0, Number(invoice.total_amount) - paidTotal)
    : 0;

  const tableCodes =
    reservationTables.length > 0
      ? reservationTables
          .map((rt) => rt.dining_tables?.code)
          .filter(Boolean)
          .join(", ")
      : reservation.dining_tables?.code || "Meja";

  const areaName =
    (reservationTables[0]?.dining_tables?.area) ||
    reservation.dining_tables?.area ||
    "Indoor";

  const pendingPayments = payments.filter((p) => p.status === "menunggu");

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex items-center justify-between">
        <Link
          href="/staf"
          className="inline-flex items-center gap-1.5 text-sm text-lumiere-muted hover:text-lumiere-cream font-serif"
        >
          <ArrowLeft className="w-4 h-4 text-lumiere-gold" />
          Kembali ke Dashboard Staf
        </Link>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-start gap-2.5 ${
            feedback.type === "success"
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-200"
              : "bg-rose-500/15 border-rose-500/30 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* HEADER & LIFECYCLE ACTIONS */}
      <div className="glass-card p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-sm font-bold text-lumiere-gold bg-lumiere-gold/10 px-3 py-1 rounded-lg border border-lumiere-gold/30">
                {reservation.reservation_code}
              </span>
              <ReservationStatusBadge status={reservation.status} />
              {order && <OrderStatusBadge status={order.status} />}
              {invoice && <InvoiceStatusBadge status={invoice.payment_status} />}
              {invoice?.refund_status && invoice.refund_status !== "tidak_ada" && (
                <RefundStatusBadge status={invoice.refund_status} />
              )}
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-lumiere-cream">
              {reservation.contact_name}
            </h1>
            <p className="text-sm text-lumiere-muted">
              {reservation.contact_phone} · {reservation.contact_email}
            </p>
          </div>

          {/* Action Buttons based on Status */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Edit Jadwal & Meja oleh Staf */}
            {["menunggu_pembayaran", "menunggu_verifikasi", "dikonfirmasi"].includes(
              reservation.status
            ) && (
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="btn-secondary text-xs px-3.5 py-2 font-serif flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5 text-lumiere-gold" />
                Edit Jadwal & Meja
              </button>
            )}

            {/* Check-In */}
            {reservation.status === "dikonfirmasi" && (
              <>
                <button
                  type="button"
                  onClick={handleCheckIn}
                  disabled={busy}
                  className="btn-primary text-xs px-4 py-2 font-serif"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Konfirmasi Check-In Tamu
                </button>
                <button
                  type="button"
                  onClick={handleMarkNoShow}
                  disabled={busy}
                  className="btn-secondary text-xs text-orange-300 border-orange-500/30"
                >
                  Tandai Tidak Hadir
                </button>
              </>
            )}

            {/* Selesai */}
            {reservation.status === "check_in" && (
              <button
                type="button"
                onClick={handleFinishReservation}
                disabled={busy || remainingAmount > 0}
                className={`btn-primary text-xs px-4 py-2 font-serif ${
                  remainingAmount > 0 ? "opacity-50 cursor-not-allowed" : ""
                }`}
                title={
                  remainingAmount > 0
                    ? "Lunasi sisa tagihan terlebih dahulu"
                    : "Selesaikan kunjungan"
                }
              >
                <CheckCircle2 className="w-4 h-4" />
                Selesaikan Kunjungan
              </button>
            )}
          </div>
        </div>

        {/* Schedule & Table Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-white/10 text-sm">
          <div>
            <span className="text-xs text-lumiere-muted block">Tanggal</span>
            <span className="font-semibold text-lumiere-cream">
              {formatDateID(reservation.reservation_date)}
            </span>
          </div>
          <div>
            <span className="text-xs text-lumiere-muted block">Jam & Durasi</span>
            <span className="font-semibold text-lumiere-cream">
              {formatTimeShort(reservation.start_time)} –{" "}
              {getEndTime(
                formatTimeShort(reservation.start_time),
                reservation.duration_minutes
              )}{" "}
              WIB ({reservation.duration_minutes} mnt)
            </span>
          </div>
          <div>
            <span className="text-xs text-lumiere-muted block">Meja & Tamu</span>
            <span className="font-semibold text-lumiere-gold">
              Meja {tableCodes} ({areaName}) · {reservation.guest_count} Tamu
            </span>
          </div>
          <div>
            <span className="text-xs text-lumiere-muted block">Waktu Check-In</span>
            <span className="font-semibold text-lumiere-cream">
              {reservation.checked_in_at
                ? formatDateTimeID(reservation.checked_in_at)
                : "Belum check-in"}
            </span>
          </div>
        </div>
      </div>

      {/* ANTREAN VERIFIKASI PEMBAYARAN STAF (v0.5) */}
      {pendingPayments.length > 0 && (
        <div className="glass-card p-6 border-blue-500/40 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-400" />
            <h2 className="font-serif text-lg font-bold text-blue-300">
              Bukti Pembayaran Menunggu Verifikasi Staf
            </h2>
          </div>
          <p className="text-xs text-lumiere-muted">
            Pelanggan telah mengunggah bukti pembayaran daring. Cocokkan mutasi bank/QRIS Anda sebelum menerima atau menolak.
          </p>

          <div className="space-y-4">
            {pendingPayments.map((pay) => (
              <div
                key={pay.id}
                className="p-4 rounded-2xl bg-obsidian-900 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase bg-blue-500/20 text-blue-300 border border-blue-500/30">
                      {pay.type === "dp" ? "DP (50%)" : "Bayar Penuh"}
                    </span>
                    <span className="text-xs uppercase text-lumiere-muted">
                      Metode: {pay.method}
                    </span>
                  </div>
                  <div className="text-lg font-bold text-lumiere-gold font-serif">
                    Nominal: {formatIDR(pay.amount)}
                  </div>
                  <div className="text-xs text-lumiere-muted">
                    Diunggah pada: {formatDateTimeID(pay.created_at)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {pay.proof_path && (
                    <button
                      type="button"
                      onClick={() => handleViewProof(pay.proof_path!)}
                      className="btn-secondary text-xs px-3.5 py-2 flex items-center gap-1.5 font-serif"
                    >
                      <Eye className="w-4 h-4 text-lumiere-gold" />
                      Lihat Bukti Foto
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleVerifyDecision(pay.id, "terima")}
                    className="btn-primary text-xs px-4 py-2 font-serif bg-emerald-600 hover:bg-emerald-500"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Terima Pembayaran
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRejectPaymentId(pay.id);
                      setShowRejectBox(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    Tolak Bukti
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Rejection Form Box */}
          {showRejectBox && rejectPaymentId && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-3">
              <label className="block text-xs font-semibold text-rose-200">
                Alasan Penolakan Bukti (Wajib diisi, min. 5 karakter — terlihat oleh pelanggan) *
              </label>
              <textarea
                rows={2}
                required
                value={rejectionNote}
                onChange={(e) => setRejectionNote(e.target.value)}
                placeholder="Contoh: Mutasi rekening belum masuk / nominal transfer kurang dari target DP."
                className="input-dark"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowRejectBox(false);
                    setRejectPaymentId(null);
                  }}
                  className="btn-secondary text-xs"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busy || rejectionNote.trim().length < 5}
                  onClick={() =>
                    handleVerifyDecision(rejectPaymentId, "tolak", rejectionNote)
                  }
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  Konfirmasi Penolakan Bukti
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* REFUND ACTION BAR IF REFUND PENDING */}
      {invoice?.refund_status === "menunggu_refund" && (
        <div className="glass-card p-5 border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-serif font-bold uppercase tracking-wider text-amber-300">
              Menunggu Penyelesaian Refund Dana
            </span>
            <div className="text-sm text-lumiere-cream">
              Nominal yang harus diproses:{" "}
              <strong className="text-emerald-400 font-serif">
                {formatIDR(invoice.refund_amount)}
              </strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRefundModal(true)}
            className="btn-primary text-xs px-4 py-2.5 font-serif"
          >
            Proses Refund / Keputusan DP
          </button>
        </div>
      )}

      {/* MIDDLE GRID: MENU & KITCHEN ORDER + INVOICE & PAYMENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Menu & Order Status */}
        <div className="glass-card p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Utensils className="w-4 h-4 text-lumiere-gold" />
              <h2 className="font-serif text-lg font-bold text-lumiere-cream">
                Pesanan Menu & Status Dapur
              </h2>
            </div>
            {order && <OrderStatusBadge status={order.status} />}
          </div>

          {!order ? (
            <div className="p-4 rounded-xl bg-obsidian-900 border border-white/10 text-xs text-lumiere-muted">
              Pesanan dapur otomatis terbit dan dikirimkan saat tamu melakukan <strong>Check-In</strong>.
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-obsidian-900 border border-white/10 space-y-2">
              <div className="text-xs font-medium text-lumiere-muted">
                Perbarui Status Pesanan Dapur:
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    "menunggu",
                    "disiapkan",
                    "disajikan",
                    "selesai",
                    "dibatalkan",
                  ] as OrderStatus[]
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={busy || order.status === st}
                    onClick={() => handleUpdateOrderStatus(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
                      order.status === st
                        ? "bg-lumiere-gold text-obsidian-950 font-bold"
                        : "bg-white/5 hover:bg-white/10 text-lumiere-cream"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="divide-y divide-white/5 text-sm">
            {items.map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex items-center justify-between"
              >
                <div>
                  <span className="font-medium text-lumiere-cream">
                    {item.quantity}× {item.menu_items?.name}
                  </span>
                  <div className="text-xs text-lumiere-muted">
                    @ {formatIDR(item.unit_price)}
                  </div>
                </div>
                <span className="font-semibold text-lumiere-gold">
                  {formatIDR(item.subtotal)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Invoice & Payment Recorder */}
        <div className="glass-card p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-lumiere-gold" />
              <h2 className="font-serif text-lg font-bold text-lumiere-cream">
                Tagihan & Pelunasan di Restoran
              </h2>
            </div>
            {invoice && (
              <span className="font-mono text-xs text-lumiere-muted">
                {invoice.invoice_number}
              </span>
            )}
          </div>

          {invoice && (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-obsidian-900 border border-white/10 space-y-1.5 text-xs">
                <div className="flex justify-between text-lumiere-muted">
                  <span>Subtotal</span>
                  <span>{formatIDR(invoice.subtotal)}</span>
                </div>
                <div className="flex justify-between text-lumiere-muted">
                  <span>Pajak (10%)</span>
                  <span>{formatIDR(invoice.tax_amount)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-lumiere-cream pt-1 border-t border-white/10">
                  <span>Total Tagihan</span>
                  <span className="text-lumiere-gold">
                    {formatIDR(invoice.total_amount)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300">
                  <span>Target DP (50%)</span>
                  <span>{formatIDR(invoice.dp_amount)}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Sudah Dibayar</span>
                  <span className="font-semibold">{formatIDR(paidTotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-lumiere-cream pt-1 border-t border-white/10">
                  <span>Sisa Tagihan</span>
                  <span>{formatIDR(remainingAmount)}</span>
                </div>
              </div>

              {/* Pelunasan di Restoran Form (Hanya setelah Check-In) */}
              {reservation.status === "check_in" && remainingAmount > 0 && (
                <form
                  onSubmit={handleRecordRestaurantPayment}
                  className="p-4 rounded-xl bg-obsidian-900/90 border border-lumiere-gold/25 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-lumiere-gold flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5" />
                      Catat Pelunasan di Restoran
                    </span>
                    <span className="text-xs font-bold text-emerald-400">
                      Sisa: {formatIDR(remainingAmount)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-lumiere-muted mb-1">
                        Metode Pembayaran
                      </label>
                      <select
                        value={restPayMethod}
                        onChange={(e) =>
                          setRestPayMethod(e.target.value as PaymentMethod)
                        }
                        className="input-dark py-2 text-xs"
                      >
                        <option value="tunai">Tunai / Cash</option>
                        <option value="kartu_debit">Kartu Debit / EDC</option>
                        <option value="qris">QRIS Meja</option>
                        <option value="transfer">Transfer di Lokasi</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-lumiere-muted mb-1">
                        No. Referensi / Batch EDC
                      </label>
                      <input
                        type="text"
                        value={restPayRef}
                        onChange={(e) => setRestPayRef(e.target.value)}
                        placeholder="TRX-12345 / Approval Code"
                        className="input-dark py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-lumiere-muted mb-1">
                      Catatan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={restPayNote}
                      onChange={(e) => setRestPayNote(e.target.value)}
                      placeholder="Kasir Meja 1"
                      className="input-dark py-2 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-primary w-full py-2.5 text-xs font-serif"
                  >
                    Simpan Pelunasan ({formatIDR(remainingAmount)})
                  </button>
                </form>
              )}

              {/* Payment History */}
              {payments.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-lumiere-muted">
                    Riwayat Pembayaran:
                  </div>
                  {payments.map((p) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-xl bg-obsidian-900 border border-white/5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-semibold uppercase text-lumiere-cream">
                          {p.type}
                        </span>{" "}
                        · <span className="uppercase">{p.method}</span>
                        <div className="text-[11px] text-lumiere-muted">
                          {formatDateTimeID(p.paid_at || p.created_at)}
                          {p.reference_no ? ` · Ref: ${p.reference_no}` : ""}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold">{formatIDR(p.amount)}</div>
                        <PaymentStatusBadge status={p.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* STATUS AUDIT LOGS */}
      {logs.length > 0 && (
        <div className="glass-card p-6 space-y-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-lumiere-gold" />
            <h2 className="font-serif text-lg font-bold text-lumiere-cream">
              Log Riwayat Perubahan Status
            </h2>
          </div>
          <div className="space-y-2 text-xs">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl bg-obsidian-900 border border-white/5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <span className="text-lumiere-muted">
                    {log.from_status || "Baru"} →
                  </span>
                  <ReservationStatusBadge status={log.to_status} />
                  {log.note && (
                    <span className="italic text-lumiere-muted">
                      ({log.note})
                    </span>
                  )}
                </div>
                <span className="text-lumiere-muted">
                  {formatDateTimeID(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL EDIT JADWAL & MEJA OLEH STAF (v0.5) */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-page-enter">
          <div className="glass-card max-w-lg w-full p-6 space-y-4 border-lumiere-gold/40 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-lumiere-cream">
                Edit Jadwal, Tamu & Meja oleh Staf
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="text-lumiere-muted hover:text-white"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleStaffEditSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-lumiere-gold mb-1">
                  Alasan Perubahan (Wajib diisi & tercatat di log audit) *
                </label>
                <input
                  type="text"
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Contoh: Permintaan pelanggan via WhatsApp pindah jam 20:00"
                  className="input-dark text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-lumiere-muted mb-1">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="input-dark text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-lumiere-muted mb-1">
                    Jam Mulai
                  </label>
                  <input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className="input-dark text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-lumiere-muted mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    step={30}
                    value={editDuration}
                    onChange={(e) => setEditDuration(Number(e.target.value))}
                    className="input-dark text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-lumiere-muted mb-1">
                    Jumlah Tamu
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={editGuests}
                    onChange={(e) => setEditGuests(Number(e.target.value))}
                    className="input-dark text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-lumiere-muted mb-1.5">
                  Pilih Meja (Bisa pilih multi-meja)
                </label>
                <div className="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto p-1 bg-obsidian-950 rounded-xl border border-white/10">
                  {allTables.map((t) => {
                    const sel = editTableIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setEditTableIds((prev) =>
                            prev.includes(t.id)
                              ? prev.filter((x) => x !== t.id)
                              : [...prev, t.id]
                          )
                        }
                        className={`p-2 rounded-lg text-xs font-serif transition text-center ${
                          sel
                            ? "bg-lumiere-gold text-obsidian-950 font-bold"
                            : "bg-obsidian-900 text-lumiere-cream hover:bg-white/10"
                        }`}
                      >
                        {t.code} ({t.capacity}p)
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="btn-secondary text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || !editReason.trim() || editTableIds.length === 0}
                  className="btn-primary text-xs px-4 py-2 font-serif"
                >
                  {busy ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL REFUND SETTLEMENT (v0.5) */}
      {showRefundModal && invoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-page-enter">
          <div className="glass-card max-w-md w-full p-6 space-y-4 border-lumiere-gold/40 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-lumiere-cream">
                Penyelesaian Refund & DP
              </h3>
              <button
                type="button"
                onClick={() => setShowRefundModal(false)}
                className="text-lumiere-muted hover:text-white"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSettleRefund} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-lumiere-gold mb-1">
                  Pilihan Keputusan
                </label>
                <select
                  value={refundAction}
                  onChange={(e) =>
                    setRefundAction(
                      e.target.value as "sudah_dikembalikan" | "dp_hangus"
                    )
                  }
                  className="input-dark text-xs"
                >
                  <option value="sudah_dikembalikan">
                    Dana Sudah Ditransfer Balik ke Pelanggan (Lunas Refund)
                  </option>
                  <option value="dp_hangus">
                    Tetapkan DP Hangus (Pembatalan di Luar Batas Waktu)
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-lumiere-muted mb-1">
                  Catatan / No. Referensi Transfer Refund (Wajib) *
                </label>
                <input
                  type="text"
                  required
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder="Contoh: REF-BCA-99281928 / Sesuai kesepakatan manajer"
                  className="input-dark text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setShowRefundModal(false)}
                  className="btn-secondary text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || !refundNote.trim()}
                  className="btn-primary text-xs px-4 py-2 font-serif"
                >
                  {busy ? "Memproses..." : "Konfirmasi Keputusan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
