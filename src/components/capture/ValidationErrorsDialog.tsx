"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";

export interface MissingFieldInfo {
  id: string;
  name: string;
  tab: string;
}

interface ValidationErrorsDialogProps {
  validationErrors: MissingFieldInfo[];
  onClose: () => void;
  onNavigateToField: (item: MissingFieldInfo) => void;
  isKm: boolean;
}

export function ValidationErrorsDialog({
  validationErrors,
  onClose,
  onNavigateToField,
  isKm,
}: ValidationErrorsDialogProps) {
  return (
    <Dialog open={validationErrors.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md max-h-[80vh] flex flex-col font-khmer">
        <DialogHeader>
          <DialogTitle className="text-red-600 flex items-center gap-2 text-base font-bold">
            <AlertCircle className="h-5 w-5 shrink-0" />
            {isKm ? "កំហុសក្នុងការផ្ទៀងផ្ទាត់ទិន្នន័យ" : "Validation Errors"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500 mt-1">
            {isKm ? "សូមចុចលើវាលទិន្នន័យខាងក្រោមដើម្បីទៅបំពេញជាមុនសិន ៖" : "Click on any field below to navigate directly to it:"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 my-3">
          <ul className="space-y-2">
            {validationErrors.map((item, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => onNavigateToField(item)}
                  className="w-full text-left text-xs text-red-700 bg-red-50 hover:bg-red-100/90 p-3 rounded-xl border border-red-200/90 leading-relaxed font-semibold flex items-center justify-between gap-3 transition-all cursor-pointer group shadow-2xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-500 shrink-0 group-hover:scale-125 transition-transform" />
                    <span>{isKm ? `វាលទិន្នន័យចាំបាច់ '${item.name}' មិនទាន់បានបំពេញ` : `Mandatory field '${item.name}' is not present`}</span>
                  </div>
                  <span className="text-[11px] font-bold text-red-600 bg-white border border-red-200 px-2 py-0.5 rounded-md shadow-2xs shrink-0 group-hover:bg-red-600 group-hover:text-white transition-colors font-khmer">
                    {isKm ? "ទៅបំពេញ" : "Go to field"} →
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} className="h-9 px-4 text-xs font-bold rounded-xl cursor-pointer">
            {isKm ? "បិទ" : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
