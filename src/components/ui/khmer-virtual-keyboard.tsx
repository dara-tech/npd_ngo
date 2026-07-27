"use client";

import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { Keyboard, X, Delete } from "lucide-react";

const KHMER_CONSONANTS = [
  "ក", "ខ", "គ", "ឃ", "ង",
  "ច", "ឆ", "ជ", "ឈ", "ញ",
  "ដ", "ឋ", "ឌ", "ឍ", "ណ",
  "ត", "ថ", "ទ", "ធ", "ន",
  "ប", "ផ", "ព", "ភ", "ម",
  "យ", "រ", "ល", "វ", "ស",
  "ហ", "ឡ", "អ"
];

const KHMER_VOWELS = [
  "ា", "ិ", "ី", "ឹ", "ឺ", "ុ", "ូ", "ួ", 
  "ើ", "ឿ", "ៀ", "េ", "ែ", "ៃ", "ោ", "ៅ", 
  "ំ", "ះ", "៉", "៊", "៍", "៌", "័", "៏", "្"
];

interface KhmerVirtualKeyboardProps {
  onInsert: (char: string) => void;
  onBackspace: () => void;
  onDone?: () => void;
}

export function KhmerVirtualKeyboard({ onInsert, onBackspace, onDone }: KhmerVirtualKeyboardProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = () => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const popoverWidth = 320;
      let left = rect.right - popoverWidth;
      if (left < 10) left = 10;
      let top = rect.bottom + 6;
      if (top + 340 > window.innerHeight) {
        top = Math.max(10, rect.top - 340);
      }
      setCoords({ top, left });
    }
  };

  const toggleOpen = () => {
    if (!open) {
      updatePosition();
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (open) {
      const handleScroll = () => updatePosition();
      window.addEventListener("scroll", handleScroll, true);
      window.addEventListener("resize", handleScroll);
      return () => {
        window.removeEventListener("scroll", handleScroll, true);
        window.removeEventListener("resize", handleScroll);
      };
    }
  }, [open]);

  const handleDone = () => {
    setOpen(false);
    if (onDone) onDone();
  };

  const keyboardContent = open && mounted ? (
    <div 
      className="fixed z-[9999] p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-2xl w-80 font-khmer animate-in fade-in zoom-in-95"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`
      }}
    >
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
        <span className="text-xs font-bold text-slate-800">ក្តារចុចអក្សរខ្មែរ (Virtual Keyboard)</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Consonants Grid */}
      <div className="mb-3">
        <span className="text-[10px] font-bold text-slate-400 block mb-1">ព្យញ្ជនៈ (Consonants)</span>
        <div className="grid grid-cols-7 gap-1">
          {KHMER_CONSONANTS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onInsert(c)}
              className="h-7 text-xs font-medium bg-slate-50 hover:bg-blue-600 hover:text-white border border-slate-200/80 rounded-md transition-all active:scale-95 cursor-pointer flex items-center justify-center shadow-2xs"
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {/* Vowels & Diacritics Grid */}
      <div className="mb-3">
        <span className="text-[10px] font-bold text-slate-400 block mb-1">ស្រៈ & សញ្ញា (Vowels & Signs)</span>
        <div className="grid grid-cols-7 gap-1">
          {KHMER_VOWELS.map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onInsert(v)}
              className="h-7 text-xs font-medium bg-slate-50 hover:bg-blue-600 hover:text-white border border-slate-200/80 rounded-md transition-all active:scale-95 cursor-pointer flex items-center justify-center shadow-2xs"
            >
              {v === "្" ? "ជើង" : `◌${v}`}
            </button>
          ))}
        </div>
      </div>

      {/* Action Row */}
      <div className="flex items-center gap-1.5 pt-2.5 border-t border-slate-100">
        <button
          type="button"
          onClick={() => onInsert(" ")}
          className="flex-1 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-200 text-slate-700 transition-colors cursor-pointer"
        >
          ដកឃ្លា
        </button>
        <button
          type="button"
          onClick={onBackspace}
          className="px-2.5 py-1.5 text-xs font-semibold bg-red-50 text-red-600 hover:bg-red-100 rounded-lg border border-red-200 transition-colors flex items-center gap-1 cursor-pointer"
        >
          <Delete className="w-3.5 h-3.5" />
          លុប
        </button>
        <button
          type="button"
          onClick={handleDone}
          className="px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
        >
          រួចរាល់ ↵
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
        title="ក្តារចុចអក្សរខ្មែរ (Khmer Virtual Keyboard)"
      >
        <Keyboard className="w-4 h-4" />
      </button>

      {mounted && keyboardContent && createPortal(keyboardContent, document.body)}
    </>
  );
}
