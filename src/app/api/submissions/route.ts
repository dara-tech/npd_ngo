import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { v4 as uuidv4 } from "uuid";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { normalizeWorkflowStatus, WORKFLOW } from "@/lib/workflow";
import { emitQueueChanged } from "@/lib/socket";

const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    
    const submitter = "ngo_user"; 
    
    const id = uuidv4();
    const dataStr = JSON.stringify(body);
    const orgUnitId = body.orgUnit || "";
    const programId = body.program || "";
    const status = normalizeWorkflowStatus(body.status || WORKFLOW.DRAFT);
    
    await db.query(
      "INSERT INTO submissions (id, orgUnitId, programId, data, status, submitter) VALUES (?, ?, ?, ?, ?, ?)",
      [id, orgUnitId, programId, dataStr, status, submitter]
    );

    const [rows] = await db.query("SELECT * FROM submissions WHERE id = ?", [id]);
    const submission = (rows as any[])[0];

    emitQueueChanged(orgUnitId, programId, {
      reason: "create",
      submissionId: id,
      status,
    });

    return NextResponse.json({ success: true, submission });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to save submission" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const orgUnitId = searchParams.get("orgUnitId");
    const programId = searchParams.get("programId");
    const page = parseInt(searchParams.get("page") || "1", 10);
    const pageSize = parseInt(searchParams.get("pageSize") || "15", 10);

    let query = "SELECT * FROM submissions";
    const params: any[] = [];
    const conditions: string[] = [];

    if (orgUnitId) {
      conditions.push("orgUnitId = ?");
      params.push(orgUnitId);
    }
    if (programId) {
      conditions.push("programId = ?");
      params.push(programId);
    }

    if (conditions.length > 0) {
      query += " WHERE " + conditions.join(" AND ");
    }
    query += " ORDER BY createdAt DESC";

    const [rows] = await db.query(query, params);
    let localSubmissions = rows as any[];

    let dhis2Records: any[] = [];
    let dhis2Total = 0;
    let columns: { id: string, name: string }[] = [];
    let allColumns: { id: string, name: string }[] = [];
    let attributeMap: Record<string, string> = {};
    
    if (orgUnitId && programId) {
      const session = await getServerSession(authOptions);
      if (session && (session.user as any).dhis2Token) {
        const lang = searchParams.get("lang") || "km";
        const headers: any = {
          Authorization: `Basic ${(session.user as any).dhis2Token}`,
        };
        if (lang) {
          headers["Accept-Language"] = lang === "km" ? "km,en;q=0.9" : "en";
        }

        try {
          // Fetch program attributes AND data elements mapping
          
          const progRes = await fetch(`${DHIS2_URL}/api/programs/${programId}?fields=programTrackedEntityAttributes[displayInList,trackedEntityAttribute[id,displayName,displayShortName,name,shortName]],programStages[programStageDataElements[displayInReports,dataElement[id,displayName,displayShortName,name,shortName]]]&locale=${lang}`, { headers, next: { revalidate: 3600 } });
          if (progRes.ok) {
            const progData = await progRes.json();
            
            // Map TEAs and extract columns
            progData.programTrackedEntityAttributes?.forEach((ptea: any) => {
              if (ptea.trackedEntityAttribute) {
                const colName = ptea.trackedEntityAttribute.displayName || ptea.trackedEntityAttribute.displayShortName || ptea.trackedEntityAttribute.name || ptea.trackedEntityAttribute.shortName;
                attributeMap[ptea.trackedEntityAttribute.id] = colName;
                allColumns.push({
                  id: ptea.trackedEntityAttribute.id,
                  name: colName
                });
                // Add to columns if it's meant to be displayed in lists, or if it's the first few
                if (ptea.displayInList) {
                  columns.push({
                    id: ptea.trackedEntityAttribute.id,
                    name: colName
                  });
                }
              }
            });

            // Map DEs and extract columns
            progData.programStages?.forEach((stage: any) => {
              stage.programStageDataElements?.forEach((psde: any) => {
                if (psde.dataElement) {
                  const colName = psde.dataElement.displayName || psde.dataElement.displayShortName || psde.dataElement.name || psde.dataElement.shortName;
                  attributeMap[psde.dataElement.id] = colName;
                  allColumns.push({
                    id: psde.dataElement.id,
                    name: colName
                  });
                  if (psde.displayInReports) {
                    columns.push({
                      id: psde.dataElement.id,
                      name: colName
                    });
                  }
                }
              });
            });
            
            // Set default columns to 6
            if (columns.length > 6) {
              columns = columns.slice(0, 6);
            } else if (columns.length < 6) {
              const needed = 6 - columns.length;
              const extraColumns = allColumns
                .filter(ac => !columns.some(c => c.id === ac.id))
                .slice(0, needed);
              columns = [...columns, ...extraColumns];
            }
          }

          const url = `${DHIS2_URL}/api/tracker/trackedEntities?orgUnit=${orgUnitId}&program=${programId}&fields=trackedEntity,attributes[attribute,value],enrollments[enrollment,enrolledAt,events[event,occurredAt,status,programStage,dataValues[dataElement,value]]]&page=${page}&pageSize=${pageSize}&totalPages=true`;
        
          const res = await fetch(url, { headers, next: { revalidate: 300 } });
          if (res.ok) {
            const data = await res.json();
            dhis2Total = data.total || data.totalCount || 0;
            
            if (data.instances) {
              dhis2Records = data.instances.map((tei: any) => {
                const dataObj: Record<string, any> = {};
                
                // Map Tracked Entity Attributes
                if (tei.attributes) {
                  tei.attributes.forEach((attr: any) => {
                    const readableName = attributeMap[attr.attribute] || attr.attribute;
                    dataObj[readableName] = attr.value;
                    dataObj[attr.attribute] = attr.value;
                  });
                }

                const enrollmentInstance = tei.enrollments?.[0];

                // Map Data Elements from Events + build eventsList for detail open
                const eventsList: any[] = [];
                if (enrollmentInstance?.events) {
                  enrollmentInstance.events.forEach((event: any, eIdx: number) => {
                    const dataValues: Record<string, any> = {};
                    if (event.dataValues) {
                      event.dataValues.forEach((dv: any) => {
                        const readableName = attributeMap[dv.dataElement] || dv.dataElement;
                        dataObj[readableName] = dv.value;
                        dataObj[dv.dataElement] = dv.value;
                        if (dv?.dataElement) dataValues[dv.dataElement] = dv.value;
                      });
                    }
                    const programStage =
                      typeof event.programStage === "string"
                        ? event.programStage
                        : event.programStage?.id || null;
                    eventsList.push({
                      id: event.event || `dhis2-evt-${eIdx}`,
                      date: String(event.occurredAt || enrollmentInstance?.enrolledAt || "").slice(0, 10),
                      // Form badge: Active until NGO Save&Complete / Approve
                      status: "ACTIVE",
                      dhis2Status: (() => {
                        const s = String(event.status || "").toUpperCase();
                        if (s === "COMPLETED" || s === "APPROVED" || s === "SYNCED") return "APPROVED";
                        return "ACTIVE";
                      })(),
                      dataValues,
                      programStage,
                    });
                  });
                }

                if (eventsList.length > 0) {
                  dataObj.eventsList = eventsList;
                  dataObj.enrollment = enrollmentInstance?.enrollment;
                  dataObj.trackedEntity = tei.trackedEntity;
                }
                
                return {
                  id: enrollmentInstance?.enrollment || tei.trackedEntity,
                  orgUnitId,
                  programId,
                  program: programId,
                  data: JSON.stringify(dataObj),
                  status: "APPROVED",
                  submitter: "DHIS2 System",
                  createdAt: enrollmentInstance?.enrolledAt || new Date().toISOString(),
                  isDhis2: true,
                  eventsCount: eventsList.length || enrollmentInstance?.events?.length || 0,
                  // Row-level: data already on DHIS2 (home list badge)
                  approvedEventsCount: eventsList.length || enrollmentInstance?.events?.length || 0,
                };
              });
            }
          }
        } catch (e) {
          console.error("Failed to fetch from DHIS2 tracker", e);
        }
      }
    }

    // Map local submissions to calculate eventsCount and status in sync with per-event approval
    const isEventApproved = (e: any) => {
      const s = String(e?.status || "").toUpperCase();
      // Only NGO Approve / Save&Complete stamps — not merely existing on DHIS2
      return s === "APPROVED" || s === "SYNCED" || s === "COMPLETED";
    };

    const mappedLocalSubmissions = localSubmissions.map((sub) => {
      let parsedData: any = {};
      try {
        parsedData = typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data;
      } catch (e) {}

      const deletedSet = new Set(
        (Array.isArray(parsedData?.deletedEventIds) ? parsedData.deletedEventIds : []).map(String)
      );
      const eventsList = Array.isArray(parsedData?.eventsList)
        ? parsedData.eventsList.filter((e: any) => !deletedSet.has(String(e?.id || "")))
        : null;
      const count = eventsList && eventsList.length > 0
        ? eventsList.length
        : Array.isArray(parsedData?.events) && parsedData.events.length > 0
        ? parsedData.events.length
        : 1;

      // Preserve multi-level workflow statuses; only legacy PENDING uses event heuristics
      let derivedStatus = normalizeWorkflowStatus(sub.status);
      let approvedEventsCount = 0;
      const workflowStatuses = new Set([
        "DRAFT",
        "NEW",
        "REJECTED",
        "CORRECTED",
        "APPROVED_L1",
        "APPROVED_L2",
        "SYNCED",
      ]);
      const rawStatus = String(sub.status || "").toUpperCase();

      if (workflowStatuses.has(rawStatus) || rawStatus === "APPROVED") {
        derivedStatus = normalizeWorkflowStatus(sub.status);
        if (eventsList && eventsList.length > 0) {
          approvedEventsCount = eventsList.filter((e: any) => isEventApproved(e)).length;
          if (derivedStatus === WORKFLOW.SYNCED || derivedStatus === WORKFLOW.APPROVED_L2) {
            approvedEventsCount = eventsList.length;
          }
        } else {
          approvedEventsCount =
            derivedStatus === WORKFLOW.SYNCED || derivedStatus === WORKFLOW.APPROVED_L2
              ? count
              : 0;
        }
      } else if (eventsList && eventsList.length > 0) {
        approvedEventsCount = eventsList.filter((e: any) => isEventApproved(e)).length;
        const allApproved = approvedEventsCount === eventsList.length;
        derivedStatus = allApproved ? WORKFLOW.APPROVED_L1 : WORKFLOW.NEW;
      } else if (isEventApproved({ status: sub.status, id: sub.id })) {
        approvedEventsCount = count;
        derivedStatus = WORKFLOW.APPROVED_L1;
      }

      return {
        ...sub,
        status: derivedStatus,
        eventsCount: count,
        approvedEventsCount,
        workflow: parsedData?.workflow || null,
      };
    });

    // Helper to extract unique person identity (TEI / enrollment / UUIC / SMH)
    const isIdentityField = (key: string, label: string) => {
      const text = `${key} ${label}`.toLowerCase();
      return (
        text.includes("smh") ||
        text.includes("uuic") ||
        text.includes("u-uic") ||
        text.includes("u-uis") ||
        text.includes("សអម") ||
        text.includes("ស អ ម")
      );
    };

    const getUniqueRecordKey = (rec: any) => {
      let d: any = {};
      try {
        d = typeof rec.data === "string" ? JSON.parse(rec.data) : rec.data || {};
      } catch (e) {}

      if (d.trackedEntity) return `tei:${String(d.trackedEntity)}`;
      if (d.trackedEntityId) return `tei:${String(d.trackedEntityId)}`;
      if (d.enrollment) return `enr:${String(d.enrollment)}`;
      if (d.enrollmentId) return `enr:${String(d.enrollmentId)}`;
      if (!rec.isDhis2 && String(rec.id || "").length === 11) return `enr:${rec.id}`;
      if (rec.isDhis2 && String(rec.id || "").length === 11) return `enr:${rec.id}`;

      for (const [k, v] of Object.entries(d)) {
        if (typeof v !== "string" || !v.trim()) continue;
        const label = attributeMap[k] || "";
        if (isIdentityField(k, label)) {
          return `smh_uuic:${v.trim().toUpperCase()}`;
        }
      }

      for (const col of columns) {
        const v = d[col.id];
        if (typeof v === "string" && v.trim() && isIdentityField(col.id, col.name || "")) {
          return `smh_uuic:${v.trim().toUpperCase()}`;
        }
      }

      return `id:${rec.id}`;
    };

    const dhis2RecordKeys = new Set(dhis2Records.map((r) => getUniqueRecordKey(r)));

    // Verify local rows marked SYNCED actually exist in DHIS2
    const verifiedLocalSubmissions = mappedLocalSubmissions.map((sub) => {
      if (sub.status === WORKFLOW.SYNCED || String(sub.status).toUpperCase() === "SYNCED") {
        const key = getUniqueRecordKey(sub);
        const existsInDhis2 = dhis2RecordKeys.has(key) || !!sub.isDhis2;
        if (!existsInDhis2) {
          // Revert premature SYNCED to APPROVED_L2 so user can Sync or retry
          return {
            ...sub,
            status: WORKFLOW.APPROVED_L2,
          };
        }
      }
      return sub;
    });

    const combined = page === 1 ? [...verifiedLocalSubmissions, ...dhis2Records] : [...dhis2Records];

    // Deduplicate by person — prefer local when it has drafts / soft-deletes
    const uniqueCombinedMap = new Map<string, any>();
    combined.forEach((rec) => {
      const key = getUniqueRecordKey(rec);
      const existing = uniqueCombinedMap.get(key);
      if (!existing) {
        uniqueCombinedMap.set(key, rec);
        return;
      }
      // Prefer local only when it has real local drafts still needing sync
      const hasLocalEdits = (row: any) => {
        if (row.isDhis2) return false;
        try {
          const d = typeof row.data === "string" ? JSON.parse(row.data) : row.data || {};
          if (Array.isArray(d.deletedEventIds) && d.deletedEventIds.length > 0) return true;
          const list = Array.isArray(d.eventsList) ? d.eventsList : [];
          return list.some(
            (e: any) => String(e?.id || "").startsWith("evt-") || !isEventApproved(e)
          );
        } catch {
          return row.status === "PENDING";
        }
      };

      const localPending = hasLocalEdits(rec);
      const existingLocalPending = hasLocalEdits(existing);

      // Prefer local NGO edits (drafts / deletes) over raw DHIS2 duplicate
      if (localPending && !rec.isDhis2) {
        uniqueCombinedMap.set(key, rec);
      } else if (existingLocalPending && !existing.isDhis2) {
        // keep existing local
      } else if (rec.isDhis2 && existing.isDhis2) {
        // two DHIS2 rows — keep higher event count
        if ((Number(rec.eventsCount) || 0) > (Number(existing.eventsCount) || 0)) {
          uniqueCombinedMap.set(key, rec);
        }
      } else if (rec.isDhis2 && !existing.isDhis2) {
        // Prefer DHIS2 when local has no drafts/deletes (fuller server list)
        if (!existingLocalPending) uniqueCombinedMap.set(key, rec);
      } else if (!rec.isDhis2 && existing.isDhis2) {
        // Prefer local only when it has NGO edits; otherwise keep DHIS2
        if (localPending) uniqueCombinedMap.set(key, rec);
      } else if (!rec.isDhis2 && !existing.isDhis2) {
        // two local rows — prefer the one with edits, else more events
        if (localPending && !existingLocalPending) {
          uniqueCombinedMap.set(key, rec);
        } else if (!localPending && !existingLocalPending) {
          if ((Number(rec.eventsCount) || 0) > (Number(existing.eventsCount) || 0)) {
            uniqueCombinedMap.set(key, rec);
          }
        }
      }
    });

    const finalCombined = Array.from(uniqueCombinedMap.values());
    
    finalCombined.sort((a, b) => {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return NextResponse.json({
      submissions: finalCombined,
      columns: columns,
      allColumns: allColumns,
      pagination: {
        page,
        pageSize,
        total: finalCombined.length
      }
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to fetch submissions" }, { status: 500 });
  }
}
