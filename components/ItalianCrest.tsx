"use client";

import React from "react";
import Image from "next/image";

interface ItalianCrestProps {
  className?: string;
  variant?: "icon" | "full" | "text" | "text-sub";
}

export default function ItalianCrest({
  className = "w-16 h-16",
  variant = "icon",
}: ItalianCrestProps) {
  const srcMap = {
    icon: "/images/logo-icon.png",
    full: "/images/logo-full.png",
    text: "/images/logo-text.png",
    "text-sub": "/images/logo-text-sub.png",
  };

  const chosenSrc = srcMap[variant] || srcMap.icon;

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      <img
        src={chosenSrc}
        alt="Lumière Luxury Emblem"
        className="w-full h-full object-contain filter drop-shadow-[0_2px_10px_rgba(200,169,106,0.3)]"
      />
    </div>
  );
}
