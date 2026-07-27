"use client";

import {
  FilePenLine,
  Send,
  UserRoundCheck,
  Building2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { normalizeWorkflowStatus, WORKFLOW } from "@/lib/workflow";

const STEPS: {
  id: string;
  en: string;
  km: string;
  Icon: LucideIcon;
}[] = [
  { id: "draft", en: "Draft", km: "ព្រាង", Icon: FilePenLine },
  { id: "new", en: "New", km: "ថ្មី", Icon: Send },
  { id: "mgr", en: "Mgr", km: "Mgr", Icon: UserRoundCheck },
  { id: "nchad", en: "NCHAD", km: "NCHAD", Icon: Building2 },
  { id: "sync", en: "Sync", km: "Sync", Icon: RefreshCw },
];

function getActiveIndex(statusRaw: unknown, workflow?: { approverL1?: string }): {
  active: number;
  rejected: boolean;
} {
  const status = normalizeWorkflowStatus(statusRaw);
  if (status === WORKFLOW.REJECTED) {
    return { active: workflow?.approverL1 ? 3 : 2, rejected: true };
  }
  switch (status) {
    case WORKFLOW.DRAFT:
      return { active: 0, rejected: false };
    case WORKFLOW.NEW:
    case WORKFLOW.CORRECTED:
      return { active: 1, rejected: false };
    case WORKFLOW.APPROVED_L1:
      return { active: 2, rejected: false };
    case WORKFLOW.APPROVED_L2:
      return { active: 3, rejected: false };
    case WORKFLOW.SYNCED:
      return { active: 4, rejected: false };
    default:
      return { active: 1, rejected: false };
  }
}

export function WorkflowStepper({
  status,
  workflow,
  isKm = false,
  compact = false,
}: {
  status: unknown;
  workflow?: { approverL1?: string; approverL2?: string };
  isKm?: boolean;
  compact?: boolean;
}) {
  const { active, rejected } = getActiveIndex(status, workflow);
  const normalized = normalizeWorkflowStatus(status);
  const allDone = !rejected && normalized === WORKFLOW.SYNCED;

  return (
    <ol
      className={`mx-auto grid w-full grid-cols-5 ${compact ? "max-w-[12rem]" : "max-w-[16rem]"}`}
      title={String(status || "")}
      aria-label="Workflow progress"
    >
      {STEPS.map((step, i) => {
        const done = allDone || (!rejected && i < active);
        const current = !allDone && i === active;
        const isRejectHere = rejected && i === active;
        const lineBeforeDone = allDone || (!rejected && i <= active);
        const lineAfterDone = allDone || (!rejected && i < active);
        const { Icon } = step;

        const iconColor = isRejectHere
          ? "text-red-600"
          : done || current
            ? "text-primary"
            : "text-muted-foreground/40";

        return (
          <li key={step.id} className="flex min-w-0 flex-col items-center gap-1">
            <div className="relative flex h-5 w-full items-center justify-center">
              {i > 0 && (
                <span
                  className={[
                    "absolute top-1/2 right-1/2 h-px w-1/2 -translate-y-1/2",
                    lineBeforeDone ? "bg-primary" : "bg-border",
                  ].join(" ")}
                  aria-hidden
                />
              )}
              {i < STEPS.length - 1 && (
                <span
                  className={[
                    "absolute top-1/2 left-1/2 h-px w-1/2 -translate-y-1/2",
                    lineAfterDone ? "bg-primary" : "bg-border",
                  ].join(" ")}
                  aria-hidden
                />
              )}
              <span
                className={[
                  "relative z-10 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-card",
                  current ? "ring-2 ring-primary/30" : "",
                  isRejectHere ? "ring-2 ring-red-500/30" : "",
                ].join(" ")}
              >
                <Icon className={`size-3 ${iconColor}`} strokeWidth={2.25} aria-hidden />
              </span>
            </div>

            <span
              className={[
                "w-full truncate text-center text-[9px] leading-none font-khmer",
                isRejectHere
                  ? "font-medium text-red-600"
                  : current
                    ? "font-medium text-foreground"
                    : done
                      ? "text-muted-foreground"
                      : "text-muted-foreground/70",
              ].join(" ")}
            >
              {isKm ? step.km : step.en}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
