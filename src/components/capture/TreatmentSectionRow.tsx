"use client";

import React from "react";
import { Label } from "@/components/ui/label";

interface TreatmentSectionRowProps {
  sec: any;
  secFields: any[];
  formData: Record<string, any>;
  ruleEffects: any;
  invalidFieldIds: Set<string>;
  secSlotIndex: number;
  isLastVisibleTreatmentSec: boolean;
  maxUnlockedSlot: number;
  onClearSectionData: (secFields: any[]) => void;
  onUnlockAllSlots: () => void;
  renderControlNodeOnly: (field: any) => React.ReactNode;
}

export function TreatmentSectionRow({
  sec,
  secFields,
  formData,
  ruleEffects,
  invalidFieldIds,
  secSlotIndex,
  isLastVisibleTreatmentSec,
  maxUnlockedSlot,
  onClearSectionData,
  onUnlockAllSlots,
  renderControlNodeOnly,
}: TreatmentSectionRowProps) {
  return (
    <div key={sec.id} className="bg-card border-b border-border">
      <div className="bg-muted/50 border-b border-border px-3 md:px-4 py-2 flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-medium text-foreground font-khmer">
          {sec.displayName || sec.name}
        </h4>
        {secSlotIndex > 1 && (
          <button
            type="button"
            onClick={() => onClearSectionData(secFields)}
            className="h-7 px-2.5 text-[11px] text-destructive hover:bg-destructive/10 border border-destructive/20 rounded-lg font-medium transition-colors cursor-pointer font-khmer"
          >
            លុប
          </button>
        )}
      </div>

      <div className="p-3 md:p-4 bg-muted/20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {secFields.map((field: any) => {
            const valToUse = formData[field.id];
            const isInvalidCell =
              invalidFieldIds.has(field.id) &&
              (valToUse === undefined || valToUse === null || String(valToUse).trim() === "");
            return (
              <div
                key={field.id}
                id={`field-container-${field.id}`}
                data-field-id={field.id}
                className={`flex flex-col gap-1.5 p-2 rounded-lg transition-all ${
                  isInvalidCell ? "border border-destructive bg-destructive/5 ring-2 ring-destructive/20" : ""
                }`}
              >
                <Label
                  htmlFor={`control-${field.id}`}
                  className="text-[11px] font-medium text-muted-foreground font-khmer truncate select-none"
                >
                  {field.displayName || field.name}
                  {(field.mandatory === true ||
                    field.compulsory === true ||
                    ruleEffects.mandatoryFieldIds?.has(field.id)) && (
                    <span className="text-destructive ml-0.5">*</span>
                  )}
                </Label>
                {renderControlNodeOnly(field)}
              </div>
            );
          })}
        </div>
      </div>

      {isLastVisibleTreatmentSec && (
        <div className="p-3 bg-muted/30 flex items-center justify-end gap-2 font-khmer border-t border-border">
          {maxUnlockedSlot < 5 && (
            <button
              type="button"
              onClick={onUnlockAllSlots}
              className="h-8 px-3 text-[13px] font-medium text-foreground bg-card border border-border rounded-lg hover:bg-muted transition-colors cursor-pointer"
            >
              បង្ហាញឱសថទាំងអស់
            </button>
          )}
        </div>
      )}
    </div>
  );
}
