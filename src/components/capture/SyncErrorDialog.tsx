"use client";

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, AlertCircle, RefreshCw, FilePenLine } from "lucide-react";
import { useRouter } from "next/navigation";

interface SyncErrorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordCode?: string;
  submissionId?: string;
  error?: string;
  details?: string[];
  isKm?: boolean;
  onRetrySync?: () => void;
}

export function SyncErrorDialog({
  open,
  onOpenChange,
  recordCode,
  submissionId,
  error,
  details = [],
  isKm = true,
  onRetrySync,
}: SyncErrorDialogProps) {
  const router = useRouter();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md sm:max-w-lg rounded-2xl p-0 overflow-hidden font-khmer">
        <div className="bg-red-500/10 border-b border-red-500/20 px-6 py-4 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <DialogTitle className="text-base font-bold text-red-900 dark:text-red-200">
              {isKm ? "កំហុសក្នុងការសមកាលកម្ម DHIS2" : "DHIS2 Sync Validation Error"}
            </DialogTitle>
            <DialogDescription className="text-xs text-red-700/80 dark:text-red-300/80">
              {recordCode ? `${recordCode}` : "កំណត់ត្រាមិនទាន់អាចបញ្ជូនទៅ DHIS2 បានឡើយ"}
            </DialogDescription>
          </div>
        </div>

        <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl bg-muted/40 p-3.5 border border-border">
              <span className="text-[11px] font-semibold uppercase text-muted-foreground tracking-wider">
                {isKm ? "សារកំហុសមេ" : "Error Message"}
              </span>
              <p className="mt-1 text-xs font-semibold text-foreground">{error}</p>
            </div>
          )}

          {details && details.length > 0 ? (
            <div className="space-y-2">
              <span className="text-[11px] font-semibold uppercase text-muted-foreground tracking-wider">
                {isKm ? "ព័ត៌មានលម្អិតនៃកំហុសទិន្នន័យ (" : "Detailed Validation Issues ("}
                {details.length})
              </span>
              <div className="space-y-2">
                {details.map((dt, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/50 p-3 text-xs text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span className="min-w-0 flex-1 leading-snug font-medium">{dt}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 text-center text-xs text-muted-foreground">
              {isKm
                ? "សូមពិនិត្យមើលវាលទិន្នន័យចាំបាច់ទាំងអស់ក្នុងទម្រង់ មុននឹងព្យាយាមសមកាលកម្មឡើងវិញ។"
                : "Please inspect mandatory form fields before retrying synchronization."}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-6 py-3.5 flex flex-row items-center justify-end gap-2 sm:gap-2">
          {submissionId && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                router.push(`/submissions/edit?id=${submissionId}`);
              }}
              className="h-9 gap-1.5 text-xs font-medium border-border"
            >
              <FilePenLine className="h-3.5 w-3.5" />
              <span>{isKm ? "កែប្រែទិន្នន័យ" : "Edit Record"}</span>
            </Button>
          )}
          {onRetrySync && (
            <Button
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onRetrySync();
              }}
              className="h-9 gap-1.5 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{isKm ? "សមកាលកម្មឡើងវិញ" : "Retry Sync"}</span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
