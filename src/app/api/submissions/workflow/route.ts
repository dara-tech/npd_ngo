import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import {
  WORKFLOW,
  allowedActions,
  nextStatusForAction,
  normalizeWorkflowStatus,
  canNchadApprove,
  canManagerApprove,
  canDataEntry,
  type WorkflowAction,
} from "@/lib/workflow";
import { emitQueueChanged } from "@/lib/socket";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const roles = (session.user as any)?.roles || [];
    const username =
      (session.user as any)?.username || session.user?.name || "user";

    const body = await req.json();
    const submissionId = body.submissionId as string;
    const action = body.action as WorkflowAction;
    const rejectReason = body.rejectReason ? String(body.rejectReason) : "";

    if (!submissionId || !action) {
      return NextResponse.json(
        { error: "submissionId and action are required" },
        { status: 400 }
      );
    }

    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [
      submissionId,
    ]);
    const submission = (rows as any[])[0];
    if (!submission) {
      return NextResponse.json({ error: "Submission not found" }, { status: 404 });
    }

    const current = normalizeWorkflowStatus(submission.status);
    const allowed = allowedActions(current, roles);
    if (!allowed.includes(action)) {
      let roleMsg = `Action "${action}" is not allowed for status ${current} with your role.`;
      if (action === "approve_l2" && !canNchadApprove(roles)) {
        roleMsg = "មានតែមន្ត្រី NCHAD ឬ Super Admin ប៉ុណ្ណោះដែលអាចអនុម័តថ្នាក់ទី២ (NCHAD L2) បាន (Only NCHAD or Super Admin can perform L2 approval)";
      } else if (action === "approve_l1" && !canManagerApprove(roles)) {
        roleMsg = "មានតែ Manager ឬ Admin ប៉ុណ្ណោះដែលអាចអនុម័តថ្នាក់ទី១ (Manager L1) បាន (Only Manager or Admin can perform L1 approval)";
      } else if (action === "submit" && !canDataEntry(roles)) {
        roleMsg = "មានតែមន្ត្រីអនុវត្តផ្ទាល់ (OW) ប៉ុណ្ណោះដែលអាចដាក់ស្នើកំណត់ត្រាបាន (Only Field Officers can submit)";
      }

      return NextResponse.json(
        {
          error: roleMsg,
          action,
          status: current,
          allowed,
        },
        { status: 403 }
      );
    }

    const next = nextStatusForAction(action, current);
    if (!next) {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }

    let formData: Record<string, any> = {};
    try {
      formData =
        typeof submission.data === "string"
          ? JSON.parse(submission.data)
          : submission.data || {};
    } catch {
      formData = {};
    }

    const workflowMeta = {
      ...(formData.workflow || {}),
      updatedAt: new Date().toISOString(),
      updatedBy: username,
    };

    if (action === "approve_l1") {
      workflowMeta.approverL1 = username;
      workflowMeta.approvedL1At = new Date().toISOString();
    }
    if (action === "approve_l2") {
      workflowMeta.approverL2 = username;
      workflowMeta.approvedL2At = new Date().toISOString();
    }
    if (action === "reject") {
      workflowMeta.rejectedBy = username;
      workflowMeta.rejectedAt = new Date().toISOString();
      workflowMeta.rejectReason = rejectReason;
    }
    if (action === "cancel") {
      workflowMeta.cancelledBy = username;
      workflowMeta.cancelledAt = new Date().toISOString();
      if (current === WORKFLOW.APPROVED_L2 || current === WORKFLOW.SYNCED) {
        delete workflowMeta.approverL2;
        delete workflowMeta.approvedL2At;
      } else {
        delete workflowMeta.approverL1;
        delete workflowMeta.approvedL1At;
      }
    }

    // Mark events when reaching L1/L2
    if (
      (action === "approve_l1" || action === "approve_l2") &&
      Array.isArray(formData.eventsList)
    ) {
      formData.eventsList = formData.eventsList.map((e: any) => ({
        ...e,
        status:
          action === "approve_l2"
            ? "APPROVED"
            : e.status === "APPROVED" || e.status === "SYNCED"
              ? e.status
              : "PENDING",
      }));
    }

    formData.workflow = workflowMeta;

    let finalStatus = next;

    // NCHAD final approve → push to DHIS2 (reuse existing sync API)
    if (action === "approve_l2" || action === "sync") {
      await db.query("UPDATE submissions SET status = ?, data = ? WHERE id = ?", [
        WORKFLOW.APPROVED_L2,
        JSON.stringify(formData),
        submissionId,
      ]);

      const cookie = req.headers.get("cookie") || "";
      const url = new URL("/api/submissions/approve", req.url);
      const syncRes = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie,
        },
        body: JSON.stringify({ submissionId }),
      });
      const syncData = await syncRes.json().catch(() => ({}));

      if (!syncRes.ok || syncData.success === false) {
        workflowMeta.lastSyncError = syncData.error || "DHIS2 sync failed";
        workflowMeta.lastSyncDetails = Array.isArray(syncData.details) ? syncData.details : [syncData.error].filter(Boolean);
        workflowMeta.lastSyncAt = new Date().toISOString();
        formData.workflow = workflowMeta;

        await db.query("UPDATE submissions SET status = ?, data = ? WHERE id = ?", [
          WORKFLOW.APPROVED_L2,
          JSON.stringify(formData),
          submissionId,
        ]);

        return NextResponse.json(
          {
            success: false,
            status: WORKFLOW.APPROVED_L2,
            error: syncData.error || "DHIS2 sync failed after NCHAD approval",
            details: workflowMeta.lastSyncDetails,
            workflow: workflowMeta,
          },
          { status: syncRes.status || 502 }
        );
      }

      finalStatus = WORKFLOW.SYNCED;
      await db.query("UPDATE submissions SET status = ?, data = ? WHERE id = ?", [
        WORKFLOW.SYNCED,
        JSON.stringify(formData),
        submissionId,
      ]);

      emitQueueChanged(submission.orgUnitId, submission.programId, {
        reason: action,
        submissionId,
        status: finalStatus,
      });
      return NextResponse.json({
        success: true,
        status: finalStatus,
        workflow: workflowMeta,
        eventsCount: syncData.eventsCount,
        approvedEventsCount: syncData.approvedEventsCount,
        message: "NCHAD approved and synced to DHIS2",
      });
    }

    await db.query("UPDATE submissions SET status = ?, data = ? WHERE id = ?", [
      finalStatus,
      JSON.stringify(formData),
      submissionId,
    ]);

    emitQueueChanged(submission.orgUnitId, submission.programId, {
      reason: action,
      submissionId,
      status: finalStatus,
    });

    return NextResponse.json({
      success: true,
      status: finalStatus,
      workflow: workflowMeta,
      message: `Status updated to ${finalStatus}`,
    });
  } catch (error) {
    console.error("Workflow action failed", error);
    return NextResponse.json({ error: "Workflow action failed" }, { status: 500 });
  }
}
