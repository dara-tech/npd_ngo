import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { computeQueueCounts, EMPTY_QUEUE_COUNTS } from "@/lib/queueCounts";
import { WORKFLOW } from "@/lib/workflow";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const orgUnitId = searchParams.get("orgUnitId");
    const programId = searchParams.get("programId");

    if (!orgUnitId || !programId) {
      return NextResponse.json(EMPTY_QUEUE_COUNTS);
    }

    const [rows] = await db.query(
      "SELECT status FROM submissions WHERE orgUnitId = ? AND programId = ?",
      [orgUnitId, programId]
    );

    const roles = (session.user as any)?.roles || [];
    const list = (rows as any[]).map((r) => ({
      status: r.status,
      isDhis2: String(r.status || "").toUpperCase() === WORKFLOW.SYNCED,
    }));

    return NextResponse.json(computeQueueCounts(list, roles));
  } catch (error) {
    console.error("Failed to load queue counts", error);
    return NextResponse.json(EMPTY_QUEUE_COUNTS, { status: 500 });
  }
}
