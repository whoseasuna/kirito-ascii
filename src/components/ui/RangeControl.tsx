"use client";

import React, { useId } from "react";

interface RangeControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  formatValue?: (val: number) => string;
  defaultValue?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export default function RangeControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  formatValue,
  defaultValue,
  disabled = false,
  onChange,
}: RangeControlProps) {
  const id = useId();
  const display = formatValue ? formatValue(value) : `${value}${unit}`;
  const isModified = defaultValue !== undefined && Math.abs(value - defaultValue) > step * 0.01;

  return (
    <div className={`select-none ${disabled ? "opacity-45" : ""}`}>
      <div className="flex items-center justify-between gap-2 mb-0.5">
        <label
          htmlFor={id}
          className="text-[11px] tracking-[0.02em] text-[#b4b4bd] leading-none cursor-pointer"
          onDoubleClick={() => {
            if (!disabled && defaultValue !== undefined) onChange(defaultValue);
          }}
          title={defaultValue !== undefined ? "Double-click to reset" : undefined}
        >
          {label}
        </label>
        <button
          type="button"
          onClick={() => {
            if (!disabled && defaultValue !== undefined) onChange(defaultValue);
          }}
          disabled={disabled || !isModified}
          tabIndex={isModified ? 0 : -1}
          title={isModified ? "Click to reset to default" : undefined}
          className={`font-mono text-[11px] tabular-nums leading-none px-1 py-0.5 rounded-[2px] transition-colors ${
            isModified
              ? "text-[#e4a14d] hover:bg-[#212126] cursor-pointer"
              : "text-[#7a7a85] cursor-default"
          }`}
        >
          {display}
        </button>
      </div>
      <input
        id={id}
        type="range"
        className="studio-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
