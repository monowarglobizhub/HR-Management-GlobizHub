"use client";

// src/components/common/StateCitySelect.tsx
// Cascading State → City dropdowns backed by the bundled geo dataset
// (src/lib/geo/city-state) — reuse anywhere a location is entered.

import { useMemo } from "react";
import { getStatesByCountry, getCitiesByState } from "@/lib/geo/city-state";

interface StateCitySelectProps {
  countryCode?: string;
  state?: string;
  city?: string;
  onStateChange: (state: string) => void;
  onCityChange: (city: string) => void;
  className?: string;
  disabled?: boolean;
  statePlaceholder?: string;
  cityPlaceholder?: string;
}

export default function StateCitySelect({
  countryCode = "IN",
  state = "",
  city = "",
  onStateChange,
  onCityChange,
  className = "",
  disabled = false,
  statePlaceholder = "State",
  cityPlaceholder = "City",
}: StateCitySelectProps) {
  const states = useMemo(() => getStatesByCountry(countryCode), [countryCode]);
  const cities = useMemo(
    () => (state ? getCitiesByState(countryCode, state) : []),
    [countryCode, state],
  );

  return (
    <div className={`grid grid-cols-2 gap-2 ${className}`}>
      <select
        value={state}
        disabled={disabled}
        onChange={(e) => {
          onStateChange(e.target.value);
          onCityChange("");
        }}
        className="w-full h-8 text-sm rounded-md border border-input bg-background px-2 focus:outline-none focus:border-primary"
      >
        <option value="">{statePlaceholder}</option>
        {states.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <select
        value={city}
        disabled={disabled || !state}
        onChange={(e) => onCityChange(e.target.value)}
        className="w-full h-8 text-sm rounded-md border border-input bg-background px-2 focus:outline-none focus:border-primary disabled:opacity-50"
      >
        <option value="">{cityPlaceholder}</option>
        {cities.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </div>
  );
}
