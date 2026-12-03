"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { reservationStep1Schema } from "@/lib/validation";
import {
  DAY_NAMES_ID,
  formatDateID,
  formatIDR,
  formatTimeShort,
  getEndTime,
  getTodayJakarta,
  timeToMinutes,
  translateDbError,
  getMenuItemImageUrl,
} from "@/lib/utils";
import type {
  DiningTable,
  MenuCategory,
  MenuItem,
  OperatingHour,
  Profile,
  RestaurantProfile,
} from "@/types/database";
import {
  Calendar,
  Clock,
  Users,
  UtensilsCrossed,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Plus,
  Minus,
  Sparkles,
  Info,
} from "lucide-react";
import RestaurantFloorPlan from "@/components/RestaurantFloorPlan";
import ScrollReveal from "@/components/ScrollReveal";
import {
  calculateBill,
  calculateVipServiceFee,
  DEFAULT_VIP_SERVICE_FEE,
} from "@/lib/utils/bill";
import {
  evaluateSeatSelection,
  getRequiredTableTierCapacity,
} from "@/lib/utils/availability";

const DURATION_OPTIONS = [30, 60, 90, 120, 150, 180, 210, 240];

export default function ReservasiPage() {
  const router = useRouter();
  const supabase = createClient();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [loadingInit, setLoadingInit] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Master data
  const [restaurant, setRestaurant] = useState<RestaurantProfile | null>(null);
  const [hours, setHours] = useState<OperatingHour[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menus, setMenus] = useState<MenuItem[]>([]);

  // Step 1 Form State
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [reservationDate, setReservationDate] = useState(getTodayJakarta());
  const [startTime, setStartTime] = useState("19:00");
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [guestCount, setGuestCount] = useState(2);
  const [guestCountInput, setGuestCountInput] = useState("2");

  // Step 2 Multi-Table State (kombinasi pas sesuai jumlah tamu)
  const [occupiedTableIds, setOccupiedTableIds] = useState<number[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [selectedTableIds, setSelectedTableIds] = useState<number[]>([]);

  // Step 3 Cart State: menu_item_id -> quantity
  const [cart, setCart] = useState<Record<number, number>>({});
  const [activeCategory, setActiveCategory] = useState<number | "all">("all");

  // Step 4 Notes
  const [notes, setNotes] = useState("");

  useEffect(() => {
    async function initData() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login?redirect=/reservasi");
        return;
      }

      const [profRes, restRes, hoursRes, tablesRes, catRes, menuRes] =
        await Promise.all([
          supabase.from("profiles").select("*").eq("id", user.id).single(),
          supabase.from("restaurant_profile").select("*").eq("id", 1).single(),
          supabase
            .from("operating_hours")
            .select("*")
            .order("day_of_week", { ascending: true }),
          supabase
            .from("dining_tables")
            .select("*")
            .eq("is_active", true)
            .order("code", { ascending: true }),
          supabase
            .from("menu_categories")
            .select("*")
            .order("sort_order", { ascending: true }),
          supabase
            .from("menu_items")
            .select("*, menu_categories(id, name, sort_order)")
            .order("id", { ascending: true }),
        ]);

      const profile = profRes.data as Profile | null;
      if (profile?.role !== "pelanggan") {
        setError(
          "Hanya akun pelanggan yang dapat membuat reservasi. Gunakan akun pelanggan."
        );
      }
      if (profile) {
        setContactName(profile.full_name || "");
        setContactPhone(profile.phone || "");
        setContactEmail(profile.email || user.email || "");
      }

      if (restRes.data) setRestaurant(restRes.data as RestaurantProfile);
      if (hoursRes.data) setHours(hoursRes.data as OperatingHour[]);
      if (tablesRes.data) setTables(tablesRes.data as DiningTable[]);
      if (catRes.data) setCategories(catRes.data as MenuCategory[]);
      if (menuRes.data) setMenus(menuRes.data as MenuItem[]);

      setLoadingInit(false);
    }

    initData();
  }, []);

  // Operating hours untuk tanggal yang dipilih
  const selectedDayOperatingHour = useMemo(() => {
    if (!reservationDate || hours.length === 0) return null;
    const d = new Date(`${reservationDate}T00:00:00`);
    const dow = d.getDay();
    return hours.find((h) => h.day_of_week === dow) || null;
  }, [reservationDate, hours]);

  // Validasi Step 1 -> Step 2
  const handleNextToStep2 = async () => {
    setError(null);
    const parsed = reservationStep1Schema.safeParse({
      contactName,
      contactPhone,
      contactEmail,
      reservationDate,
      startTime,
      durationMinutes,
      guestCount,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Periksa kembali data Anda.");
      return;
    }

    if (reservationDate < getTodayJakarta()) {
      setError("Tanggal reservasi tidak boleh di masa lalu.");
      return;
    }

    if (selectedDayOperatingHour) {
      if (selectedDayOperatingHour.is_closed) {
        setError("Restoran tutup pada hari yang dipilih. Silakan pilih tanggal lain.");
        return;
      }
      const openMin = timeToMinutes(selectedDayOperatingHour.open_time);
      const closeMin = timeToMinutes(selectedDayOperatingHour.close_time);
      const startMin = timeToMinutes(startTime);
      const endMin = startMin + durationMinutes;

      if (startMin < openMin || endMin > closeMin) {
        setError(
          `Waktu reservasi (${startTime} – ${getEndTime(
            startTime,
            durationMinutes
          )}) di luar jam operasional (${formatTimeShort(
            selectedDayOperatingHour.open_time
          )} – ${formatTimeShort(selectedDayOperatingHour.close_time)} WIB).`
        );
        return;
      }
    }

    setLoadingTables(true);
    try {
      const res = await fetch(
        `/api/availability?date=${encodeURIComponent(
          reservationDate
        )}&startTime=${encodeURIComponent(startTime)}&duration=${durationMinutes}`
      );
      const json = await res.json();
      const occ: number[] = json.occupiedTableIds || [];
      const activeTables = tables.filter((t) => t.is_active);
      const maxInitialTier = getRequiredTableTierCapacity(activeTables, guestCount);
      const selectablePool = activeTables.filter(
        (t) =>
          !occ.includes(t.id) &&
          (maxInitialTier === null || t.capacity <= maxInitialTier)
      );
      const selectableSeats = selectablePool.reduce(
        (sum, t) => sum + t.capacity,
        0
      );

      if (tables.length > 0 && guestCount > maxSeats) {
        setError(
          `Kapasitas total restoran hanya ${maxSeats} kursi, tidak cukup untuk ${guestCount} tamu.`
        );
        setLoadingTables(false);
        return;
      }

      if (tables.length > 0 && guestCount > selectableSeats) {
        const msg =
          maxInitialTier !== null && maxInitialTier <= 2
            ? `Semua meja berkapasitas ${maxInitialTier} bangku (untuk ${guestCount} tamu) sudah terpesan pada jam tersebut. Silakan pilih jam atau tanggal lain.`
            : `Kapasitas meja yang sesuai untuk ${guestCount} tamu pada jam tersebut tidak mencukupi (tersedia ${selectableSeats} kursi). Silakan pilih jam atau tanggal lain.`;
        setError(msg);
        setLoadingTables(false);
        return;
      }

      setOccupiedTableIds(occ);

      // Pastikan pilihan lama tetap valid pada jadwal & jumlah tamu terbaru
      setSelectedTableIds((prev) => {
        const validIds = prev.filter((id) => {
          if (occ.includes(id)) return false;
          const tbl = activeTables.find((t) => t.id === id);
          if (!tbl) return false;
          if (maxInitialTier !== null && tbl.capacity > maxInitialTier) return false;
          return true;
        });
        const evalRes = evaluateSeatSelection({
          guestCount,
          tables: activeTables,
          selectedTableIds: validIds,
          occupiedTableIds: occ,
        });
        if (evalRes.status === "excessive_tables") {
          return [];
        }
        return validIds;
      });
    } catch {
      setOccupiedTableIds([]);
    } finally {
      setLoadingTables(false);
    }

    setStep(2);
  };

  // Selected tables data & capacity calculations (multi-table sesuai jumlah tamu)
  const maxSeats = useMemo(
    () =>
      tables.filter((t) => t.is_active).reduce((sum, t) => sum + t.capacity, 0) ||
      50,
    [tables]
  );

  const matchingTierCapacity = useMemo(
    () => getRequiredTableTierCapacity(tables, guestCount),
    [tables, guestCount]
  );

  const selectedTables = useMemo(
    () => tables.filter((t) => selectedTableIds.includes(t.id)),
    [tables, selectedTableIds]
  );

  // Kapasitas terpenuhi: total kursi meja terpilih >= guestCount
  const totalSelectedCapacity = useMemo(
    () => selectedTables.reduce((sum, t) => sum + t.capacity, 0),
    [selectedTables]
  );
  const isCapacityMet =
    selectedTables.length > 0 && totalSelectedCapacity >= guestCount;

  // Hitungan subtotal, pajak, biaya layanan VIP, total, dan DP
  const minOrderAmount = Number(restaurant?.min_order_amount ?? 300000);
  const taxPct = Number(restaurant?.tax_percentage ?? 10);
  const dpPct = Number(restaurant?.dp_percentage ?? 50);
  const vipFeePerTable = Number(
    restaurant?.vip_service_fee ?? DEFAULT_VIP_SERVICE_FEE
  );
  const vipServiceFee = useMemo(
    () => calculateVipServiceFee(selectedTables, vipFeePerTable),
    [selectedTables, vipFeePerTable]
  );

  const cartItemsList = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([idStr, qty]) => {
        const menu = menus.find((m) => m.id === Number(idStr));
        return menu ? { menu, quantity: qty, subtotal: menu.price * qty } : null;
      })
      .filter((x): x is { menu: MenuItem; quantity: number; subtotal: number } =>
        Boolean(x)
      );
  }, [cart, menus]);

  const subtotal = useMemo(
    () => cartItemsList.reduce((acc, item) => acc + item.subtotal, 0),
    [cartItemsList]
  );
  const bill = useMemo(
    () => calculateBill(subtotal, taxPct, dpPct, vipServiceFee),
    [subtotal, taxPct, dpPct, vipServiceFee]
  );
  const taxAmount = bill.tax_amount;
  const totalAmount = bill.total_amount;
  const dpAmount = bill.dp_amount;
  const shortfall = Math.max(0, minOrderAmount - subtotal);

  const updateCartQty = (menuId: number, delta: number) => {
    setCart((prev) => {
      const current = prev[menuId] || 0;
      const next = Math.max(0, Math.min(99, current + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[menuId];
      else copy[menuId] = next;
      return copy;
    });
  };

  // Multi-select pintar: klik untuk pilih/batal, cegah tambah jika kapasitas sudah cukup/mubazir
  const handleToggleTable = (tableId: number) => {
    setError(null);
    setSelectedTableIds((prev) => {
      if (prev.includes(tableId)) {
        return prev.filter((id) => id !== tableId);
      }
      const nextIds = [...prev, tableId];
      const evalRes = evaluateSeatSelection({
        guestCount,
        tables: tables.filter((t) => t.is_active),
        selectedTableIds: nextIds,
        occupiedTableIds,
      });
      if (evalRes.status === "excessive_tables") {
        return prev;
      }
      return nextIds;
    });
  };

  const handleSubmitReservation = async () => {
    if (
      selectedTableIds.length === 0 ||
      !isCapacityMet ||
      shortfall > 0 ||
      cartItemsList.length === 0
    ) {
      return;
    }
    setSubmitting(true);
    setError(null);

    const payloadItems = cartItemsList.map((ci) => ({
      menu_item_id: ci.menu.id,
      quantity: ci.quantity,
    }));

    const { data, error: rpcError } = await supabase.rpc("create_reservation", {
      p_contact_name: contactName.trim(),
      p_contact_phone: contactPhone.trim(),
      p_contact_email: contactEmail.trim(),
      p_reservation_date: reservationDate,
      p_start_time: startTime,
      p_duration_minutes: durationMinutes,
      p_guest_count: guestCount,
      p_table_ids: selectedTableIds,
      p_items: payloadItems,
      p_notes: notes.trim() || null,
    });

    if (rpcError || !data) {
      setError(translateDbError(rpcError));
      setSubmitting(false);
      return;
    }

    router.push(`/riwayat/${data.id}?created=1`);
  };

  const filteredMenus = useMemo(() => {
    if (activeCategory === "all") return menus;
    return menus.filter((m) => m.category_id === activeCategory);
  }, [menus, activeCategory]);

  if (loadingInit) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 space-y-4">
        <div className="glass-card h-20 animate-pulse" />
        <div className="glass-card h-96 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Editorial Reservation Header */}
      <ScrollReveal direction="up" delayMs={40} once>
      <div className="relative rounded-3xl p-6 sm:p-8 bg-gradient-to-br from-[#09251F] via-[#071F1A] to-[#04120F] border border-[#C8A96A]/30 shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#071F1A] border border-[#C8A96A]/35 text-[#C8A96A] text-xs font-serif uppercase tracking-[0.25em]">
            <span>✦ Self-Service Reservation · Est. MMXXVI</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#F7F6F1]">
            Table Reservation & Curated Menu
          </h1>
          <p className="text-xs sm:text-sm text-[#A2B8AF] font-light max-w-2xl leading-relaxed">
            Select your preferred dining date, choose your table location with our interactive 2D floor plan,
            and pre-order appetizers and signature main courses prior to your arrival.
          </p>
        </div>
      </div>
      </ScrollReveal>

      {/* Stepper with Luxury Styling */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { num: 1, stepLabel: "Step I", title: "Date & Guests", sub: "Schedule & Contact" },
          { num: 2, stepLabel: "Step II", title: "Choose Table", sub: "Cinema-style Seating" },
          { num: 3, stepLabel: "Step III", title: "Select Menu", sub: "Course Pre-Order" },
          { num: 4, stepLabel: "Step IV", title: "Confirmation", sub: "Review & Submit" },
        ].map((s) => {
          const active = step === s.num;
          const done = step > s.num;
          return (
            <div
              key={s.num}
              className={`p-3.5 rounded-2xl border transition-all duration-300 ${
                active
                  ? "bg-[#C8A96A] text-[#071F1A] border-[#C8A96A] shadow-xl shadow-[#C8A96A]/25"
                  : done
                  ? "bg-[#09251F] border-emerald-500/40 text-emerald-300"
                  : "bg-[#051511]/90 border-[#E6F0E9]/10 text-[#A2B8AF]"
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-[10px] font-serif uppercase tracking-widest ${
                    active ? "text-[#071F1A]/80 font-bold" : "text-[#C8A96A]"
                  }`}
                >
                  {s.stepLabel}
                </span>
                {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
              </div>
              <div className="text-xs sm:text-sm font-serif font-bold truncate mt-1">
                {s.title}
              </div>
              <div
                className={`text-[10px] truncate ${
                  active ? "text-[#071F1A]/80" : "text-[#A2B8AF]/70"
                }`}
              >
                {s.sub}
              </div>
            </div>
          );
        })}
      </div>

      {/* Error Alert */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-start gap-3 animate-page-enter">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-semibold">Perhatian:</span>
            <p className="text-xs sm:text-sm text-rose-200/90">{error}</p>
          </div>
        </div>
      )}

      {/* STEP 1: JADWAL & KONTAK */}
      {step === 1 && (
        <div className="glass-card p-6 sm:p-8 space-y-6 animate-page-enter">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-lumiere-gold/15 text-lumiere-gold border border-lumiere-gold/30">
              Langkah 1
            </span>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-lumiere-cream">
              Informasi Pemesan & Jadwal
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Nama Lengkap Pemesan *
              </label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="mis. Budi Santoso"
                className="input-dark"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Nomor WhatsApp / Telepon *
              </label>
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="mis. 081234567890"
                className="input-dark"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Alamat Email *
              </label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="nama@email.com"
                className="input-dark"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="min-w-0">
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Tanggal Reservasi *
              </label>
              <input
                type="date"
                min={getTodayJakarta()}
                value={reservationDate}
                onChange={(e) => setReservationDate(e.target.value)}
                className="input-dark w-full min-w-0"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Jam Mulai (WIB) *
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="input-dark w-full min-w-0"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Durasi Kunjungan *
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="input-dark w-full min-w-0"
              >
                {DURATION_OPTIONS.map((d) => (
                  <option key={d} value={d} className="bg-obsidian-900">
                    {d} Menit ({d / 60} Jam)
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
                Jumlah Pengunjung * (Maks. {maxSeats} Kursi)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Kurangi jumlah pengunjung"
                  disabled={guestCount <= 1}
                  onClick={() => {
                    const next = Math.max(1, guestCount - 1);
                    setGuestCount(next);
                    setGuestCountInput(String(next));
                  }}
                  className="w-11 h-12 shrink-0 rounded-2xl bg-[#051511]/90 border border-[#C8A96A]/25 hover:border-[#C8A96A] text-[#F7F6F1] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition active:scale-95"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="Jumlah Pengunjung"
                  value={guestCountInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "");
                    if (digits === "") {
                      setGuestCountInput("");
                      return;
                    }
                    const parsedNum = parseInt(digits, 10);
                    const clamped = Math.min(maxSeats, parsedNum);
                    setGuestCountInput(String(clamped));
                    if (clamped >= 1) {
                      setGuestCount(clamped);
                    }
                  }}
                  onBlur={() => {
                    const parsedNum = parseInt(guestCountInput, 10);
                    const valid = Number.isNaN(parsedNum)
                      ? 1
                      : Math.max(1, Math.min(maxSeats, parsedNum));
                    setGuestCount(valid);
                    setGuestCountInput(String(valid));
                  }}
                  className="input-dark text-center font-semibold min-w-0 flex-1"
                />
                <button
                  type="button"
                  aria-label="Tambah jumlah pengunjung"
                  disabled={guestCount >= maxSeats}
                  onClick={() => {
                    const next = Math.min(maxSeats, guestCount + 1);
                    setGuestCount(next);
                    setGuestCountInput(String(next));
                  }}
                  className="w-11 h-12 shrink-0 rounded-2xl bg-[#051511]/90 border border-[#C8A96A]/25 hover:border-[#C8A96A] text-[#F7F6F1] flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {matchingTierCapacity !== null && (
                <p className="text-[11px] text-lumiere-gold/90 mt-1.5">
                  {matchingTierCapacity <= 2
                    ? `Hanya dapat memilih meja kapasitas ${matchingTierCapacity} bangku.`
                    : `Bisa 1 meja ${matchingTierCapacity} bangku atau kombinasi meja kecil yang pas.`}
                </p>
              )}
            </div>
          </div>

          {selectedDayOperatingHour && (
            <div className="p-3.5 rounded-xl bg-obsidian-900 border border-white/10 text-xs text-lumiere-muted flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-lumiere-gold shrink-0" />
              <span>
                Jam operasional hari{" "}
                <strong className="text-lumiere-cream">
                  {DAY_NAMES_ID[selectedDayOperatingHour.day_of_week]}
                </strong>
                :{" "}
                {selectedDayOperatingHour.is_closed ? (
                  <span className="text-rose-400 font-semibold">Tutup</span>
                ) : (
                  <span className="text-lumiere-gold font-semibold">
                    {formatTimeShort(selectedDayOperatingHour.open_time)} –{" "}
                    {formatTimeShort(selectedDayOperatingHour.close_time)} WIB
                  </span>
                )}
                . Estimasi selesai:{" "}
                <strong className="text-lumiere-cream">
                  {getEndTime(startTime, durationMinutes)} WIB
                </strong>
                .
              </span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleNextToStep2}
              disabled={loadingTables}
              className="btn-primary"
            >
              {loadingTables ? "Mengecek Meja..." : "Lanjut Pilih Meja"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: PILIH MEJA (DENAH RESTORAN - BIOSKOP STYLE MULTI-TABLE) */}
      {step === 2 && (
        <div className="glass-card p-6 sm:p-8 space-y-6 animate-page-enter">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-lumiere-gold/15 text-lumiere-gold border border-lumiere-gold/30">
                  Denah Interaktif
                </span>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-lumiere-cream">
                  2. Pilih Meja & Kursi
                </h2>
              </div>
              <p className="text-xs text-lumiere-muted mt-1">
                {formatDateID(reservationDate)} · {startTime} –{" "}
                {getEndTime(startTime, durationMinutes)} WIB ·{" "}
                <strong className="text-lumiere-gold">{guestCount} Pengunjung</strong>
              </p>
            </div>

            {loadingTables && (
              <span className="text-xs text-lumiere-gold animate-pulse">
                Memperbarui ketersediaan meja...
              </span>
            )}
          </div>

          <RestaurantFloorPlan
            tables={tables}
            selectedTableIds={selectedTableIds}
            occupiedTableIds={occupiedTableIds}
            guestCount={guestCount}
            vipFeePerTable={vipFeePerTable}
            onToggleTable={handleToggleTable}
            onContinue={() => {
              if (selectedTableIds.length === 0 || !isCapacityMet) {
                return;
              }
              setError(null);
              setStep(3);
            }}
          />

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="btn-secondary w-full sm:w-auto justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali ke Jadwal
            </button>
            <button
              type="button"
              disabled={selectedTableIds.length === 0 || !isCapacityMet}
              onClick={() => {
                setError(null);
                setStep(3);
              }}
              className="btn-primary w-full sm:w-auto justify-center"
            >
              {selectedTables.length > 0
                ? `Lanjut Pilih Menu (Meja ${selectedTables
                    .map((t) => t.code)
                    .join(", ")})`
                : "Lanjut Pilih Menu"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: PILIH MENU */}
      {step === 3 && (
        <div className="space-y-6 animate-page-enter">
          <div className="glass-card p-6 sm:p-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-lumiere-gold/15 text-lumiere-gold border border-lumiere-gold/30">
                    Langkah 3
                  </span>
                  <h2 className="font-serif text-xl sm:text-2xl font-bold text-lumiere-cream">
                    Pre-Order Menu
                  </h2>
                </div>
                <p className="text-xs text-lumiere-muted mt-1">
                  Pilih menu minimal{" "}
                  <strong className="text-lumiere-gold">
                    {formatIDR(minOrderAmount)}
                  </strong>{" "}
                  sebagai syarat reservasi. Menu akan langsung disiapkan saat Anda check-in.
                </p>
              </div>

              {/* Status Minimal Order Bar */}
              <div className="p-3 rounded-2xl bg-obsidian-900 border border-white/10 text-right min-w-[200px]">
                <div className="text-[11px] text-lumiere-muted">Subtotal Menu</div>
                <div className="text-lg font-bold text-lumiere-gold font-serif">
                  {formatIDR(subtotal)}
                </div>
                {shortfall > 0 ? (
                  <div className="text-[10px] text-amber-400 font-medium">
                    Kurang {formatIDR(shortfall)} dari minimal
                  </div>
                ) : (
                  <div className="text-[10px] text-emerald-400 font-medium flex items-center justify-end gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Minimal Terpenuhi
                  </div>
                )}
              </div>
            </div>

            {/* Filter Kategori */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`px-3 py-1.5 rounded-xl text-xs font-serif transition ${
                  activeCategory === "all"
                    ? "bg-lumiere-gold text-obsidian-950 font-bold"
                    : "bg-obsidian-900 text-lumiere-muted hover:text-lumiere-cream border border-white/10"
                }`}
              >
                Semua Kategori ({menus.length})
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCategory(c.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-serif whitespace-nowrap transition ${
                    activeCategory === c.id
                      ? "bg-lumiere-gold text-obsidian-950 font-bold"
                      : "bg-obsidian-900 text-lumiere-muted hover:text-lumiere-cream border border-white/10"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          {/* Grid Menu Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredMenus.map((menu) => {
              const qty = cart[menu.id] || 0;
              const imgUrl = getMenuItemImageUrl(menu.photo_path, menu.name);

              return (
                <div
                  key={menu.id}
                  className="glass-card overflow-hidden flex flex-col justify-between group hover:border-lumiere-gold/40 transition duration-300"
                >
                  <div className="relative h-44 w-full overflow-hidden bg-obsidian-950">
                    <img
                      src={imgUrl}
                      alt={menu.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-obsidian-950 via-transparent to-transparent opacity-80" />
                    <span className="absolute bottom-2 left-3 px-2 py-0.5 rounded text-[10px] font-medium bg-obsidian-950/80 backdrop-blur-md text-lumiere-gold border border-lumiere-gold/30">
                      {menu.menu_categories?.name || "Menu"}
                    </span>
                  </div>

                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="font-serif font-bold text-sm text-lumiere-cream line-clamp-1">
                        {menu.name}
                      </h3>
                      {menu.description && (
                        <p className="text-xs text-lumiere-muted mt-1 line-clamp-2">
                          {menu.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                      <span className="font-serif font-bold text-sm text-lumiere-gold">
                        {formatIDR(menu.price)}
                      </span>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateCartQty(menu.id, 1)}
                          className="px-3 py-1.5 rounded-xl bg-lumiere-gold/15 text-lumiere-gold border border-lumiere-gold/30 text-xs font-semibold hover:bg-lumiere-gold hover:text-obsidian-950 transition flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Tambah
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 bg-obsidian-900 border border-lumiere-gold/40 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => updateCartQty(menu.id, -1)}
                            className="w-6 h-6 rounded-lg bg-white/10 hover:bg-rose-500/20 text-lumiere-cream flex items-center justify-center transition"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-bold w-5 text-center text-lumiere-gold">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(menu.id, 1)}
                            className="w-6 h-6 rounded-lg bg-lumiere-gold text-obsidian-950 flex items-center justify-center font-bold hover:brightness-110 transition"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Bar Floating Cart */}
          <div className="glass-card p-5 sticky bottom-4 z-30 shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-4 border-lumiere-gold/40 backdrop-blur-xl">
            <div className="flex items-center gap-4 w-full sm:w-auto">
              <div className="w-12 h-12 rounded-2xl bg-lumiere-gold/20 border border-lumiere-gold/40 flex items-center justify-center text-lumiere-gold shrink-0">
                <UtensilsCrossed className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs text-lumiere-muted">
                  {cartItemsList.length} Menu Terpilih · Subtotal
                </div>
                <div className="text-xl font-serif font-bold text-lumiere-cream">
                  {formatIDR(subtotal)}
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="btn-secondary whitespace-nowrap w-full sm:w-auto justify-center"
              >
                <ArrowLeft className="w-4 h-4" />
                Ganti Meja
              </button>
              <button
                type="button"
                disabled={shortfall > 0 || cartItemsList.length === 0}
                onClick={() => {
                  setError(null);
                  setStep(4);
                }}
                className={`btn-primary whitespace-nowrap w-full sm:w-auto justify-center ${
                  shortfall > 0 || cartItemsList.length === 0
                    ? "opacity-50 cursor-not-allowed pointer-events-none"
                    : ""
                }`}
              >
                Lanjut ke Konfirmasi
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: KONFIRMASI AKHIR */}
      {step === 4 && selectedTables.length > 0 && (
        <div className="glass-card p-6 sm:p-8 space-y-6 animate-page-enter">
          <h2 className="font-serif text-xl font-bold text-lumiere-cream">
            4. Konfirmasi & Buat Reservasi
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-obsidian-900 border border-white/10 space-y-3 text-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-lumiere-gold">
                Detail Jadwal & Meja
              </h3>
              <div className="flex justify-between">
                <span className="text-lumiere-muted">Nama Pemesan</span>
                <span className="font-medium">{contactName}</span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-lumiere-muted">Telepon / Email</span>
                <span className="font-medium text-right break-all">
                  {contactPhone} · {contactEmail}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-lumiere-muted">Tanggal</span>
                <span className="font-medium">
                  {formatDateID(reservationDate)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-lumiere-muted">Waktu & Durasi</span>
                <span className="font-medium">
                  {startTime} – {getEndTime(startTime, durationMinutes)} WIB (
                  {durationMinutes} mnt)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-lumiere-muted">Meja & Kapasitas</span>
                <span className="font-bold text-lumiere-gold">
                  Meja {selectedTables.map((t) => t.code).join(", ")} · {guestCount}/
                  {totalSelectedCapacity} Tamu
                </span>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-obsidian-900 border border-white/10 space-y-3 text-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-lumiere-gold">
                Rincian Tagihan
              </h3>
              <div className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
                {cartItemsList.map(({ menu, quantity, subtotal: sub }) => (
                  <div key={menu.id} className="flex justify-between">
                    <span>
                      {quantity}× {menu.name}
                    </span>
                    <span className="text-lumiere-muted">{formatIDR(sub)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-white/10 pt-2 space-y-1 text-xs">
                <div className="flex justify-between text-lumiere-muted">
                  <span>Subtotal</span>
                  <span>{formatIDR(subtotal)}</span>
                </div>
                <div className="flex justify-between text-lumiere-muted">
                  <span>Pajak ({taxPct}%)</span>
                  <span>{formatIDR(taxAmount)}</span>
                </div>
                {vipServiceFee > 0 && (
                  <div className="flex justify-between text-amber-300">
                    <span>Biaya Layanan Kursi VIP</span>
                    <span>{formatIDR(vipServiceFee)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-lumiere-cream pt-1">
                  <span>Total Tagihan</span>
                  <span className="text-lumiere-gold">
                    {formatIDR(totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300">
                  <span>DP Wajib ({dpPct}%)</span>
                  <span>{formatIDR(dpAmount)}</span>
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-lumiere-muted mb-1.5">
              Catatan Tambahan (Opsional — mis. alergi makanan, kursi bayi, ulang tahun)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tulis catatan khusus untuk staf kami..."
              className="input-dark"
            />
          </div>

          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              <strong>Reservasi Mandiri Instan:</strong> Tagihan Anda langsung terbit
              dengan status <strong>Menunggu Pembayaran</strong>. Setelah reservasi dibuat,
              segera lakukan pembayaran DP (50%) atau bayar penuh dan unggah bukti transfer/QRIS
              agar meja Anda terkunci resmi di sistem.
            </span>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              disabled={submitting}
              className="btn-secondary w-full sm:w-auto justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali ke Menu
            </button>
            <button
              type="button"
              onClick={handleSubmitReservation}
              disabled={submitting}
              className="btn-primary px-7 py-3 w-full sm:w-auto justify-center"
            >
              <Sparkles className="w-4 h-4" />
              {submitting ? "Memproses Reservasi..." : "Buat Reservasi & Lanjut Pembayaran"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
