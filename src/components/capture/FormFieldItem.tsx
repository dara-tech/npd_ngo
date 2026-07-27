"use client";

import React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SearchableDrugSelect } from "./SearchableDrugSelect";
import { KhmerVirtualKeyboard } from "@/components/ui/khmer-virtual-keyboard";

interface FormFieldItemProps {
  field: any;
  index: number;
  formData: Record<string, any>;
  ruleEffects: any;
  optionSets: Record<string, any[]>;
  invalidFieldIds: Set<string>;
  maxUnlockedSlot: number;
  getFieldMedicineSlotIndex: (field: any) => number | null;
  handleInputChangeWithSmartLogic: (id: string, value: string, field: any) => void;
  focusNext: (fieldId: string) => void;
  handleRadioGroupKeyDown: (e: React.KeyboardEvent<HTMLDivElement>, fieldId: string, fieldObj: any) => void;
  handleKeyDownAdvance: (e: React.KeyboardEvent<HTMLElement>, fieldId: string) => void;
  forceSingleCol?: boolean;
}

export const FormFieldItem = React.memo(function FormFieldItem({
  field,
  index,
  formData,
  ruleEffects,
  optionSets,
  invalidFieldIds,
  maxUnlockedSlot,
  getFieldMedicineSlotIndex,
  handleInputChangeWithSmartLogic,
  focusNext,
  handleRadioGroupKeyDown,
  handleKeyDownAdvance,
  forceSingleCol = false,
}: FormFieldItemProps) {
  if (!field || ruleEffects.hiddenFields?.has(field.id)) return null;

  // Drug Slot Cascade check
  const slotIdx = getFieldMedicineSlotIndex(field);
  if (slotIdx != null && slotIdx > maxUnlockedSlot) return null;

  const name = field.displayName || field.name;
  // Use DHIS2 "Mandatory" / compulsory from program config, plus program-rule mandatory
  const isMandatory =
    field.mandatory === true ||
    field.mandatory === "true" ||
    field.mandatory === 1 ||
    field.mandatory === "1" ||
    field.compulsory === true ||
    field.compulsory === "true" ||
    field.compulsory === 1 ||
    field.compulsory === "1" ||
    ruleEffects.mandatoryFieldIds?.has(field.id);
  const assignedValues = (ruleEffects.assignedValues || {}) as Record<string, any>;
  const assignedValue = assignedValues[field.id];
  const valueToUse = assignedValue !== undefined ? assignedValue : (formData[field.id] || "");
  const isDisabled = assignedValue !== undefined;
  const options = field.optionSet?.id ? optionSets[field.optionSet.id] : null;
  const valueType = field.valueType || "TEXT";

  let controlNode: React.ReactNode = null;

  if (valueType === "BOOLEAN") {
    const isYes = valueToUse === "true" || valueToUse === true;
    const isNo = valueToUse === "false" || valueToUse === false;
    controlNode = (
      <RadioGroup
        id={`control-${field.id}`}
        value={String(valueToUse)}
        onValueChange={(val) => {
          handleInputChangeWithSmartLogic(field.id, val, field);
          focusNext(field.id);
        }}
        onKeyDown={(e) => handleRadioGroupKeyDown(e, field.id, field)}
        disabled={isDisabled}
        className="flex items-center space-x-6 py-1 outline-none"
      >
        <div className="flex items-center space-x-2">
          <RadioGroupItem value="false" id={`radio-${field.id}-false`} className={`border-red-500 text-red-600 focus:ring-red-500 ${isNo ? 'bg-red-50 border-red-600' : ''}`} />
          <Label htmlFor={`radio-${field.id}-false`} className={`text-xs cursor-pointer select-none ${isNo ? 'text-red-600 font-bold' : 'text-slate-700 font-medium'}`}>ទេ</Label>
        </div>
        <div className="flex items-center space-x-2">
          <RadioGroupItem value="true" id={`radio-${field.id}-true`} className={`border-emerald-500 text-emerald-600 focus:ring-emerald-500 ${isYes ? 'bg-emerald-50 border-emerald-600' : ''}`} />
          <Label htmlFor={`radio-${field.id}-true`} className={`text-xs cursor-pointer select-none ${isYes ? 'text-emerald-600 font-bold' : 'text-slate-700 font-medium'}`}>បាទ/ចាស</Label>
        </div>
      </RadioGroup>
    );
  } else if (valueType === "TRUE_ONLY") {
    controlNode = (
      <div className="flex items-center space-x-2 py-1">
        <input
          type="checkbox"
          id={`control-${field.id}`}
          checked={valueToUse === "true" || valueToUse === true}
          disabled={isDisabled}
          onChange={(e) => {
            handleInputChangeWithSmartLogic(field.id, e.target.checked ? "true" : "", field);
            focusNext(field.id);
          }}
          onKeyDown={(e) => handleKeyDownAdvance(e, field.id)}
          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
        />
        <Label htmlFor={`control-${field.id}`} className="text-xs font-medium text-slate-700 cursor-pointer select-none">មាន (Yes)</Label>
      </div>
    );
  } else if (valueType === "LONG_TEXT") {
    controlNode = (
      <textarea
        id={`control-${field.id}`}
        value={valueToUse}
        disabled={isDisabled}
        onChange={(e) => handleInputChangeWithSmartLogic(field.id, e.target.value, field)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            focusNext(field.id);
          }
        }}
        placeholder={name}
        rows={3}
        className="w-full p-2 text-xs border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none font-khmer font-medium"
      />
    );
  } else if (options && options.length > 0) {
    if (options.length <= 8) {
      controlNode = (
        <RadioGroup 
          id={`control-${field.id}`}
          value={valueToUse} 
          onValueChange={(val) => {
            handleInputChangeWithSmartLogic(field.id, val, field);
            focusNext(field.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              focusNext(field.id);
            }
          }}
          disabled={isDisabled}
          className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-2 py-1"
        >
          {options.map((opt: any) => {
            const optVal = opt.code || opt.name;
            const optId = `radio-${field.id}-${opt.id}`;
            return (
              <div key={opt.id} className="flex items-center space-x-2">
                <RadioGroupItem value={optVal} id={optId} className="text-blue-600 focus:ring-blue-500" />
                <Label htmlFor={optId} className="text-xs font-normal text-slate-800 cursor-pointer select-none">
                  {opt.displayName || opt.name}
                </Label>
              </div>
            );
          })}
        </RadioGroup>
      );
    } else {
      const isMedicineField = (name || "").toLowerCase().includes("ឈ្មោះឱសថ") || (name || "").toLowerCase().includes("medicine name");
      controlNode = (
        <SearchableDrugSelect
          options={options}
          value={valueToUse}
          onChange={(val) => {
            handleInputChangeWithSmartLogic(field.id, val, field);
            focusNext(field.id);
          }}
          placeholder={isMedicineField ? "ជ្រើសរើសឱសថ/ថ្នាំ..." : "ជ្រើសរើស..."}
          isMedicine={isMedicineField}
          disabled={isDisabled}
          id={`control-${field.id}`}
        />
      );
    }
  }

  const isDobField = valueType === "AGE" || 
                     name.toLowerCase().includes("date of birth") || 
                     name.toLowerCase().includes("ថ្ងៃខែឆ្នាំកំណើត") || 
                     name.toLowerCase().includes("dob");

  if (!controlNode && isDobField) {
    const dobVal = valueToUse || "";
    let ageVal = "";
    if (dobVal) {
      const birthYear = new Date(dobVal).getFullYear();
      if (!isNaN(birthYear) && birthYear > 1900) {
        const calculatedAge = new Date().getFullYear() - birthYear;
        if (calculatedAge >= 0) ageVal = calculatedAge.toString();
      }
    }

    controlNode = (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-medium text-slate-500 font-khmer">ថ្ងៃខែឆ្នាំកំណើត</span>
          <Input
            id={`control-${field.id}-dob`}
            type="date"
            value={dobVal}
            disabled={isDisabled}
            onChange={(e) => handleInputChangeWithSmartLogic(field.id, e.target.value, field)}
            onKeyDown={(e) => handleKeyDownAdvance(e, field.id)}
            className="w-full h-8 text-xs bg-white border-slate-200 font-khmer focus:ring-1 focus:ring-blue-500 px-1.5"
          />
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-medium text-slate-500 font-khmer">អាយុ</span>
          <div className="relative">
            <Input
              id={`control-${field.id}-age`}
              type="number"
              min={0}
              max={120}
              placeholder="ឆ្នាំ"
              value={ageVal}
              disabled={isDisabled}
              onChange={(e) => {
                const ageNum = parseInt(e.target.value, 10);
                if (!isNaN(ageNum) && ageNum >= 0 && ageNum < 120) {
                  const bYear = new Date().getFullYear() - ageNum;
                  handleInputChangeWithSmartLogic(field.id, `${bYear}-01-01`, field);
                } else if (e.target.value === "") {
                  handleInputChangeWithSmartLogic(field.id, "", field);
                }
              }}
              onKeyDown={(e) => handleKeyDownAdvance(e, field.id)}
              className="w-full h-8 text-xs bg-white border-slate-200 font-khmer pr-6 px-2 focus:ring-1 focus:ring-blue-500"
            />
            <span className="absolute right-1.5 top-1.5 text-[10px] text-slate-400 font-khmer pointer-events-none">ឆ្នាំ</span>
          </div>
        </div>
      </div>
    );
  } else if (!controlNode) {
    const fieldText = `${field.id || ""} ${name || ""}`.toLowerCase();
    const isNumericType = valueType.includes("NUMBER") || valueType.includes("INTEGER") || valueType === "PHONE_NUMBER" || valueType === "AGE";
    const isCodeOrNumberField = isNumericType || 
                                fieldText.includes("លេខ") || 
                                fieldText.includes("code") || 
                                fieldText.includes("id poor") || 
                                fieldText.includes("nssf") || 
                                fieldText.includes("smh") || 
                                fieldText.includes("uuic") || 
                                fieldText.includes("phone") || 
                                fieldText.includes("tel");

    const isNameField = !isCodeOrNumberField && (
      name.toLowerCase().includes("នាម") || 
      name.toLowerCase().includes("ឈ្មោះ") || 
      name.toLowerCase().includes("first name") || 
      name.toLowerCase().includes("last name") || 
      name.toLowerCase().includes("name")
    );

    let type = "text";
    if (isNumericType || fieldText.includes("លេខទូរស័ព្ទ") || fieldText.includes("phone")) {
      type = valueType === "PHONE_NUMBER" || fieldText.includes("phone") ? "tel" : "number";
    } else if (valueType === "DATE") type = "date";
    else if (valueType === "TIME") type = "time";
    else if (valueType === "EMAIL") type = "email";

    if (isNameField) {
      controlNode = (
        <div className="relative w-full flex items-center">
          <Input 
            id={`control-${field.id}`}
            type="text" 
            value={valueToUse} 
            onChange={(e) => handleInputChangeWithSmartLogic(field.id, e.target.value, field)}
            onKeyDown={(e) => handleKeyDownAdvance(e, field.id)}
            placeholder={name}
            disabled={isDisabled}
            className="w-full h-9 text-xs bg-white border-slate-200 shadow-none focus:ring-1 focus:ring-blue-500 font-khmer pr-8"
          />
          <div className="absolute right-1 top-1/2 -translate-y-1/2">
            <KhmerVirtualKeyboard 
              onInsert={(char) => handleInputChangeWithSmartLogic(field.id, (valueToUse || "") + char, field)}
              onBackspace={() => handleInputChangeWithSmartLogic(field.id, (valueToUse || "").slice(0, -1), field)}
              onDone={() => focusNext(field.id)}
            />
          </div>
        </div>
      );
    } else {
      controlNode = (
        <Input 
          id={`control-${field.id}`}
          type={type} 
          value={valueToUse} 
          onChange={(e) => handleInputChangeWithSmartLogic(field.id, e.target.value, field)}
          onKeyDown={(e) => handleKeyDownAdvance(e, field.id)}
          placeholder={name}
          disabled={isDisabled}
          className="w-full h-9 text-xs bg-white border-slate-200 shadow-none focus:ring-1 focus:ring-blue-500 font-khmer"
        />
      );
    }
  }

  const isFullWidth = !forceSingleCol && (valueType === "LONG_TEXT" || (options && options.length > 4));
  const isInvalid = invalidFieldIds.has(field.id) && (valueToUse === undefined || valueToUse === null || String(valueToUse).trim() === "");

  return (
    <div 
      key={field.id}
      id={`field-container-${field.id}`}
      data-field-id={field.id}
      className={`flex flex-col justify-between gap-2 p-3.5 border rounded-lg shadow-2xs transition-all min-h-[82px] ${
        isInvalid
          ? "border-red-500 bg-red-50/60 ring-2 ring-red-500/30"
          : "border-slate-200/80 bg-white hover:border-slate-300"
      } ${isFullWidth ? "col-span-1 md:col-span-2" : "col-span-1"}`}
    >
      <Label 
        htmlFor={`control-${field.id}`} 
        className="text-[11px] font-bold text-slate-700 font-khmer select-none flex items-center gap-1.5 cursor-pointer leading-tight"
      >
        <span className="text-[10px] font-semibold text-slate-500 font-mono bg-slate-100 px-1.5 py-0.5 rounded-md shrink-0">{index + 1}</span>
        <span className="truncate">{name}</span>
        {isMandatory && <span className="text-red-500 font-bold shrink-0">*</span>}
      </Label>
      <div className="w-full flex items-center min-h-[36px]">
        {controlNode}
      </div>
    </div>
  );
}, (prev, next) => {
  const id = prev.field?.id;
  if (!id || id !== next.field?.id) return false;
  if (prev.index !== next.index) return false;
  if (prev.forceSingleCol !== next.forceSingleCol) return false;
  if (prev.maxUnlockedSlot !== next.maxUnlockedSlot) return false;
  if (prev.formData[id] !== next.formData[id]) return false;
  if (prev.invalidFieldIds.has(id) !== next.invalidFieldIds.has(id)) return false;
  if (prev.ruleEffects?.hiddenFields !== next.ruleEffects?.hiddenFields) return false;
  if (prev.ruleEffects?.mandatoryFieldIds !== next.ruleEffects?.mandatoryFieldIds) return false;
  if (prev.ruleEffects?.assignedValues?.[id] !== next.ruleEffects?.assignedValues?.[id]) return false;
  const osId = prev.field?.optionSet?.id;
  if (osId && prev.optionSets?.[osId] !== next.optionSets?.[osId]) return false;
  // Handlers intentionally ignored — they use functional setState
  return true;
});
