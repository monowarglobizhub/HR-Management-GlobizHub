"use client";

// src/lib/currency.ts
// Company-wide currency support: money is formatted with the currency
// configured in the company settings (CompanySettings.currency), defaulting
// to INR everywhere.

import { useViewMode } from "@/context/ViewModeContext";

export const DEFAULT_CURRENCY = "INR";

export function getCompanyCurrency(user: any): string {
  return (
    user?.company?.settings?.currency ||
    user?.company?.currency ||
    DEFAULT_CURRENCY
  );
}

export function formatMoney(
  amount: any,
  currency: string = DEFAULT_CURRENCY,
  opts?: { decimals?: number },
): string {
  const n = Number(amount ?? 0);
  const safeCurrency = currency || DEFAULT_CURRENCY;
  const decimals = opts?.decimals ?? 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: safeCurrency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(n);
  } catch {
    // Fallback for an invalid currency code
    return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: decimals })}`;
  }
}

export function currencySymbol(currency: string = DEFAULT_CURRENCY): string {
  try {
    const parts = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || DEFAULT_CURRENCY,
      maximumFractionDigits: 0,
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value || "₹";
  } catch {
    return "₹";
  }
}

/** React hook — returns the company currency + a bound formatter. */
export function useCurrency() {
  const { user } = useViewMode();
  const currency = getCompanyCurrency(user);
  return {
    currency,
    format: (amount: any, opts?: { decimals?: number }) =>
      formatMoney(amount, currency, opts),
  };
}
