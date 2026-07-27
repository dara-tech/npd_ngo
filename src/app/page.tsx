"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCaptureContext } from "@/app/context/CaptureContext";
import { useLanguage } from "@/app/context/LanguageContext";
import { FilePlus, Clock, Settings2, Check, CheckCircle2, AlertCircle, AlertTriangle, Map, ArrowUp, ArrowDown, ArrowUpDown, Search, LayoutList, Rows3 } from "lucide-react";
import { SyncErrorDialog } from "@/components/capture/SyncErrorDialog";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  allowedActions,
  canManagerApprove,
  canNchadApprove,
  canReject,
  isAdminRole,
  matchesQueueFilter,
  WORKFLOW,
  type QueueFilter,
  type WorkflowAction,
} from "@/lib/workflow";
import { WorkflowStatusExpand } from "@/components/WorkflowStatusExpand";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import { EMPTY_QUEUE_COUNTS, type QueueCounts } from "@/lib/queueCounts";
import { toast } from "sonner";
import {
  actionButtonLabel,
  defaultQueueFilter,
  emptyFilterMessage,
  listModeForFilter,
  pickIdentity,
  primaryWorkflowAction,
  relativeTime,
  sortIdentityFirst,
  submissionSearchText,
  type ListMode,
} from "@/lib/listHelpers";

export default function Home() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { orgUnitId, programId } = useCaptureContext();
  const { language, t } = useLanguage();
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [columns, setColumns] = useState<{id: string, name: string}[]>([]);
  const [allColumns, setAllColumns] = useState<{id: string, name: string}[]>([]);
  const [showColumnConfig, setShowColumnConfig] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isApproving, setIsApproving] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [submissionToDelete, setSubmissionToDelete] = useState<string | null>(null);
  const [approvalErrors, setApprovalErrors] = useState<string[]>([]);
  const [syncErrorTarget, setSyncErrorTarget] = useState<{
    recordCode?: string;
    submissionId?: string;
    error?: string;
    details?: string[];
  } | null>(null);
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [queueCounts, setQueueCounts] = useState<QueueCounts>(EMPTY_QUEUE_COUNTS);
  const [searchQuery, setSearchQuery] = useState("");
  const [listMode, setListMode] = useState<ListMode>("queue");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [navigatingId, setNavigatingId] = useState<string | null>(null);
  const defaultFilterApplied = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fetchIdRef = useRef(0);

  const roles = (session?.user as any)?.roles || [];
  const hasManagerRole = canManagerApprove(roles);
  const hasNchadRole = canNchadApprove(roles);
  const hasRejectRole = canReject(roles);
  const hasWorkflowActionRole = hasManagerRole || hasNchadRole || isAdminRole(roles);
  const hasDeleteRole = roles.some((role: string) => {
    if (!role) return false;
    const lowerRole = role.toLowerCase();
    return (
      lowerRole.includes("superuser") ||
      lowerRole.includes("superadmin") ||
      lowerRole.includes("admin")
    );
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
    setFocusedIndex(0);
  }, [orgUnitId, programId]);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login");
    }
  }, [status, router]);

  // Role-first default queue filter (once per session)
  useEffect(() => {
    if (!session || defaultFilterApplied.current) return;
    defaultFilterApplied.current = true;
    const next = defaultQueueFilter(roles);
    setQueueFilter(next);
    setListMode(listModeForFilter(next));
  }, [session, roles]);

  useEffect(() => {
    setListMode(listModeForFilter(queueFilter));
    setSelectedIds(new Set());
    setFocusedIndex(0);
  }, [queueFilter]);

  const refreshSubmissions = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!orgUnitId || !programId) {
        setSubmissions([]);
        return;
      }

      const fetchId = ++fetchIdRef.current;
      if (!opts?.silent) setIsLoading(true);

      try {
        const res = await fetch(
          `/api/submissions?orgUnitId=${orgUnitId}&programId=${programId}&page=${page}&pageSize=${pageSize}&lang=${language}&_=${Date.now()}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        if (fetchId !== fetchIdRef.current) return;

        const data = await res.json();
        setSubmissions(Array.isArray(data) ? data : data.submissions || []);
        if (data.columns) setColumns(data.columns);
        if (data.allColumns) setAllColumns(data.allColumns);
        if (data.pagination) {
          setTotal(data.pagination.total || 0);
        } else {
          setTotal(Array.isArray(data) ? data.length : data.submissions?.length || 0);
        }
      } catch (error) {
        console.error("Error fetching submissions:", error);
      } finally {
        if (fetchId === fetchIdRef.current && !opts?.silent) {
          setIsLoading(false);
        }
      }
    },
    [orgUnitId, programId, page, pageSize, language]
  );

  useEffect(() => {
    refreshSubmissions();
  }, [refreshSubmissions]);

  const refreshQueueCounts = useCallback(async () => {
    if (!orgUnitId || !programId) {
      setQueueCounts(EMPTY_QUEUE_COUNTS);
      return;
    }
    try {
      const res = await fetch(
        `/api/submissions/counts?orgUnitId=${orgUnitId}&programId=${programId}&_=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      setQueueCounts({ ...EMPTY_QUEUE_COUNTS, ...data });
    } catch (e) {
      console.error("Failed to load queue counts", e);
    }
  }, [orgUnitId, programId]);

  useEffect(() => {
    refreshQueueCounts();
  }, [refreshQueueCounts]);

  useQueueSocket(orgUnitId || undefined, programId || undefined, () => {
    void refreshQueueCounts();
    void refreshSubmissions({ silent: true });
  });

  // Re-fetch when user returns to this tab / window (stay in sync without F5)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refreshSubmissions({ silent: true });
        refreshQueueCounts();
      }
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshSubmissions, refreshQueueCounts]);

  const handleWorkflowAction = async (
    e: React.MouseEvent | null,
    id: string,
    action: WorkflowAction,
    reason?: string
  ) => {
    e?.stopPropagation();
    setIsApproving(`${id}:${action}`);

    const optimisticStatus =
      action === "approve_l1"
        ? WORKFLOW.APPROVED_L1
        : action === "approve_l2" || action === "sync"
          ? WORKFLOW.SYNCED
          : action === "reject"
            ? WORKFLOW.REJECTED
            : action === "submit"
              ? WORKFLOW.NEW
              : action === "correct"
                ? WORKFLOW.CORRECTED
                : null;

    if (optimisticStatus) {
      setSubmissions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status: optimisticStatus } : s))
      );
    }

    try {
      const res = await fetch("/api/submissions/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: id,
          action,
          rejectReason: reason || "",
        }),
        cache: "no-store",
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success !== false) {
        setSubmissions((prev) =>
          prev.map((s) => {
            if (s.id !== id) return s;
            return {
              ...s,
              status: data.status || optimisticStatus || s.status,
              workflow: data.workflow || s.workflow,
              eventsCount: data.eventsCount ?? s.eventsCount,
              approvedEventsCount: data.approvedEventsCount ?? s.approvedEventsCount,
            };
          })
        );
        void refreshSubmissions({ silent: true });
        void refreshQueueCounts();
      } else {
        await refreshSubmissions({ silent: true });
        void refreshQueueCounts();

        const errDetails = data.details || (data.error ? [data.error] : []);
        const targetSub = submissions.find((s) => s.id === id);
        const parsed = parseSubData(targetSub);
        const identity = pickIdentity(parsed, columns);

        setSyncErrorTarget({
          recordCode: identity?.primary && identity.primary !== "-" ? identity.primary : `ID #${id}`,
          submissionId: id,
          error: data.error || t("Failed to sync to DHIS2"),
          details: errDetails,
        });
      }
    } catch (err) {
      console.error(err);
      await refreshSubmissions({ silent: true });
      void refreshQueueCounts();
      toast.error(t("An unexpected error occurred."));
    } finally {
      setIsApproving(null);
      setRejectTarget(null);
      setRejectReason("");
    }
  };

  const promptDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setSubmissionToDelete(id);
  };

  const executeDelete = async (id: string) => {
    setIsDeleting(id);
    const prev = submissions;
    setSubmissions((list) => list.filter((s) => s.id !== id));
    setSubmissionToDelete(null);
    try {
      const res = await fetch(`/api/submissions/${id}`, {
        method: "DELETE",
        cache: "no-store",
      });
      if (!res.ok) {
        setSubmissions(prev);
        toast.error(t("Failed to delete."));
      } else {
        toast.success(language === "km" ? "បានលុបដោយជោគជ័យ!" : "Deleted successfully!");
        void refreshSubmissions({ silent: true });
      }
    } catch (err) {
      console.error(err);
      setSubmissions(prev);
      toast.error(t("Failed to delete."));
    } finally {
      setIsDeleting(null);
    }
  };

  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" }>({ key: "createdAt", direction: "desc" });

  const handleSort = (columnId: string) => {
    setSortConfig(prev => {
      if (prev.key === columnId) {
        return { key: columnId, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key: columnId, direction: "asc" };
    });
  };

  const identityColumns = useMemo(() => sortIdentityFirst(columns), [columns]);
  const queueColumns = useMemo(() => {
    const idCols = identityColumns.filter((c) =>
      /uuic|smh|លេខកូដ|uui/i.test(`${c.id} ${c.name}`)
    );
    const base = idCols.length ? idCols : identityColumns;
    return base.slice(0, Math.min(2, Math.max(base.length, 1)));
  }, [identityColumns]);
  const visibleColumns =
    listMode === "queue"
      ? queueColumns.length
        ? queueColumns
        : identityColumns.slice(0, 2)
      : identityColumns;

  const sortedSubmissions = useMemo(() => {
    if (!submissions || submissions.length === 0) return [];

    const q = searchQuery.trim().toLowerCase();
    const filtered = submissions.filter((sub) => {
      if (!matchesQueueFilter(sub.status, queueFilter, roles, !!sub.isDhis2)) return false;
      if (!q) return true;
      let parsed: any = {};
      try {
        parsed = typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data || {};
      } catch {
        parsed = {};
      }
      return submissionSearchText(sub, parsed, allColumns.length ? allColumns : columns).includes(q);
    });

    return [...filtered].sort((a, b) => {
      let valA: any;
      let valB: any;

      if (sortConfig.key === "createdAt") {
        valA = new Date(a.createdAt || 0).getTime();
        valB = new Date(b.createdAt || 0).getTime();
      } else if (sortConfig.key === "status") {
        valA = a.status || "";
        valB = b.status || "";
      } else if (sortConfig.key === "eventsCount") {
        valA = a.eventsCount || 0;
        valB = b.eventsCount || 0;
      } else {
        let dataA: any = {};
        let dataB: any = {};
        try { dataA = typeof a.data === "string" ? JSON.parse(a.data) : a.data; } catch (e) {}
        try { dataB = typeof b.data === "string" ? JSON.parse(b.data) : b.data; } catch (e) {}

        const colName = allColumns.find(c => c.id === sortConfig.key)?.name || "";
        valA = dataA?.[sortConfig.key] ?? dataA?.[colName] ?? "";
        valB = dataB?.[sortConfig.key] ?? dataB?.[colName] ?? "";

        if (typeof valA === "string" && typeof valB === "string") {
          valA = valA.toLowerCase();
          valB = valB.toLowerCase();
        }
      }

      if (valA < valB) return sortConfig.direction === "asc" ? -1 : 1;
      if (valA > valB) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [submissions, sortConfig, allColumns, columns, queueFilter, roles, searchQuery]);

  useEffect(() => {
    setFocusedIndex((i) =>
      sortedSubmissions.length === 0 ? 0 : Math.min(i, sortedSubmissions.length - 1)
    );
  }, [sortedSubmissions.length]);

  useEffect(() => {
    if (status === "loading" || !session) return;

    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || (ev.target as HTMLElement)?.isContentEditable) {
        return;
      }
      if (!sortedSubmissions.length) return;

      if (ev.key === "j" || ev.key === "ArrowDown") {
        ev.preventDefault();
        setFocusedIndex((i) => Math.min(i + 1, sortedSubmissions.length - 1));
      } else if (ev.key === "k" || ev.key === "ArrowUp") {
        ev.preventDefault();
        setFocusedIndex((i) => Math.max(i - 1, 0));
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const sub = sortedSubmissions[focusedIndex];
        if (sub) {
          try {
            sessionStorage.setItem(`submission-cache:${sub.id}`, JSON.stringify(sub));
          } catch (e) {}
          router.push(`/submissions/${sub.id}`);
        }
      } else if (ev.key === " ") {
        ev.preventDefault();
        const sub = sortedSubmissions[focusedIndex];
        if (sub?.id) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(sub.id)) next.delete(sub.id);
            else next.add(sub.id);
            return next;
          });
        }
      } else if (ev.key === "/" && !ev.metaKey && !ev.ctrlKey) {
        ev.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sortedSubmissions, focusedIndex, status, session, router]);

  if (status === "loading" || !session) {
    return <Loading variant="page" label="Loading workspace..." />;
  }

  const isReady = orgUnitId && programId;

  const openSubmission = (sub: any) => {
    if (sub?.id) setNavigatingId(sub.id);
    try {
      sessionStorage.setItem(`submission-cache:${sub.id}`, JSON.stringify(sub));
    } catch (e) {}
    router.push(`/submissions/${sub.id}`);
  };

  const parseSubData = (sub: any) => {
    try {
      return typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data || {};
    } catch {
      return {};
    }
  };

  const eventsLabel = (sub: any) => {
    const totalEv = Number(sub.eventsCount) || 0;
    const approved = Number(sub.approvedEventsCount);
    if (totalEv > 0 && Number.isFinite(approved) && approved < totalEv) {
      return `${approved}/${totalEv}`;
    }
    return String(totalEv);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const ids = sortedSubmissions.map((s) => s.id).filter(Boolean);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds(allSelected ? new Set() : new Set(ids));
  };

  const runPrimaryAction = (sub: any, e: React.MouseEvent | null = null) => {
    const action = primaryWorkflowAction(sub.status, roles, !!sub.isDhis2);
    if (!action) return;
    if (action === "reject") {
      e?.stopPropagation();
      setRejectTarget(sub.id);
      setRejectReason("");
      return;
    }
    void handleWorkflowAction(e, sub.id, action);
  };

  const bulkPrimaryApprove = async () => {
    const targets = submissions.filter((s) => selectedIds.has(s.id));
    if (targets.length === 0) return;

    setIsApproving(`bulk:${Date.now()}`);
    let approvedCount = 0;
    try {
      for (const sub of targets) {
        const action = primaryWorkflowAction(sub.status, roles, !!sub.isDhis2);
        if (!action || action === "reject") continue;
        const res = await fetch("/api/submissions/workflow", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ submissionId: sub.id, action }),
        });
        if (res.ok) approvedCount++;
      }

      if (approvedCount > 0) {
        toast.success(
          language === "km"
            ? `បានអនុម័ត ${approvedCount} កំណត់ត្រាដោយជោគជ័យ`
            : `Successfully approved ${approvedCount} record(s)`
        );
      }
      setSelectedIds(new Set());
      await refreshSubmissions({ silent: true });
    } catch (err) {
      console.error(err);
      toast.error(
        language === "km"
          ? "បរាជ័យក្នុងការអនុម័តជារួម"
          : "Failed to perform bulk approval"
      );
    } finally {
      setIsApproving(null);
    }
  };

  const bulkReject = () => {
    const first = sortedSubmissions.find((s) => selectedIds.has(s.id));
    if (!first) return;
    setRejectTarget(first.id);
    setRejectReason("");
  };

  const emptyMessage =
    (t as any)(`empty.${queueFilter}`) ||
    emptyFilterMessage(queueFilter, language === "km");

  const renderPrimaryAction = (sub: any, opts?: { large?: boolean }) => {
    const action = primaryWorkflowAction(sub.status, roles, !!sub.isDhis2);
    if (!action) return null;
    const busy = isApproving?.startsWith(`${sub.id}:`);
    const large = !!opts?.large;
    return (
      <Button
        size="sm"
        variant={action === "reject" ? "outline" : "default"}
        className={`${large ? "h-9 px-4 text-[13px]" : "h-7 text-[11px]"} ${
          action === "reject"
            ? "border-destructive text-destructive hover:bg-destructive hover:text-white"
            : ""
        }`}
        onClick={(e) => runPrimaryAction(sub, e)}
        disabled={!!isApproving}
      >
        {busy ? (
          <Loading variant="spinner" label={actionButtonLabel(action, language === "km")} />
        ) : (
          actionButtonLabel(action, language === "km")
        )}
      </Button>
    );
  };

  const renderWorkflowActions = (sub: any, compact = false) => {
    if (compact) {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {renderPrimaryAction(sub)}
          {!sub.isDhis2 &&
            allowedActions(sub.status, roles).includes("reject") &&
            primaryWorkflowAction(sub.status, roles, !!sub.isDhis2) !== "reject" && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[11px] border-destructive text-destructive hover:bg-destructive hover:text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  setRejectTarget(sub.id);
                  setRejectReason("");
                }}
                disabled={!!isApproving}
              >
                {t("Reject")}
              </Button>
            )}
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        {!sub.isDhis2 && allowedActions(sub.status, roles).includes("approve_l1") && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] border-primary text-primary hover:bg-primary hover:text-primary-foreground"
            onClick={(e) => handleWorkflowAction(e, sub.id, "approve_l1")}
            disabled={!!isApproving}
          >
            {isApproving === `${sub.id}:approve_l1` ? (
              <Loading variant="spinner" label={language === "km" ? "កំពុងអនុម័ត..." : "Approving..."} />
            ) : (
              language === "km" ? "អនុម័ត" : "Approve"
            )}
          </Button>
        )}
        {!sub.isDhis2 && allowedActions(sub.status, roles).includes("approve_l2") && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] border-emerald-600 text-emerald-700 hover:bg-emerald-600 hover:text-white"
            onClick={(e) => handleWorkflowAction(e, sub.id, "approve_l2")}
            disabled={!!isApproving}
          >
            {isApproving === `${sub.id}:approve_l2` ? (
              <Loading variant="spinner" label={language === "km" ? "កំពុងសមកាលកម្ម..." : "Syncing..."} />
            ) : (
              language === "km" ? "អនុម័ត (NCHAD)" : "Approve (NCHAD)"
            )}
          </Button>
        )}
        {!sub.isDhis2 &&
          allowedActions(sub.status, roles).includes("sync") &&
          (String(sub.status).toUpperCase() === "APPROVED_L2" || String(sub.status).toUpperCase() === "SYNCED") && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-[11px] border-primary text-primary hover:bg-primary hover:text-primary-foreground"
              onClick={(e) => handleWorkflowAction(e, sub.id, "sync")}
              disabled={!!isApproving}
            >
              {isApproving === `${sub.id}:sync` ? (
                <Loading variant="spinner" label={t("Syncing...")} />
              ) : (
                t("Sync")
              )}
            </Button>
          )}
        {sub.workflow?.lastSyncError && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[11px] border-red-500/40 bg-red-500/10 text-red-700 hover:bg-red-600 hover:text-white"
            onClick={(e) => {
              e.stopPropagation();
              const parsed = parseSubData(sub);
              const identity = pickIdentity(parsed, columns);
              setSyncErrorTarget({
                recordCode: identity?.primary && identity.primary !== "-" ? identity.primary : `ID #${sub.id}`,
                submissionId: sub.id,
                error: sub.workflow.lastSyncError,
                details: sub.workflow.lastSyncDetails || [],
              });
            }}
            title={language === "km" ? "ពិនិត្យកំហុសសមកាលកម្ម" : "Inspect Sync Error"}
          >
            <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
            <span className="hidden xl:inline">{language === "km" ? "កំហុសសមកាល" : "Sync Error"}</span>
          </Button>
        )}
        {!sub.isDhis2 && allowedActions(sub.status, roles).includes("cancel") && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] border-amber-600 text-amber-700 hover:bg-amber-600 hover:text-white"
            onClick={(e) => handleWorkflowAction(e, sub.id, "cancel")}
            disabled={!!isApproving}
          >
            {isApproving === `${sub.id}:cancel` ? (
              <Loading variant="spinner" label={language === "km" ? "កំពុងបោះបង់..." : "Cancelling..."} />
            ) : (
              language === "km" ? "បោះបង់" : "Cancel"
            )}
          </Button>
        )}
        {!sub.isDhis2 && allowedActions(sub.status, roles).includes("reject") && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px] border-destructive text-destructive hover:bg-destructive hover:text-white"
            onClick={(e) => {
              e.stopPropagation();
              setRejectTarget(sub.id);
              setRejectReason("");
            }}
            disabled={!!isApproving}
          >
            {t("Reject")}
          </Button>
        )}
        {hasDeleteRole &&
          !sub.isDhis2 &&
          !["SYNCED", "APPROVED_L1", "APPROVED_L2", "APPROVED", "COMPLETED"].includes(
            String(sub.status || "").toUpperCase()
          ) && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-[11px] border-destructive text-destructive hover:bg-destructive hover:text-white"
              onClick={(e) => promptDelete(e, sub.id)}
              disabled={isDeleting === sub.id}
            >
              {isDeleting === sub.id ? (
                <Loading variant="spinner" label={t("Deleting...")} />
              ) : (
                t("Delete")
              )}
            </Button>
          )}
      </div>
    );
  };

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col overflow-hidden px-3 py-3 sm:px-4 sm:py-4 lg:px-6">
      {navigatingId && (
        <div className="fixed top-3 right-6 z-[100] flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground shadow-xl animate-in fade-in slide-in-from-top-2 font-khmer">
          <Loading variant="spinner" className="h-4 w-4" />
          <span>{language === "km" ? "កំពុងបើកទិន្នន័យ..." : "Opening record..."}</span>
        </div>
      )}
      <main className="flex h-0 min-h-0 flex-1 flex-col animate-in fade-in duration-300">
        <div className="mb-3 flex shrink-0 flex-col gap-2 sm:mb-4">
          <div className="flex items-center justify-end gap-2">
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative hidden sm:block">
                <Button
                  variant="outline"
                  onClick={() => setShowColumnConfig(!showColumnConfig)}
                  disabled={!isReady || allColumns.length === 0 || listMode === "queue"}
                  size="sm"
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-background px-3 text-[13px]"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{t("Columns")}</span>
                </Button>

                {showColumnConfig && (
                  <div className="absolute right-0 top-full z-50 mt-1 w-56 rounded-md border border-border bg-popover p-1 shadow-md">
                    <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                      {t("Toggle Columns")}
                    </div>
                    <div className="max-h-[300px] overflow-y-auto">
                      {allColumns.map((col) => {
                        const isVisible = columns.some((c) => c.id === col.id);
                        return (
                          <div
                            key={col.id}
                            className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted"
                            onClick={() => {
                              if (isVisible) {
                                setColumns(columns.filter((c) => c.id !== col.id));
                              } else {
                                const newCols = [...columns, col];
                                newCols.sort((a, b) => {
                                  const idxA = allColumns.findIndex((c) => c.id === a.id);
                                  const idxB = allColumns.findIndex((c) => c.id === b.id);
                                  return idxA - idxB;
                                });
                                setColumns(newCols);
                              }
                            }}
                          >
                            <div className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-primary">
                              {isVisible && <Check className="h-3 w-3 text-primary" />}
                            </div>
                            <span className="truncate">{col.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
              <Button
                onClick={() => router.push("/capture")}
                disabled={!isReady}
                size="sm"
                className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px]"
              >
                <FilePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("New Record")}</span>
                <span className="sm:hidden">{language === "km" ? "ថ្មី" : "New"}</span>
              </Button>
            </div>
          </div>

          {isReady && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t("Search records...")}
                  className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-[13px] outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-muted/30 p-0.5">
                <button
                  type="button"
                  onClick={() => setListMode("queue")}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12px] font-medium ${
                    listMode === "queue"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Rows3 className="h-3.5 w-3.5" />
                  {t("Review")}
                </button>
                <button
                  type="button"
                  onClick={() => setListMode("browse")}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[12px] font-medium ${
                    listMode === "browse"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  {t("Browse")}
                </button>
              </div>
            </div>
          )}

          {isReady && queueCounts.mine > 0 && queueFilter !== "mine" && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/20 bg-sky-500/10 px-3 py-2">
              <p className="text-[12px] font-medium text-sky-800">
                {t("Needs you")}: {queueCounts.mine}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="h-7 border-sky-600/30 text-[12px] text-sky-800 hover:bg-sky-600 hover:text-white"
                onClick={() => setQueueFilter("mine")}
              >
                {t("View queue")}
              </Button>
            </div>
          )}

          {isReady && selectedIds.size > 0 && hasWorkflowActionRole && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 shadow-sm animate-in fade-in slide-in-from-top-1">
              <div className="flex items-center gap-2 text-xs font-bold text-primary font-khmer">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <span>
                  {language === "km"
                    ? `បានជ្រើសរើស ${selectedIds.size} កំណត់ត្រា`
                    : `Selected ${selectedIds.size} record(s)`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  className="h-8 bg-primary text-primary-foreground font-khmer text-xs hover:bg-primary/90 shadow-2xs"
                  onClick={() => void bulkPrimaryApprove()}
                  disabled={!!isApproving}
                >
                  {isApproving?.startsWith("bulk:") ? (
                    <Loading variant="spinner" label={language === "km" ? "កំពុងអនុម័ត..." : "Approving..."} />
                  ) : (
                    language === "km" ? "អនុម័តដែលបានជ្រើស" : "Approve selected"
                  )}
                </Button>
                {hasRejectRole && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs border-destructive/40 text-destructive hover:bg-destructive hover:text-white font-khmer transition-colors"
                    onClick={bulkReject}
                    disabled={!!isApproving}
                  >
                    {language === "km" ? "បដិសេធដែលបានជ្រើស" : "Reject selected"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs font-khmer text-muted-foreground hover:text-foreground"
                  onClick={() => setSelectedIds(new Set())}
                >
                  {language === "km" ? "បោះបង់" : "Cancel"}
                </Button>
              </div>
            </div>
          )}
        </div>

      {!isReady ? (
        <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center p-6 sm:p-8 md:p-12">
          <div className="flex max-w-[280px] flex-col items-center text-center md:max-w-sm">
            <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-100 bg-slate-50 text-slate-300 md:mb-8 md:h-14 md:w-14 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500">
              <Map className="h-5 w-5 md:h-6 md:w-6" />
            </div>
            <h2 className="mb-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
              Ready to begin?
            </h2>
            <p className="mb-6 px-2 text-[13px] leading-relaxed text-muted-foreground sm:mb-8 sm:px-4">
              Select an organization unit and program from the filters above to access your dashboard.
            </p>
          </div>
        </div>
      ) : (
        <div className="relative flex h-0 min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          {isLoading && (
            <Loading variant="page" label={t("Loading records...")} />
          )}
          <div className="relative shrink-0 border-b border-border">
            <div className="flex items-center gap-1.5 overflow-x-auto px-2 py-2.5 sm:px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  ["all", language === "km" ? "ទាំងអស់" : "All"],
                  ["mine", language === "km" ? "ជួររបស់ខ្ញុំ" : "My queue"],
                  ["draft", language === "km" ? "ព្រាង" : "Draft"],
                  ["manager", language === "km" ? "រង់ចាំ Manager" : "Waiting Manager"],
                  ["nchad", language === "km" ? "រង់ចាំ NCHAD" : "Waiting NCHAD"],
                  ["rejected", language === "km" ? "បដិសេធ" : "Rejected"],
                  ["synced", language === "km" ? "បានសមកាល" : "Synced"],
                ] as [QueueFilter, string][]
              ).map(([key, label]) => {
                const count = queueCounts[key] ?? 0;
                const active = queueFilter === key;

                let activeStyle = "bg-primary text-primary-foreground";
                let inactiveStyle = "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground";
                let activeBadgeStyle = "bg-primary-foreground/20 text-primary-foreground";
                let inactiveBadgeStyle = "bg-background text-foreground/80 border border-border";

                if (key === "nchad") {
                  activeStyle = "bg-red-600 text-white shadow-2xs";
                  inactiveStyle = "bg-red-500/10 text-red-600 hover:bg-red-500/20 border border-red-500/20";
                  activeBadgeStyle = "bg-white/20 text-white";
                  inactiveBadgeStyle = "bg-red-500/20 text-red-700 font-bold";
                } else if (key === "rejected") {
                  activeStyle = "bg-rose-600 text-white shadow-2xs";
                  inactiveStyle = "bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 border border-rose-500/20";
                  activeBadgeStyle = "bg-white/20 text-white";
                  inactiveBadgeStyle = "bg-rose-500/20 text-rose-700 font-bold";
                } else if (key === "synced") {
                  activeStyle = "bg-emerald-600 text-white shadow-2xs";
                  inactiveStyle = "bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 border border-emerald-500/20";
                  activeBadgeStyle = "bg-white/20 text-white";
                  inactiveBadgeStyle = "bg-emerald-500/20 text-emerald-700 font-bold";
                }

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setQueueFilter(key)}
                    className={`inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium font-khmer transition-colors ${
                      active ? activeStyle : inactiveStyle
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-semibold tabular-nums ${
                        active ? activeBadgeStyle : inactiveBadgeStyle
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-card to-transparent sm:hidden" />
          </div>

          {/* Mobile / small tablet cards */}
          <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain md:hidden">
            {!isLoading && sortedSubmissions.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 py-10 text-center text-[13px] text-muted-foreground font-khmer">
                {emptyMessage}
              </div>
            ) : (
              !isLoading && (
              <ul className="divide-y divide-border">
                {sortedSubmissions.map((sub, index) => {
                  const parsedData = parseSubData(sub);
                  const idn = pickIdentity(parsedData, identityColumns.length ? identityColumns : columns);
                  const focused = index === focusedIndex;
                  return (
                    <li
                      key={`${sub.id || "sub"}-${index}`}
                      className={focused ? "bg-muted/40" : undefined}
                    >
                      <div className="flex items-stretch gap-0">
                        <button
                          type="button"
                          className={`min-w-0 flex-1 px-3 py-3 text-left transition-colors active:bg-muted/40 hover:bg-muted/30 sm:px-4 ${
                            navigatingId === sub.id ? "bg-primary/5 opacity-80" : ""
                          }`}
                          onClick={() => {
                            setFocusedIndex(index);
                            openSubmission(sub);
                          }}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[14px] font-semibold text-foreground font-khmer">
                                {idn.primary}
                              </p>
                              {idn.secondary ? (
                                <p className="mt-0.5 truncate text-[12px] text-muted-foreground font-khmer">
                                  {idn.secondary}
                                </p>
                              ) : null}
                            </div>
                            {navigatingId === sub.id ? (
                              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                                <Loading variant="spinner" className="h-3 w-3" />
                                <span className="font-khmer">{language === "km" ? "កំពុងបើក..." : "Opening..."}</span>
                              </span>
                            ) : listMode !== "queue" ? (
                              <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                                {eventsLabel(sub)}
                              </span>
                            ) : null}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                            <span className="text-[12px] text-muted-foreground" title={new Date(sub.createdAt).toLocaleString()}>
                              {relativeTime(sub.createdAt, language === "km")}
                            </span>
                          </div>
                        </button>

                        {listMode === "queue" && (
                          <div className="flex shrink-0 items-center border-l border-border px-2 sm:px-3">
                            {renderPrimaryAction(sub, { large: true })}
                          </div>
                        )}
                      </div>

                      <div className="px-3 pb-3 sm:px-4" onClick={(e) => e.stopPropagation()}>
                        <WorkflowStatusExpand
                          status={sub.isDhis2 ? WORKFLOW.SYNCED : sub.status}
                          workflow={sub.workflow || parsedData?.workflow}
                          isKm={language === "km"}
                          compact
                        />
                      </div>

                      {(hasWorkflowActionRole || hasDeleteRole) && listMode === "browse" && (
                        <div
                          className="border-t border-border/60 bg-muted/10 px-3 py-2 sm:px-4"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {renderWorkflowActions(sub)}
                        </div>
                      )}
                      {listMode === "queue" &&
                        allowedActions(sub.status, roles).includes("reject") &&
                        primaryWorkflowAction(sub.status, roles, !!sub.isDhis2) !== "reject" && (
                          <div className="border-t border-border/60 px-3 py-2 sm:px-4" onClick={(e) => e.stopPropagation()}>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 w-full text-[11px] border-destructive text-destructive"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRejectTarget(sub.id);
                                setRejectReason("");
                              }}
                            >
                              {t("Reject")}
                            </Button>
                          </div>
                        )}
                    </li>
                  );
                })}
              </ul>
              )
            )}
          </div>

          {/* Desktop / large tablet table */}
          <div className="relative hidden min-h-0 flex-1 overflow-auto overscroll-contain md:block">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-muted/50 backdrop-blur-sm">
                <tr className="border-b border-border">
                  <th className="w-10 px-3 py-2 text-center">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 align-middle rounded border-slate-300"
                      checked={
                        sortedSubmissions.length > 0 &&
                        sortedSubmissions.every((s) => selectedIds.has(s.id))
                      }
                      onChange={toggleSelectAllVisible}
                    />
                  </th>
                  {visibleColumns.length > 0 ? (
                    visibleColumns.map((col, idx) => (
                      <th
                        key={col.id}
                        onClick={() => handleSort(col.id)}
                        className={`px-3 py-2 text-[13px] font-medium leading-snug whitespace-nowrap cursor-pointer hover:bg-muted/80 select-none transition-colors ${
                          idx === 0 ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>{col.name}</span>
                          {sortConfig.key === col.id ? (
                            sortConfig.direction === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 text-primary" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-primary" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 text-muted-foreground/40 hover:text-foreground" />
                          )}
                        </div>
                      </th>
                    ))
                  ) : (
                    <th className="px-3 py-2 text-[13px] font-medium text-foreground leading-snug">
                      {t("Data")}
                    </th>
                  )}
                  <th
                    onClick={() => handleSort("createdAt")}
                    className="px-3 py-2 text-[13px] font-medium text-foreground leading-snug whitespace-nowrap cursor-pointer hover:bg-muted/80 select-none transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{t("Registration Date")}</span>
                      {sortConfig.key === "createdAt" ? (
                        sortConfig.direction === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5 text-primary" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-primary" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 text-muted-foreground/40 hover:text-foreground" />
                      )}
                    </div>
                  </th>
                  {listMode === "browse" && (
                    <th
                      onClick={() => handleSort("eventsCount")}
                      className="px-3 py-2 text-[13px] font-medium text-foreground leading-snug whitespace-nowrap cursor-pointer hover:bg-muted/80 select-none transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Events</span>
                        {sortConfig.key === "eventsCount" ? (
                          sortConfig.direction === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5 text-primary" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-primary" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-muted-foreground/40 hover:text-foreground" />
                        )}
                      </div>
                    </th>
                  )}
                  <th
                    onClick={() => handleSort("status")}
                    className="px-3.5 py-2 text-left cursor-pointer hover:bg-muted/80 select-none transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <Clock className="inline-block h-4 w-4 text-muted-foreground" />
                      {sortConfig.key === "status" &&
                        (sortConfig.direction === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5 text-primary" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 text-primary" />
                        ))}
                    </div>
                  </th>
                  {(hasWorkflowActionRole || hasDeleteRole) && (
                    <th className="px-3 py-2 text-right text-[13px] font-medium text-foreground leading-snug">
                      {t("Actions")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {!isLoading && sortedSubmissions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={12}
                      className="px-3 py-10 text-center text-[13px] text-muted-foreground font-khmer"
                    >
                      {emptyMessage}
                    </td>
                  </tr>
                ) : (
                  !isLoading &&
                  sortedSubmissions.map((sub, index) => {
                    const parsedData = parseSubData(sub);
                    const focused = index === focusedIndex;

                    return (
                      <tr
                        key={`${sub.id || "sub"}-${index}`}
                        className={`group cursor-pointer transition-colors last:border-0 ${
                          navigatingId === sub.id
                            ? "bg-primary/10 opacity-80"
                            : focused
                              ? "bg-muted/50"
                              : "hover:bg-muted/30"
                        }`}
                        onClick={() => {
                          setFocusedIndex(index);
                          openSubmission(sub);
                        }}
                      >
                        <td className="w-10 px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 align-middle rounded border-slate-300"
                            checked={selectedIds.has(sub.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelect(sub.id)}
                          />
                        </td>
                        {visibleColumns.length > 0 ? (
                          visibleColumns.map((col, cIdx) => (
                            <td
                              key={`${col.id}-${cIdx}`}
                              className={`px-3 py-2 text-[13px] whitespace-nowrap transition-colors ${
                                cIdx === 0
                                  ? "font-semibold text-foreground"
                                  : "font-normal text-muted-foreground group-hover:text-foreground"
                              }`}
                            >
                              {parsedData?.[col.id] || parsedData?.[col.name] || "-"}
                            </td>
                          ))
                        ) : (
                          <td className="px-3 py-2 text-[13px] font-semibold text-foreground whitespace-nowrap">
                            {(Object.values(parsedData)[0] as string) || "-"}
                          </td>
                        )}
                        <td
                          className="px-3 py-2 text-[13px] font-normal text-muted-foreground whitespace-nowrap group-hover:text-foreground transition-colors"
                          title={new Date(sub.createdAt).toLocaleString()}
                        >
                          {relativeTime(sub.createdAt, language === "km")}
                        </td>
                        {listMode === "browse" && (
                          <td className="px-3 py-2 text-[13px] font-medium whitespace-nowrap">
                            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                              {eventsLabel(sub)}
                            </span>
                          </td>
                        )}
                        <td
                          className="px-3 py-2 text-[13px] font-normal whitespace-nowrap transition-colors group-hover:text-foreground"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex justify-center">
                            <WorkflowStatusExpand
                              status={sub.isDhis2 ? WORKFLOW.SYNCED : sub.status}
                              workflow={sub.workflow || parsedData?.workflow}
                              isKm={language === "km"}
                              compact
                            />
                          </div>
                        </td>
                        {(hasWorkflowActionRole || hasDeleteRole) && (
                          <td
                            className="px-3 py-2 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {renderWorkflowActions(sub, listMode === "queue")}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          
          <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-muted/20 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <span className="hidden sm:inline">Rows per page:</span>
              <span className="sm:hidden">Rows:</span>
              <select
                className="rounded border border-border bg-transparent px-1.5 py-0.5 outline-none focus:ring-1 focus:ring-primary"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                <option value={15}>15</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 text-[13px] sm:justify-end sm:gap-4">
              <span className="text-muted-foreground">
                Page {page} of {Math.max(1, Math.ceil(total / pageSize))}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={page === 1 || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <span className="hidden sm:inline">Previous</span>
                  <span className="sm:hidden">Prev</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={page * pageSize >= total || isLoading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
      </main>

      <Dialog open={!!submissionToDelete} onOpenChange={(open) => !open && setSubmissionToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Confirm Deletion")}</DialogTitle>
            <DialogDescription>
              {t("Are you sure you want to delete this submission? This action cannot be undone.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubmissionToDelete(null)} disabled={!!isDeleting}>
              {t("Cancel")}
            </Button>
            <Button variant="destructive" onClick={() => submissionToDelete && executeDelete(submissionToDelete)} disabled={!!isDeleting}>
              {isDeleting ? <Loading variant="spinner" label={t("Deleting...")} /> : t("Delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejectTarget} onOpenChange={(open) => !open && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Confirm Reject")}</DialogTitle>
            <DialogDescription>{t("Reject Reason")}</DialogDescription>
          </DialogHeader>
          <textarea
            className="w-full min-h-[90px] rounded-md border border-border bg-background px-3 py-2 text-[13px] font-khmer"
            placeholder={t("Enter reject reason...")}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)} disabled={!!isApproving}>
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={!!isApproving || !rejectReason.trim()}
              onClick={(e) =>
                rejectTarget &&
                handleWorkflowAction(e as any, rejectTarget, "reject", rejectReason.trim())
              }
            >
              {t("Reject")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={approvalErrors.length > 0} onOpenChange={(open) => !open && setApprovalErrors([])}>
        <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="h-5 w-5" />
              {t("Validation Errors")}
            </DialogTitle>
            <DialogDescription>
              {t("The following errors were returned by DHIS2 during sync:")}
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex-1 overflow-y-auto pr-2 my-2">
            <ul className="space-y-2">
              {approvalErrors.map((err, idx) => (
                <li key={idx} className="text-[13px] text-muted-foreground bg-destructive/10 p-2.5 rounded-md border border-destructive/20 leading-relaxed font-khmer">
                  {translateDhis2Error(err, language === "km")}
                </li>
              ))}
            </ul>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setApprovalErrors([])} className="font-khmer">
              {t("Close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SyncErrorDialog
        open={!!syncErrorTarget}
        onOpenChange={(open) => !open && setSyncErrorTarget(null)}
        recordCode={syncErrorTarget?.recordCode}
        submissionId={syncErrorTarget?.submissionId}
        error={syncErrorTarget?.error}
        details={syncErrorTarget?.details}
        isKm={language === "km"}
        onRetrySync={() => {
          if (syncErrorTarget?.submissionId) {
            handleWorkflowAction(null, syncErrorTarget.submissionId, "sync");
          }
        }}
      />
    </div>
  );
}

function translateDhis2Error(err: string, isKm: boolean): string {
  if (!isKm || !err) return err;

  let translated = err;

  // 1. Non-unique attribute value `VAL` for attribute `ATTR`
  translated = translated.replace(
    /Non-unique attribute value [`'"](.*?)[`'"]\s+for attribute [`'"](.*?)[`'"]/gi,
    "តម្លៃលក្ខណៈពិសេស '$1' ត្រូវបានប្រើប្រាស់ស្ទួនរួចហើយ សម្រាប់ attribute '$2'"
  );

  // 2. Mandatory DataElement `NAME` is not present
  translated = translated.replace(
    /Mandatory DataElement [`'"](.*?)[`'"]\s+is not present/gi,
    "វាលទិន្នន័យចាំបាច់ (Mandatory) '$1' មិនទាន់បានបំពេញ"
  );

  // 3. "enrollment" `ID1` cannot be persisted because "trackedEntity" `ID2` referenced by it cannot be persisted.
  translated = translated.replace(
    /["']?enrollment["']?\s+[`'"](.*?)[`'"]\s+cannot be persisted because ["']?trackedEntity["']?\s+[`'"](.*?)[`'"]\s+referenced by it cannot be persisted\.?/gi,
    "ការចុះឈ្មោះ (Enrollment) '$1' មិនអាចរក្សាទុកបានទេ ដោយសារ 'trackedEntity' '$2' មានបញ្ហា"
  );

  // 4. Value `VAL` is not valid for DataElement `DE`
  translated = translated.replace(
    /Value [`'"](.*?)[`'"] is not valid for DataElement [`'"](.*?)[`'"]/gi,
    "តម្លៃ '$1' មិនត្រឹមត្រូវ សម្រាប់វាលទិន្នន័យ '$2'"
  );

  // 5. Attribute `ATTR` is required
  translated = translated.replace(
    /Attribute [`'"](.*?)[`'"] is required/gi,
    "លក្ខណៈពិសេស '$1' តម្រូវឱ្យបំពេញ"
  );

  return translated;
}
