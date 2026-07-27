import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { emitQueueChanged } from "@/lib/socket";

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const roles = (session.user as any)?.roles || [];
    const hasVerifyRole = roles.some((role: string) => {
      if (!role) return false;
      const lowerRole = role.toLowerCase();
      return (
        lowerRole.includes("superuser") ||
        lowerRole.includes("admin") ||
        lowerRole.includes("manager") ||
        lowerRole.includes("nchad") ||
        lowerRole.includes("verifier")
      );
    });

    if (!hasVerifyRole) {
      return NextResponse.json(
        { error: "Forbidden: You do not have permission to verify records." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { submissionId } = body;

    if (!submissionId) {
      return NextResponse.json({ error: "submissionId is required" }, { status: 400 });
    }

    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [submissionId]);
    const submission = (rows as any[])[0];

    if (!submission) {
      return NextResponse.json({ error: "Submission not found" }, { status: 404 });
    }

    const orgUnitId = submission.orgUnitId;
    const programId = submission.programId;
    let formData: Record<string, any> = {};
    try {
      formData = JSON.parse(submission.data);
    } catch (e) {
      console.error(e);
    }

    const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
    const dhis2Token = (session.user as any).dhis2Token;

    const progRes = await fetch(
      `${DHIS2_URL}/api/programs/${programId}?fields=trackedEntityType[id],programTrackedEntityAttributes[trackedEntityAttribute[id,name]],programStages[id,programStageDataElements[dataElement[id,name]]]`,
      {
        headers: {
          Authorization: `Basic ${dhis2Token}`,
        },
      }
    );

    if (!progRes.ok) {
      return NextResponse.json(
        { error: "Failed to fetch program metadata from DHIS2" },
        { status: 500 }
      );
    }

    const progData = await progRes.json();
    const trackedEntityType = progData.trackedEntityType?.id;
    const stagesMeta: any[] = progData.programStages || [];
    const firstStageId = stagesMeta[0]?.id || null;

    const attributeIds = new Set(
      progData.programTrackedEntityAttributes?.map((pa: any) => pa.trackedEntityAttribute.id)
    );

    const allDataElementIds = new Set<string>();
    const deIdsByStage = new Map<string, Set<string>>();
    const uidToNameMap: Record<string, string> = {};

    progData.programTrackedEntityAttributes?.forEach((pa: any) => {
      uidToNameMap[pa.trackedEntityAttribute.id] = pa.trackedEntityAttribute.name;
    });
    stagesMeta.forEach((ps: any) => {
      const set = new Set<string>();
      (ps.programStageDataElements || []).forEach((psde: any) => {
        const deId = psde.dataElement?.id;
        if (!deId) return;
        set.add(deId);
        allDataElementIds.add(deId);
        uidToNameMap[deId] = psde.dataElement.name;
      });
      deIdsByStage.set(ps.id, set);
    });

    const attributes: { attribute: string; value: any }[] = [];
    for (const [key, value] of Object.entries(formData)) {
      if (key === "orgUnit" || key === "program" || key === "eventsList") continue;
      if (value === undefined || value === null || String(value).trim() === "") continue;
      if (attributeIds.has(key)) {
        attributes.push({ attribute: key, value });
      }
    }

    const isDhis2EventUid = (id: unknown) => {
      const s = String(id || "");
      return s.length === 11 && !s.startsWith("evt-");
    };

    const buildDataValuesForStage = (
      stageId: string | null,
      values: Record<string, any>
    ) => {
      const allowed =
        (stageId && deIdsByStage.get(stageId)) ||
        (firstStageId && deIdsByStage.get(firstStageId)) ||
        allDataElementIds;
      const dataValues: { dataElement: string; value: any }[] = [];
      for (const [key, value] of Object.entries(values || {})) {
        if (value === undefined || value === null || String(value).trim() === "") continue;
        if (allowed.has(key)) {
          dataValues.push({ dataElement: key, value });
        }
      }
      return dataValues;
    };

    // Prefer per-event dataValues; fall back to flat form keys for legacy single-event rows
    const rawEventsList: any[] = Array.isArray(formData.eventsList) ? formData.eventsList : [];
    const eventsToSync =
      rawEventsList.length > 0
        ? rawEventsList
        : [
            {
              id: formData.event || formData.eventId || formData.dhis2EventId || `evt-${Date.now()}`,
              date: formData.eventDate || new Date().toISOString().split("T")[0],
              status: formData.status || "ACTIVE",
              programStage: firstStageId,
              dataValues: Object.fromEntries(
                Object.entries(formData).filter(([k]) => allDataElementIds.has(k))
              ),
            },
          ];

    let existingTeiId =
      formData.trackedEntity ||
      formData.trackedEntityId ||
      formData.dhis2TeiId ||
      submission.dhis2TeiId ||
      null;
    let existingEnrollmentId =
      formData.enrollment ||
      formData.enrollmentId ||
      formData.dhis2EnrollmentId ||
      submission.dhis2EnrollmentId ||
      null;

    const attrMeta = progData.programTrackedEntityAttributes || [];
    const findAttrByNeedles = (needles: string[]) =>
      attributes.find((a) => {
        const meta = attrMeta.find((pa: any) => pa.trackedEntityAttribute?.id === a.attribute);
        const label = `${meta?.trackedEntityAttribute?.name || ""} ${a.attribute}`.toLowerCase();
        return needles.some((n) => label.includes(n)) && a.value && String(a.value).trim() !== "";
      });

    const lookupCandidates = [
      findAttrByNeedles(["smh", "ស.អ.ម", "ស អ ម"]),
      findAttrByNeedles(["uuic", "u-uic", "u-uis"]),
      ...attributes.filter((a) => a.value && String(a.value).trim() !== ""),
    ].filter(Boolean) as { attribute: string; value: any }[];

    const seenAttr = new Set<string>();
    const uniqueLookupAttrs = lookupCandidates.filter((a) => {
      if (seenAttr.has(a.attribute)) return false;
      seenAttr.add(a.attribute);
      return true;
    });

    const lookupTeiByAttribute = async (attrId: string, value: string) => {
      const encoded = encodeURIComponent(String(value).trim());
      const urls = [
        `${DHIS2_URL}/api/tracker/trackedEntities?program=${programId}&ouMode=ACCESSIBLE&filter=${attrId}:EQ:${encoded}&fields=trackedEntity,orgUnit,enrollments[enrollment,program,orgUnit,events[event,programStage,occurredAt,status]]`,
        `${DHIS2_URL}/api/tracker/trackedEntities?ouMode=ACCESSIBLE&filter=${attrId}:EQ:${encoded}&fields=trackedEntity,orgUnit,enrollments[enrollment,program,orgUnit,events[event,programStage,occurredAt,status]]`,
      ];
      for (const url of urls) {
        try {
          const searchRes = await fetch(url, {
            headers: { Authorization: `Basic ${dhis2Token}` },
            cache: "no-store",
          });
          if (!searchRes.ok) continue;
          const searchData = await searchRes.json();
          const foundTei = searchData.instances?.[0] || searchData.trackedEntities?.[0];
          if (foundTei?.trackedEntity) return foundTei;
        } catch (e) {
          console.error("DHIS2 TEI Lookup failed", e);
        }
      }
      return null;
    };

    let dhis2EnrollmentEvents: any[] = [];

    const applyFoundTei = (foundTei: any) => {
      existingTeiId = foundTei.trackedEntity;
      const foundEnrollment =
        foundTei.enrollments?.find((e: any) => e.program === programId) ||
        foundTei.enrollments?.[0];
      if (foundEnrollment) {
        existingEnrollmentId = foundEnrollment.enrollment;
        dhis2EnrollmentEvents = foundEnrollment.events || [];
      }
    };

    if (!existingTeiId) {
      for (const candidate of uniqueLookupAttrs) {
        const found = await lookupTeiByAttribute(candidate.attribute, String(candidate.value));
        if (found) {
          applyFoundTei(found);
          break;
        }
      }
    }

    if (existingTeiId && !existingEnrollmentId) {
      try {
        const teiRes = await fetch(
          `${DHIS2_URL}/api/tracker/trackedEntities/${existingTeiId}?fields=enrollments[enrollment,program,events[event,programStage,occurredAt,status]]`,
          { headers: { Authorization: `Basic ${dhis2Token}` }, cache: "no-store" }
        );
        if (teiRes.ok) {
          const teiData = await teiRes.json();
          applyFoundTei({ trackedEntity: existingTeiId, enrollments: teiData.enrollments || [] });
        }
      } catch (e) {
        console.error("Failed to fetch enrollment from DHIS2 for TEI", e);
      }
    }

    const today = new Date().toISOString().split("T")[0];

    const resolveEventUid = (evt: any) => {
      if (evt?.dhis2EventId && isDhis2EventUid(evt.dhis2EventId)) return evt.dhis2EventId;
      if (isDhis2EventUid(evt?.id)) return String(evt.id);
      const stageId = evt?.programStage || firstStageId;
      const byStageAndDate = dhis2EnrollmentEvents.find(
        (ev: any) =>
          (ev.programStage === stageId || ev.programStage?.id === stageId) &&
          evt?.date &&
          String(ev.occurredAt || "").startsWith(String(evt.date))
      );
      if (byStageAndDate?.event) return byStageAndDate.event;
      return null;
    };

    const makeTrackerPayload = (eventStatus: string) => {
      const eventsPayload = eventsToSync.map((evt: any) => {
        const stageId = evt.programStage || firstStageId;
        const values =
          evt.dataValues && typeof evt.dataValues === "object" && Object.keys(evt.dataValues).length > 0
            ? evt.dataValues
            : Object.fromEntries(Object.entries(formData).filter(([k]) => allDataElementIds.has(k)));

        const rawEvtStatus = String(evt.status || "").toUpperCase();
        const targetStatus =
          eventStatus === "ACTIVE"
            ? "ACTIVE"
            : rawEvtStatus === "APPROVED" || rawEvtStatus === "SYNCED" || rawEvtStatus === "COMPLETED"
              ? "COMPLETED"
              : "ACTIVE";

        const eventPayload: Record<string, any> = {
          program: programId,
          programStage: stageId,
          orgUnit: orgUnitId,
          occurredAt: evt.date || formData.eventDate || today,
          status: targetStatus,
          dataValues: buildDataValuesForStage(stageId, values),
        };

        const eventUid = resolveEventUid(evt);
        if (eventUid) eventPayload.event = eventUid;

        return eventPayload;
      });

      const enrollmentPayload: Record<string, any> = {
        program: programId,
        orgUnit: orgUnitId,
        enrolledAt: today,
        occurredAt: today,
        events: eventsPayload,
      };
      if (existingEnrollmentId) enrollmentPayload.enrollment = existingEnrollmentId;

      const trackedEntityPayload: Record<string, any> = {
        trackedEntityType,
        orgUnit: orgUnitId,
        attributes,
        enrollments: [enrollmentPayload],
      };
      if (existingTeiId) trackedEntityPayload.trackedEntity = existingTeiId;

      return {
        trackedEntities: [trackedEntityPayload],
      };
    };

    const postTracker = async (eventStatus: string) => {
      return fetch(`${DHIS2_URL}/api/tracker?async=false&importStrategy=CREATE_AND_UPDATE`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${dhis2Token}`,
        },
        body: JSON.stringify(makeTrackerPayload(eventStatus)),
        cache: "no-store",
      });
    };

    let syncRes = await postTracker("COMPLETED");
    let syncText = await syncRes.text();
    let syncJson: any = null;
    try {
      syncJson = JSON.parse(syncText);
    } catch (e) {}

    const getReports = () => syncJson?.validationReport?.errorReports || [];
    const isTrackerError = () =>
      !syncRes.ok ||
      syncJson?.status === "ERROR" ||
      (getReports().length > 0 && syncJson?.status !== "OK" && syncJson?.status !== "SUCCESS");

    // E1064: unique attr already exists → find that TEI and retry as UPDATE
    if (isTrackerError()) {
      const reports = getReports();
      const nonUnique = reports.filter(
        (r: any) =>
          r.errorCode === "E1064" ||
          (r.message && /non-unique attribute value/i.test(r.message))
      );

      if (nonUnique.length > 0 && !existingTeiId) {
        for (const report of nonUnique) {
          const msg = String(report.message || "");
          const valueMatch = msg.match(/Non-unique attribute value [`'"]([^`'"]+)[`'"]/i);
          const attrMatch = msg.match(/for attribute [`'"]([^`'"]+)[`'"]/i);
          let attrId = report.uid || null;
          let attrValue = valueMatch?.[1] || null;

          if (attrMatch?.[1] && !attributeIds.has(attrMatch[1])) {
            const byName = Object.entries(uidToNameMap).find(
              ([, name]) => String(name).toLowerCase() === String(attrMatch[1]).toLowerCase()
            );
            attrId =
              byName?.[0] || attributes.find((a) => String(a.value) === attrValue)?.attribute || attrId;
          } else if (attrMatch?.[1] && attributeIds.has(attrMatch[1])) {
            attrId = attrMatch[1];
          }

          if (!attrValue) {
            const fromAttrs = attributes.find((a) => a.attribute === attrId);
            attrValue = fromAttrs ? String(fromAttrs.value) : null;
          }

          if (attrId && attrValue) {
            const found = await lookupTeiByAttribute(attrId, attrValue);
            if (found) {
              applyFoundTei(found);
              console.log(
                "Retrying DHIS2 sync after resolving existing TEI from E1064:",
                existingTeiId
              );
              syncRes = await postTracker("COMPLETED");
              syncText = await syncRes.text();
              try {
                syncJson = JSON.parse(syncText);
              } catch (e) {
                syncJson = null;
              }
              break;
            }
          }
        }
      }
    }

    // E1303: missing mandatory DEs → retry with ACTIVE event status
    if (isTrackerError()) {
      const reports = getReports();
      const hasMissingDeError = reports.some(
        (r: any) =>
          r.errorCode === "E1303" || (r.message && r.message.includes("Mandatory DataElement"))
      );
      if (hasMissingDeError) {
        console.log("Retrying DHIS2 sync with ACTIVE event status...");
        syncRes = await postTracker("ACTIVE");
        syncText = await syncRes.text();
        try {
          syncJson = JSON.parse(syncText);
        } catch (e) {
          syncJson = null;
        }
      }
    }

    if (isTrackerError()) {
      console.error("DHIS2 Sync Error:", syncText);
      if (getReports().length > 0) {
        const errors = getReports().map((e: any) => {
          let msg = e.message;
          Object.entries(uidToNameMap).forEach(([uid, name]) => {
            msg = msg.split(uid).join(name);
          });
          return msg;
        });
        return NextResponse.json(
          {
            error: "DHIS2 Validation Failed",
            details: errors,
          },
          { status: 502 }
        );
      }
      return NextResponse.json(
        { error: "Failed to sync to DHIS2. Check server logs.", details: [] },
        { status: 502 }
      );
    }

    // Extract generated UIDs from DHIS2 tracker response
    let responseTeiId: string | null = existingTeiId;
    let responseEnrollmentId: string | null = existingEnrollmentId;

    try {
      const teiReports =
        syncJson?.bundleReport?.typeReportMap?.TRACKED_ENTITY?.objectReports || [];
      if (!responseTeiId && teiReports[0]?.uid) {
        responseTeiId = teiReports[0].uid;
      }
      const enrReports =
        syncJson?.bundleReport?.typeReportMap?.ENROLLMENT?.objectReports || [];
      if (!responseEnrollmentId && enrReports[0]?.uid) {
        responseEnrollmentId = enrReports[0].uid;
      }
    } catch (e) {}

    // Persist UIDs + mark all local events approved after successful sync
    const updatedFormData: Record<string, any> = {
      ...formData,
      ...(responseTeiId ? { trackedEntity: responseTeiId, trackedEntityId: responseTeiId } : {}),
      ...(responseEnrollmentId ? { enrollment: responseEnrollmentId, enrollmentId: responseEnrollmentId } : {}),
    };

    if (Array.isArray(updatedFormData.eventsList) && updatedFormData.eventsList.length > 0) {
      updatedFormData.eventsList = updatedFormData.eventsList.map((e: any) => {
        const eventUid = resolveEventUid(e);
        return {
          ...e,
          status: "APPROVED",
          ...(eventUid ? { dhis2EventId: e.dhis2EventId || eventUid, id: isDhis2EventUid(e.id) ? e.id : e.id } : {}),
        };
      });
    } else {
      // Legacy flat row — wrap as one approved event
      updatedFormData.eventsList = [
        {
          id: formData.event || formData.dhis2EventId || `evt-${Date.now()}`,
          date: formData.eventDate || today,
          status: "APPROVED",
          programStage: firstStageId,
          dataValues: Object.fromEntries(
            Object.entries(formData).filter(([k]) => allDataElementIds.has(k))
          ),
        },
      ];
    }

    await db.query("UPDATE submissions SET status = ?, data = ? WHERE id = ?", [
      "SYNCED",
      JSON.stringify(updatedFormData),
      submissionId,
    ]);

    emitQueueChanged(orgUnitId, programId, {
      reason: "sync",
      submissionId,
      status: "SYNCED",
    });

    return NextResponse.json({
      success: true,
      message: "Record verified and synced successfully.",
      eventsCount: updatedFormData.eventsList?.length || 0,
      approvedEventsCount: updatedFormData.eventsList?.length || 0,
    });
  } catch (error) {
    console.error("Error approving submission:", error);
    return NextResponse.json({ error: "Failed to verify submission" }, { status: 500 });
  }
}
