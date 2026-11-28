"use client";

import React, { useState } from "react";
import type { DiningTable } from "@/types/database";
import {
  Users,
  Check,
  Lock,
  AlertTriangle,
  Sparkles,
  Wine,
  Coffee,
  Info,
  Layers,
  LayoutGrid,
  Compass,
} from "lucide-react";

interface RestaurantFloorPlanProps {
  tables: DiningTable[];
  selectedTableIds?: number[];
  selectedTableId?: number | null;
  occupiedTableIds: number[];
  guestCount: number;
  onToggleTable?: (tableId: number) => void;
  onSelectTable?: (tableId: number) => void;
  onContinue?: () => void;
}

export default function RestaurantFloorPlan({
  tables,
  selectedTableIds,
  selectedTableId,
  occupiedTableIds,
  guestCount,
  onToggleTable,
  onSelectTable,
  onContinue,
}: RestaurantFloorPlanProps) {
  const [activeAreaFilter, setActiveAreaFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"floorplan" | "grid">("floorplan");

  const currentSelectedIds =
    selectedTableIds !== undefined
      ? selectedTableIds
      : selectedTableId
      ? [selectedTableId]
      : [];

  const handleTableClick = (tableId: number) => {
    if (onToggleTable) {
      onToggleTable(tableId);
    } else if (onSelectTable) {
      onSelectTable(tableId);
    }
  };

  // Filter area
  const areas = Array.from(
    new Set(tables.map((t) => t.area || "Indoor").filter(Boolean))
  );

  const selectedTables = tables.filter((t) => currentSelectedIds.includes(t.id));
  const totalCapacity = selectedTables.reduce((sum, t) => sum + t.capacity, 0);
  const capacityMet = totalCapacity >= guestCount;

  // Excessive check: if >1 tables, removing the smallest must not still satisfy guestCount
  let isExcessive = false;
  if (selectedTables.length > 1) {
    const minCap = Math.min(...selectedTables.map((t) => t.capacity));
    if (totalCapacity - minCap >= guestCount) {
      isExcessive = true;
    }
  }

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
      {/* HEADER CONTROL & LEGEND (Cinema Style Multi-Selection) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-2xl bg-obsidian-900/80 border border-white/10 backdrop-blur-md">
        {/* Cinema Legend */}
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
          {/* Selected */}
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded-md bg-lumiere-gold border border-amber-300 inline-block shadow-sm shadow-lumiere-gold/50" />
            <span className="text-lumiere-gold font-semibold">Selected</span>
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

      {/* VIEW 1: DENAH RESTORAN INTERAKTIF (CINEMA STYLE RESTAURANT MAP) */}
      {viewMode === "floorplan" ? (
        <div className="relative rounded-3xl bg-gradient-to-b from-obsidian-950 via-obsidian-900 to-obsidian-950 border border-white/10 p-5 sm:p-8 overflow-x-auto shadow-2xl">
          {/* Subtle Floor Texture Grid */}
          <div
            className="absolute inset-0 opacity-[0.03] pointer-events-none"
            style={{
              backgroundImage: `radial-gradient(circle, #f5ecd5 1px, transparent 1px)`,
              backgroundSize: "24px 24px",
            }}
          />

          <div className="min-w-[680px] max-w-4xl mx-auto space-y-8 relative z-10">
            {/* 1. ARCHITECTURAL TOP BAR (Front Landmark) */}
            <div className="relative text-center">
              <div className="h-10 mx-auto max-w-xl rounded-b-2xl bg-gradient-to-r from-[#09251F] via-[#C8A96A]/20 to-[#09251F] border-x border-b border-[#C8A96A]/40 flex items-center justify-center gap-3 px-6 shadow-xl shadow-[#C8A96A]/10">
                <Wine className="w-4 h-4 text-[#C8A96A] animate-pulse" />
                <span className="text-xs font-serif font-bold tracking-[0.25em] text-[#C8A96A] uppercase">
                  🍸 BAR LOUNGE, ENOTECA & RECEPTION 🍸
                </span>
                <Coffee className="w-4 h-4 text-[#C8A96A]" />
              </div>
              <div className="text-[10px] text-lumiere-muted tracking-[0.2em] mt-1 uppercase font-serif">
                ▲ Main Entrance & Foyer ▲
              </div>
            </div>

            {/* 2. ZONE: VIP PRIVATE SUITES */}
            {(activeAreaFilter === "ALL" || activeAreaFilter === "VIP") &&
              vipTables.length > 0 && (
                <div className="p-4 sm:p-5 rounded-3xl bg-[#09251F]/90 border border-[#C8A96A]/30 relative shadow-xl">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#C8A96A]" />
                      <span className="text-xs font-serif font-bold uppercase tracking-wider text-[#C8A96A]">
                        Salotto Privato VIP
                      </span>
                    </div>
                    <span className="text-[11px] text-[#A2B8AF] font-light font-serif">
                      Exclusive Banquet Suites
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-around gap-6">
                    {vipTables.map((tbl) => (
                      <TableItem
                        key={tbl.id}
                        table={tbl}
                        isSelected={currentSelectedIds.includes(tbl.id)}
                        isOccupied={occupiedTableIds.includes(tbl.id)}
                        onSelect={() => handleTableClick(tbl.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

            {/* 3. ZONE: INDOOR MAIN DINING (SALA PRINCIPALE) */}
            {(activeAreaFilter === "ALL" || activeAreaFilter === "Indoor") &&
              indoorTables.length > 0 && (
                <div className="p-5 sm:p-6 rounded-3xl bg-obsidian-900/90 border border-white/10 space-y-6 shadow-xl">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span className="text-xs font-serif font-bold uppercase tracking-wider text-lumiere-cream">
                        Sala Principale (Indoor Grand Hall)
                      </span>
                    </div>
                    <span className="text-[11px] text-lumiere-muted font-serif">
                      Center Court & Dining Tables
                    </span>
                  </div>

                  {/* Row 1: Family Tables (4-6 pax) */}
                  {indoorFamilyTables.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-[10px] uppercase font-serif tracking-widest text-lumiere-muted block">
                        Family & Group Dining (4 - 6 Pax)
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-8 py-2">
                        {indoorFamilyTables.map((tbl) => (
                          <TableItem
                            key={tbl.id}
                            table={tbl}
                            isSelected={currentSelectedIds.includes(tbl.id)}
                            isOccupied={occupiedTableIds.includes(tbl.id)}
                            onSelect={() => handleTableClick(tbl.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Row 2: Intimate & Couple Tables (2 pax) */}
                  {indoorCoupleTables.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/5">
                      <span className="text-[10px] uppercase font-serif tracking-widest text-lumiere-muted block">
                        Intimate & Couple Tables (2 Pax)
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-6 py-2">
                        {indoorCoupleTables.map((tbl) => (
                          <TableItem
                            key={tbl.id}
                            table={tbl}
                            isSelected={currentSelectedIds.includes(tbl.id)}
                            isOccupied={occupiedTableIds.includes(tbl.id)}
                            onSelect={() => handleTableClick(tbl.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* 4. ZONE: OUTDOOR VERANDA & GARDEN */}
            {(activeAreaFilter === "ALL" || activeAreaFilter === "Outdoor") &&
              outdoorTables.length > 0 && (
                <div className="p-4 sm:p-5 rounded-3xl bg-[#041612]/80 border border-emerald-900/40 relative shadow-xl">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span className="text-xs font-serif font-bold uppercase tracking-wider text-emerald-400">
                        Terrazza & Giardino (Outdoor Veranda)
                      </span>
                    </div>
                    <span className="text-[11px] text-lumiere-muted font-serif">
                      Open-Air Alfresco Garden
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-6">
                    {outdoorTables.map((tbl) => (
                      <TableItem
                        key={tbl.id}
                        table={tbl}
                        isSelected={currentSelectedIds.includes(tbl.id)}
                        isOccupied={occupiedTableIds.includes(tbl.id)}
                        onSelect={() => handleTableClick(tbl.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

            {/* 5. ZONE: OTHER AREAS IF ANY */}
            {otherTables.length > 0 && (
              <div className="p-4 sm:p-5 rounded-3xl bg-obsidian-900/80 border border-white/10">
                <div className="flex flex-wrap items-center justify-center gap-6">
                  {otherTables.map((tbl) => (
                    <TableItem
                      key={tbl.id}
                      table={tbl}
                      isSelected={currentSelectedIds.includes(tbl.id)}
                      isOccupied={occupiedTableIds.includes(tbl.id)}
                      onSelect={() => handleTableClick(tbl.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* VIEW 2: GRID VIEW */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {tables
            .filter((t) => activeAreaFilter === "ALL" || t.area === activeAreaFilter)
            .map((tbl) => {
              const isOccupied = occupiedTableIds.includes(tbl.id);
              const isSelected = currentSelectedIds.includes(tbl.id);

              return (
                <button
                  key={tbl.id}
                  type="button"
                  disabled={isOccupied}
                  onClick={() => handleTableClick(tbl.id)}
                  className={`p-4 rounded-2xl border text-left transition relative flex flex-col justify-between ${
                    isSelected
                      ? "bg-lumiere-gold text-obsidian-950 border-amber-300 shadow-xl shadow-lumiere-gold/30 scale-[1.02]"
                      : isOccupied
                      ? "bg-rose-950/20 border-rose-900/40 text-rose-400 opacity-60 cursor-not-allowed"
                      : "bg-obsidian-900/90 border-white/10 text-lumiere-cream hover:border-lumiere-gold/50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-serif font-bold text-lg">{tbl.code}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-serif ${
                        isSelected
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
                    {isOccupied ? (
                      <span className="text-rose-400">Reserved</span>
                    ) : isSelected ? (
                      <span className="text-obsidian-950 font-bold">Selected</span>
                    ) : (
                      <span className="text-emerald-400">Available</span>
                    )}
                  </div>
                </button>
              );
            })}
        </div>
      )}

      {/* CINEMA-STYLE MULTI-TABLE SELECTION SUMMARY BAR */}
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
                  Tables: {selectedTables.map((t) => t.code).join(", ")}
                </span>
                {capacityMet && !isExcessive && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Capacity Fits
                  </span>
                )}
                {!capacityMet && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Need {guestCount - totalCapacity} More Seats
                  </span>
                )}
                {isExcessive && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Excessive Table Selection
                  </span>
                )}
              </div>
              <p className="text-xs text-lumiere-muted mt-0.5">
                Combined Capacity: <strong>{totalCapacity} Pax</strong> · Guest Count:{" "}
                <strong>{guestCount} Pax</strong>
                {selectedTables.length > 1 && (
                  <span className="text-[11px] text-[#A2B8AF] ml-2">
                    (Cinema-style multi-table booking)
                  </span>
                )}
              </p>
            </div>
          </div>

          {onContinue && (
            <button
              type="button"
              disabled={!capacityMet || isExcessive}
              onClick={onContinue}
              className={`btn-primary w-full sm:w-auto px-6 py-2.5 whitespace-nowrap shadow-md shadow-lumiere-gold/20 font-serif ${
                !capacityMet || isExcessive
                  ? "opacity-50 cursor-not-allowed pointer-events-none"
                  : ""
              }`}
            >
              Continue to Select Menu
            </button>
          )}
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-obsidian-900/60 border border-white/10 text-center text-xs text-lumiere-muted flex items-center justify-center gap-2">
          <Info className="w-4 h-4 text-lumiere-gold" />
          <span>
            Click on any available table(s) above. For parties larger than a single table, you can select multiple tables.
          </span>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// SUB-KOMPONEN: GAMBAR MEJA BESERTA KURSI NYA (ARCHITECTURAL 2D SEAT)
// =========================================================================
interface TableItemProps {
  table: DiningTable;
  isSelected: boolean;
  isOccupied: boolean;
  onSelect: () => void;
}

function TableItem({
  table,
  isSelected,
  isOccupied,
  onSelect,
}: TableItemProps) {
  const disabled = isOccupied;

  // Warna status kursi
  const chairColor = isSelected
    ? "bg-lumiere-gold border-amber-300 shadow-sm shadow-lumiere-gold/50"
    : disabled
    ? "bg-white/5 border-white/5"
    : "bg-white/20 border-white/20 group-hover:bg-lumiere-gold/50 group-hover:border-lumiere-gold";

  // Warna status meja
  const tableBgColor = isSelected
    ? "bg-gradient-to-br from-lumiere-gold to-amber-500 text-obsidian-950 font-bold shadow-xl shadow-lumiere-gold/40 ring-4 ring-lumiere-gold/30 scale-105"
    : isOccupied
    ? "bg-rose-950/40 border-rose-900/50 text-rose-400 opacity-60 cursor-not-allowed"
    : "bg-obsidian-850 border-white/15 text-lumiere-cream hover:border-lumiere-gold hover:shadow-lg hover:shadow-lumiere-gold/20 hover:scale-105";

  // Render kursi berdasarkan kapasitas meja
  const renderChairs = () => {
    // 2-SEATER MEJA
    if (table.capacity <= 2) {
      return (
        <div className="flex items-center gap-1">
          <span
            className={`w-1.5 h-6 rounded-l-md border transition-all duration-200 ${chairColor}`}
          />
          <div
            className={`w-12 h-12 rounded-xl border flex flex-col items-center justify-center transition-all duration-200 ${tableBgColor}`}
          >
            <span className="text-xs font-bold leading-none">{table.code}</span>
            <span
              className={`text-[9px] mt-0.5 leading-none ${
                isSelected ? "text-obsidian-900 font-semibold" : "text-lumiere-muted"
              }`}
            >
              2p
            </span>
          </div>
          <span
            className={`w-1.5 h-6 rounded-r-md border transition-all duration-200 ${chairColor}`}
          />
        </div>
      );
    }

    // 4-SEATER MEJA
    if (table.capacity <= 4) {
      return (
        <div className="flex flex-col items-center">
          <div className="flex gap-2.5 justify-center mb-0.5">
            <span
              className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
            />
          </div>
          <div
            className={`w-14 h-12 rounded-xl border flex flex-col items-center justify-center transition-all duration-200 ${tableBgColor}`}
          >
            <span className="text-xs font-bold leading-none">{table.code}</span>
            <span
              className={`text-[9px] mt-0.5 leading-none ${
                isSelected ? "text-obsidian-900 font-semibold" : "text-lumiere-muted"
              }`}
            >
              4p
            </span>
          </div>
          <div className="flex gap-2.5 justify-center mt-0.5">
            <span
              className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
            />
          </div>
        </div>
      );
    }

    // 6-SEATER MEJA
    if (table.capacity <= 6) {
      return (
        <div className="flex flex-col items-center">
          <div className="flex gap-2 justify-center mb-0.5">
            <span
              className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
            />
          </div>
          <div
            className={`w-20 h-12 rounded-xl border flex flex-col items-center justify-center transition-all duration-200 ${tableBgColor}`}
          >
            <span className="text-xs font-bold leading-none">{table.code}</span>
            <span
              className={`text-[9px] mt-0.5 leading-none ${
                isSelected ? "text-obsidian-900 font-semibold" : "text-lumiere-muted"
              }`}
            >
              6p
            </span>
          </div>
          <div className="flex gap-2 justify-center mt-0.5">
            <span
              className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
            />
            <span
              className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
            />
          </div>
        </div>
      );
    }

    // 10-SEATER / VIP BANQUET MEJA
    return (
      <div className="flex flex-col items-center">
        <div className="flex gap-2 justify-center mb-0.5">
          <span
            className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-t-md border transition-all duration-200 ${chairColor}`}
          />
        </div>

        <div className="flex items-center gap-1">
          <span
            className={`w-1.5 h-6 rounded-l-md border transition-all duration-200 ${chairColor}`}
          />
          <div
            className={`w-28 h-14 rounded-2xl border flex flex-col items-center justify-center transition-all duration-200 ${tableBgColor}`}
          >
            <div className="flex items-center gap-1">
              {isSelected ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3 h-3 text-lumiere-gold" />
              )}
              <span className="text-xs font-bold leading-none">{table.code}</span>
            </div>
            <span
              className={`text-[9px] mt-1 leading-none ${
                isSelected ? "text-obsidian-900 font-semibold" : "text-lumiere-gold"
              }`}
            >
              VIP · 10p
            </span>
          </div>
          <span
            className={`w-1.5 h-6 rounded-r-md border transition-all duration-200 ${chairColor}`}
          />
        </div>

        <div className="flex gap-2 justify-center mt-0.5">
          <span
            className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
          />
          <span
            className={`w-4 h-1.5 rounded-b-md border transition-all duration-200 ${chairColor}`}
          />
        </div>
      </div>
    );
  };

  const tooltipText = `Table ${table.code} (${table.area || "Indoor"}) · Capacity: ${table.capacity} Guests${
    isOccupied ? " · Reserved" : " · Click to toggle"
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

      {isOccupied && (
        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center text-[9px] shadow-sm">
          <Lock className="w-2.5 h-2.5" />
        </span>
      )}
      {isSelected && (
        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[9px] shadow-sm animate-bounce">
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      )}
    </button>
  );
}
