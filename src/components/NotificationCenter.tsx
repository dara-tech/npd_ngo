"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Bell, CheckCheck, FilePenLine, CheckCircle2, XCircle, ShieldCheck } from "lucide-react";
import { useCaptureContext } from "@/app/context/CaptureContext";
import { useLanguage } from "@/app/context/LanguageContext";
import { useQueueSocket } from "@/hooks/useQueueSocket";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export interface AppNotification {
  id: string;
  type: "submitted" | "approved_l1" | "approved_l2" | "rejected";
  titleKm: string;
  titleEn: string;
  messageKm: string;
  messageEn: string;
  timestamp: number;
  read: boolean;
  submissionId?: string;
}

function parseSubData(sub: any) {
  if (!sub || !sub.data) return {};
  try {
    return typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data;
  } catch (e) {
    return {};
  }
}

function findSmhInSub(sub: any): string {
  const data = parseSubData(sub);
  for (const val of Object.values(data)) {
    if (typeof val === "string" && /^SMH/i.test(val.trim())) {
      return val.trim();
    }
  }
  return "";
}

function submissionToNotification(sub: any): AppNotification | null {
  if (!sub || !sub.id) return null;
  const smhCode = findSmhInSub(sub);
  const identity = smhCode ? `#${smhCode}` : `ID #${String(sub.id).substring(0, 8)}`;
  const status = String(sub.status || "").toUpperCase();
  const timestamp = sub.updatedAt
    ? new Date(sub.updatedAt).getTime()
    : sub.createdAt
      ? new Date(sub.createdAt).getTime()
      : Date.now();

  if (status === "APPROVED_L1") {
    return {
      id: `notif-${sub.id}-l1`,
      type: "approved_l1",
      titleKm: "ការអនុម័តថ្នាក់ទី១ (Manager)",
      titleEn: "Manager Approval (L1)",
      messageKm: `កំណត់ត្រា ${identity} ត្រូវបានអនុម័តដោយ Manager (រង់ចាំ NCHAD)`,
      messageEn: `Record ${identity} was approved by Manager (Waiting NCHAD)`,
      timestamp,
      read: false,
      submissionId: sub.id,
    };
  } else if (status === "APPROVED_L2" || status === "SYNCED") {
    return {
      id: `notif-${sub.id}-l2`,
      type: "approved_l2",
      titleKm: "ការអនុម័តថ្នាក់ទី២ (NCHAD)",
      titleEn: "NCHAD Approval (L2)",
      messageKm: `កំណត់ត្រា ${identity} ត្រូវបានអនុម័តចុងក្រោយដោយ NCHAD`,
      messageEn: `Record ${identity} received final NCHAD approval`,
      timestamp,
      read: false,
      submissionId: sub.id,
    };
  } else if (status === "REJECTED") {
    return {
      id: `notif-${sub.id}-rej`,
      type: "rejected",
      titleKm: "កំណត់ត្រាត្រូវបានបដិសេធ",
      titleEn: "Record Rejected",
      messageKm: `កំណត់ត្រា ${identity} ត្រូវបានបដិសេធ (ត្រូវការកែតម្រូវ)`,
      messageEn: `Record ${identity} was rejected for correction`,
      timestamp,
      read: false,
      submissionId: sub.id,
    };
  } else if (status === "NEW" || status === "SUBMITTED" || status === "DRAFT") {
    return {
      id: `notif-${sub.id}-new`,
      type: "submitted",
      titleKm: "កំណត់ត្រាបានដាក់ស្នើ",
      titleEn: "Record Submitted",
      messageKm: `កំណត់ត្រា ${identity} ត្រូវបានដាក់ស្នើចូលប្រព័ន្ធ`,
      messageEn: `Record ${identity} was submitted to system`,
      timestamp,
      read: false,
      submissionId: sub.id,
    };
  }
  return null;
}

function timeAgo(timestamp: number, isKm: boolean): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return isKm ? "អម្បាញ់មិញ" : "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return isKm ? `${minutes} នាទីមុន` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return isKm ? `${hours} ម៉ោងមុន` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return isKm ? `${days} ថ្ងៃមុន` : `${days}d ago`;
}

export function NotificationCenter() {
  const { orgUnitId, programId } = useCaptureContext();
  const { language } = useLanguage();
  const isKm = language === "km";

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchRealNotifications = useCallback(async () => {
    if (!orgUnitId || !programId) {
      setNotifications([]);
      return;
    }
    try {
      const res = await fetch(
        `/api/submissions?orgUnitId=${orgUnitId}&programId=${programId}&pageSize=20&lang=${language}&_=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      const subs: any[] = Array.isArray(data) ? data : data.submissions || [];
      
      const items: AppNotification[] = [];
      for (const sub of subs) {
        const notif = submissionToNotification(sub);
        if (notif) {
          items.push({
            ...notif,
            read: readIds.has(notif.id),
          });
        }
      }

      // Sort newest first
      items.sort((a, b) => b.timestamp - a.timestamp);
      setNotifications(items);
    } catch (e) {
      console.error("Failed to fetch real notifications", e);
    }
  }, [orgUnitId, programId, language, readIds]);

  useEffect(() => {
    void fetchRealNotifications();
  }, [fetchRealNotifications]);

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Listen to real-time WebSocket queue updates
  useQueueSocket(orgUnitId, programId, (payload) => {
    void fetchRealNotifications();

    let titleKm = "បច្ចុប្បន្នភាពកំណត់ត្រា";
    let titleEn = "Queue Notification";
    let messageKm = "មានការកែប្រែទិន្នន័យក្នុងជួរ";
    let messageEn = "Queue data updated in real-time";

    if (payload.status === "NEW" || payload.reason === "create") {
      titleKm = "កំណត់ត្រាថ្មីបានដាក់ស្នើ";
      titleEn = "New Record Submitted";
      messageKm = "កំណត់ត្រាថ្មីត្រូវបានបង្កើត និងដាក់ស្នើចូលប្រព័ន្ធ";
      messageEn = "A new record has been submitted to the system";
    } else if (payload.status === "APPROVED_L1") {
      titleKm = "ការអនុម័តថ្នាក់ទី១ (Manager)";
      titleEn = "Manager Approval (L1)";
      messageKm = "កំណត់ត្រាត្រូវបានអនុម័តដោយ Manager (រង់ចាំ NCHAD)";
      messageEn = "Record was approved by Manager (Waiting NCHAD)";
    } else if (payload.status === "APPROVED_L2" || payload.status === "SYNCED") {
      titleKm = "ការអនុម័តថ្នាក់ទី២ (NCHAD)";
      titleEn = "NCHAD Approval (L2)";
      messageKm = "កំណត់ត្រាត្រូវបានអនុម័តចុងក្រោយដោយ NCHAD";
      messageEn = "Record received final NCHAD approval";
    } else if (payload.status === "REJECTED") {
      titleKm = "កំណត់ត្រាត្រូវបានបដិសេធ";
      titleEn = "Record Rejected";
      messageKm = "កំណត់ត្រាត្រូវបានបដិសេធ (ត្រូវការកែតម្រូវ)";
      messageEn = "Record was rejected for correction";
    }

    const toastId = `queue-${payload.submissionId || "update"}-${payload.status || payload.reason}`;
    toast.info(isKm ? titleKm : titleEn, {
      id: toastId,
      description: isKm ? messageKm : messageEn,
    });
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAllAsRead = () => {
    setReadIds(new Set(notifications.map((n) => n.id)));
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const toggleRead = (id: string) => {
    setReadIds((prev) => new Set([...prev, id]));
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="group relative flex h-[34px] w-[34px] items-center justify-center rounded-lg hover:bg-muted/50 transition-colors focus:outline-none focus:ring-2 focus:ring-ring"
        title={isKm ? "ការជូនដំណឹង" : "Notifications"}
        aria-label="Notifications"
      >
        <Bell className="h-4 w-4 text-foreground/80 transition-colors group-hover:text-primary" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-red-600" />
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 z-50 mt-2 w-80 sm:w-96 overflow-hidden rounded-2xl border border-border bg-popover shadow-xl animate-in fade-in slide-in-from-top-2">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border bg-muted/20 px-4 py-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" />
              <h3 className="text-xs font-bold text-foreground font-khmer">
                {isKm ? "ការជូនដំណឹង" : "Notifications"}
              </h3>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {unreadCount} {isKm ? "ថ្មី" : "new"}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline font-khmer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>{isKm ? "អានទាំងអស់" : "Mark all read"}</span>
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-border">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground font-khmer">
                {isKm ? "មិនទាន់មានការជូនដំណឹងទេ" : "No notifications yet."}
              </div>
            ) : (
              notifications.map((n) => {
                let Icon = FilePenLine;
                let iconColor = "text-sky-600 bg-sky-500/10";
                if (n.type === "approved_l1") {
                  Icon = CheckCircle2;
                  iconColor = "text-primary bg-primary/10";
                } else if (n.type === "approved_l2") {
                  Icon = ShieldCheck;
                  iconColor = "text-emerald-600 bg-emerald-500/10";
                } else if (n.type === "rejected") {
                  Icon = XCircle;
                  iconColor = "text-red-600 bg-red-500/10";
                }

                return (
                  <div
                    key={n.id}
                    onClick={() => toggleRead(n.id)}
                    className={cn(
                      "flex cursor-pointer gap-3 px-4 py-3 transition-colors hover:bg-muted/40",
                      !n.read && "bg-primary/5"
                    )}
                  >
                    <div
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
                        iconColor
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="text-[12px] font-bold text-foreground font-khmer">
                          {isKm ? n.titleKm : n.titleEn}
                        </p>
                        <span className="text-[10px] text-muted-foreground whitespace-nowrap font-khmer">
                          {timeAgo(n.timestamp, isKm)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground font-khmer leading-snug">
                        {isKm ? n.messageKm : n.messageEn}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
