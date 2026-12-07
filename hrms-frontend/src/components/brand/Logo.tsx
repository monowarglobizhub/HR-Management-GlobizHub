"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";
import { useBranding } from "@/lib/use-branding";

interface LogoProps {
  variant?: "emblem" | "full" | "horizontal" | "text-lockup";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  showTagline?: boolean;
  priority?: boolean;
}

const sizeConfig = {
  xs: {
    emblem: 20,
    text: "text-sm",
    tagline: "text-[9px]",
    horizontalH: 22,
    horizontalW: 88,
    fullH: 30,
    fullW: 36,
  },
  sm: {
    emblem: 28,
    text: "text-base",
    tagline: "text-[10px]",
    horizontalH: 28,
    horizontalW: 115,
    fullH: 42,
    fullW: 50,
  },
  md: {
    emblem: 36,
    text: "text-xl",
    tagline: "text-[11px]",
    horizontalH: 36,
    horizontalW: 150,
    fullH: 56,
    fullW: 68,
  },
  lg: {
    emblem: 48,
    text: "text-2xl",
    tagline: "text-xs",
    horizontalH: 48,
    horizontalW: 200,
    fullH: 72,
    fullW: 88,
  },
  xl: {
    emblem: 64,
    text: "text-3xl",
    tagline: "text-sm",
    horizontalH: 64,
    horizontalW: 260,
    fullH: 96,
    fullW: 116,
  },
};

export default function Logo({
  variant = "text-lockup",
  size = "md",
  className,
  showTagline = false,
  priority = false,
}: LogoProps) {
  const cfg = sizeConfig[size];
  // v3.8: super-admin branding assets override the built-in art when set.
  const { loginLogoUrl, sidebarLogoUrl } = useBranding();

  if (variant === "emblem") {
    const src = loginLogoUrl || "/logo-emblem.png";
    return (
      <div
        className={cn("relative inline-flex items-center justify-center shrink-0", className)}
        style={{ width: cfg.emblem, height: cfg.emblem }}
      >
        <Image
          src={src}
          alt="GlobizHR Logo"
          width={cfg.emblem * 2}
          height={cfg.emblem * 2}
          priority={priority}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  if (variant === "full") {
    return (
      <div
        className={cn("relative inline-flex flex-col items-center justify-center shrink-0", className)}
        style={{ width: cfg.fullW * 2, height: cfg.fullH * 2 }}
      >
        <Image
          src="/logo.png"
          alt="GlobizHR Logo"
          fill
          priority={priority}
          className="object-contain"
        />
      </div>
    );
  }

  if (variant === "horizontal") {
    return (
      <div
        className={cn("relative inline-flex items-center shrink-0", className)}
        style={{ width: cfg.horizontalW, height: cfg.horizontalH }}
      >
        <Image
          src="/logo-horizontal.png"
          alt="GlobizHR"
          fill
          priority={priority}
          className="object-contain"
        />
      </div>
    );
  }

  // "text-lockup": Emblem + Crisp Typography (with optional tagline).
  // v3.8: a super-admin sidebar logo replaces the whole lockup image.
  if (sidebarLogoUrl) {
    return (
      <div
        className={cn("relative inline-flex items-center justify-center shrink-0", className)}
        style={{ height: cfg.emblem }}
      >
        <Image
          src={sidebarLogoUrl}
          alt="GlobizHR"
          width={cfg.emblem * 4}
          height={cfg.emblem * 2}
          priority={priority}
          className="h-full w-auto object-contain"
        />
      </div>
    );
  }

  return (
    <div className={cn("inline-flex items-center gap-2.5 shrink-0 select-none", className)}>
      <div className="relative shrink-0 flex items-center justify-center" style={{ width: cfg.emblem, height: cfg.emblem }}>
        <Image
          src="/logo-emblem.png"
          alt="GlobizHR Logo"
          width={400}
          height={298}
          priority={priority}
          className="h-full w-full object-contain"
        />
      </div>
      <div className="flex flex-col leading-none">
        <div className={cn("font-black tracking-tight", cfg.text)}>
          <span className="text-[#0066B2] dark:text-[#38BDF8]">Globiz</span>
          <span className="text-[#F7941D]">Hr</span>
          {/* Registered trademark notice — superscript TM on the wordmark */}
          <span className="align-top text-[0.45em] font-semibold leading-none opacity-80 ml-px">™</span>
        </div>
        {showTagline && (
          <span className={cn("text-muted-foreground font-medium tracking-tight mt-0.5", cfg.tagline)}>
            A complete HR management solution
          </span>
        )}
      </div>
    </div>
  );
}
