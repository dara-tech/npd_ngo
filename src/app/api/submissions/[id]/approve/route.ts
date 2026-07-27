import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [id]);
    const submission = (rows as any[])[0];

    if (!submission) {
      return NextResponse.json({ error: "Submission not found" }, { status: 404 });
    }

    if (submission.status === "APPROVED") {
      return NextResponse.json({ error: "Already approved" }, { status: 400 });
    }

    // Here we would push the payload to DHIS2.
    // Example:
    // const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
    // const res = await fetch(`${DHIS2_URL}/api/tracker`, {
    //   method: "POST",
    //   headers: {
    //     "Content-Type": "application/json",
    //     Authorization: `Basic ${session.user.dhis2Token}`,
    //   },
    //   body: submission.data,
    // });
    // if (!res.ok) throw new Error("DHIS2 rejected payload");

    // Stamp only already-approved events; keep ACTIVE ones as ACTIVE
    let dataStr = submission.data;
    try {
      const dataObj = typeof submission.data === "string" ? JSON.parse(submission.data) : (submission.data || {});
      if (Array.isArray(dataObj.eventsList)) {
        dataObj.eventsList = dataObj.eventsList.map((e: any) => {
          const s = String(e.status || "").toUpperCase();
          if (s === "APPROVED" || s === "COMPLETED" || s === "SYNCED") {
            return { ...e, status: "APPROVED" };
          }
          return { ...e, status: e.status || "ACTIVE" };
        });
      }
      dataStr = JSON.stringify(dataObj);
    } catch (e) {}

    await db.query("UPDATE submissions SET status = 'APPROVED', data = ? WHERE id = ?", [dataStr, id]);

    const [updatedRows] = await db.query("SELECT * FROM submissions WHERE id = ?", [id]);
    const updated = (updatedRows as any[])[0];

    return NextResponse.json({ success: true, submission: updated });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to approve submission" }, { status: 500 });
  }
}
