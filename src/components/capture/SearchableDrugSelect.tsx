"use client";

import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";

interface SearchableDrugSelectProps {
  options: any[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  disabled?: boolean;
  isMedicine?: boolean;
  id?: string;
}

export function SearchableDrugSelect({
  options,
  value,
  onChange,
  placeholder,
  disabled,
  isMedicine,
  id,
}: SearchableDrugSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selectedOpt = options.find((o) => (o.code || o.name) === value);
  const filtered = options.filter(
    (o) =>
      (o.displayName || o.name || "")
        .toLowerCase()
        .includes(search.toLowerCase()) ||
      (o.code || "").toLowerCase().includes(search.toLowerCase())
  );

  const defaultPlaceholder = isMedicine ? "ជ្រើសរើសឱសថ/ថ្នាំ..." : "ជ្រើសរើស...";
  const displayPlaceholder = placeholder || defaultPlaceholder;

  return (
    <div className="relative w-full">
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        className="w-full h-9 px-3 text-left text-xs bg-white border border-slate-200 rounded-md flex items-center justify-between focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        <span className={selectedOpt ? "text-slate-900 font-semibold font-khmer" : "text-slate-400 font-khmer"}>
          {selectedOpt ? (selectedOpt.displayName || selectedOpt.name) : displayPlaceholder}
        </span>
        <ChevronDown className="h-4 w-4 text-slate-400 shrink-0 ml-2" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-xl p-2 animate-in fade-in duration-150">
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isMedicine ? "ស្វែងរកឱសថ/ថ្នាំ..." : "ស្វែងរក..."}
                className="w-full h-8 pl-8 pr-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-500 font-khmer"
                autoFocus
              />
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-md border border-slate-100">
              {filtered.length > 0 ? (
                filtered.map((opt) => (
                  <button
                    key={opt.id || opt.code || opt.name}
                    type="button"
                    onClick={() => {
                      onChange(opt.code || opt.name);
                      setOpen(false);
                      setSearch("");
                    }}
                    className={`w-full text-left px-3 py-2 text-xs hover:bg-blue-50 hover:text-blue-600 transition-colors font-khmer flex items-center justify-between ${
                      (opt.code || opt.name) === value ? "bg-blue-50 font-bold text-blue-600" : "text-slate-700"
                    }`}
                  >
                    <span>{opt.displayName || opt.name}</span>
                    {opt.code && <span className="text-[10px] text-slate-400 font-mono ml-2">{opt.code}</span>}
                  </button>
                ))
              ) : (
                <div className="p-3 text-xs text-slate-400 text-center font-khmer">មិនមានទិន្នន័យត្រូវគ្នានឹងការស្វែងរក</div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
