"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CalendarPlus,
  UtensilsCrossed,
  Sparkles,
  Star,
  Award,
  ArrowRight,
  Wine,
  Leaf,
  Clock,
  Flame,
  CheckCircle2,
} from "lucide-react";
import ItalianCrest from "@/components/ItalianCrest";

interface DishHighlight {
  id: "steak" | "pasta" | "salmon";
  badge: string;
  name: string;
  englishTitle: string;
  price: string;
  description: string;
  provenance: string;
  winePairing: string;
  wineNote: string;
  imageUrl: string;
  category: string;
}

const DISH_HIGHLIGHTS: DishHighlight[] = [
  {
    id: "steak",
    badge: "✦ Chef's Signature · Menu Paling Favorit",
    name: "Wagyu Beef Steak",
    englishTitle: "Daging Wagyu Pilihan dengan Saus Spesial",
    price: "Rp 225.000",
    description:
      "Steak daging sapi wagyu lembut dengan marbling tinggi, dipanggang sempurna dengan mentega herba aromatik dan saus gurih khas Lumière.",
    provenance: "Daging Wagyu MB7+ & Saus Truffle Spesial",
    winePairing: "Barolo DOCG 2018 · Cantina Ceretto",
    wineNote: "Aroma mawar kering, ceri hitam ranum, dan sentuhan kayu ek yang hangat.",
    imageUrl: "/images/wagyu-steak.jpg",
    category: "Hidangan Utama",
  },
  {
    id: "pasta",
    badge: "✦ Favorit Tamu · Jamur & Krim Truffle",
    name: "Truffle Mushroom Pasta",
    englishTitle: "Pasta Buatan Tangan dengan Ekstrak Truffle",
    price: "Rp 165.000",
    description:
      "Pasta buatan tangan yang dimasak al dente, berpadu dengan saus krim jamur liar yang lezat, minyak truffle hitam, dan taburan keju Parmigiano Reggiano 24 bulan.",
    provenance: "Pasta Buatan Tangan & Irisan Truffle Alba",
    winePairing: "Brunello di Montalcino DOCG 2017",
    wineNote: "Keasaman segar, tekstur lembut halus, serta aroma rempah vanila yang elegan.",
    imageUrl: "/images/truffle-pasta.jpg",
    category: "Pasta Spesial",
  },
  {
    id: "salmon",
    badge: "✦ Favorit Seafood · Kulit Renyah",
    name: "Grilled Salmon",
    englishTitle: "Salmon Panggang dengan Emulsi Lemon & Herba",
    price: "Rp 185.000",
    description:
      "Fillet salmon Norwegia segar dengan kulit renyah keemasan, disajikan bersama sayuran panggang dan saus mentega lemon segar yang gurih.",
    provenance: "Salmon Atlantik Norwegia Segar",
    winePairing: "Gavi di Gavi DOCG 2021 · Villa Sparina",
    wineNote: "Kesegaran mineral alami dengan aroma bunga putih dan sentuhan sitrus yang memikat.",
    imageUrl:
      "https://images.unsplash.com/photo-1467003909585-2f8a72700288?auto=format&fit=crop&w=900&q=85",
    category: "Hidangan Laut",
  },
];

export default function HomeHeroInteractive({
  minOrderAmount,
  dpPercentage,
}: {
  minOrderAmount: number;
  dpPercentage: number;
}) {
  const [activeHighlightId, setActiveHighlightId] = useState<"steak" | "pasta" | "salmon">("steak");

  const currentDish = DISH_HIGHLIGHTS.find((d) => d.id === activeHighlightId) || DISH_HIGHLIGHTS[0];

  return (
    <div className="relative">
      {/* Background Architectural Watermark */}
      <div className="absolute -top-16 -left-12 opacity-[0.035] pointer-events-none select-none">
        <ItalianCrest className="w-96 h-96" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center relative z-10">
        {/* LEFT COLUMN: EDITORIAL ITALIAN HEADLINE & DETAILS */}
        <div className="lg:col-span-7 space-y-8">
          {/* Italian Luxury Sub-Header Pill */}
          <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-[#09251F]/90 border border-[#C8A96A]/30 backdrop-blur-xl shadow-lg">
            <ItalianCrest className="w-5 h-5 shrink-0" />
            <span className="text-[11px] font-serif tracking-[0.25em] uppercase text-[#C8A96A] font-medium">
              Ristorante e Lounge Bar · Est. MMXXVI
            </span>
          </div>

          {/* Monumental Display Headline */}
          <div className="space-y-3">
            <h1 className="font-serif text-5xl sm:text-6xl lg:text-7xl xl:text-8xl font-bold tracking-tight text-[#F7F6F1] leading-[0.98]">
              L&apos;Arte della <br />
              <span className="italic font-normal text-[#C8A96A] font-serif inline-block hover:scale-[1.01] transition-transform">
                Cucina Italiana.
              </span>
            </h1>
            <p className="text-base sm:text-lg text-[#A2B8AF] leading-relaxed max-w-xl font-light pt-2">
              An extraordinary fine dining experience set in deep emerald velvet ambiance.
              From fresh handmade pasta tossed with Alba white truffles, Tuscan wood-fired steaks,
              to rare vintage reserves from historic Chianti cellars.
            </p>
          </div>

          {/* Culinary Master & Sommelier Endorsement Box */}
          <div className="flex flex-wrap items-center gap-4 py-1">
            <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#09251F]/80 border border-[#C8A96A]/25 backdrop-blur-md shadow-md">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#C8A96A] via-[#B39355] to-[#8C6D32] p-[1.5px] shadow-lg">
                <div className="w-full h-full rounded-[10px] bg-[#071F1A] flex items-center justify-center font-serif text-sm font-bold text-[#C8A96A]">
                  MB
                </div>
              </div>
              <div>
                <div className="text-xs font-serif font-bold text-[#F7F6F1] tracking-wide">
                  Maestro Marco Bertolli
                </div>
                <div className="text-[11px] text-[#C8A96A] flex items-center gap-1 font-medium font-serif">
                  <Award className="w-3.5 h-3.5" />
                  <span>Executive Culinary Director · Firenze</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#09251F]/60 border border-[#E6F0E9]/10 text-xs text-[#A2B8AF]">
              <div className="flex text-[#C8A96A]">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5 fill-[#C8A96A]" />
                ))}
              </div>
              <span className="font-serif font-bold text-[#F7F6F1]">4.95 / 5.0</span>
              <span className="text-[11px] text-[#A2B8AF] font-serif">· Culinary Guide Rating</span>
            </div>
          </div>

          {/* Interactive Dish Degustation Tabs */}
          <div className="space-y-2">
            <div className="text-[10px] uppercase font-serif tracking-[0.2em] text-[#C8A96A]">
              ✦ Menu Paling Favorit (Pilih untuk Melihat)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#051511]/90 border border-[#C8A96A]/25">
              {DISH_HIGHLIGHTS.map((dish) => {
                const isActive = activeHighlightId === dish.id;
                return (
                  <button
                    key={dish.id}
                    onClick={() => setActiveHighlightId(dish.id)}
                    className={`px-3 py-2.5 rounded-xl text-left transition-all duration-300 text-xs font-serif ${
                      isActive
                        ? "bg-[#C8A96A] text-[#071F1A] font-bold shadow-lg shadow-[#C8A96A]/25"
                        : "text-[#A2B8AF] hover:text-[#F7F6F1] hover:bg-white/5"
                    }`}
                  >
                    <span className="block text-[9px] uppercase tracking-wider opacity-80">
                      {dish.category}
                    </span>
                    <span className="block truncate font-semibold mt-0.5">
                      {dish.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Luxury CTA Actions */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <Link
              href="/reservasi"
              className="btn-primary text-base px-8 py-4 shadow-2xl shadow-[#C8A96A]/25 hover:shadow-[#C8A96A]/40 group font-serif tracking-wide"
            >
              <CalendarPlus className="w-5 h-5 text-[#0F3D34]" />
              <span>Reservasi Meja</span>
              <ArrowRight className="w-4 h-4 text-[#0F3D34] group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link
              href="/menu"
              className="btn-secondary text-base px-7 py-4 text-[#F7F6F1] hover:border-[#C8A96A] font-serif tracking-wide"
            >
              <UtensilsCrossed className="w-5 h-5 text-[#C8A96A]" />
              <span>Lihat Semua Menu</span>
            </Link>
          </div>

          {/* Heritage Pillars */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3">
            <div className="p-3.5 rounded-2xl bg-[#09251F]/70 border border-[#E6F0E9]/10 backdrop-blur-md hover:border-[#C8A96A]/30 transition">
              <div className="text-[10px] uppercase tracking-wider text-[#A2B8AF] font-serif">Pasta Buatan Tangan</div>
              <div className="text-xs font-serif font-bold text-[#C8A96A] mt-1">
                Dibuat Segar Tiap Hari
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#09251F]/70 border border-[#E6F0E9]/10 backdrop-blur-md hover:border-[#C8A96A]/30 transition">
              <div className="text-[10px] uppercase tracking-wider text-[#A2B8AF] font-serif">Bahan Premium</div>
              <div className="text-xs font-serif font-bold text-[#F7F6F1] mt-1">
                Parmigiano 24 Bulan
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#09251F]/70 border border-[#E6F0E9]/10 backdrop-blur-md hover:border-[#C8A96A]/30 transition">
              <div className="text-[10px] uppercase tracking-wider text-[#A2B8AF] font-serif">Koleksi Anggur</div>
              <div className="text-xs font-serif font-bold text-[#E6F0E9] mt-1">
                80+ Wine Pilihan
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#09251F]/70 border border-[#E6F0E9]/10 backdrop-blur-md hover:border-[#C8A96A]/30 transition">
              <div className="text-[10px] uppercase tracking-wider text-[#A2B8AF] font-serif">Pilih Meja Sendiri</div>
              <div className="text-xs font-serif font-bold text-[#C8A96A] mt-1">
                Denah 2D Interaktif
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: DARK MOODY DISH PRESENTATION WITH SOMMELIER PAIRING */}
        <div className="lg:col-span-5 relative flex items-center justify-center">
          {/* Candlelit & Emerald Amber Glows */}
          <div className="absolute w-96 h-96 rounded-full bg-[#C8A96A]/12 blur-[120px] pointer-events-none -top-10 -right-10" />
          <div className="absolute w-80 h-80 rounded-full bg-[#071F1A] blur-[90px] pointer-events-none bottom-0 left-0" />

          {/* Floating Wine Pairing Stamp (Top Left) */}
          <div className="absolute -top-4 left-0 sm:-top-6 sm:-left-2 z-20 animate-float-slow max-w-[90%]">
            <div className="flex items-center gap-2.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-2xl bg-[#071F1A]/95 border border-[#C8A96A]/40 text-xs shadow-2xl backdrop-blur-xl">
              <Wine className="w-4 h-4 text-[#C8A96A] shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-widest text-[#C8A96A] font-bold font-serif">
                  Sommelier Wine Pairing
                </div>
                <div className="text-[11px] font-serif text-[#F7F6F1] truncate">
                  {currentDish.winePairing}
                </div>
              </div>
            </div>
          </div>

          {/* Floating Certified Provenance Stamp (Bottom Right) */}
          <div className="absolute -bottom-5 right-0 sm:-bottom-8 sm:-right-2 z-20 animate-float-reverse max-w-[90%]">
            <div className="flex items-center gap-2.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-2xl bg-[#071F1A]/95 border border-[#E6F0E9]/25 text-xs shadow-2xl backdrop-blur-xl">
              <Leaf className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold font-serif">
                  Certified Provenance
                </div>
                <div className="text-[11px] font-serif text-[#F7F6F1] truncate">
                  {currentDish.provenance}
                </div>
              </div>
            </div>
          </div>

          {/* Central Dish Plate on Luxury Charger Plate */}
          <div className="relative group p-4 sm:p-6 my-4 sm:my-0">
            {/* Ambient Warm Golden Rim Glow */}
            <div className="absolute inset-0 rounded-full bg-[#C8A96A]/10 blur-2xl pointer-events-none" />

            {/* Charger Plate with Textured Bronze Rim */}
            <div className="relative w-64 h-64 sm:w-[420px] sm:h-[420px] rounded-full p-3.5 sm:p-5 bg-gradient-to-br from-[#1A2521] via-[#0E1513] to-[#060B09] border-[5px] border-[#C8A96A]/30 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.95)] transition-all duration-700 group-hover:border-[#C8A96A]/60 group-hover:scale-[1.02]">
              <div className="absolute inset-3 sm:inset-4 rounded-full border border-dashed border-[#C8A96A]/20 pointer-events-none animate-spin-slow" />

              <div className="relative w-full h-full rounded-full overflow-hidden shadow-2xl border border-white/10">
                <Image
                  key={currentDish.id}
                  src={currentDish.imageUrl}
                  alt={currentDish.name}
                  fill
                  priority
                  className="object-cover group-hover:scale-105 transition-transform duration-700 brightness-[0.95] contrast-[1.05]"
                  sizes="(max-width: 768px) 320px, 420px"
                />
                <div className="absolute inset-0 bg-radial-gradient from-transparent via-transparent to-black/40 pointer-events-none" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
