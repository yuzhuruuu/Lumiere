"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  formatDateID,
  formatDateTimeID,
  formatIDR,
  formatTimeShort,
  getEndTime,
  translateDbError,
  getMenuItemImageUrl,
  getStoragePublicUrl,
} from "@/lib/utils";
import BarcodeSVG from "@/components/BarcodeSVG";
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
  Payment,
  PaymentChoice,
  PaymentMethod,
  Profile,
  Reservation,
  ReservationItem,
  ReservationStatusLog,
  ReservationTable,
  RestaurantProfile,
} from "@/types/database";
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Clock,
  Receipt,
  Utensils,
  History,
  Upload,
  CreditCard,
  QrCode,
  Copy,
  Check,
  ShieldCheck,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import ItalianCrest from "@/components/ItalianCrest";
import {
  evaluateSeatSelection,
  getFloorPlanTableState,
  getRequiredTableTierCapacity,
} from "@/lib/utils/availability";

function ReservationDetailContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const justCreated = searchParams.get("created") === "1";
  const supabase = createClient();

  const [userId, setUserId] = useState<string | null>(null);
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [reservationTables, setReservationTables] = useState<ReservationTable[]>([]);
  const [items, setItems] = useState<ReservationItem[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [logs, setLogs] = useState<ReservationStatusLog[]>([]);
  const [restaurant, setRestaurant] = useState<RestaurantProfile | null>(null);

  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Self-Service Payment Submission State (v0.5)
  const [paymentMode, setPaymentMode] = useState<"gateway" | "manual">("gateway");
  const [payChoice, setPayChoice] = useState<PaymentChoice>("dp_50");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("transfer");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [uploadingPay, setUploadingPay] = useState(false);
  const [copiedBank, setCopiedBank] = useState(false);

  // Payment Gateway Simulator / Midtrans Snap State
  const [gatewayLoading, setGatewayLoading] = useState(false);
  const [gatewaySession, setGatewaySession] = useState<{
    order_id: string;
    amount: number;
    invoice_number: string;
    channels: { id: string; label: string; group: string }[];
  } | null>(null);
  const [gatewayChannel, setGatewayChannel] = useState<
    "qris" | "gopay" | "va_bca" | "va_mandiri" | "credit_card"
  >("qris");
  const [gatewayConfirming, setGatewayConfirming] = useState(false);
  const [gatewayError, setGatewayError] = useState<string | null>(null);

  // Table Change Modal State (Draft / Conflict)
  const [showTableModal, setShowTableModal] = useState(false);
  const [allActiveTables, setAllActiveTables] = useState<DiningTable[]>([]);
  const [availableTables, setAvailableTables] = useState<DiningTable[]>([]);
  const [modalSelectedTableIds, setModalSelectedTableIds] = useState<number[]>([]);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [changingTables, setChangingTables] = useState(false);

  const loadAll = async () => {
    const id = params.id;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) setUserId(user.id);

    const [resQ, rtQ, itemsQ, orderQ, invQ, logsQ, restQ] = await Promise.all([
      supabase
        .from("reservations")
        .select("*, dining_tables(code, capacity, area)")
        .eq("id", id)
        .single(),
      supabase
        .from("reservation_tables")
        .select("*, dining_tables(*)")
        .eq("reservation_id", id),
      supabase
        .from("reservation_items")
        .select("*, menu_items(name, photo_path)")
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
      supabase.from("restaurant_profile").select("*").eq("id", 1).single(),
    ]);

    if (resQ.data) setReservation(resQ.data as Reservation);
    if (rtQ.data) setReservationTables(rtQ.data as ReservationTable[]);
    if (itemsQ.data) setItems(itemsQ.data as ReservationItem[]);
    if (orderQ.data) setOrder(orderQ.data as Order);
    if (logsQ.data) setLogs(logsQ.data as ReservationStatusLog[]);
    if (restQ.data) setRestaurant(restQ.data as RestaurantProfile);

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
    loadAll();
  }, [params.id]);

  // Copy Bank Account
  const handleCopyBank = () => {
    if (restaurant?.bank_account_number) {
      navigator.clipboard.writeText(restaurant.bank_account_number);
      setCopiedBank(true);
      setTimeout(() => setCopiedBank(false), 2000);
    }
  };

  // Submit Payment Proof (v0.5 submit_payment RPC)
  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice || !userId || !proofFile) {
      setError("Silakan pilih file bukti pembayaran transfer atau QRIS.");
      return;
    }

    setUploadingPay(true);
    setError(null);
    setSuccessMsg(null);

    try {
      // 1. Upload proof file to Supabase storage bucket `payment-proofs/{user_id}/...`
      const fileExt = proofFile.name.split(".").pop();
      const fileName = `${userId}/${Date.now()}_proof.${fileExt}`;

      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from("payment-proofs")
        .upload(fileName, proofFile, {
          cacheControl: "3600",
          upsert: false,
        });

      if (uploadErr || !uploadData) {
        throw new Error(
          `Gagal mengunggah bukti ke storage: ${uploadErr?.message || "Terjadi kesalahan"}`
        );
      }

      // 2. Call RPC `submit_payment`
      const idempotencyKey = crypto.randomUUID();
      const { data: paymentId, error: rpcErr } = await supabase.rpc(
        "submit_payment",
        {
          p_invoice_id: invoice.id,
          p_choice: payChoice,
          p_method: payMethod,
          p_idempotency_key: idempotencyKey,
          p_proof_path: uploadData.path,
        }
      );

      if (rpcErr) {
        // If conflict code 23P01 (table taken while draft)
        if (rpcErr.code === "23P01" || rpcErr.message?.includes("sudah reserved")) {
          setError(
            "Meja pilihan Anda baru saja dipesan oleh pelanggan lain sebelum pembayaran dikirim. Silakan pilih meja pengganti."
          );
          openChangeTableModal();
          return;
        }
        throw rpcErr;
      }

      setSuccessMsg(
        "Bukti pembayaran berhasil dikirim! Meja Anda telah dikunci dan status kini Menunggu Verifikasi Staf."
      );
      setProofFile(null);
      await loadAll();
    } catch (err) {
      setError(translateDbError(err));
    } finally {
      setUploadingPay(false);
    }
  };

  // Start Payment Gateway Session (Midtrans Snap / Sandbox Simulator)
  const handleStartGateway = async () => {
    if (!invoice) return;
    setGatewayLoading(true);
    setError(null);
    setGatewayError(null);
    setSuccessMsg(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch("/api/payments/gateway/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: invoice.id, choice: payChoice }),
        signal: controller.signal,
      });
      const rawText = await res.text();
      let json: Record<string, any> = {};
      try {
        json = rawText ? JSON.parse(rawText) : {};
      } catch {
        json = {};
      }
      if (!res.ok) {
        setError(json.error || `Gagal memulai sesi Payment Gateway (HTTP ${res.status}).`);
        return;
      }
      if (json.mode === "midtrans" && json.redirect_url) {
        window.open(json.redirect_url, "_blank", "noopener,noreferrer");
        setSuccessMsg(
          `Sesi Midtrans Snap dibuat (${json.order_id}). Selesaikan pembayaran di jendela Midtrans lalu muat ulang halaman.`
        );
        return;
      }
      setGatewaySession({
        order_id: json.order_id,
        amount: json.amount,
        invoice_number: json.invoice_number,
        channels: json.channels || [],
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Permintaan ke server Payment Gateway terlalu lama (timeout). Silakan coba lagi.");
      } else {
        setError("Gagal terhubung ke server Payment Gateway.");
      }
    } finally {
      clearTimeout(timeoutId);
      setGatewayLoading(false);
    }
  };

  const handleConfirmGateway = async () => {
    if (!invoice || !gatewaySession) return;
    setGatewayConfirming(true);
    setGatewayError(null);
    setError(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch("/api/payments/gateway/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoice_id: invoice.id,
          order_id: gatewaySession.order_id,
          choice: payChoice,
          channel: gatewayChannel,
        }),
        signal: controller.signal,
      });
      const rawText = await res.text();
      let json: Record<string, any> = {};
      try {
        json = rawText ? JSON.parse(rawText) : {};
      } catch {
        json = {};
      }
      if (!res.ok) {
        if (json.code === "23P01") {
          setGatewaySession(null);
          setGatewayError(null);
          setError(json.error);
          openChangeTableModal();
          return;
        }
        const msg =
          json.error ||
          `Konfirmasi pembayaran gateway gagal (HTTP ${res.status}).`;
        setGatewayError(msg);
        setError(msg);
        return;
      }
      const completedOrderId = gatewaySession.order_id;
      setGatewaySession(null);
      setGatewayError(null);
      setSuccessMsg(
        `Simulasi pembayaran gateway (${completedOrderId}) berhasil. Meja terkunci dan reservasi otomatis Dikonfirmasi. Ini bukan pembayaran sungguhan.`
      );
      await loadAll();
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === "AbortError"
          ? "Waktu koneksi webhook/gateway habis (timeout). Silakan coba klik lagi atau muat ulang halaman."
          : "Gagal mengonfirmasi pembayaran Payment Gateway. Periksa koneksi lalu coba lagi.";
      setGatewayError(msg);
      setError(msg);
    } finally {
      clearTimeout(timeoutId);
      setGatewayConfirming(false);
    }
  };

  // Load available tables for change table modal
  const openChangeTableModal = async () => {
    if (!reservation) return;
    setShowTableModal(true);
    setLoadingAvail(true);
    try {
      const res = await fetch(
        `/api/availability?date=${encodeURIComponent(
          reservation.reservation_date
        )}&startTime=${encodeURIComponent(
          reservation.start_time
        )}&duration=${reservation.duration_minutes}&excludeReservation=${reservation.id}`
      );
      const json = await res.json();
      const occ: number[] = json.occupiedTableIds || [];

      const { data: allTables } = await supabase
        .from("dining_tables")
        .select("*")
        .eq("is_active", true)
        .order("code", { ascending: true });

      const activeList = (allTables as DiningTable[]) || [];
      setAllActiveTables(activeList);

      const filtered = activeList.filter((t) => !occ.includes(t.id));
      setAvailableTables(filtered);
    } catch {
      setAllActiveTables([]);
      setAvailableTables([]);
    } finally {
      setLoadingAvail(false);
    }
  };

  const handleSaveChangedTables = async () => {
    if (!reservation || modalSelectedTableIds.length === 0) return;
    setChangingTables(true);
    setError(null);

    const { error: rpcErr } = await supabase.rpc("change_my_reservation_tables", {
      p_reservation_id: reservation.id,
      p_table_ids: modalSelectedTableIds,
    });

    if (rpcErr) {
      setError(translateDbError(rpcErr));
    } else {
      setShowTableModal(false);
      setSuccessMsg("Meja reservasi berhasil diperbarui!");
      await loadAll();
    }
    setChangingTables(false);
  };

  // Cancel reservation via v0.5 cancel_reservation RPC
  const handleCancelReservation = async () => {
    if (!reservation) return;
    const reason = window.prompt(
      "Alasan pembatalan reservasi (opsional):",
      "Perubahan rencana"
    );
    if (reason === null) return; // cancelled prompt

    setCancelling(true);
    setError(null);

    const { error: rpcErr } = await supabase.rpc("cancel_reservation", {
      p_reservation_id: reservation.id,
      p_reason: reason.trim() || null,
    });

    if (rpcErr) {
      setError(translateDbError(rpcErr));
    } else {
      setSuccessMsg("Reservasi berhasil dibatalkan.");
      await loadAll();
    }
    setCancelling(false);
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 space-y-4">
        <div className="glass-card h-48 animate-pulse" />
        <div className="glass-card h-64 animate-pulse" />
      </div>
    );
  }

  if (!reservation) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-lg font-semibold text-lumiere-cream">
          Reservasi tidak ditemukan atau Anda tidak memiliki akses.
        </p>
        <Link href="/riwayat" className="btn-secondary">
          Kembali ke Riwayat
        </Link>
      </div>
    );
  }

  const paidTotal = payments
    .filter((p) => p.status === "berhasil")
    .reduce((sum, p) => sum + Number(p.amount), 0);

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

  const canCancel =
    reservation.status === "menunggu_pembayaran" ||
    reservation.status === "dikonfirmasi";

  const latestPayment = payments[0] || null;
  const isPendingVerification =
    reservation.status === "menunggu_verifikasi" ||
    (latestPayment && latestPayment.status === "menunggu");

  const lastFailedPayment = payments.find((p) => p.status === "gagal") || null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex items-center justify-between">
        <Link
          href="/riwayat"
          className="inline-flex items-center gap-1.5 text-sm text-lumiere-muted hover:text-lumiere-cream transition font-serif"
        >
          <ArrowLeft className="w-4 h-4 text-lumiere-gold" />
          Back to My Reservations
        </Link>
      </div>

      {justCreated && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-sm flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold font-serif">
              Reservasi Berhasil Dibuat! Tagihan Langsung Terbit
            </p>
            <p className="text-xs text-emerald-200/80 mt-0.5">
              Silakan lakukan pembayaran DP 50% atau bayar penuh di bawah ini untuk mengunci meja Anda secara resmi.
            </p>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-sm flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Rejection / Failed notice if previously rejected */}
      {lastFailedPayment && reservation.status === "menunggu_pembayaran" && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm space-y-2">
          <div className="flex items-center gap-2 font-bold text-rose-300">
            <XCircle className="w-4 h-4 text-rose-400" />
            <span>Bukti Pembayaran Sebelumnya Ditolak oleh Staf</span>
          </div>
          <p className="text-xs text-rose-200/90">
            <strong>Catatan Staf:</strong>{" "}
            {lastFailedPayment.verification_note ||
              "Bukti transfer tidak jelas atau nominal tidak sesuai."}
          </p>
          <p className="text-xs text-rose-200/80">
            Meja Anda telah dilepas kembali ke status draft. Silakan unggah bukti yang benar di bawah, atau pilih meja lain jika meja sebelumnya sudah tidak tersedia.
          </p>
        </div>
      )}

      {/* Top Card: Italian Luxury VIP Ticket & Barcode */}
      <div className="relative rounded-3xl p-6 sm:p-8 bg-gradient-to-br from-[#09251F] via-[#071F1A] to-[#04120F] border border-[#C8A96A]/35 shadow-[0_25px_80px_rgba(0,0,0,0.85)] grid grid-cols-1 lg:grid-cols-3 gap-8 items-center overflow-hidden">
        <div className="absolute -right-8 -bottom-8 opacity-[0.035] pointer-events-none">
          <ItalianCrest className="w-80 h-80" />
        </div>

        <div className="lg:col-span-2 space-y-4 relative z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#071F1A] border border-[#C8A96A]/30 text-[#C8A96A] text-[11px] font-serif uppercase tracking-[0.25em]">
            <ItalianCrest className="w-3.5 h-3.5" />
            <span>Digital VIP Pass · Est. MMXXVI</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <ReservationStatusBadge status={reservation.status} />
            {order && <OrderStatusBadge status={order.status} />}
            {invoice && <InvoiceStatusBadge status={invoice.payment_status} />}
            {invoice?.refund_status && invoice.refund_status !== "tidak_ada" && (
              <RefundStatusBadge status={invoice.refund_status} />
            )}
          </div>

          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#F7F6F1]">
            {formatDateID(reservation.reservation_date)}
          </h1>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-1">
            <div>
              <span className="text-xs text-[#A2B8AF] block font-serif">
                Arrival Time & Duration
              </span>
              <span className="font-serif font-bold text-[#F7F6F1]">
                {formatTimeShort(reservation.start_time)} –{" "}
                {getEndTime(
                  formatTimeShort(reservation.start_time),
                  reservation.duration_minutes
                )}{" "}
                WIB ({reservation.duration_minutes} mins)
              </span>
            </div>
            <div>
              <span className="text-xs text-lumiere-muted block font-serif">
                Table & Guests
              </span>
              <span className="font-semibold text-lumiere-gold font-serif">
                Table {tableCodes} ({areaName}) · {reservation.guest_count} Guests
              </span>
            </div>
            <div>
              <span className="text-xs text-lumiere-muted block font-serif">
                Guest Name
              </span>
              <span className="font-medium text-lumiere-cream">
                {reservation.contact_name}
              </span>
            </div>
            <div>
              <span className="text-xs text-lumiere-muted block font-serif">
                Contact Details
              </span>
              <span className="font-medium text-lumiere-cream">
                {reservation.contact_phone} · {reservation.contact_email}
              </span>
            </div>
          </div>

          {reservation.notes && (
            <div className="p-3 rounded-xl bg-obsidian-900 border border-white/10 text-xs text-lumiere-muted">
              <strong className="text-lumiere-cream">Catatan:</strong>{" "}
              {reservation.notes}
            </div>
          )}

          {reservation.cancellation_reason && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              <strong>Alasan Pembatalan:</strong> {reservation.cancellation_reason}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2 print:hidden">
            {reservation.status === "menunggu_pembayaran" && (
              <button
                type="button"
                onClick={openChangeTableModal}
                className="btn-secondary text-xs px-3.5 py-1.5 font-serif"
              >
                Ganti Pilihan Meja
              </button>
            )}

            {canCancel && (
              <button
                type="button"
                onClick={handleCancelReservation}
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold transition font-serif"
              >
                <XCircle className="w-4 h-4" />
                {cancelling ? "Membatalkan..." : "Batalkan Reservasi"}
              </button>
            )}
          </div>
        </div>

        {/* Vector Barcode */}
        <div>
          <BarcodeSVG value={reservation.reservation_code} />
          <p className="text-[11px] text-center text-lumiere-muted mt-2">
            Tunjukkan barcode ini kepada staf saat tiba di restoran untuk verifikasi check-in.
          </p>
        </div>
      </div>

      {/* SELF-SERVICE PAYMENT SUBMISSION CARD (v0.5) */}
      {reservation.status === "menunggu_pembayaran" && invoice && (
        <div className="glass-card p-6 sm:p-8 space-y-6 border-lumiere-gold/40 shadow-2xl">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-lumiere-gold" />
            <h2 className="font-serif text-xl font-bold text-lumiere-cream">
              Pembayaran Mandiri & Kunci Meja
            </h2>
          </div>

          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200">
            <strong className="block mb-1">Status: Belum Terkunci</strong>
            Meja Anda saat ini berstatus draft dan belum terkunci. Gunakan <strong>Simulasi Payment Gateway (Mode Demo)</strong> untuk mencoba konfirmasi seketika, atau unggah bukti transfer manual untuk verifikasi staf. Jika kunci Midtrans belum diisi, pembayaran gateway adalah simulasi — tidak ada QRIS/VA sungguhan.
          </div>

          {/* Switcher Mode Pembayaran */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPaymentMode("gateway")}
              className={`p-3.5 rounded-xl border text-left transition flex items-center gap-3 ${
                paymentMode === "gateway"
                  ? "bg-emerald-500/15 border-emerald-400 text-emerald-200 font-semibold"
                  : "bg-obsidian-900 border-white/10 text-lumiere-muted hover:text-lumiere-cream"
              }`}
            >
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-bold">Simulasi Payment Gateway (Demo)</div>
                <div className="text-[10px] opacity-80 font-light">
                  Kanal QRIS / VA / E-Wallet / Kartu disimulasikan · konfirmasi instan tanpa dana sungguhan
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPaymentMode("manual")}
              className={`p-3.5 rounded-xl border text-left transition flex items-center gap-3 ${
                paymentMode === "manual"
                  ? "bg-lumiere-gold/15 border-lumiere-gold text-lumiere-gold font-semibold"
                  : "bg-obsidian-900 border-white/10 text-lumiere-muted hover:text-lumiere-cream"
              }`}
            >
              <Upload className="w-5 h-5 text-lumiere-gold shrink-0" />
              <div>
                <div className="text-xs font-bold">Transfer Manual & Upload Bukti</div>
                <div className="text-[10px] opacity-80 font-light">
                  Verifikasi manual oleh staf reservasi
                </div>
              </div>
            </button>
          </div>

          <form onSubmit={handleSubmitPayment} className="space-y-6">
            {/* Pilihan Nominal (DP vs Penuh) */}
            <div className="space-y-2">
              <label className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-gold block">
                Pilih Nominal Pembayaran
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setPayChoice("dp_50")}
                  className={`p-4 rounded-2xl border text-left transition ${
                    payChoice === "dp_50"
                      ? "bg-lumiere-gold text-obsidian-950 border-amber-300 font-bold shadow-lg"
                      : "bg-obsidian-900 border-white/10 text-lumiere-cream hover:border-lumiere-gold/40"
                  }`}
                >
                  <div className="text-xs uppercase tracking-wide">
                    Bayar Uang Muka (DP 50%)
                  </div>
                  <div className="text-xl font-serif mt-1">
                    {formatIDR(invoice.dp_amount)}
                  </div>
                  <div className="text-[11px] opacity-80 mt-1 font-light">
                    Sisa {formatIDR(invoice.total_amount - invoice.dp_amount)} dilunasi saat check-in.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPayChoice("penuh")}
                  className={`p-4 rounded-2xl border text-left transition ${
                    payChoice === "penuh"
                      ? "bg-lumiere-gold text-obsidian-950 border-amber-300 font-bold shadow-lg"
                      : "bg-obsidian-900 border-white/10 text-lumiere-cream hover:border-lumiere-gold/40"
                  }`}
                >
                  <div className="text-xs uppercase tracking-wide">
                    Bayar Penuh (100% Lunas)
                  </div>
                  <div className="text-xl font-serif mt-1">
                    {formatIDR(invoice.total_amount)}
                  </div>
                  <div className="text-[11px] opacity-80 mt-1 font-light">
                    Bebas antre pembayaran sisa saat santap di restoran.
                  </div>
                </button>
              </div>
            </div>

            {paymentMode === "gateway" ? (
              <div className="p-5 rounded-2xl bg-obsidian-900 border border-emerald-500/30 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-serif font-bold uppercase tracking-wider text-emerald-400">
                      Payment Gateway — Mode Simulasi
                    </div>
                    <p className="text-xs text-lumiere-muted mt-1">
                      Karena kunci Midtrans belum diisi, kanal QRIS Dinamis, Virtual Account (BCA/Mandiri), E-Wallet, dan Kartu di bawah adalah <strong className="text-amber-300">simulasi</strong>. Klik tombol akan langsung mencatat pembayaran demo dan mengubah status menjadi <strong className="text-lumiere-cream">Dikonfirmasi</strong>. Untuk Midtrans sungguhan, isi env dan webhook — lalu akan muncul jendela Snap.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={gatewayLoading}
                  onClick={handleStartGateway}
                  className="btn-primary w-full py-3.5 text-sm font-serif tracking-wide shadow-xl shadow-lumiere-gold/20"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {gatewayLoading
                    ? "Menyiapkan Payment Gateway..."
                    : `Simulasikan Pembayaran (${formatIDR(
                        payChoice === "dp_50"
                          ? invoice.dp_amount
                          : invoice.total_amount
                      )})`}
                </button>
              </div>
            ) : (
              <>
            {/* Pilihan Metode Transfer vs QRIS */}
            <div className="space-y-2">
              <label className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-gold block">
                Metode Pembayaran Daring
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setPayMethod("transfer")}
                  className={`p-3.5 rounded-xl border flex items-center gap-3 transition ${
                    payMethod === "transfer"
                      ? "bg-[#09251F] border-lumiere-gold text-lumiere-gold font-bold"
                      : "bg-obsidian-900 border-white/10 text-lumiere-muted hover:text-lumiere-cream"
                  }`}
                >
                  <CreditCard className="w-5 h-5 shrink-0" />
                  <div className="text-left">
                    <div className="text-xs font-semibold">Transfer Bank</div>
                    <div className="text-[10px] opacity-75 font-light">
                      BCA / Mandiri / BNI / BRI
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPayMethod("qris")}
                  className={`p-3.5 rounded-xl border flex items-center gap-3 transition ${
                    payMethod === "qris"
                      ? "bg-[#09251F] border-lumiere-gold text-lumiere-gold font-bold"
                      : "bg-obsidian-900 border-white/10 text-lumiere-muted hover:text-lumiere-cream"
                  }`}
                >
                  <QrCode className="w-5 h-5 shrink-0" />
                  <div className="text-left">
                    <div className="text-xs font-semibold">QRIS Statis / Dinamis</div>
                    <div className="text-[10px] opacity-75 font-light">
                      Scan via GoPay, OVO, Dana, BCA Mobile
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Instruksi Rekening / QRIS */}
            {payMethod === "transfer" && (
              <div className="p-4 rounded-2xl bg-obsidian-900 border border-white/10 space-y-3">
                <span className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-gold block">
                  Rekening Tujuan Restoran
                </span>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-obsidian-950 border border-white/10">
                  <div>
                    <span className="text-[11px] text-lumiere-muted block">
                      Bank {restaurant?.bank_name || "BCA"}
                    </span>
                    <span className="text-lg font-mono font-bold text-lumiere-gold tracking-wider">
                      {restaurant?.bank_account_number || "8830 1928 331"}
                    </span>
                    <span className="text-xs text-lumiere-cream block font-light">
                      a.n. {restaurant?.bank_account_name || "Lumière Bar & Resto"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyBank}
                    className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1.5 self-start sm:self-center font-serif"
                  >
                    {copiedBank ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin No. Rekening</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {payMethod === "qris" && (
              <div className="p-4 rounded-2xl bg-obsidian-900 border border-white/10 space-y-3 text-center">
                <span className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-gold block">
                  Scan QRIS Resmi Lumière
                </span>
                <div className="max-w-[260px] mx-auto p-2 rounded-2xl bg-white shadow-xl overflow-hidden">
                  <img
                    src={restaurant?.qris_path ? (getStoragePublicUrl(restaurant.qris_path) || "/images/qris.jpg") : "/images/qris.jpg"}
                    alt="QRIS Standar Pembayaran Nasional - Lumière"
                    className="w-full h-auto rounded-lg object-contain"
                  />
                </div>
                <p className="text-xs text-lumiere-muted">
                  Buka aplikasi mobile banking atau e-wallet Anda, scan kode QR di atas, dan masukkan nominal persis:{" "}
                  <strong className="text-lumiere-gold">
                    {formatIDR(
                      payChoice === "dp_50"
                        ? invoice.dp_amount
                        : invoice.total_amount
                    )}
                  </strong>
                </p>
              </div>
            )}

            {/* File Upload Bukti */}
            <div className="space-y-2">
              <label className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-gold block">
                Unggah Foto / Screenshot Bukti Transfer *
              </label>
              <input
                type="file"
                accept="image/*,application/pdf"
                required
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                className="input-dark file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-lumiere-gold file:text-obsidian-950 hover:file:brightness-110 cursor-pointer text-xs"
              />
              <p className="text-[11px] text-lumiere-muted">
                Format yang diterima: JPG, PNG, WEBP, atau PDF. Maksimal 5MB.
              </p>
            </div>

            <button
              type="submit"
              disabled={uploadingPay || !proofFile}
              className="btn-primary w-full py-3.5 text-sm font-serif tracking-wide shadow-xl shadow-lumiere-gold/20"
            >
              <ShieldCheck className="w-4 h-4" />
              {uploadingPay
                ? "Mengirim Bukti & Mengunci Meja..."
                : `Kirim Bukti Pembayaran (${formatIDR(
                    payChoice === "dp_50"
                      ? invoice.dp_amount
                      : invoice.total_amount
                  )}) & Kunci Meja`}
            </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* AWAITING VERIFICATION NOTICE */}
      {isPendingVerification && (
        <div className="p-5 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-200 text-sm flex items-start gap-3">
          <Clock className="w-5 h-5 text-blue-400 shrink-0 mt-0.5 animate-spin" />
          <div className="space-y-1">
            <p className="font-semibold font-serif text-blue-300">
              Bukti Pembayaran Sedang Diverifikasi oleh Staf
            </p>
            <p className="text-xs text-blue-200/90 leading-relaxed">
              Meja Anda telah terkunci secara aman di sistem. Staf reservasi kami akan mencocokkan mutasi rekening dalam beberapa menit. Status reservasi akan otomatis berganti ke <strong>Dikonfirmasi</strong> setelah diverifikasi.
            </p>
          </div>
        </div>
      )}

      {/* REFUND NOTICE CARD IF APPLICABLE */}
      {invoice?.refund_status && invoice.refund_status !== "tidak_ada" && (
        <div className="p-5 rounded-2xl bg-[#09251F] border border-amber-500/40 text-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-serif font-bold text-amber-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-lumiere-gold" />
              Informasi Pengembalian Dana (Refund)
            </span>
            <RefundStatusBadge status={invoice.refund_status} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
            <div>
              <span className="text-lumiere-muted block">Nominal yang Dikembalikan</span>
              <span className="font-bold text-emerald-400 text-sm">
                {formatIDR(invoice.refund_amount)}
              </span>
            </div>
            {Number(invoice.forfeited_amount) > 0 && (
              <div>
                <span className="text-lumiere-muted block">DP yang Dikenakan Hangus</span>
                <span className="font-bold text-rose-400 text-sm">
                  {formatIDR(invoice.forfeited_amount)}
                </span>
              </div>
            )}
            {invoice.refund_reference && (
              <div className="sm:col-span-2">
                <span className="text-lumiere-muted block">Referensi Transfer Refund</span>
                <span className="font-mono text-lumiere-cream">
                  {invoice.refund_reference}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Menu Ordered & Invoice Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Menu Items */}
        <div className="glass-card p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-lumiere-gold" />
            <h2 className="font-serif text-lg font-bold text-lumiere-cream">
              Menu yang Dipesan
            </h2>
          </div>

          <div className="divide-y divide-white/5 text-sm">
            {items.map((item) => {
              const photoUrl = getMenuItemImageUrl(
                item.menu_items?.photo_path,
                item.menu_items?.name
              );
              return (
                <div
                  key={item.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#051511] shrink-0 border border-[#C8A96A]/20">
                      <img
                        src={photoUrl}
                        alt={item.menu_items?.name || "Dish"}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="font-serif font-bold text-sm text-[#F7F6F1] truncate">
                        {item.menu_items?.name || `Menu #${item.menu_item_id}`}
                      </div>
                      <div className="text-xs text-[#A2B8AF] font-light">
                        {item.quantity} × {formatIDR(item.unit_price)}
                      </div>
                    </div>
                  </div>
                  <div className="font-serif font-bold text-[#C8A96A] shrink-0">
                    {formatIDR(item.subtotal)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Invoice & Payment Breakdown */}
        <div className="glass-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-lumiere-gold" />
              <h2 className="font-serif text-lg font-bold text-lumiere-cream">
                Rincian Tagihan & Pembayaran
              </h2>
            </div>
            {invoice && (
              <span className="font-mono text-xs text-lumiere-muted">
                {invoice.invoice_number}
              </span>
            )}
          </div>

          {!invoice ? (
            <div className="p-5 rounded-xl bg-obsidian-900 border border-white/10 text-xs text-lumiere-muted space-y-1.5">
              <p className="font-semibold text-lumiere-cream">
                Tagihan Sedang Dimuat
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-obsidian-900 border border-white/10 space-y-2 text-xs">
                <div className="flex justify-between text-lumiere-muted">
                  <span>Subtotal Menu</span>
                  <span>{formatIDR(invoice.subtotal)}</span>
                </div>
                <div className="flex justify-between text-lumiere-muted">
                  <span>Pajak Restoran</span>
                  <span>{formatIDR(invoice.tax_amount)}</span>
                </div>
                {Number(invoice.vip_service_fee || 0) > 0 && (
                  <div className="flex justify-between text-amber-300">
                    <span>Biaya Layanan Kursi VIP</span>
                    <span>{formatIDR(Number(invoice.vip_service_fee))}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold text-lumiere-cream pt-1 border-t border-white/10">
                  <span>Total Tagihan</span>
                  <span className="text-lumiere-gold">
                    {formatIDR(invoice.total_amount)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300">
                  <span>Ketentuan DP (50%)</span>
                  <span>{formatIDR(invoice.dp_amount)}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Total Pembayaran Berhasil</span>
                  <span className="font-semibold">{formatIDR(paidTotal)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-lumiere-cream pt-1 border-t border-white/10">
                  <span>Sisa Tagihan</span>
                  <span>{formatIDR(remainingAmount)}</span>
                </div>
              </div>

              {payments.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-lumiere-muted">
                    Riwayat Transaksi Pembayaran
                  </div>
                  {payments.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-obsidian-900/70 border border-white/5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-semibold uppercase text-lumiere-cream">
                          {p.type}
                        </span>{" "}
                        · <span className="uppercase">{p.method}</span>
                        <div className="text-[11px] text-lumiere-muted mt-0.5">
                          {formatDateTimeID(p.paid_at || p.created_at)}
                          {p.reference_no ? ` · Ref: ${p.reference_no}` : ""}
                        </div>
                        {p.verification_note && (
                          <div className="text-[10px] text-rose-300 mt-0.5">
                            Catatan: {p.verification_note}
                          </div>
                        )}
                      </div>
                      <div className="text-right space-y-1">
                        <div className="font-bold text-lumiere-cream">
                          {formatIDR(p.amount)}
                        </div>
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

      {/* Status Audit Logs */}
      {logs.length > 0 && (
        <div className="glass-card p-6 space-y-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-lumiere-gold" />
            <h2 className="font-serif text-lg font-bold text-lumiere-cream">
              Riwayat Perubahan Status
            </h2>
          </div>
          <div className="space-y-2.5 text-xs">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-3 rounded-xl bg-obsidian-900 border border-white/5"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <Clock className="w-3.5 h-3.5 text-lumiere-gold" />
                  <span className="text-lumiere-muted">
                    {log.from_status ? `${log.from_status} → ` : "Dibuat → "}
                  </span>
                  <ReservationStatusBadge status={log.to_status} />
                  {log.note && (
                    <span className="text-lumiere-muted italic">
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

      {/* MODAL GANTI MEJA UNTUK DRAFT (v0.5) */}
      {showTableModal && (() => {
        const poolTables =
          allActiveTables.length > 0 ? allActiveTables : availableTables;
        const tierCap = getRequiredTableTierCapacity(
          poolTables,
          reservation.guest_count
        );
        const modalSelectedTables = availableTables.filter((t) =>
          modalSelectedTableIds.includes(t.id)
        );
        const modalSelectedSeats = modalSelectedTables.reduce(
          (sum, t) => sum + t.capacity,
          0
        );
        const modalCapacityMet =
          modalSelectedTableIds.length > 0 &&
          modalSelectedSeats >= reservation.guest_count;

        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-page-enter">
          <div className="glass-card max-w-lg w-full p-6 space-y-4 border-lumiere-gold/40 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-lumiere-cream">
                Pilih Meja Pengganti
              </h3>
              <button
                type="button"
                onClick={() => setShowTableModal(false)}
                className="text-lumiere-muted hover:text-white"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-lumiere-muted">
              {tierCap !== null && tierCap <= 2
                ? `Pilih 1 meja berkapasitas ${tierCap} bangku untuk ${reservation.guest_count} tamu.`
                : tierCap !== null
                ? `Pilih 1 meja ${tierCap} bangku atau gabungkan meja lebih kecil hingga pas ${reservation.guest_count} kursi.`
                : `Gabungkan meja tersedia hingga total kapasitas minimal ${reservation.guest_count} kursi.`}
            </p>

            {loadingAvail ? (
              <div className="p-8 text-center text-xs text-lumiere-gold animate-pulse">
                Memuat ketersediaan meja...
              </div>
            ) : availableTables.length === 0 ? (
              <div className="p-6 text-center text-xs text-rose-300">
                Tidak ada meja lain yang tersedia pada jam ini. Silakan ubah jam reservasi Anda.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 max-h-60 overflow-y-auto p-1">
                {availableTables.map((t) => {
                  const ts = getFloorPlanTableState({
                    table: t,
                    tables: poolTables,
                    selectedTableIds: modalSelectedTableIds,
                    occupiedTableIds: [],
                    guestCount: reservation.guest_count,
                    singleSelect: false,
                  });
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={ts.disabled}
                      onClick={() =>
                        setModalSelectedTableIds((prev) => {
                          if (prev.includes(t.id)) {
                            return prev.filter((x) => x !== t.id);
                          }
                          const nextIds = [...prev, t.id];
                          const evalRes = evaluateSeatSelection({
                            guestCount: reservation.guest_count,
                            tables: poolTables,
                            selectedTableIds: nextIds,
                            occupiedTableIds: [],
                          });
                          return evalRes.status === "excessive_tables"
                            ? prev
                            : nextIds;
                        })
                      }
                      className={`p-3 rounded-xl border text-left transition ${
                        ts.isSelected
                          ? "bg-lumiere-gold text-obsidian-950 font-bold border-amber-300"
                          : ts.disabled
                          ? "bg-obsidian-900/40 border-white/5 text-lumiere-muted opacity-45 cursor-not-allowed"
                          : "bg-obsidian-900 border-white/10 text-lumiere-cream hover:border-lumiere-gold/40"
                      }`}
                    >
                      <div className="text-sm font-bold font-serif">{t.code}</div>
                      <div className="text-[10px] opacity-80">
                        {t.area || "Indoor"} · Kapasitas {t.capacity}
                        {ts.isTooLarge
                          ? " (Terlalu Besar)"
                          : ts.isBlocked
                          ? " (Sudah Cukup)"
                          : ""}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/10">
              <span className="text-[11px] text-lumiere-muted">
                Terpilih: <strong className="text-lumiere-cream">{modalSelectedSeats}/{reservation.guest_count}</strong> kursi
              </span>
              <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowTableModal(false)}
                className="btn-secondary text-xs"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!modalCapacityMet || changingTables}
                onClick={handleSaveChangedTables}
                className="btn-primary text-xs px-4 py-2"
              >
                {changingTables ? "Menyimpan..." : "Simpan Pilihan Meja"}
              </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* PAYMENT GATEWAY CHECKOUT MODAL (SANDBOX / MIDTRANS SIMULATOR) */}
      {gatewaySession && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card max-w-md w-full p-6 space-y-5 border-emerald-500/40 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Simulasi Payment Gateway
                </span>
                <h3 className="font-serif text-lg font-bold text-lumiere-cream mt-1.5">
                  Simulasikan Pembayaran
                </h3>
                <p className="text-[11px] text-amber-200 mt-1">
                  Mode demo: pilihan kanal di bawah hanya simulasi. Tidak ada QRIS/VA sungguhan dan tidak ada dana yang dipindahkan.
                </p>
                <p className="text-[11px] font-mono text-lumiere-muted mt-0.5">
                  Order ID: {gatewaySession.order_id}
                </p>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-lumiere-muted block">Total Bayar</span>
                <span className="font-serif text-lg font-bold text-lumiere-gold">
                  {formatIDR(gatewaySession.amount)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-lumiere-muted block">
                Pilih Kanal Pembayaran
              </label>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {gatewaySession.channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() =>
                      setGatewayChannel(
                        ch.id as
                          | "qris"
                          | "gopay"
                          | "va_bca"
                          | "va_mandiri"
                          | "credit_card"
                      )
                    }
                    className={`w-full p-3 rounded-xl border text-left transition flex items-center justify-between ${
                      gatewayChannel === ch.id
                        ? "bg-emerald-500/15 border-emerald-400 text-lumiere-cream"
                        : "bg-obsidian-900 border-white/10 text-lumiere-muted hover:border-white/25"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-lumiere-cream">
                        {ch.label}
                      </div>
                      <div className="text-[10px] text-lumiere-muted">{ch.group}</div>
                    </div>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        gatewayChannel === ch.id
                          ? "border-emerald-400 bg-emerald-400 text-obsidian-950"
                          : "border-white/25"
                      }`}
                    >
                      {gatewayChannel === ch.id && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {(gatewayChannel === "va_bca" || gatewayChannel === "va_mandiri") && (
              <div className="p-3 rounded-xl bg-obsidian-900 border border-white/10 text-xs space-y-1">
                <span className="text-lumiere-muted block">Nomor Virtual Account:</span>
                <span className="font-mono text-sm font-bold text-lumiere-gold tracking-wider">
                  {gatewayChannel === "va_bca" ? "88010" : "89020"}
                  {gatewaySession.order_id.replace(/\D/g, "").slice(-10)}
                </span>
              </div>
            )}

            {gatewayError && (
              <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <span className="font-semibold text-rose-300 block">
                    Pembayaran Gagal Diproses
                  </span>
                  <span>{gatewayError}</span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={gatewayConfirming}
                onClick={() => {
                  setGatewaySession(null);
                  setGatewayError(null);
                }}
                className="btn-secondary text-xs"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={gatewayConfirming}
                onClick={handleConfirmGateway}
                className="btn-primary text-xs px-5 py-2.5"
              >
                {gatewayConfirming ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                {gatewayConfirming
                  ? "Memproses Simulasi..."
                  : "Simulasikan Bayar & Konfirmasi"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RiwayatDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-12 text-center text-sm text-lumiere-muted">
          Memuat detail reservasi...
        </div>
      }
    >
      <ReservationDetailContent />
    </Suspense>
  );
}
