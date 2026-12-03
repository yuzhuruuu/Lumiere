"use client";

import React, { useState } from "react";
import type { DiningTable } from "@/types/database";
import {
  calculateVipServiceFee,
  DEFAULT_VIP_SERVICE_FEE,
} from "@/lib/utils/bill";
import {
  getFloorPlanTableState,
  getRequiredTableTierCapacity,
} from "@/lib/utils/availability";
import { formatIDR } from "@/lib/utils";
import {
  Users,
  Check,
  Lock,
  AlertTriangle,
  Sparkles,
  Wine,
  Info,
  Layers,
  LayoutGrid,
  Compass,
  X,
} from "lucide-react";

interface RestaurantFloorPlanProps {
  tables: DiningTable[];
  /** @deprecated gunakan selectedTableId untuk single-select */
  selectedTableIds?: number[];
  selectedTableId?: number | null;
  occupiedTableIds: number[];
  guestCount: number;
  vipFeePerTable?: number;
  /** @deprecated gunakan onSelectTable untuk single-select */
  onToggleTable?: (tableId: number) => void;
  onSelectTable?: (tableId: number) => void;
  onContinue?: () => void;
}

export default function RestaurantFloorPlan({
  tables,
  selectedTableIds,
  selectedTableId: selectedTableIdProp,
  occupiedTableIds,
  guestCount,
  vipFeePerTable = DEFAULT_VIP_SERVICE_FEE,
  onToggleTable,
  onSelectTable,
  onContinue,
}: RestaurantFloorPlanProps) {
  const [activeAreaFilter, setActiveAreaFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"floorplan" | "grid">("floorplan");

  // Normalize: single-select mode takes priority; fallback to legacy multi-select
  const isSingleSelectMode = !selectedTableIds && onSelectTable !== undefined;
  const currentSelectedId: number | null = isSingleSelectMode
    ? (selectedTableIdProp ?? null)
    : null;
  const currentSelectedIds: number[] = isSingleSelectMode
    ? (currentSelectedId !== null ? [currentSelectedId] : [])
    : (selectedTableIds ?? (selectedTableIdProp ? [selectedTableIdProp] : []));

  /**
   * Aturan pemilihan meja:
   * - Berdasarkan jumlah tamu (misal: 2 tamu -> hanya meja 2 bangku; 4 tamu -> 1 meja 4 bangku
   *   atau kombinasi 2 meja 2 bangku = 4 bangku).
   * - Meja yang melebihi kebutuhan sisa tamu tetap dinonaktifkan (isTooLarge),
   *   dan tidak dapat menambah meja lagi setelah total kursi >= jumlah tamu (isBlocked).
   */
  const activeTables = tables.filter((t) => t.is_active !== false);
  const allowedCapacity = getRequiredTableTierCapacity(activeTables, guestCount);
  const selectablePool = activeTables.filter(
    (t) =>
      !occupiedTableIds.includes(t.id) &&
      (allowedCapacity === null || t.capacity <= allowedCapacity)
  );
  const selectablePoolSeats = selectablePool.reduce(
    (sum, t) => sum + Number(t.capacity || 0),
    0
  );
  const isTierFull = guestCount > selectablePoolSeats;

  const getTableState = (tbl: DiningTable) =>
    getFloorPlanTableState({
      table: tbl,
      tables: activeTables,
      selectedTableIds: currentSelectedIds,
      occupiedTableIds,
      guestCount,
      singleSelect: isSingleSelectMode,
    });

  const handleTableClick = (tableId: number) => {
    if (onSelectTable) {
      onSelectTable(tableId);
    } else if (onToggleTable) {
      onToggleTable(tableId);
    }
  };

  // Filter area
  const areas = Array.from(
    new Set(tables.map((t) => t.area || "Indoor").filter(Boolean))
  );

  const selectedTables = tables.filter((t) => currentSelectedIds.includes(t.id));
  // Single-select: kapasitas terpenuhi jika meja yang dipilih >= guestCount
  // Multi-select (legacy): kapasitas gabungan >= guestCount
  const totalCapacity = selectedTables.reduce((s, t) => s + t.capacity, 0);
  const capacityMet = isSingleSelectMode
    ? (currentSelectedId !== null && (tables.find((t) => t.id === currentSelectedId)?.capacity ?? 0) >= guestCount)
    : totalCapacity >= guestCount;
  const vipServiceFee = calculateVipServiceFee(selectedTables, vipFeePerTable);

  // Classification by area
  const vipTables = tables.filter(
    (t) => (t.area || "").toLowerCase() === "vip"
  );
  const indoorTables = tables.filter(
    (t) =>
      (t.area || "").toLowerCase() === "indoor" ||
      (!t.area && !vipTables.includes(t))
  );
  const outdoorTables = tables.filter(
    (t) => (t.area || "").toLowerCase() === "outdoor"
  );
  const otherTables = tables.filter(
    (t) =>
      !vipTables.includes(t) &&
      !indoorTables.includes(t) &&
      !outdoorTables.includes(t)
  );

  const indoorCoupleTables = indoorTables.filter((t) => t.capacity <= 2);
  const indoorFamilyTables = indoorTables.filter((t) => t.capacity > 2);

  return (
    <div className="space-y-6">
      {/* HEADER CONTROL & LEGEND */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-2xl bg-obsidian-900/80 border border-white/10 backdrop-blur-md">
        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
          <span className="text-lumiere-muted font-medium flex items-center gap-1.5 mr-1 font-serif">
            <Compass className="w-3.5 h-3.5 text-lumiere-gold" />
            Legend:
          </span>
          {/* Available */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-obsidian-800 border border-white/30 inline-block shadow-sm" />
            <span className="text-lumiere-cream">Available</span>
          </div>
          {/* Suggested */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-emerald-500/30 border border-emerald-400 inline-block shadow-sm" />
            <span className="text-emerald-300">Recommended</span>
          </div>
          {/* Selected */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-lumiere-gold border border-amber-300 inline-block shadow-sm shadow-lumiere-gold/50" />
            <span className="text-lumiere-gold font-semibold">Selected</span>
          </div>
          {/* Insufficient */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-amber-950/60 border border-amber-700/60 inline-block" />
            <span className="text-amber-400">Too Small</span>
          </div>
          {/* Larger than current tier */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-zinc-800/70 border border-zinc-600/70 inline-block" />
            <span className="text-zinc-300">Too Large</span>
          </div>
          {/* Reserved */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-rose-950/80 border border-rose-800/80 inline-block" />
            <span className="text-rose-400">Reserved</span>
          </div>
        </div>

        {/* View Mode Toggle & Filter Area */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Area Filter Buttons */}
          <div className="flex items-center bg-obsidian-950 p-1 rounded-xl border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => setActiveAreaFilter("ALL")}
              className={`px-2.5 py-1 rounded-lg transition font-medium ${
                activeAreaFilter === "ALL"
                  ? "bg-lumiere-gold text-obsidian-950 font-bold"
                  : "text-lumiere-muted hover:text-lumiere-cream"
              }`}
            >
              All Areas
            </button>
            {areas.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setActiveAreaFilter(a)}
                className={`px-2.5 py-1 rounded-lg transition font-medium ${
                  activeAreaFilter === a
                    ? "bg-lumiere-gold text-obsidian-950 font-bold"
                    : "text-lumiere-muted hover:text-lumiere-cream"
                }`}
              >
                {a}
              </button>
            ))}
          </div>

          {/* Toggle Denah vs Grid */}
          <div className="flex items-center bg-obsidian-950 p-1 rounded-xl border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("floorplan")}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition font-medium ${
                viewMode === "floorplan"
                  ? "bg-white/15 text-lumiere-cream"
                  : "text-lumiere-muted hover:text-lumiere-cream"
              }`}
              title="Interactive Floor Plan"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Floor Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition font-medium ${
                viewMode === "grid"
                  ? "bg-white/15 text-lumiere-cream"
                  : "text-lumiere-muted hover:text-lumiere-cream"
              }`}
              title="Grid View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Grid</span>
            </button>
          </div>
        </div>
      </div>

      {/* VIEW 1: DENAH RESTORAN ARSITEKTURAL REAL-LIFE (UNIFIED CONTINUOUS BLUEPRINT FLOOR PLAN) */}
      {viewMode === "floorplan" ? (
        <div className="space-y-2">
          <p className="md:hidden text-[11px] text-lumiere-muted text-center">
            💡 Geser denah ke kanan/kiri untuk melihat seluruh ruangan, atau tekan{" "}
            <strong className="text-lumiere-gold">Grid</strong> di atas untuk tampilan HP lebih ringkas.
          </p>
        <div className="relative rounded-3xl bg-[#03120E] border-4 border-[#C8A96A]/40 p-4 sm:p-8 overflow-x-auto shadow-2xl">
          {/* Subtle Terrazzo/Wood Flooring Grid */}
          <div
            className="absolute inset-0 opacity-[0.03] pointer-events-none"
            style={{
              backgroundImage: `radial-gradient(circle, #C8A96A 1.5px, transparent 1.5px)`,
              backgroundSize: "28px 28px",
            }}
          />

          <div className="min-w-[860px] max-w-5xl mx-auto relative z-10 border-2 border-[#C8A96A]/30 rounded-2xl bg-[#051713]/90 shadow-inner overflow-hidden">
            {/* ========================================================= */}
            {/* 1. WALL TOP: DINDING DEPAN DENGAN PINTU MASUK & BAR LOUNGE */}
            {/* ========================================================= */}
            <div className="border-b-2 border-[#C8A96A]/30 bg-[#07241E]/95 p-4 grid grid-cols-12 gap-4 items-center">
              {/* KIRI ATAS: WINE CELLAR / ENOTECA (DALAM SATU DINDING) */}
              <div className="col-span-3 border-r-2 border-[#C8A96A]/20 pr-4 flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#09251F] border border-[#C8A96A]/40 flex items-center justify-center text-[#C8A96A] shrink-0">
                  <Wine className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs font-serif font-bold text-[#C8A96A] block">Cantina Enoteca</span>
                  <span className="text-[9.5px] text-[#A2B8AF]">80+ Koleksi Vintage Wine</span>
                </div>
              </div>

              {/* TENGAH ATAS: THE GRAND COCKTAIL & APERITIVO BAR */}
              <div className="col-span-6 flex items-center justify-center gap-4 text-center">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#C8A96A] animate-pulse" />
                  <span className="text-xs font-serif font-bold tracking-[0.2em] text-[#F7F6F1] uppercase">
                    🍸 The Grand Cocktail Bar & Lounge 🍸
                  </span>
                </div>
                <span className="text-[10px] text-[#C8A96A] font-serif border border-[#C8A96A]/30 px-2 py-0.5 rounded-full bg-[#041410]">
                  Grand Piano Stage
                </span>
              </div>

              {/* KANAN ATAS: GAMBAR PINTU MASUK UTAMA REAL-LIFE */}
              <div className="col-span-3 border-l-2 border-[#C8A96A]/20 pl-4 flex items-center justify-end">
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <span className="text-[9px] font-mono uppercase tracking-wider text-emerald-400 block">
                      MAIN ENTRANCE
                    </span>
                    <span className="text-[10px] text-[#F7F6F1] font-serif font-semibold">
                      Pintu Masuk Depan
                    </span>
                  </div>
                  <ArchitecturalDoorSwing direction="double" label="" className="scale-90" />
                </div>
              </div>
            </div>

            {/* ========================================================= */}
            {/* 2. MAIN FLOOR AREA (RUANG TENGAH NYAMBUNG UTUH)          */}
            {/* ========================================================= */}
            <div className="grid grid-cols-12 min-h-[440px]">
              {/* SISI KIRI: DERETAN JENDELA KACA CITYLIGHT (WINDOW BAY) */}
              <div className="col-span-4 border-r-2 border-[#C8A96A]/30 p-4 relative flex flex-col justify-between bg-gradient-to-r from-cyan-950/20 to-transparent">
                {/* Dinding Kaca Full Panjang Menghadap Luar/Citylight */}
                <div className="absolute top-0 bottom-0 left-0 w-2.5 bg-gradient-to-b from-cyan-400 via-cyan-300 to-cyan-500 shadow-[0_0_15px_rgba(34,211,238,0.4)]" />

                <div className="pl-3 pb-2 border-b border-[#C8A96A]/15">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-serif font-bold text-cyan-200 uppercase tracking-wider">
                      🪟 Jendela Luar / Citylight
                    </span>
                    <span className="text-[9px] font-mono text-cyan-400 bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-500/30">
                      SKYLINE VIEW
                    </span>
                  </div>
                  <span className="text-[9.5px] text-[#A2B8AF] block mt-0.5 font-light">
                    Meja Intim Berdua (T01 - T06) menghadap panorama malam
                  </span>
                </div>

                {/* Meja 2 Pax Deretan Jendela */}
                <div className="grid grid-cols-2 gap-y-6 gap-x-3 py-4 pl-3">
                  {indoorCoupleTables.map((tbl) => {
                    const ts = getTableState(tbl);
                    return (
                    <div key={tbl.id} className="flex flex-col items-center">
                      <TableItem
                        table={tbl}
                        isSelected={ts.isSelected}
                        isOccupied={ts.isOccupied}
                        isInsufficient={ts.isInsufficient}
                        isTooLarge={ts.isTooLarge}
                        isBlocked={ts.isBlocked}
                        isSuggested={ts.isSuggested}
                        onSelect={() => !ts.disabled && handleTableClick(tbl.id)}
                      />
                      <span className="text-[9px] text-[#C8A96A] font-serif mt-1">Window Seat</span>
                    </div>
                    );
                  })}
                </div>

                <div className="pl-3 pt-2 border-t border-[#C8A96A]/15 text-center">
                  <span className="text-[9.5px] text-[#A2B8AF] italic">
                    ✨ Posisi favorit untuk pasangan & dinner romantis
                  </span>
                </div>
              </div>

              {/* SISI KANAN: RUANG UTAMA (SALA PRINCIPALE - GROUP DINING) */}
              <div className="col-span-8 p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-[#C8A96A]/15">
                    <div>
                      <span className="text-xs font-serif font-bold text-[#F7F6F1] uppercase tracking-wider block">
                        Sala Principale (Aula Makan Utama)
                      </span>
                      <span className="text-[10px] text-[#A2B8AF] font-light">
                        Pusat restoran dengan suasana mewah dan pelayanan meja langsung
                      </span>
                    </div>
                    <span className="text-[9.5px] font-serif text-[#C8A96A] border border-[#C8A96A]/30 px-2 py-0.5 rounded-full bg-[#07241E]">
                      Family Dining (4 Pax)
                    </span>
                  </div>

                  {/* Meja Keluarga 4 Pax di Aula Tengah (T07 - T12) */}
                  <div className="grid grid-cols-3 gap-y-7 gap-x-4 py-6">
                    {indoorFamilyTables.map((tbl) => {
                      const ts = getTableState(tbl);
                      return (
                      <div key={tbl.id} className="flex flex-col items-center">
                        <TableItem
                          table={tbl}
                          isSelected={ts.isSelected}
                          isOccupied={ts.isOccupied}
                          isInsufficient={ts.isInsufficient}
                          isTooLarge={ts.isTooLarge}
                          isBlocked={ts.isBlocked}
                          isSuggested={ts.isSuggested}
                          onSelect={() => !ts.disabled && handleTableClick(tbl.id)}
                        />
                        <span className="text-[9px] text-[#A2B8AF] font-serif mt-1">Center Court</span>
                      </div>
                      );
                    })}
                  </div>
                </div>

                {/* Koridor & Pintu Dapur Chef Terintegrasi */}
                <div className="pt-3 border-t-2 border-dashed border-[#C8A96A]/20 flex items-center justify-between">
                  <span className="text-[10px] text-[#A2B8AF] font-serif flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Koridor Pelayanan Waiter & Sommelier
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[9.5px] font-mono text-[#C8A96A]">KITCHEN DOOR</span>
                    <ArchitecturalDoorSwing direction="left" label="" className="scale-75" />
                  </div>
                </div>
              </div>
            </div>

            {/* ========================================================= */}
            {/* 3. DINDING PARTISI TENGAH DENGAN GAMBAR PINTU MENUJU VIP   */}
            {/* ========================================================= */}
            <div className="border-t-4 border-[#C8A96A]/40 bg-[#07251F]/90 p-3 flex items-center justify-between px-6 relative">
              <div className="flex items-center gap-3">
                <div className="w-2.5 h-2.5 rounded-full bg-[#C8A96A]" />
                <span className="text-xs font-serif font-bold text-[#F7F6F1] uppercase tracking-wider">
                  Dinding Partisi Kedap Suara Suite VIP
                </span>
              </div>

              {/* GAMBAR PINTU TENGAH MENUJU RUANG VIP */}
              <div className="flex items-center gap-3 bg-[#041410] border-2 border-[#C8A96A]/50 px-4 py-1.5 rounded-xl shadow-md">
                <span className="text-[10px] font-serif font-bold text-[#C8A96A] uppercase tracking-wider">
                  Pintu Masuk Ruang VIP
                </span>
                <ArchitecturalDoorSwing direction="double" label="" className="scale-75" />
              </div>

              <span className="text-[10px] text-[#A2B8AF] font-serif hidden sm:inline">
                Akses Terpisah · Pelayanan Butler Khusus
              </span>
            </div>

            {/* ========================================================= */}
            {/* 4. RUANG VIP (SALOTTO PRIVATO VIP SUITES)                */}
            {/* ========================================================= */}
            {(activeAreaFilter === "ALL" || activeAreaFilter === "VIP") &&
              vipTables.length > 0 && (
                <div className="p-5 bg-gradient-to-b from-[#06201A] to-[#041612] border-b-2 border-[#C8A96A]/30">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                    {vipTables.map((tbl) => {
                      const ts = getTableState(tbl);
                      return (
                      <div key={tbl.id} className="p-3.5 rounded-2xl bg-[#07241E]/80 border border-[#C8A96A]/30 flex flex-col items-center shadow-md">
                        <TableItem
                          table={tbl}
                          isSelected={ts.isSelected}
                          isOccupied={ts.isOccupied}
                          isInsufficient={ts.isInsufficient}
                          isTooLarge={ts.isTooLarge}
                          isBlocked={ts.isBlocked}
                          isSuggested={ts.isSuggested}
                          onSelect={() => !ts.disabled && handleTableClick(tbl.id)}
                        />
                        <span className="text-[9.5px] text-[#C8A96A] font-serif font-semibold mt-2">
                          Private Suite · 10 Guests
                        </span>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* ========================================================= */}
            {/* 5. TERAS TAMAN TERBUKA (TERRAZZA & GIARDINO / ALFRESCO)   */}
            {/* ========================================================= */}
            {(activeAreaFilter === "ALL" || activeAreaFilter === "Outdoor") &&
              outdoorTables.length > 0 && (
                <div className="p-5 bg-[#03140F] border-t-2 border-emerald-600/30">
                  <div className="flex items-center justify-between pb-3 mb-4 border-b border-emerald-800/30">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                      <span className="text-xs font-serif font-bold uppercase tracking-wider text-emerald-300">
                        🌿 Terrazza & Giardino (Teras Luar / Alfresco Garden)
                      </span>
                    </div>
                    <span className="text-[10px] font-serif text-emerald-400 border border-emerald-700/40 px-2.5 py-0.5 rounded-full bg-[#041612]">
                      Meja Santai Terbuka (4–6 Pax)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-around gap-6 py-2">
                    {outdoorTables.map((tbl) => {
                      const ts = getTableState(tbl);
                      return (
                      <div key={tbl.id} className="flex flex-col items-center">
                        <TableItem
                          table={tbl}
                          isSelected={ts.isSelected}
                          isOccupied={ts.isOccupied}
                          isInsufficient={ts.isInsufficient}
                          isTooLarge={ts.isTooLarge}
                          isBlocked={ts.isBlocked}
                          isSuggested={ts.isSuggested}
                          onSelect={() => !ts.disabled && handleTableClick(tbl.id)}
                        />
                        <span className="text-[9px] text-emerald-400 font-serif mt-1">Outdoor Garden</span>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        </div>
        </div>
      ) : (
        /* VIEW 2: GRID VIEW */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {tables
            .filter((t) => activeAreaFilter === "ALL" || t.area === activeAreaFilter)
            .map((tbl) => {
              const ts = getTableState(tbl);

              return (
                <button
                  key={tbl.id}
                  type="button"
                  disabled={ts.disabled}
                  onClick={() => !ts.disabled && handleTableClick(tbl.id)}
                  className={`p-4 rounded-2xl border text-left transition relative flex flex-col justify-between ${
                    ts.isSelected
                      ? "bg-lumiere-gold text-obsidian-950 border-amber-300 shadow-xl shadow-lumiere-gold/30 scale-[1.02]"
                      : ts.isOccupied
                      ? "bg-rose-950/20 border-rose-900/40 text-rose-400 opacity-60 cursor-not-allowed"
                      : ts.isInsufficient
                      ? "bg-amber-950/20 border-amber-800/40 text-amber-400 opacity-70 cursor-not-allowed"
                      : ts.isTooLarge
                      ? "bg-zinc-900/40 border-white/5 text-zinc-400 opacity-50 cursor-not-allowed"
                      : ts.isBlocked
                      ? "bg-obsidian-900/40 border-white/5 text-lumiere-muted opacity-40 cursor-not-allowed"
                      : ts.isSuggested
                      ? "bg-emerald-900/30 border-emerald-500/50 text-lumiere-cream hover:border-emerald-400"
                      : "bg-obsidian-900/90 border-white/10 text-lumiere-cream hover:border-lumiere-gold/50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-serif font-bold text-lg">{tbl.code}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-serif ${
                        ts.isSelected
                          ? "bg-obsidian-950 text-lumiere-gold"
                          : "bg-white/10 text-lumiere-muted"
                      }`}
                    >
                      {tbl.area || "Reguler"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-lumiere-muted">
                    <Users className="w-3.5 h-3.5 text-lumiere-gold" />
                    <span>Max. {tbl.capacity} guests</span>
                  </div>
                  <div className="mt-2 text-[11px] font-medium">
                    {ts.isOccupied ? (
                      <span className="text-rose-400">Reserved</span>
                    ) : ts.isInsufficient ? (
                      <span className="text-amber-400">Kapasitas Kurang</span>
                    ) : ts.isTooLarge ? (
                      <span className="text-zinc-400">Kapasitas Lebih Besar</span>
                    ) : ts.isBlocked ? (
                      <span className="text-lumiere-muted">Tidak Tersedia</span>
                    ) : ts.isSelected ? (
                      <span className="text-obsidian-950 font-bold">Selected ✓</span>
                    ) : ts.isSuggested ? (
                      <span className="text-emerald-400 font-semibold">★ Cocok untuk {guestCount} tamu</span>
                    ) : (
                      <span className="text-emerald-400">Available</span>
                    )}
                  </div>
                </button>
              );
            })}
        </div>
      )}

      {/* SELECTION SUMMARY BAR */}
      {selectedTables.length > 0 ? (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-obsidian-900 via-obsidian-850 to-obsidian-900 border border-lumiere-gold/40 shadow-xl shadow-lumiere-gold/10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4 w-full sm:w-auto">
            <div className="flex -space-x-2 overflow-hidden shrink-0">
              {selectedTables.map((t) => (
                <div
                  key={t.id}
                  className="w-12 h-12 rounded-xl bg-lumiere-gold text-obsidian-950 border-2 border-obsidian-900 flex items-center justify-center font-bold text-sm font-serif shadow-md"
                >
                  {t.code}
                </div>
              ))}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-lumiere-cream">
                  Meja Terpilih: {selectedTables.map((t) => t.code).join(", ")}
                </span>
                {capacityMet && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Kapasitas Terpenuhi ({totalCapacity} Kursi)
                  </span>
                )}
                {!capacityMet && selectedTables.length > 0 && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Kurang {guestCount - totalCapacity} Kursi Lagi untuk {guestCount} Tamu
                  </span>
                )}
                {selectedTables.length > 1 && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Multi-Meja ({selectedTables.length} Meja)
                  </span>
                )}
                {vipServiceFee > 0 && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-200 border border-amber-400/40 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-lumiere-gold" />
                    Biaya Layanan VIP: +{formatIDR(vipServiceFee)}
                  </span>
                )}
              </div>
              <p className="text-xs text-lumiere-muted mt-0.5">
                Kapasitas Terpilih: <strong className="text-lumiere-cream">{totalCapacity} Kursi</strong> · Jumlah Tamu:{" "}
                <strong className="text-lumiere-cream">{guestCount} Orang</strong>
                {isSingleSelectMode && (
                  <button
                    type="button"
                    onClick={() => onSelectTable && currentSelectedId !== null && onSelectTable(currentSelectedId)}
                    className="ml-2 text-[11px] text-rose-400/70 hover:text-rose-400 underline underline-offset-2 transition"
                  >
                    <X className="w-3 h-3 inline" /> Batal pilih
                  </button>
                )}
              </p>
            </div>
          </div>

          {onContinue && (
            <button
              type="button"
              disabled={!capacityMet}
              onClick={onContinue}
              className={`btn-primary w-full sm:w-auto px-6 py-2.5 whitespace-nowrap shadow-md shadow-lumiere-gold/20 font-serif ${
                !capacityMet
                  ? "opacity-50 cursor-not-allowed pointer-events-none"
                  : ""
              }`}
            >
              Lanjut Pilih Menu
            </button>
          )}
        </div>
      ) : isTierFull ? (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-center text-xs text-rose-200 flex items-center justify-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>
            Meja yang sesuai kapasitas {guestCount} tamu{allowedCapacity ? ` (maks. ${allowedCapacity} bangku)` : ""} sudah tidak mencukupi pada jam ini. Silakan kembali ke Langkah 1 untuk memilih jadwal lain.
          </span>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-obsidian-900/60 border border-white/10 text-center text-xs text-lumiere-muted flex items-center justify-center gap-2">
          <Info className="w-4 h-4 text-lumiere-gold shrink-0" />
          <span>
            {allowedCapacity !== null && allowedCapacity <= 2
              ? `Untuk ${guestCount} tamu, hanya meja berkapasitas ${allowedCapacity} bangku yang dapat dipilih (ditandai hijau).`
              : allowedCapacity !== null
              ? `Untuk ${guestCount} tamu, pilih 1 meja ${allowedCapacity} bangku atau gabungkan beberapa meja kecil hingga pas ${guestCount} kursi.`
              : `Gabungkan beberapa meja tersedia hingga total kursi mencukupi ${guestCount} tamu.`}
          </span>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// ARCHITECTURAL BLUEPRINT 2D SYMBOLS (DOOR SWING, WINDOW, ENTRANCE)
// =========================================================================

// Simbol Pintu Tunggal Standar Arsitektur dengan Kuadran Ayunan 90 Derajat
function ArchitecturalDoorSwing({
  direction = "right",
  label = "Pintu",
  className = "",
}: {
  direction?: "left" | "right" | "double";
  label?: string;
  className?: string;
}) {
  return (
    <div className={`inline-flex flex-col items-center select-none ${className}`}>
      <svg
        viewBox="0 0 60 40"
        className="w-14 h-9 overflow-visible filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Kusen Kiri & Kanan (Door Jambs) */}
        <rect x="2" y="32" width="4" height="6" fill="#C8A96A" rx="1" />
        <rect x="54" y="32" width="4" height="6" fill="#C8A96A" rx="1" />

        {direction === "double" ? (
          <>
            {/* Daun Pintu Kiri (Buka 90 derajat) */}
            <line x1="4" y1="34" x2="4" y2="10" stroke="#F7F6F1" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M4 10 A24 24 0 0 1 28 34" stroke="#C8A96A" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.8" />

            {/* Daun Pintu Kanan (Buka 90 derajat) */}
            <line x1="56" y1="34" x2="56" y2="10" stroke="#F7F6F1" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M56 10 A24 24 0 0 0 32 34" stroke="#C8A96A" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.8" />
          </>
        ) : direction === "left" ? (
          <>
            {/* Daun Pintu Tunggal Kiri */}
            <line x1="4" y1="34" x2="4" y2="6" stroke="#F7F6F1" strokeWidth="2.5" strokeLinecap="round" />
            {/* Garis Busur Ayunan Pintu (90° Door Swing Arc) */}
            <path d="M4 6 A28 28 0 0 1 32 34" stroke="#C8A96A" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.85" />
          </>
        ) : (
          <>
            {/* Daun Pintu Tunggal Kanan */}
            <line x1="56" y1="34" x2="56" y2="6" stroke="#F7F6F1" strokeWidth="2.5" strokeLinecap="round" />
            {/* Garis Busur Ayunan Pintu (90° Door Swing Arc) */}
            <path d="M56 6 A28 28 0 0 0 28 34" stroke="#C8A96A" strokeWidth="1.5" strokeDasharray="2 2" opacity="0.85" />
          </>
        )}
      </svg>
      {label && (
        <span className="text-[9px] font-serif uppercase tracking-wider text-[#C8A96A] font-semibold mt-0.5">
          {label}
        </span>
      )}
    </div>
  );
}

// Simbol Dinding Jendela Kaca Arsitektural (Glass Curtain Wall)
function ArchitecturalGlassWall({
  className = "",
  label = "Jendela Kaca Citylight",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <div className={`flex flex-col items-center justify-between select-none ${className}`}>
      <div className="w-full flex items-center justify-between gap-1 py-1 px-2 rounded-lg bg-cyan-950/40 border-y-2 border-cyan-400/60 shadow-[0_0_15px_rgba(34,211,238,0.15)]">
        <div className="flex items-center gap-1.5">
          {/* Garis Blueprint Kaca Ganda (Double Glass Glazing) */}
          <div className="flex flex-col gap-0.5">
            <div className="w-12 h-[2px] bg-cyan-300" />
            <div className="w-12 h-[2px] bg-cyan-400/60" />
          </div>
          <span className="text-[9px] font-serif font-bold uppercase tracking-wider text-cyan-200">
            {label}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
          <span className="text-[8.5px] text-cyan-300/80 font-mono">PANORAMA VIEW</span>
        </div>
      </div>
    </div>
  );
}
function TableItem({
  table,
  isSelected,
  isOccupied,
  isInsufficient = false,
  isTooLarge = false,
  isBlocked = false,
  isSuggested = false,
  onSelect,
}: {
  table: DiningTable;
  isSelected: boolean;
  isOccupied: boolean;
  isInsufficient?: boolean;
  isTooLarge?: boolean;
  isBlocked?: boolean;
  isSuggested?: boolean;
  onSelect: () => void;
}) {
  const disabled = isOccupied || isInsufficient || isTooLarge || isBlocked;

  // Warna status kursi mewah (Kursi makan berlapis kain velvet)
  const chairColor = isSelected
    ? "bg-[#D6B87B] border-[#F7F6F1] shadow-md shadow-[#C8A96A]/40"
    : disabled
    ? "bg-[#1E2E2A]/40 border-white/5 opacity-40"
    : isSuggested
    ? "bg-emerald-800/60 border-emerald-500/50 shadow-sm"
    : "bg-[#123830] border-[#C8A96A]/30 group-hover:bg-[#1A4D42] group-hover:border-[#C8A96A]/60 shadow-sm";

  // Meja kayu mahoni / marmer Italia elegan dengan taplak
  const tableBgColor = isSelected
    ? "bg-gradient-to-br from-[#E2C78A] via-[#C8A96A] to-[#A38345] text-[#071F1A] font-bold shadow-[0_10px_25px_rgba(200,169,106,0.4)] ring-2 ring-[#F7F6F1] scale-[1.03]"
    : isOccupied
    ? "bg-[#1C1617]/90 border-rose-900/40 text-rose-400/70 opacity-60 cursor-not-allowed"
    : isInsufficient
    ? "bg-[#1C1409]/90 border-amber-900/40 text-amber-500/70 opacity-70 cursor-not-allowed"
    : isTooLarge
    ? "bg-[#111715]/90 border-white/10 text-lumiere-muted/50 opacity-45 cursor-not-allowed"
    : isBlocked
    ? "bg-[#111]/90 border-white/10 text-lumiere-muted/40 opacity-40 cursor-not-allowed"
    : isSuggested
    ? "bg-gradient-to-br from-emerald-900/80 to-emerald-950 border-emerald-500/50 text-emerald-100 hover:border-emerald-400 hover:shadow-[0_8px_20px_rgba(52,211,153,0.2)] hover:scale-[1.03]"
    : "bg-gradient-to-br from-[#163830] to-[#0A221C] border-[#C8A96A]/35 text-[#F7F6F1] hover:border-[#C8A96A] hover:shadow-[0_8px_20px_rgba(200,169,106,0.2)] hover:scale-[1.03]";

  // Render kursi & meja berdasarkan kapasitas
  const renderChairs = () => {
    // MEJA UNTUK 2 ORANG (Bistro Round / Intimate Square Table)
    if (table.capacity <= 2) {
      return (
        <div className="flex items-center gap-1.5 p-1">
          {/* Kursi Kiri */}
          <span
            className={`w-2.5 h-7 rounded-l-full border transition-all duration-300 ${chairColor}`}
          />
          {/* Meja Bundar Bistro */}
          <div
            className={`w-13 h-13 rounded-full border-2 flex flex-col items-center justify-center transition-all duration-300 relative overflow-hidden ${tableBgColor}`}
          >
            {/* Lilin Meja / Ornamen Pusat */}
            <div className={`w-2 h-2 rounded-full mb-0.5 ${isSelected ? "bg-[#071F1A]/40" : "bg-[#C8A96A]/60"}`} />
            <span className="text-xs font-serif font-bold tracking-tight leading-none">{table.code}</span>
            <span
              className={`text-[9px] font-sans mt-0.5 leading-none ${
                isSelected ? "text-[#071F1A]/80 font-bold" : "text-[#A2B8AF]"
              }`}
            >
              2p
            </span>
          </div>
          {/* Kursi Kanan */}
          <span
            className={`w-2.5 h-7 rounded-r-full border transition-all duration-300 ${chairColor}`}
          />
        </div>
      );
    }

    // MEJA UNTUK 4 ORANG (Square Dining Table dengan 4 Kursi Makan)
    if (table.capacity <= 4) {
      return (
        <div className="flex flex-col items-center p-1">
          {/* Kursi Atas */}
          <div className="flex gap-4 justify-center mb-1">
            <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
          </div>
          {/* Meja Persegi Restoran */}
          <div
            className={`w-16 h-14 rounded-xl border-2 flex flex-col items-center justify-center transition-all duration-300 relative shadow-sm ${tableBgColor}`}
          >
            <div className={`w-2.5 h-2.5 rounded-full mb-0.5 ${isSelected ? "bg-[#071F1A]/40" : "bg-[#C8A96A]/60"}`} />
            <span className="text-xs font-serif font-bold leading-none">{table.code}</span>
            <span
              className={`text-[9px] font-sans mt-0.5 leading-none ${
                isSelected ? "text-[#071F1A]/80 font-bold" : "text-[#A2B8AF]"
              }`}
            >
              4p
            </span>
          </div>
          {/* Kursi Bawah */}
          <div className="flex gap-4 justify-center mt-1">
            <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
          </div>
        </div>
      );
    }

    // MEJA UNTUK 6 ORANG (Meja Persegi Panjang Keluarga)
    if (table.capacity <= 6) {
      return (
        <div className="flex flex-col items-center p-1">
          {/* Kursi Atas */}
          <div className="flex gap-3 justify-center mb-1">
            <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
          </div>
          {/* Meja Persegi Panjang */}
          <div
            className={`w-24 h-14 rounded-xl border-2 flex flex-col items-center justify-center transition-all duration-300 relative shadow-sm ${tableBgColor}`}
          >
            <div className="flex items-center gap-1.5 mb-0.5">
              <div className={`w-1.5 h-1.5 rounded-full ${isSelected ? "bg-[#071F1A]/40" : "bg-[#C8A96A]/50"}`} />
              <div className={`w-2 h-2 rounded-full ${isSelected ? "bg-[#071F1A]/60" : "bg-[#C8A96A]/80"}`} />
              <div className={`w-1.5 h-1.5 rounded-full ${isSelected ? "bg-[#071F1A]/40" : "bg-[#C8A96A]/50"}`} />
            </div>
            <span className="text-xs font-serif font-bold leading-none">{table.code}</span>
            <span
              className={`text-[9px] font-sans mt-0.5 leading-none ${
                isSelected ? "text-[#071F1A]/80 font-bold" : "text-[#A2B8AF]"
              }`}
            >
              6p
            </span>
          </div>
          {/* Kursi Bawah */}
          <div className="flex gap-3 justify-center mt-1">
            <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
            <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
          </div>
        </div>
      );
    }

    // MEJA VIP 10 ORANG (Grand Banquet Suite)
    return (
      <div className="flex flex-col items-center p-1">
        {/* Kursi Atas */}
        <div className="flex gap-3 justify-center mb-1">
          <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-t-lg border transition-all duration-300 ${chairColor}`} />
        </div>

        <div className="flex items-center gap-1.5">
          {/* Kursi Sisi Kiri */}
          <span className={`w-2.5 h-8 rounded-l-lg border transition-all duration-300 ${chairColor}`} />
          {/* Meja Banquet Mewah */}
          <div
            className={`w-32 h-16 rounded-2xl border-2 flex flex-col items-center justify-center transition-all duration-300 relative shadow-md ${tableBgColor}`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              {isSelected ? (
                <Check className="w-3.5 h-3.5 text-[#071F1A]" />
              ) : (
                <Sparkles className="w-3 h-3 text-[#C8A96A]" />
              )}
              <span className="text-xs font-serif font-bold tracking-wider leading-none">{table.code}</span>
            </div>
            <span
              className={`text-[9px] font-sans font-medium leading-none ${
                isSelected ? "text-[#071F1A]/90 font-bold" : "text-[#C8A96A]"
              }`}
            >
              VIP · 10 Guests
            </span>
          </div>
          {/* Kursi Sisi Kanan */}
          <span className={`w-2.5 h-8 rounded-r-lg border transition-all duration-300 ${chairColor}`} />
        </div>

        {/* Kursi Bawah */}
        <div className="flex gap-3 justify-center mt-1">
          <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
          <span className={`w-5 h-2.5 rounded-b-lg border transition-all duration-300 ${chairColor}`} />
        </div>
      </div>
    );
  };

  const tooltipText = `Table ${table.code} (${table.area || "Indoor"}) · Kapasitas: ${table.capacity} Tamu${
    isOccupied
      ? " · Sudah Dipesan"
      : isInsufficient
      ? " · Kapasitas Kurang"
      : isTooLarge
      ? " · Khusus rombongan lebih besar"
      : isBlocked
      ? " · Sudah Ada Meja Lain Dipilih"
      : isSuggested
      ? " · ★ Rekomendasi"
      : " · Klik untuk pilih"
  }`;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onSelect}
      title={tooltipText}
      className={`group relative p-1.5 rounded-2xl transition focus:outline-none focus:ring-2 focus:ring-lumiere-gold/50 ${
        disabled ? "cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      {renderChairs()}

      {/* Badge: Occupied */}
      {isOccupied && (
        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center text-[9px] shadow-sm">
          <Lock className="w-2.5 h-2.5" />
        </span>
      )}
      {/* Badge: Insufficient capacity */}
      {!isOccupied && isInsufficient && (
        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-600 text-white flex items-center justify-center text-[9px] shadow-sm" title={`Kapasitas hanya ${table.capacity}, perlu ${table.capacity + 1}+`}>
          <AlertTriangle className="w-2.5 h-2.5" />
        </span>
      )}
      {/* Badge: Too large for current tier */}
      {!isOccupied && !isInsufficient && isTooLarge && (
        <span
          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-600 text-white flex items-center justify-center text-[9px] shadow-sm"
          title="Kapasitas lebih besar dari pilihan yang tersedia"
        >
          <X className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      )}
      {/* Badge: Selected */}
      {isSelected && (
        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[9px] shadow-sm animate-bounce">
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      )}
      {/* Badge: Suggested (not selected, not occupied, not insufficient, not too large) */}
      {!isSelected && !isOccupied && !isInsufficient && !isTooLarge && !isBlocked && isSuggested && (
        <span className="absolute -top-1 -left-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[9px] shadow-sm">
          <Sparkles className="w-2.5 h-2.5" />
        </span>
      )}
    </button>
  );
}
