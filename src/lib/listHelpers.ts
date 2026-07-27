import {
  allowedActions,
  canDataEntry,
  canManagerApprove,
  canNchadApprove,
  type QueueFilter,
  type WorkflowAction,
} from "@/lib/workflow";

export type ListMode = "queue" | "browse";

/** Role-first landing filter */
export function defaultQueueFilter(roles: string[]): QueueFilter {
  if (canManagerApprove(roles) || canNchadApprove(roles)) return "mine";
  if (canDataEntry(roles)) return "draft";
  return "all";
}

export function relativeTime(dateRaw: unknown, isKm = false): string {
  const d = new Date(String(dateRaw || ""));
  if (Number.isNaN(d.getTime())) return "-";

  const diffMs = Date.now() - d.getTime();
  const sec = Math.round(diffMs / 1000);
  const min = Math.round(sec / 60);
  const hr = Math.round(min / 60);
  const day = Math.round(hr / 24);

  if (isKm) {
    if (sec < 45) return "now";
    if (min < 60) return `${min}m`;
    if (hr < 24) return `${hr}h`;
    if (day === 1) return "1d";
    if (day < 7) return `${day}d`;
    return d.toLocaleDateString();
  }

  if (sec < 45) return "Just now";
  if (min < 60) return `${min}m ago`;
  if (hr < 24) return `${hr}h ago`;
  if (day === 1) return "Yesterday";
  if (day < 7) return `${day}d ago`;
  return d.toLocaleDateString();
}

/** Detect UUIC / SMH (and similar) columns for primary identity */
export function isIdentityColumn(col: { id: string; name: string }): boolean {
  const text = `${col.id} ${col.name}`.toLowerCase();
  return (
    text.includes("uuic") ||
    text.includes("smh") ||
    text.includes("លេខកូដ") ||
    /uui|unique/.test(text)
  );
}

export function sortIdentityFirst(cols: { id: string; name: string }[]) {
  return [...cols].sort((a, b) => {
    const ai = isIdentityColumn(a) ? 0 : 1;
    const bi = isIdentityColumn(b) ? 0 : 1;
    if (ai !== bi) return ai - bi;
    const aU = `${a.name}`.toLowerCase().includes("uuic") ? 0 : 1;
    const bU = `${b.name}`.toLowerCase().includes("uuic") ? 0 : 1;
    return aU - bU;
  });
}

export function pickIdentity(
  parsed: Record<string, any>,
  columns: { id: string; name: string }[]
): { primary: string; secondary: string } {
  const idCols = sortIdentityFirst(columns.filter(isIdentityColumn));
  const vals = idCols
    .map((c) => String(parsed?.[c.id] || parsed?.[c.name] || "").trim())
    .filter(Boolean);
  if (vals.length >= 2) return { primary: vals[0], secondary: vals[1] };
  if (vals.length === 1) {
    const fallback = columns
      .filter((c) => !isIdentityColumn(c))
      .map((c) => String(parsed?.[c.id] || parsed?.[c.name] || "").trim())
      .find(Boolean);
    return { primary: vals[0], secondary: fallback || "" };
  }
  const any = columns
    .map((c) => String(parsed?.[c.id] || parsed?.[c.name] || "").trim())
    .find(Boolean);
  return { primary: any || "-", secondary: "" };
}

export function submissionSearchText(
  sub: any,
  parsed: Record<string, any>,
  columns: { id: string; name: string }[]
): string {
  const parts = [
    sub.id,
    sub.status,
    ...columns.map((c) => parsed?.[c.id] ?? parsed?.[c.name] ?? ""),
    ...Object.values(parsed || {}).filter((v) => typeof v === "string" || typeof v === "number"),
  ];
  return parts.join(" ").toLowerCase();
}

export function emptyFilterMessage(filter: QueueFilter, isKm: boolean): string {
  const en: Record<QueueFilter, string> = {
    all: 'No records found for this context. Click "New Record" to create one.',
    mine: "Nothing needs your action right now.",
    draft: "No draft records. Create a new record to start.",
    manager: "No records waiting for Manager approval.",
    nchad: "No records waiting for NCHAD approval.",
    rejected: "No rejected records.",
    synced: "No synced records yet.",
  };
  if (!isKm) return en[filter];
  // Khmer labels kept short / numeric-friendly to avoid encoding issues in tooling
  const km: Record<QueueFilter, string> = {
    all: en.all,
    mine: "No action needed (My queue is empty).",
    draft: "No drafts.",
    manager: "No records waiting for Manager.",
    nchad: "No records waiting for NCHAD.",
    rejected: "No rejected records.",
    synced: "No synced records.",
  };
  return km[filter];
}

/** Prefer queue layout when the filter is action-oriented */
export function listModeForFilter(filter: QueueFilter): ListMode {
  if (filter === "synced" || filter === "all") return "browse";
  return "queue";
}

export function primaryWorkflowAction(
  status: unknown,
  roles: string[],
  isDhis2?: boolean
): WorkflowAction | null {
  if (isDhis2) return null;
  const actions = allowedActions(status, roles);
  if (actions.includes("approve_l1")) return "approve_l1";
  if (actions.includes("approve_l2")) return "approve_l2";
  if (actions.includes("sync")) return "sync";
  if (actions.includes("reject")) return "reject";
  return null;
}

export function actionButtonLabel(action: WorkflowAction, isKm: boolean): string {
  switch (action) {
    case "approve_l1":
      return isKm ? "អនុម័ត" : "Approve";
    case "approve_l2":
      return isKm ? "អនុម័ត" : "Approve";
    case "sync":
      return isKm ? "សមកាលកម្ម" : "Sync";
    case "cancel":
      return isKm ? "បោះបង់" : "Cancel";
    case "reject":
      return isKm ? "បដិសេធ" : "Reject";
    default:
      return action;
  }
}
