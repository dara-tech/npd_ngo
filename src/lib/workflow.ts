/**
 * NGO multi-level approval workflow
 *
 * 0 Draft        — (OW) initial creation
 * 1 New          — (OW) submitted / completed
 * 2 Rejected     — (Manager / NCHAD)
 * 3 Corrected    — (OW) after rejection
 * 4 Approved L1  — (Manager)
 * 5 Approved L2  — (NCHAD) → then sync to DHIS2
 * SYNCED         — after successful DHIS2 push
 */

export const WORKFLOW = {
  DRAFT: "DRAFT",
  NEW: "NEW",
  REJECTED: "REJECTED",
  CORRECTED: "CORRECTED",
  APPROVED_L1: "APPROVED_L1",
  APPROVED_L2: "APPROVED_L2",
  SYNCED: "SYNCED",
} as const;

export type WorkflowStatus = (typeof WORKFLOW)[keyof typeof WORKFLOW];

export const WORKFLOW_CODE: Record<WorkflowStatus, number> = {
  DRAFT: 0,
  NEW: 1,
  REJECTED: 2,
  CORRECTED: 3,
  APPROVED_L1: 4,
  APPROVED_L2: 5,
  SYNCED: 5,
};

/** Map legacy statuses into the new workflow */
export function normalizeWorkflowStatus(raw: unknown): WorkflowStatus {
  const s = String(raw || "").toUpperCase().trim();
  if (!s || s === "ACTIVE" || s === "PENDING") return WORKFLOW.NEW;
  if (s === "DRAFT") return WORKFLOW.DRAFT;
  if (s === "NEW" || s === "COMPLETED" || s === "NEW/COMPLETED") return WORKFLOW.NEW;
  if (s === "REJECT" || s === "REJECTED") return WORKFLOW.REJECTED;
  if (s === "CORRECTED") return WORKFLOW.CORRECTED;
  if (s === "APPROVED_L1" || s === "1_APPROVE" || s === "APPROVED1") return WORKFLOW.APPROVED_L1;
  if (s === "APPROVED_L2" || s === "2_APPROVE" || s === "APPROVED2") return WORKFLOW.APPROVED_L2;
  // Legacy single approve → treat as waiting for NCHAD
  if (s === "APPROVED") return WORKFLOW.APPROVED_L1;
  if (s === "SYNCED") return WORKFLOW.SYNCED;
  return WORKFLOW.NEW;
}

export function roleMatches(roles: string[], needles: string[]) {
  return (roles || []).some((role) => {
    if (!role) return false;
    const lower = role.toLowerCase();
    return needles.some((n) => lower.includes(n));
  });
}

export function isOwRole(roles: string[]) {
  return roleMatches(roles, ["ow", "data entry", "dataentry", "data-entry", "capture", "operator", "encoder"]);
}

export function isManagerRole(roles: string[]) {
  return roleMatches(roles, ["manager"]);
}

export function isNchadRole(roles: string[]) {
  return roleMatches(roles, ["nchad"]);
}

export function isSuperAdminRole(roles: string[]) {
  return roleMatches(roles, ["superuser", "superadmin"]);
}

export function isAdminRole(roles: string[]) {
  return roleMatches(roles, ["admin", "superuser", "superadmin"]);
}

export function getUserRoleDisplay(roles: string[] = [], isKm: boolean = true): string {
  if (isSuperAdminRole(roles)) return isKm ? "អ្នកគ្រប់គ្រងប្រព័ន្ធ" : "System Admin";
  if (isNchadRole(roles)) return isKm ? "មន្ត្រីអង្គភាព NCHAD" : "NCHAD Officer";
  if (isManagerRole(roles) || isAdminRole(roles)) return isKm ? "អ្នកគ្រប់គ្រងអង្គការ" : "NGO Manager";
  return isKm ? "មន្ត្រីអនុវត្តផ្ទាល់" : "Field Officer";
}

export function canDataEntry(roles: string[]) {
  return isOwRole(roles) || isAdminRole(roles) || (!isManagerRole(roles) && !isNchadRole(roles));
}

export function canManagerApprove(roles: string[]) {
  return isManagerRole(roles) || isAdminRole(roles) || isSuperAdminRole(roles);
}

export function canNchadApprove(roles: string[]) {
  return isNchadRole(roles) || isSuperAdminRole(roles);
}

export function canReject(roles: string[]) {
  return canManagerApprove(roles) || canNchadApprove(roles);
}

export type WorkflowAction = "submit" | "approve_l1" | "approve_l2" | "reject" | "correct" | "sync" | "cancel";

export function allowedActions(statusRaw: unknown, roles: string[]): WorkflowAction[] {
  const status = normalizeWorkflowStatus(statusRaw);
  const actions: WorkflowAction[] = [];

  if (canDataEntry(roles)) {
    if (status === WORKFLOW.DRAFT) actions.push("submit");
    if (status === WORKFLOW.REJECTED) actions.push("correct");
    if (status === WORKFLOW.CORRECTED) actions.push("submit");
  }

  if (canManagerApprove(roles)) {
    if (status === WORKFLOW.NEW || status === WORKFLOW.CORRECTED) {
      actions.push("approve_l1", "reject");
    }
    if (status === WORKFLOW.APPROVED_L1) {
      actions.push("cancel");
    }
  }

  if (canNchadApprove(roles)) {
    if (status === WORKFLOW.APPROVED_L1) {
      actions.push("approve_l2", "reject");
    }
    if (status === WORKFLOW.APPROVED_L2 || status === WORKFLOW.SYNCED) {
      actions.push("cancel");
    }
  }

  // Final DHIS2 sync after NCHAD L2 (retry) — or re-sync for SYNCED records
  if (
    (canNchadApprove(roles) || isAdminRole(roles)) &&
    (status === WORKFLOW.APPROVED_L2 || status === WORKFLOW.SYNCED)
  ) {
    actions.push("sync");
  }

  return actions;
}

export function workflowLabel(
  statusRaw: unknown,
  opts?: { isKm?: boolean; approverL1?: string; approverL2?: string }
): string {
  const status = normalizeWorkflowStatus(statusRaw);
  const isKm = !!opts?.isKm;
  const a1 = opts?.approverL1 ? ` (${opts.approverL1})` : "";
  const a2 = opts?.approverL2 ? ` (${opts.approverL2})` : "";

  switch (status) {
    case WORKFLOW.DRAFT:
      return isKm ? "សេចក្តីព្រាង" : "Draft";
    case WORKFLOW.NEW:
      return isKm ? "ថ្មី/បានបញ្ចប់" : "New/Completed";
    case WORKFLOW.REJECTED:
      return isKm ? "បដិសេធ" : "Rejected";
    case WORKFLOW.CORRECTED:
      return isKm ? "បានកែតម្រូវ" : "Corrected";
    case WORKFLOW.APPROVED_L1:
      return isKm ? `អនុម័ត១${a1}` : `1 approve by${a1}`;
    case WORKFLOW.APPROVED_L2:
      return isKm ? `អនុម័ត២${a2}` : `2 approve by${a2}`;
    case WORKFLOW.SYNCED:
      return isKm ? "បានសមកាល" : "Synced";
    default:
      return String(statusRaw || "");
  }
}

export function workflowBadgeClass(statusRaw: unknown): string {
  const status = normalizeWorkflowStatus(statusRaw);
  switch (status) {
    case WORKFLOW.DRAFT:
      return "bg-muted text-muted-foreground border-border";
    case WORKFLOW.NEW:
    case WORKFLOW.CORRECTED:
      return "bg-sky-500/10 text-sky-700 border-sky-500/20";
    case WORKFLOW.REJECTED:
      return "bg-red-500/10 text-red-600 border-red-500/20";
    case WORKFLOW.APPROVED_L1:
      return "bg-red-500/10 text-red-600 border-red-500/20";
    case WORKFLOW.APPROVED_L2:
      return "bg-emerald-500/10 text-emerald-700 border-emerald-500/20";
    case WORKFLOW.SYNCED:
      return "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
    default:
      return "bg-amber-500/10 text-amber-600 border-amber-500/20";
  }
}

export function nextStatusForAction(
  action: WorkflowAction,
  currentStatus?: unknown
): WorkflowStatus | null {
  const current = currentStatus ? normalizeWorkflowStatus(currentStatus) : null;
  switch (action) {
    case "submit":
      return WORKFLOW.NEW;
    case "reject":
      return WORKFLOW.REJECTED;
    case "correct":
      return WORKFLOW.CORRECTED;
    case "approve_l1":
      return WORKFLOW.APPROVED_L1;
    case "approve_l2":
      return WORKFLOW.APPROVED_L2;
    case "sync":
      return WORKFLOW.SYNCED;
    case "cancel":
      if (current === WORKFLOW.APPROVED_L2 || current === WORKFLOW.SYNCED) {
        return WORKFLOW.APPROVED_L1;
      }
      return WORKFLOW.NEW;
    default:
      return null;
  }
}

export type QueueFilter =
  | "all"
  | "mine"
  | "draft"
  | "manager"
  | "nchad"
  | "rejected"
  | "synced";

export function matchesQueueFilter(
  statusRaw: unknown,
  filter: QueueFilter,
  roles: string[],
  isDhis2?: boolean
): boolean {
  if (filter === "all") return true;
  if (isDhis2 || normalizeWorkflowStatus(statusRaw) === WORKFLOW.SYNCED) {
    return filter === "synced";
  }
  const status = normalizeWorkflowStatus(statusRaw);
  switch (filter) {
    case "draft":
      return status === WORKFLOW.DRAFT;
    case "manager":
      return status === WORKFLOW.NEW || status === WORKFLOW.CORRECTED;
    case "nchad":
      return status === WORKFLOW.APPROVED_L1 || status === WORKFLOW.APPROVED_L2;
    case "rejected":
      return status === WORKFLOW.REJECTED;
    case "synced":
      return status === WORKFLOW.SYNCED;
    case "mine": {
      const actions = allowedActions(status, roles);
      return (
        actions.includes("approve_l1") ||
        actions.includes("approve_l2") ||
        actions.includes("reject") ||
        actions.includes("sync") ||
        actions.includes("submit") ||
        actions.includes("correct") ||
        status === WORKFLOW.DRAFT
      );
    }
    default:
      return true;
  }
}

