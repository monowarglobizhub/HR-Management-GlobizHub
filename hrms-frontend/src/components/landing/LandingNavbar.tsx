"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import Logo from "@/components/brand/Logo";
import { cn } from "@/lib/utils";
import { Menu, X, ArrowRight } from "lucide-react";
import { MenuItem } from "@/lib/cms-types";

const DEFAULT_MENU: MenuItem[] = [
  { id: "d1", label: "Core HR", href: "#core-hr" },
  { id: "d2", label: "Attendance & Leave", href: "#attendance" },
  { id: "d3", label: "Payroll & Payslips", href: "#payroll" },
  { id: "d4", label: "Shifts & Tasks", href: "#operations" },
  { id: "d5", label: "Pricing", href: "#pricing" },
  { id: "d6", label: "FAQ", href: "#faq" },
];

interface LandingNavbarProps {
  header?: {
    menuItems?: MenuItem[];
    signInLabel?: string;
    signInHref?: string;
    ctaLabel?: string;
    ctaHref?: string;
  };
}

export default function LandingNavbar({ header }: LandingNavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const NAV_LINKS =
    header?.menuItems && header.menuItems.length > 0
      ? header.menuItems
      : DEFAULT_MENU;
  const signInLabel = header?.signInLabel ?? "Sign In";
  const signInHref = header?.signInHref ?? "/login";
  const ctaLabel = header?.ctaLabel ?? "Get Started";
  const ctaHref = header?.ctaHref ?? "/register/wizard";

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Lock body scroll while the mobile menu is open; close on escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  return (
    <nav
      className={cn(
        "sticky top-0 z-50 w-full transition-all duration-300",
        scrolled
          ? "bg-card/90 dark:bg-slate-950/90 backdrop-blur-2xl shadow-lg shadow-black/5 dark:shadow-black/40 border-b border-border/80 py-3"
          : "bg-card/70 dark:bg-slate-950/70 backdrop-blur-xl border-b border-border/40 py-4"
      )}
    >
      <div className="flex items-center justify-between px-6 max-w-7xl mx-auto">

        {/* Brand Logo */}
        <Link href="/" className="flex items-center space-x-3 text-2xl font-bold tracking-tight hover:opacity-95 transition-opacity">
          <Logo variant="text-lockup" size="md" />
        </Link>

        {/* Desktop Nav Links */}
        <div className="hidden lg:flex items-center space-x-1 text-sm font-medium">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="px-3.5 py-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-all duration-200"
            >
              {l.label}
            </Link>
          ))}
        </div>

        {/* Desktop Action Buttons */}
        <div className="hidden md:flex items-center space-x-3">
          <Link href={signInHref}>
            <Button variant="ghost" className="text-muted-foreground hover:text-foreground hover:bg-muted/70 font-semibold text-sm rounded-xl px-4 h-10 transition-all">
              {signInLabel}
            </Button>
          </Link>
          <Link href={ctaHref}>
            <Button className="bg-primary hover:bg-primary/90 text-slate-900 font-bold px-5 h-10 rounded-xl shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30 transition-all transform hover:-translate-y-0.5 active:scale-95 cursor-pointer inline-flex items-center gap-1.5">
              {ctaLabel}
              <ArrowRight className="w-4 h-4 ml-0.5" />
            </Button>
          </Link>
        </div>

        {/* Mobile Menu Button */}
        <div className="lg:hidden flex items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="text-foreground hover:bg-muted/70 rounded-xl transition-colors"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </Button>
        </div>
      </div>

      {/* Mobile Dropdown Menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-card/95 backdrop-blur-2xl border-b border-border shadow-2xl px-6 py-6 space-y-4 max-h-[calc(100vh-72px)] overflow-y-auto animate-in slide-in-from-top-2 duration-200">
          <div className="flex flex-col space-y-1 font-medium text-sm">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
              >
                {l.label}
              </Link>
            ))}
          </div>
          <div className="pt-4 border-t border-border flex flex-col gap-2.5">
            <Link href={signInHref} onClick={() => setMobileMenuOpen(false)}>
              <Button variant="outline" className="w-full justify-center h-11 rounded-xl">{signInLabel}</Button>
            </Link>
            <Link href={ctaHref} onClick={() => setMobileMenuOpen(false)}>
              <Button className="w-full justify-center h-11 rounded-xl bg-primary hover:bg-primary/90 text-slate-900 font-bold shadow-md shadow-primary/20">
                {ctaLabel}
              </Button>
            </Link>
          </div>
        </div>
      )}
    </nav>
  );
}
