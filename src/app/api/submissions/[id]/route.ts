import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { emitQueueChanged } from "@/lib/socket";
import { WORKFLOW, normalizeWorkflowStatus } from "@/lib/workflow";

const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
const DHIS2_FETCH_MS = 8000;

function mergeEventDataValues(dataObj: Record<string, any>, events: any[] | undefined) {
  (events || []).forEach((event: any) => {
    (event.dataValues || []).forEach((dv: any) => {
      if (dv?.dataElement) {
        dataObj[dv.dataElement] = dv.value;
      }
    });
  });
}

function eventProgramStageId(ev: any): string | null {
  if (!ev) return null;
  if (typeof ev.programStage === "string") return ev.programStage;
  return ev.programStage?.id || null;
}

/** Soft-delete: hide event only for the stage it was deleted from (multi-stage safe) */
function isEventTombstoned(
  eventId: string,
  programStage: string | null | undefined,
  deletedEventIds: string[],
  deletedEvents: { id: string; stageId?: string | null }[]
) {
  const id = String(eventId || "");
  if (!id) return false;

  if (Array.isArray(deletedEvents) && deletedEvents.length > 0) {
    return deletedEvents.some((d) => {
      if (String(d?.id) !== id) return false;
      // No stage on tombstone → hide everywhere
      if (!d.stageId) return true;
      // Event has no stage yet → hide (legacy)
      if (!programStage) return true;
      // Only hide when deleted from this event's real stage
      return String(d.stageId) === String(programStage);
    });
  }

  // Legacy unscoped ids: hide everywhere (caller may revive empty stages)
  return (deletedEventIds || []).map(String).includes(id);
}

async function fetchWithTimeout(
  url: string,
  headers: Record<string, string>,
  ms = DHIS2_FETCH_MS
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { headers, cache: "no-store", signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function dhis2Json(url: string, headers: Record<string, string>, ms = DHIS2_FETCH_MS) {
  const res = await fetchWithTimeout(url, headers, ms);
  if (!res?.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** Same shape the list API uses — returns all stage events (e.g. 14) */
async function fetchEventsViaTei(
  teiId: string,
  headers: Record<string, string>,
  programId?: string,
  enrollmentId?: string
): Promise<any[]> {
  const progQs = programId ? `&program=${encodeURIComponent(programId)}` : "";
  const tei = await dhis2Json(
    `${DHIS2_URL}/api/tracker/trackedEntities/${teiId}?fields=enrollments[enrollment,program,orgUnit,events[event,occurredAt,status,programStage,dataValues[dataElement,value]]]${progQs}`,
    headers,
    DHIS2_FETCH_MS
  );
  if (!tei?.enrollments?.length) return [];

  const enr =
    (tei.enrollments || []).find(
      (e: any) =>
        (enrollmentId && e.enrollment === enrollmentId) ||
        (programId && e.program === programId)
    ) || tei.enrollments[0];

  return enr?.events || [];
}

/**
 * Merge event arrays by event id — keep the richest set (list often has 14, enrollment nest often has 1).
 */
function mergeEventArrays(...lists: any[][]): any[] {
  const byId = new Map<string, any>();
  lists.flat().forEach((ev, idx) => {
    if (!ev) return;
    const id = String(ev.event || ev.id || `tmp-${idx}`);
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, ev);
      return;
    }
    const prevVals = prev.dataValues?.length ?? (prev.dataValues && typeof prev.dataValues === "object" ? Object.keys(prev.dataValues).length : 0);
    const nextVals = ev.dataValues?.length ?? (ev.dataValues && typeof ev.dataValues === "object" ? Object.keys(ev.dataValues).length : 0);
    byId.set(id, {
      ...prev,
      ...ev,
      programStage: eventProgramStageId(ev) || eventProgramStageId(prev),
      dataValues: nextVals >= prevVals ? ev.dataValues : prev.dataValues,
    });
  });
  return Array.from(byId.values()).sort((a, b) =>
    String(b.occurredAt || b.date || "").localeCompare(String(a.occurredAt || a.date || ""))
  );
}

async function resolveAllEnrollmentEvents(
  enrollmentId: string | undefined,
  nestedEvents: any[] | undefined,
  headers: Record<string, string>,
  orgUnit?: string,
  teiId?: string,
  programId?: string
): Promise<any[]> {
  const nested = Array.isArray(nestedEvents) ? nestedEvents : [];
  let fromTei: any[] = [];

  // TEI path matches home list (returns all events across stages)
  if (teiId) {
    fromTei = await fetchEventsViaTei(teiId, headers, programId, enrollmentId);
  }

  let fromEventsApi: any[] = [];
  // Only if still sparse — orgUnit-scoped, no ouMode
  if (fromTei.length <= 1 && nested.length <= 1 && enrollmentId) {
    const params = new URLSearchParams({
      enrollment: enrollmentId,
      pageSize: "100",
      page: "1",
      fields: "event,occurredAt,status,programStage,dataValues[dataElement,value]",
    });
    if (orgUnit) params.set("orgUnit", orgUnit);
    const data = await dhis2Json(
      `${DHIS2_URL}/api/tracker/events?${params.toString()}`,
      headers,
      4000
    );
    fromEventsApi = data?.instances || data?.events || [];
  }

  return mergeEventArrays(nested, fromTei, fromEventsApi);
}

function mapTrackerEventStatus(status: unknown): string {
  const s = String(status || "").toUpperCase();
  // Only completed/synced events are "Approved" in this app
  if (s === "COMPLETED" || s === "APPROVED" || s === "SYNCED") return "APPROVED";
  if (s === "PENDING") return "PENDING";
  // ACTIVE, VISITED, SCHEDULE, etc. → not approved yet
  return "ACTIVE";
}

function toEventsList(enrollment: any, events: any[]) {
  return (events || []).map((ev: any, idx: number) => {
    const dataValues: Record<string, any> = {};
    const rawDv = ev.dataValues;
    if (Array.isArray(rawDv)) {
      rawDv.forEach((dv: any) => {
        if (dv?.dataElement) dataValues[dv.dataElement] = dv.value;
      });
    } else if (rawDv && typeof rawDv === "object") {
      Object.assign(dataValues, rawDv);
    }
    const rawStatus = String(ev.status || "").toUpperCase();
    const isCompleted = rawStatus === "COMPLETED" || rawStatus === "APPROVED" || rawStatus === "SYNCED";
    return {
      id: ev.event || ev.id || `dhis2-evt-${idx}`,
      date: (ev.occurredAt || ev.date || enrollment.enrolledAt || "").toString().slice(0, 10),
      status: isCompleted ? "APPROVED" : "ACTIVE",
      dhis2Status: mapTrackerEventStatus(ev.status),
      dataValues,
      programStage: eventProgramStageId(ev),
    };
  });
}

function buildSubmissionFromEnrollment(enrollment: any, dataObj: Record<string, any>, events: any[]) {
  const eventsList = toEventsList(enrollment, events);

  return {
    id: enrollment.enrollment,
    orgUnitId: enrollment.orgUnit,
    programId: enrollment.program,
    program: enrollment.program,
    data: JSON.stringify({
      ...dataObj,
      ...(eventsList[0]?.dataValues || {}),
      eventsList,
      eventDate: eventsList[0]?.date,
      enrollment: enrollment.enrollment,
      trackedEntity: enrollment.trackedEntity,
    }),
    status: "APPROVED",
    submitter: "DHIS2 System",
    createdAt: enrollment.enrolledAt,
    isDhis2: true,
    eventsCount: eventsList.length,
    approvedEventsCount: eventsList.filter((e: any) => e.status === "APPROVED").length,
  };
}

/** Local row often has 1 event; merge full DHIS2 list when enrollment/TEI known */
async function enrichLocalWithDhis2Events(sub: any, headers: Record<string, string>) {
  try {
    let parsed: Record<string, any> = {};
    try {
      parsed = typeof sub.data === "string" ? JSON.parse(sub.data) : (sub.data || {});
    } catch {
      return sub;
    }

    const localList: any[] = Array.isArray(parsed.eventsList) ? parsed.eventsList : [];
    const deletedEventIds = (Array.isArray(parsed.deletedEventIds) ? parsed.deletedEventIds : []).map(String);
    const deletedEvents: { id: string; stageId?: string | null }[] = Array.isArray(parsed.deletedEvents)
      ? parsed.deletedEvents.map((d: any) => ({ id: String(d?.id || ""), stageId: d?.stageId || null })).filter((d: any) => d.id)
      : [];
    // Never resurrect soft-deleted events from DHIS2 (stage-scoped)
    const localVisible = localList.filter(
      (e) => !isEventTombstoned(String(e?.id || ""), e?.programStage, deletedEventIds, deletedEvents)
    );
    const enrollmentId =
      parsed.enrollment ||
      parsed.enrollmentId ||
      parsed.dhis2EnrollmentId ||
      sub.dhis2EnrollmentId ||
      (String(sub.id || "").length === 11 ? sub.id : null);
    const teiId =
      parsed.trackedEntity ||
      parsed.trackedEntityId ||
      parsed.dhis2TeiId ||
      sub.dhis2TeiId ||
      null;
    const programId = sub.programId || sub.program || parsed.program || null;

    if (!enrollmentId && !teiId) return sub;

    let resolvedTei = teiId;
    let resolvedEnrollment: any = {
      enrollment: enrollmentId,
      orgUnit: sub.orgUnitId || parsed.orgUnit,
      program: programId,
      trackedEntity: teiId,
      enrolledAt: sub.createdAt,
    };

    if (enrollmentId) {
      const enr = await dhis2Json(
        `${DHIS2_URL}/api/tracker/enrollments/${enrollmentId}?fields=enrollment,orgUnit,program,trackedEntity,enrolledAt`,
        headers,
        4000
      );
      if (enr?.enrollment) {
        resolvedEnrollment = enr;
        resolvedTei = enr.trackedEntity || resolvedTei;
      }
    }

    const dhisEvents = await resolveAllEnrollmentEvents(
      resolvedEnrollment.enrollment || enrollmentId,
      [],
      headers,
      resolvedEnrollment.orgUnit || sub.orgUnitId,
      resolvedTei || undefined,
      resolvedEnrollment.program || programId || undefined
    );

    if (!dhisEvents.length) {
      // Still apply tombstones if DHIS2 returned nothing
      if (deletedEventIds.length === 0 && deletedEvents.length === 0) return sub;
      const filtered = localVisible;
      if (filtered.length === localList.length) return sub;
      const nextData = {
        ...parsed,
        eventsList: filtered,
        deletedEventIds,
        deletedEvents,
      };
      return {
        ...sub,
        data: typeof sub.data === "string" ? JSON.stringify(nextData) : nextData,
        eventsCount: filtered.length,
      };
    }

    const dhisAll = toEventsList(resolvedEnrollment, dhisEvents);

    // Legacy unscoped deletes wiped other stages — revive DHIS2 events for stages
    // that have zero local rows left (they were likely mis-listed under another tab).
    const localStages = new Set(
      localVisible.map((e) => e.programStage).filter(Boolean).map(String)
    );
    const legacyUnscoped = new Set(deletedEventIds);
    const reviveStageIds = new Set<string>();
    if (legacyUnscoped.size > 0 && deletedEvents.length === 0) {
      const dhisStages = new Set(
        dhisAll.map((e) => e.programStage).filter(Boolean).map(String)
      );
      dhisStages.forEach((stageId) => {
        if (localStages.has(stageId)) return;
        const stageHasTombstoned = dhisAll.some(
          (e) => String(e.programStage) === stageId && legacyUnscoped.has(String(e.id))
        );
        if (stageHasTombstoned) reviveStageIds.add(stageId);
      });
    }

    const dhisList = dhisAll.filter((e) => {
      const id = String(e?.id || "");
      const stage = e?.programStage || null;
      if (stage && reviveStageIds.has(String(stage))) return true;
      return !isEventTombstoned(id, stage, deletedEventIds, deletedEvents);
    });

    // Drop revived ids from legacy unscoped list so they stay visible after save
    const cleanedDeletedIds = deletedEventIds.filter((id) => {
      const dhis = dhisAll.find((e) => String(e.id) === id);
      if (dhis?.programStage && reviveStageIds.has(String(dhis.programStage))) return false;
      return true;
    });

    const byId = new Map<string, any>();
    dhisList.forEach((e) => byId.set(String(e.id), e));
    // Keep local-only drafts (evt-*) that are not on DHIS2 yet
    localVisible.forEach((e) => {
      const id = String(e?.id || "");
      if (!id) return;
      if (isEventTombstoned(id, e?.programStage, cleanedDeletedIds, deletedEvents)) return;
      if (!byId.has(id)) {
        byId.set(id, e);
      } else {
        const dhis = byId.get(id);
        byId.set(id, {
          ...dhis,
          ...e,
          dataValues: { ...(dhis.dataValues || {}), ...(e.dataValues || {}) },
          // Prefer DHIS2 stage id — local may have stamped the wrong tab
          programStage: dhis.programStage || e.programStage,
          // Keep NGO approval / local draft status; never overwrite Approved←Active from DHIS2 reload
          status: ["APPROVED", "SYNCED", "COMPLETED"].includes(String(e.status || "").toUpperCase())
            ? e.status
            : String(id).startsWith("evt-")
              ? e.status || "ACTIVE"
              : e.status || "ACTIVE",
          dhis2Status: dhis.dhis2Status || e.dhis2Status,
        });
      }
    });

    const mergedList = Array.from(byId.values()).sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
    );

    const hasLocalDraft = localVisible.some((e) => String(e?.id || "").startsWith("evt-"));
    const hasTombstones = cleanedDeletedIds.length > 0 || deletedEvents.length > 0 || reviveStageIds.size > 0;
    // Prefer local when we already have the same/more events, unless drafts or deletes need apply
    if (mergedList.length <= localVisible.length && !hasLocalDraft && !hasTombstones) return sub;

    const nextData = {
      ...parsed,
      eventsList: mergedList,
      deletedEventIds: cleanedDeletedIds,
      deletedEvents,
      enrollment: resolvedEnrollment.enrollment || enrollmentId,
      trackedEntity: resolvedTei || parsed.trackedEntity,
    };

    return {
      ...sub,
      data: typeof sub.data === "string" ? JSON.stringify(nextData) : nextData,
      eventsCount: mergedList.length,
      programId: sub.programId || resolvedEnrollment.program || programId,
      program: sub.program || resolvedEnrollment.program || programId,
    };
  } catch (e) {
    console.error("enrichLocalWithDhis2Events failed", e);
    return sub;
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!id) {
      return NextResponse.json({ error: "Missing submission ID" }, { status: 400 });
    }

    const dhis2Token = (session.user as any)?.dhis2Token;
    const headers = dhis2Token ? { Authorization: `Basic ${dhis2Token}` } : null;

    const { searchParams } = new URL(req.url);
    const forceRefresh = searchParams.get("refresh") === "true";

    // 1) Local DB — return local row immediately if present with events, avoiding 4-second remote DHIS2 blocking
    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [id]);
    const submissions = rows as any[];
    if (submissions && submissions.length > 0) {
      let sub = submissions[0];
      if (headers && forceRefresh) {
        sub = await enrichLocalWithDhis2Events(sub, headers);
      } else if (headers) {
        let parsed: any = {};
        try {
          parsed = typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data || {};
        } catch {}
        const localCount = Array.isArray(parsed.eventsList) ? parsed.eventsList.length : 0;
        // Only trigger heavy remote DHIS2 enrichment if local events list is empty
        if (localCount === 0) {
          sub = await enrichLocalWithDhis2Events(sub, headers);
        }
      }
      return NextResponse.json(sub);
    }

    // 2) DHIS2 tracker lookups
    if (headers) {
      const enrollment =
        (await dhis2Json(
          `${DHIS2_URL}/api/tracker/enrollments/${id}?fields=enrollment,orgUnit,program,trackedEntity,enrolledAt,status,events[event,occurredAt,status,programStage,dataValues[dataElement,value]]`,
          headers
        )) ||
        (await dhis2Json(`${DHIS2_URL}/api/tracker/enrollments/${id}`, headers, 4000));

      if (enrollment?.enrollment || enrollment?.trackedEntity) {
        const dataObj: Record<string, any> = {};
        const teiId = enrollment.trackedEntity;
        const enrollmentId = enrollment.enrollment || id;

        const [tei, events] = await Promise.all([
          teiId
            ? dhis2Json(
                `${DHIS2_URL}/api/tracker/trackedEntities/${teiId}?fields=attributes[attribute,value]`,
                headers,
                4000
              )
            : Promise.resolve(null),
          resolveAllEnrollmentEvents(
            enrollmentId,
            enrollment.events,
            headers,
            enrollment.orgUnit,
            teiId,
            enrollment.program
          ),
        ]);

        tei?.attributes?.forEach((attr: any) => {
          dataObj[attr.attribute] = attr.value;
        });
        mergeEventDataValues(dataObj, events);
        return NextResponse.json(buildSubmissionFromEnrollment(enrollment, dataObj, events));
      }

      const tei =
        (await dhis2Json(
          `${DHIS2_URL}/api/tracker/trackedEntities/${id}?fields=trackedEntity,orgUnit,createdAt,attributes[attribute,value],enrollments[enrollment,program,orgUnit,enrolledAt,status,events[event,occurredAt,status,programStage,dataValues[dataElement,value]]]`,
          headers
        )) || (await dhis2Json(`${DHIS2_URL}/api/tracker/trackedEntities/${id}`, headers, 4000));

      if (tei?.trackedEntity) {
        const dataObj: Record<string, any> = {};
        tei.attributes?.forEach((attr: any) => {
          dataObj[attr.attribute] = attr.value;
        });
        const firstEnrollment = tei.enrollments?.[0] || {
          enrollment: id,
          orgUnit: tei.orgUnit,
          enrolledAt: tei.createdAt,
        };
        const events = await resolveAllEnrollmentEvents(
          firstEnrollment?.enrollment,
          firstEnrollment?.events,
          headers,
          firstEnrollment?.orgUnit || tei.orgUnit,
          tei.trackedEntity,
          firstEnrollment?.program
        );
        mergeEventDataValues(dataObj, events);
        return NextResponse.json(
          buildSubmissionFromEnrollment(
            {
              ...firstEnrollment,
              trackedEntity: tei.trackedEntity,
            },
            dataObj,
            events
          )
        );
      }

      const event =
        (await dhis2Json(
          `${DHIS2_URL}/api/tracker/events/${id}?fields=event,enrollment,orgUnit,program,programStage,occurredAt,status,dataValues[dataElement,value]`,
          headers
        )) || (await dhis2Json(`${DHIS2_URL}/api/tracker/events/${id}`, headers, 4000));

      if (event?.enrollment) {
        const enrollment2 =
          (await dhis2Json(
            `${DHIS2_URL}/api/tracker/enrollments/${event.enrollment}?fields=enrollment,orgUnit,program,trackedEntity,enrolledAt,status,events[event,occurredAt,status,programStage,dataValues[dataElement,value]]`,
            headers
          )) || { enrollment: event.enrollment, orgUnit: event.orgUnit, program: event.program };

        const dataObj: Record<string, any> = {};
        const [tei2, fetchedEvents] = await Promise.all([
          enrollment2.trackedEntity
            ? dhis2Json(
                `${DHIS2_URL}/api/tracker/trackedEntities/${enrollment2.trackedEntity}?fields=attributes[attribute,value]`,
                headers,
                4000
              )
            : Promise.resolve(null),
          resolveAllEnrollmentEvents(
            event.enrollment,
            enrollment2.events?.length ? enrollment2.events : [event],
            headers,
            enrollment2.orgUnit || event.orgUnit,
            enrollment2.trackedEntity,
            enrollment2.program || event.program
          ),
        ]);

        tei2?.attributes?.forEach((attr: any) => {
          dataObj[attr.attribute] = attr.value;
        });

        let events = fetchedEvents;
        if (event.event && !events.some((e: any) => (e.event || e.id) === event.event)) {
          events = mergeEventArrays(events, [event]);
        }
        mergeEventDataValues(dataObj, events);
        return NextResponse.json(buildSubmissionFromEnrollment(enrollment2, dataObj, events));
      }
    }

    return NextResponse.json(
      { error: "Not found", message: `No local or DHIS2 record found for id ${id}` },
      { status: 404 }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to fetch submission" }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    if (!id) {
      return NextResponse.json({ error: "Missing submission ID" }, { status: 400 });
    }

    const orgUnitId = body.orgUnit || body.orgUnitId || "";
    const programId = body.program || body.programId || "";

    // Capture form sends a flat payload (same as POST). Older clients send { data, status }.
    const isFlatCapturePayload =
      body.eventsList !== undefined ||
      body.orgUnit !== undefined ||
      body.program !== undefined ||
      (body.data === undefined && Object.keys(body).some((k) => k !== "status"));

    let dataObj: Record<string, any>;
    if (isFlatCapturePayload) {
      const { status: _s, ...rest } = body;
      dataObj = { ...rest };
      if (dataObj.data && typeof dataObj.data === "object") {
        dataObj = { ...dataObj.data, ...dataObj };
        delete dataObj.data;
      }
    } else if (typeof body.data === "string") {
      try {
        dataObj = JSON.parse(body.data);
      } catch {
        dataObj = {};
      }
    } else {
      dataObj = { ...(body.data || {}) };
    }

    delete dataObj.status;

    // Keep DHIS2 linkage so reopen can merge server events + local drafts
    if (!dataObj.enrollment && String(id).length === 11) {
      dataObj.enrollment = id;
    }
    if (programId) dataObj.program = dataObj.program || programId;
    if (orgUnitId) dataObj.orgUnit = dataObj.orgUnit || orgUnitId;

    const [existingRows] = await db.query("SELECT id, data, status FROM submissions WHERE id = ?", [id]);
    const existing = (existingRows as any[])?.[0];
    const exists = !!existing;

    let status = body.status
      ? normalizeWorkflowStatus(body.status)
      : existing?.status
        ? normalizeWorkflowStatus(existing.status)
        : WORKFLOW.NEW;

    if (!body.status && existing?.status === WORKFLOW.REJECTED) {
      status = WORKFLOW.CORRECTED;
    }

    // Keep soft-deleted event IDs sticky across saves (stage-scoped)
    try {
      const prevData =
        typeof existing?.data === "string"
          ? JSON.parse(existing.data)
          : existing?.data || {};

      const nextScoped: { id: string; stageId?: string | null }[] = Array.isArray(dataObj.deletedEvents)
        ? dataObj.deletedEvents
        : [];
      const usingScopedDeletes = Array.isArray(dataObj.deletedEvents);

      if (usingScopedDeletes) {
        // New format: stage-scoped tombstones. Do not re-apply legacy unscoped ids
        // (those wrongly hid other program stages).
        const prevScoped: { id: string; stageId?: string | null }[] = Array.isArray(prevData?.deletedEvents)
          ? prevData.deletedEvents
          : [];
        const scopedMap = new Map<string, { id: string; stageId?: string | null }>();
        [...prevScoped, ...nextScoped].forEach((d) => {
          if (!d?.id) return;
          const key = `${d.id}::${d.stageId || ""}`;
          scopedMap.set(key, { id: String(d.id), stageId: d.stageId || null });
        });
        dataObj.deletedEvents = Array.from(scopedMap.values());
        dataObj.deletedEventIds = Array.isArray(dataObj.deletedEventIds)
          ? dataObj.deletedEventIds.map(String)
          : [];
      } else {
        const prevDeleted = Array.isArray(prevData?.deletedEventIds)
          ? prevData.deletedEventIds.map(String)
          : [];
        const nextDeleted = Array.isArray(dataObj.deletedEventIds)
          ? dataObj.deletedEventIds.map(String)
          : [];
        dataObj.deletedEventIds = Array.from(new Set([...prevDeleted, ...nextDeleted]));
        dataObj.deletedEvents = Array.isArray(prevData?.deletedEvents) ? prevData.deletedEvents : [];
      }

      if (Array.isArray(dataObj.eventsList)) {
        dataObj.eventsList = dataObj.eventsList.filter(
          (e: any) =>
            !isEventTombstoned(
              String(e?.id || ""),
              e?.programStage,
              dataObj.deletedEventIds || [],
              dataObj.deletedEvents || []
            )
        );
      }
    } catch {
      /* ignore */
    }

    const dataStr = JSON.stringify(dataObj);

    if (!exists) {
      // First local save for a DHIS2 enrollment (e.g. + New Event)
      await db.query(
        "INSERT INTO submissions (id, orgUnitId, programId, data, status, submitter) VALUES (?, ?, ?, ?, ?, ?)",
        [id, orgUnitId, programId, dataStr, status, "ngo_user"]
      );
    } else {
      await db.query(
        "UPDATE submissions SET data = ?, status = ?, orgUnitId = COALESCE(NULLIF(?, ''), orgUnitId), programId = COALESCE(NULLIF(?, ''), programId) WHERE id = ?",
        [dataStr, status, orgUnitId, programId, id]
      );
    }

    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [id]);
    emitQueueChanged(orgUnitId, programId, {
      reason: "save",
      submissionId: id,
      status,
    });
    return NextResponse.json((rows as any[])[0] || { id, data: dataStr, status, success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to update submission" }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const roles = (session.user as any)?.roles || [];
    const hasDeleteRole = roles.some((role: string) => {
      if (!role) return false;
      const lowerRole = role.toLowerCase();
      return (
        lowerRole.includes("superuser") ||
        lowerRole.includes("superadmin") ||
        lowerRole.includes("admin")
      );
    });

    if (!hasDeleteRole) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (!id) {
      return NextResponse.json({ error: "Missing submission ID" }, { status: 400 });
    }

    const [rows] = await db.query(
      "SELECT id, status, orgUnitId, programId FROM submissions WHERE id = ?",
      [id]
    );
    const row = (rows as any[])?.[0];
    if (!row) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const status = String(row.status || "").toUpperCase();
    if (status === "SYNCED" || status === "APPROVED" || status === "COMPLETED") {
      return NextResponse.json(
        { error: "Cannot delete synced or approved data" },
        { status: 403 }
      );
    }

    await db.query("DELETE FROM submissions WHERE id = ?", [id]);
    emitQueueChanged(row.orgUnitId, row.programId, {
      reason: "delete",
      submissionId: id,
      status,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to delete submission" }, { status: 500 });
  }
}
