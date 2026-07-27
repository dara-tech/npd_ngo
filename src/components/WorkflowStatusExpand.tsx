"use client";

import { useState } from "react";
import {
  ChevronDown,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  FilePenLine,
  Send,
  UserRoundCheck,
  Building2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { WorkflowStepper } from "@/components/WorkflowStepper";
import {
  workflowBadgeClass,
  workflowLabel,
  normalizeWorkflowStatus,
  WORKFLOW,
} from "@/lib/workflow";
import { Button } from "@/components/ui/button";

interface WorkflowData {
  approverL1?: string;
  approverL2?: string;
  submittedAt?: string;
  updatedAt?: string;
}

const TIMELINE_STEPS: {
  id: string;
  en: string;
  km: string;
  roleEn: string;
  roleKm: string;
  descEn: string;
  descKm: string;
  Icon: LucideIcon;
}[] = [
  {
    id: "draft",
    en: "Draft",
    km: "ព្រាង",
    roleEn: "Data Entry",
    roleKm: "អ្នកបញ្ចូលទិន្នន័យ",
    descEn: "Initial draft saved in system",
    descKm: "បានបង្កើតព័ត៌មានព្រាងក្នុងប្រព័ន្ធ",
    Icon: FilePenLine,
  },
  {
    id: "new",
    en: "New / Submitted",
    km: "ថ្មី / បានដាក់ស្នើ",
    roleEn: "Field Officer",
    roleKm: "មន្ត្រីអនុវត្តផ្ទាល់",
    descEn: "Submitted record ready for manager review",
    descKm: "បានដាក់ស្នើចូលប្រព័ន្ធត្រៀមពិនិត្យ",
    Icon: Send,
  },
  {
    id: "mgr",
    en: "Manager Approval (L1)",
    km: "ការអនុម័តថ្នាក់ទី១ (Manager)",
    roleEn: "NGO Manager",
    roleKm: "អ្នកគ្រប់គ្រងអង្គការ",
    descEn: "Reviewed and approved by NGO level 1 manager",
    descKm: "ពិនិត្យនិងអនុម័តដោយអ្នកគ្រប់គ្រងថ្នាក់ទី១",
    Icon: UserRoundCheck,
  },
  {
    id: "nchad",
    en: "NCHAD Approval (L2)",
    km: "ការអនុម័តថ្នាក់ទី២ (NCHAD)",
    roleEn: "NCHAD Admin",
    roleKm: "មន្ត្រីអង្គភាព NCHAD",
    descEn: "Final approval by NCHAD central authority",
    descKm: "ពិនិត្យនិងអនុម័តចុងក្រោយដោយ NCHAD",
    Icon: Building2,
  },
  {
    id: "sync",
    en: "Synced to DHIS2",
    km: "បានបញ្ជូនទៅ DHIS2",
    roleEn: "DHIS2 System",
    roleKm: "ប្រព័ន្ធ DHIS2",
    descEn: "Record synchronized into national DHIS2 dataset",
    descKm: "ទិន្នន័យបានភ្ជាប់សមស្របក្នុងប្រព័ន្ធ DHIS2",
    Icon: RefreshCw,
  },
];

function getStepState(
  stepIdx: number,
  statusRaw: unknown
): "completed" | "current" | "rejected" | "pending" {
  const status = normalizeWorkflowStatus(statusRaw);
  let activeIdx = 1;
  let isRejected = false;

  if (status === WORKFLOW.REJECTED) {
    activeIdx = 2;
    isRejected = true;
  } else {
    switch (status) {
      case WORKFLOW.DRAFT:
        activeIdx = 0;
        break;
      case WORKFLOW.NEW:
      case WORKFLOW.CORRECTED:
        activeIdx = 1;
        break;
      case WORKFLOW.APPROVED_L1:
        activeIdx = 2;
        break;
      case WORKFLOW.APPROVED_L2:
        activeIdx = 3;
        break;
      case WORKFLOW.SYNCED:
        activeIdx = 4;
        break;
      default:
        activeIdx = 1;
        break;
    }
  }

  if (isRejected && stepIdx === activeIdx) return "rejected";
  if (stepIdx < activeIdx || status === WORKFLOW.SYNCED) return "completed";
  if (stepIdx === activeIdx) return "current";
  return "pending";
}

function VerticalTimelineSteps({
  status,
  workflow,
  isKm = false,
}: {
  status: unknown;
  workflow?: WorkflowData;
  isKm?: boolean;
}) {
  const totalSteps = TIMELINE_STEPS.length;

  return (
    <div className="relative space-y-4">
      {TIMELINE_STEPS.map((step, idx) => {
        const state = getStepState(idx, status);
        const { Icon } = step;

        let iconBgClass = "bg-muted text-muted-foreground border-2 border-muted-foreground/30";
        let badgeBgClass = "bg-muted/50 text-muted-foreground";
        let stateText = isKm ? "មិនទាន់ដល់" : "Pending";
        let connectorColor = "bg-border";

        if (state === "completed") {
          iconBgClass = "bg-emerald-600 text-white border-2 border-emerald-600 shadow-xs";
          badgeBgClass = "bg-emerald-100 text-emerald-800 border border-emerald-200 font-medium";
          stateText = isKm ? "បានបញ្ចប់" : "Completed";
          connectorColor = "bg-emerald-600";
        } else if (state === "current") {
          iconBgClass = "bg-emerald-600 text-white border-2 border-emerald-600 ring-4 ring-emerald-500/20 shadow-md";
          badgeBgClass = "bg-emerald-50 text-emerald-700 border border-emerald-300 font-semibold";
          stateText = isKm ? "បច្ចុប្បន្ន" : "Current";
          connectorColor = "bg-border";
        } else if (state === "rejected") {
          iconBgClass = "bg-red-600 text-white border-2 border-red-600 ring-4 ring-red-500/20 shadow-md";
          badgeBgClass = "bg-red-100 text-red-800 border border-red-200 font-medium";
          stateText = isKm ? "បានបដិសេធ" : "Rejected";
          connectorColor = "bg-border";
        }

        return (
          <div key={step.id} className="relative flex items-stretch gap-3.5 group">
            {/* Step Circle Badge + Continuous Dynamic Connector Line */}
            <div className="relative flex flex-col items-center shrink-0 w-9 self-stretch">
              {/* Connector line ABOVE circle (for step 1 and later) */}
              {idx > 0 && (
                <span
                  className="absolute top-0 h-[18px] left-1/2 -translate-x-1/2 w-[2px] z-0 bg-emerald-600"
                />
              )}

              {/* Connector line BELOW circle extending to bottom of card (for non-last steps) */}
              {idx < totalSteps - 1 && (
                <span
                  className={`absolute top-[18px] bottom-0 left-1/2 -translate-x-1/2 w-[2px] z-0 transition-colors ${connectorColor}`}
                />
              )}

              {/* Step Circle Badge */}
              <div
                className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all ${iconBgClass}`}
              >
                {state === "completed" || state === "current" ? (
                  <CheckCircle2 className="h-5 w-5 stroke-[2.25]" />
                ) : state === "rejected" ? (
                  <AlertCircle className="h-5 w-5 stroke-[2.25]" />
                ) : (
                  <Icon className="h-4 w-4" />
                )}
              </div>
            </div>

            {/* Step Detail Card */}
            <div className="flex-1 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs transition-all hover:border-border/100">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[13px] font-semibold text-foreground font-khmer">
                  {isKm ? step.km : step.en}
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-khmer ${badgeBgClass}`}
                >
                  {stateText}
                </span>
              </div>

              <p className="text-[12px] text-muted-foreground font-khmer leading-relaxed">
                {isKm ? step.descKm : step.descEn}
              </p>

              {/* Role & Approver metadata if available */}
              <div className="mt-2.5 pt-2 border-t border-border/50 flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground font-khmer">
                <span>
                  {isKm ? `តួនាទី: ${step.roleKm}` : `Role: ${step.roleEn}`}
                </span>
                {idx === 2 && workflow?.approverL1 && (
                  <span className="font-medium text-foreground">
                    {isKm ? `អ្នកអនុម័ត: ${workflow.approverL1}` : `Approver: ${workflow.approverL1}`}
                  </span>
                )}
                {idx === 3 && workflow?.approverL2 && (
                  <span className="font-medium text-foreground">
                    {isKm ? `អ្នកអនុម័ត: ${workflow.approverL2}` : `Approver: ${workflow.approverL2}`}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Status button to the left of Save; timeline hidden until clicked, then opens slide-over drawer from right to left */
export function WorkflowStatusExpand({
  status,
  workflow,
  isKm = false,
}: {
  status: unknown;
  workflow?: WorkflowData;
  isKm?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = workflowLabel(status, {
    isKm,
    approverL1: workflow?.approverL1,
    approverL2: workflow?.approverL2,
  });

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-50/80 px-2.5 text-[13px] font-medium text-emerald-800 transition-all hover:bg-emerald-100 hover:border-emerald-600/60 font-khmer sm:px-3 shadow-2xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30 shrink-0"
        title={isKm ? "ចុចដើម្បីមើលដំណាក់កាល" : "Click to view timeline"}
      >
        <span>{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
      </button>

      {/* Slide-over Timeline Drawer / Sheet from Right to Left (Below Top Nav Bar) */}
      {open && (
        <div
          className="fixed inset-x-0 top-[52px] bottom-0 z-40 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Dimmed Backdrop */}
          <div
            className="fixed inset-x-0 top-[52px] bottom-0 bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />

          {/* Right-to-Left Side Panel */}
          <div className="fixed top-[52px] bottom-0 right-0 flex max-w-full pl-10 z-40">
            <div className="w-screen max-w-md bg-card shadow-2xl border-l border-border flex flex-col animate-in slide-in-from-right duration-300 ease-out">
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b border-border px-5 py-4 bg-muted/30">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground font-khmer">
                      {isKm ? "ដំណាក់កាលការងារ (Timeline)" : "Workflow Timeline"}
                    </h2>
                    <p className="text-xs text-muted-foreground font-khmer">
                      {isKm ? "ប្រវត្តិ និងដំណាក់កាលនៃការអនុម័ត" : "Workflow status & progress"}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setOpen(false)}
                  className="h-8 w-8 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  <span className="sr-only">Close</span>
                </Button>
              </div>

              {/* Drawer Body Content */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Current Status Card */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
                  <span className="text-[11px] font-semibold text-emerald-800/80 font-khmer uppercase tracking-wider">
                    {isKm ? "ស្ថានភាពបច្ចុប្បន្ន" : "Current Status"}
                  </span>
                  <div className="flex items-center justify-between pt-0.5">
                    <span
                      className={`inline-flex items-center rounded-md border px-3 py-1 text-xs font-semibold font-khmer ${workflowBadgeClass(
                        status
                      )}`}
                    >
                      {label}
                    </span>
                  </div>
                  {workflow?.approverL1 && (
                    <p className="text-xs text-muted-foreground font-khmer pt-1">
                      {isKm ? "អ្នកអនុម័តថ្នាក់ទី១: " : "Approver L1: "}
                      <span className="font-medium text-foreground">{workflow.approverL1}</span>
                    </p>
                  )}
                  {workflow?.approverL2 && (
                    <p className="text-xs text-muted-foreground font-khmer">
                      {isKm ? "អ្នកអនុម័តថ្នាក់ទី២: " : "Approver L2: "}
                      <span className="font-medium text-foreground">{workflow.approverL2}</span>
                    </p>
                  )}
                </div>

                {/* Horizontal Stepper View */}
                <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                  <h3 className="text-[11px] font-semibold text-muted-foreground font-khmer uppercase tracking-wider">
                    {isKm ? "ដំណើរការសង្ខេប" : "Overview"}
                  </h3>
                  <WorkflowStepper status={status} workflow={workflow} isKm={isKm} compact={false} />
                </div>

                {/* Detailed Vertical Timeline Steps */}
                <div className="space-y-3">
                  <h3 className="text-[11px] font-semibold text-muted-foreground font-khmer uppercase tracking-wider">
                    {isKm ? "ព័ត៌មានលម្អិតតាមដំណាក់កាល" : "Step-by-Step Details"}
                  </h3>
                  <VerticalTimelineSteps status={status} workflow={workflow} isKm={isKm} />
                </div>
              </div>

              {/* Drawer Footer */}
              <div className="border-t border-border p-4 bg-muted/20 flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setOpen(false)}
                  className="font-khmer text-xs rounded-lg px-4 cursor-pointer"
                >
                  {isKm ? "បិទ" : "Close"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

