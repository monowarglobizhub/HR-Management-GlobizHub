"use client";

// src/components/common/StateCitySelect.tsx
// Cascading State → City dropdowns backed by the bundled geo dataset
// (src/lib/geo/city-state) — reuse anywhere a location is entered.

import { useMemo, useState } from "react";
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
  // v3.24.0 — "Other (not listed)" swaps the dropdown for a text input so
  // any place can be entered, not just the bundled dataset.
  const [stateOther, setStateOther] = useState(false);
  const [cityOther, setCityOther] = useState(false);
  const states = useMemo(() => getStatesByCountry(countryCode), [countryCode]);
  const cities = useMemo(
    () => (state ? getCitiesByState(countryCode, state) : []),
    [countryCode, state],
  );

  return (
    <div className={`grid grid-cols-2 gap-2 ${className}`}>
      {stateOther ? (
        <div className="space-y-0.5">
          <input
            type="text"
            value={state}
            disabled={disabled}
            onChange={(e) => onStateChange(e.target.value)}
            placeholder="Type state / region"
            className="w-full h-8 text-sm rounded-md border border-input bg-background px-2 focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => {
              setStateOther(false);
              onStateChange("");
              onCityChange("");
            }}
            className="text-[10px] text-primary underline"
          >
            Choose from list
          </button>
        </div>
      ) : (
        <select
          value={state}
          disabled={disabled}
          onChange={(e) => {
            if (e.target.value === "__OTHER__") {
              setStateOther(true);
              onStateChange("");
            } else {
              setCityOther(false);
              onStateChange(e.target.value);
            }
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
          <option value="__OTHER__">Other (not listed)</option>
        </select>
      )}
      {cityOther || (stateOther && state !== "") ? (
        <div className="space-y-0.5">
          <input
            type="text"
            value={city}
            disabled={disabled}
            onChange={(e) => onCityChange(e.target.value)}
            placeholder="Type city / town"
            className="w-full h-8 text-sm rounded-md border border-input bg-background px-2 focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => {
              setCityOther(false);
              onCityChange("");
            }}
            className="text-[10px] text-primary underline"
          >
            Choose from list
          </button>
        </div>
      ) : (
        <select
          value={city}
          disabled={disabled || !state}
          onChange={(e) => {
            if (e.target.value === "__OTHER__") {
              setCityOther(true);
              onCityChange("");
            } else {
              onCityChange(e.target.value);
            }
          }}
          className="w-full h-8 text-sm rounded-md border border-input bg-background px-2 focus:outline-none focus:border-primary disabled:opacity-50"
        >
          <option value="">{cityPlaceholder}</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value="__OTHER__">Other (not listed)</option>
        </select>
      )}
    </div>
  );
}
