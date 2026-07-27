"use client";

import { useEffect, useState, useRef, useMemo } from "react";
import { useCaptureContext } from "@/app/context/CaptureContext";
import { useLanguage } from "@/app/context/LanguageContext";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ArrowLeft, Save, ChevronDown, ChevronRight, Search, CheckCircle2, Check, Calendar, Plus, AlertCircle, Clock, Trash2, RefreshCw } from "lucide-react";
import { SearchableDrugSelect } from "@/components/capture/SearchableDrugSelect";
import { ValidationErrorsDialog, MissingFieldInfo } from "@/components/capture/ValidationErrorsDialog";
import { FormFieldItem } from "@/components/capture/FormFieldItem";
import { TreatmentSectionRow } from "@/components/capture/TreatmentSectionRow";
import { Loading } from "@/components/ui/loading";
import { useProgramRules } from "@/hooks/useProgramRules";
import { collectMissingMandatoryFields } from "@/lib/validateMandatoryFields";
import { resolveUuicSourceAttributeIds, formatUuic, findUuicTrackedEntityAttributeId } from "@/lib/uuic";
import { KhmerVirtualKeyboard } from "@/components/ui/khmer-virtual-keyboard";
import { WORKFLOW, normalizeWorkflowStatus, isOwRole, isAdminRole } from "@/lib/workflow";
import { WorkflowStatusExpand } from "@/components/WorkflowStatusExpand";
import { toast } from "sonner";
import "./paper-form/paperForm.css";

const isEventSynced = (evt: any) => {
  const s = String(evt?.status || "").toUpperCase();
  return s === "APPROVED" || s === "SYNCED" || s === "COMPLETED";
};

function checkFormEligibility(formData: Record<string, any>, metadata: any, ruleEffects: any) {
  if (ruleEffects?.ruleErrors && ruleEffects.ruleErrors.length > 0) {
    const err = ruleEffects.ruleErrors[0];
    const msg = typeof err === "string" ? err : err?.message || "មិនបំពេញតាមលក្ខខណ្ឌប្រព័ន្ធ";
    return { isEligible: false, reason: msg };
  }

  const allFields = [
    ...(metadata?.programTrackedEntityAttributes?.map((pa: any) => pa.trackedEntityAttribute) || []),
    ...((metadata?.programStages || []).flatMap((ps: any) =>
      (ps.programStageSections || []).flatMap((sec: any) => sec.dataElements || [])
    )),
  ].filter(Boolean);

  for (const field of allFields) {
    const text = `${field.id || ""} ${field.name || ""} ${field.displayName || ""} ${field.shortName || ""} ${field.formName || ""}`.toLowerCase();
    const isEligField =
      text.includes("eligib") ||
      text.includes("លក្ខខណ្ឌសិទ្ធិ") ||
      text.includes("លក្ខខណ្ឌទទួលសេវា") ||
      text.includes("សិទ្ធិទទួលសេវា");

    if (isEligField) {
      const val = String(formData[field.id] || "").trim().toLowerCase();
      const assignedVal = String(ruleEffects?.assignedValues?.[field.id] || "").trim().toLowerCase();
      const effectiveVal = val || assignedVal;

      if (
        effectiveVal === "no" ||
        effectiveVal === "false" ||
        effectiveVal === "0" ||
        effectiveVal === "ineligible" ||
        effectiveVal.includes("មិន") ||
        effectiveVal.includes("non")
      ) {
        const fieldName = field.displayName || field.name || "លក្ខខណ្ឌសិទ្ធិទទួលសេវា";
        return {
          isEligible: false,
          reason: `អ្នកជំងឺមិនទាន់បំពេញ ${fieldName} (Not eligible to sync)`,
        };
      }
    }
  }

  return { isEligible: true, reason: "" };
}

const clientMetadataCache = new Map<string, any>();

export default function UnifiedCaptureForm({ submissionId }: { submissionId?: string }) {
  const router = useRouter();
  const { data: session } = useSession();
  const { orgUnitId, programId } = useCaptureContext();
  const { language, t } = useLanguage();
  const isKm = language === "km";

  const roles = (session?.user as any)?.roles || [];
  const hasDeleteRole = roles.some((role: string) => {
    if (!role) return false;
    const lowerRole = role.toLowerCase();
    return (
      lowerRole.includes("superuser") ||
      lowerRole.includes("superadmin") ||
      lowerRole.includes("admin")
    );
  });
  
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [metadata, setMetadata] = useState<any>(null);
  const [metadataError, setMetadataError] = useState(false);
  const [optionSets, setOptionSets] = useState<Record<string, any[]>>({});
  const [ruleMetadata, setRuleMetadata] = useState<{programRules: any[], programRuleVariables: any[], attributes?: any[], dataElements?: Record<string, any>, sectionIdToProgramStageId?: Record<string, string>}>({programRules: [], programRuleVariables: []});
  
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [submissionData, setSubmissionData] = useState<any>(null);
  const [manualUnlockedSlots, setManualUnlockedSlots] = useState<number>(1);
  
  // Tab: "profile" or a programStage id (programs can have multiple stages)
  const [activeTab, setActiveTab] = useState<string>("profile");
  const [showEventForm, setShowEventForm] = useState<boolean>(false);
  const [eventsList, setEventsList] = useState<any[]>([]);
  const [deletedEventIds, setDeletedEventIds] = useState<string[]>([]);
  const [deletedEvents, setDeletedEvents] = useState<{ id: string; stageId?: string | null }[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedEventIds, setSelectedEventIds] = useState<Set<string>>(new Set());
  const [eventsToDelete, setEventsToDelete] = useState<string[] | null>(null);
  const [deletingEvents, setDeletingEvents] = useState(false);
  const [validationErrors, setValidationErrors] = useState<{ id: string; name: string; tab: string }[]>([]);
  const [invalidFieldIds, setInvalidFieldIds] = useState<Set<string>>(new Set());

  // Track hide-set transitions so we don't wipe loaded stage data on first rule eval
  const prevHiddenFieldsRef = useRef<Set<string>>(new Set());
  const prevHiddenSectionsRef = useRef<Set<string>>(new Set());
  const hideClearSeededRef = useRef(false);
  const handleSaveRef = useRef<(statusOverride?: string) => Promise<boolean>>(async () => false);
  const maxUnlockedSlotRef = useRef(1);

  const collectStageDeIds = (meta: any = metadata, stageId?: string | null): string[] => {
    const ids: string[] = [];
    const stages = meta?.programStages || [];
    const scoped = stageId ? stages.filter((ps: any) => ps.id === stageId) : stages;
    scoped.forEach((ps: any) => {
      (ps.programStageDataElements || []).forEach((psde: any) => {
        if (psde?.dataElement?.id) ids.push(psde.dataElement.id);
      });
    });
    return ids;
  };

  /** Infer programStage from which stage owns the most filled data elements */
  const inferProgramStageId = (evt: any, meta: any): string | null => {
    if (evt?.programStage) return evt.programStage;
    const stages = meta?.programStages || [];
    if (!stages.length) return null;
    const dvs = evt?.dataValues && typeof evt.dataValues === "object" ? evt.dataValues : {};
    const filledIds = Object.keys(dvs).filter(
      (id) => dvs[id] !== undefined && dvs[id] !== null && String(dvs[id]).trim() !== ""
    );
    if (filledIds.length === 0) return stages[0]?.id || null;

    let bestId: string | null = null;
    let bestScore = -1;
    stages.forEach((ps: any) => {
      const deSet = new Set(
        (ps.programStageDataElements || [])
          .map((psde: any) => psde?.dataElement?.id)
          .filter(Boolean)
      );
      const score = filledIds.reduce((n, id) => n + (deSet.has(id) ? 1 : 0), 0);
      if (score > bestScore) {
        bestScore = score;
        bestId = ps.id;
      }
    });
    return bestId || stages[0]?.id || null;
  };

  const repairEventsProgramStages = (list: any[], meta: any) => {
    if (!meta?.programStages?.length) return list;
    return list.map((e) => ({
      ...e,
      programStage: inferProgramStageId(e, meta) || e.programStage || null,
    }));
  };

  const extractStageDataValues = (data: Record<string, any>, meta?: any, stageId?: string | null) => {
    const dataValues: Record<string, any> = {};
    collectStageDeIds(meta, stageId).forEach((id) => {
      if (data[id] !== undefined && data[id] !== null && String(data[id]).trim() !== "") {
        dataValues[id] = data[id];
      }
    });
    return dataValues;
  };

  const clearStageFieldsFromForm = (data: Record<string, any>, meta?: any, stageId?: string | null) => {
    const next = { ...data };
    collectStageDeIds(meta, stageId).forEach((id) => {
      delete next[id];
    });
    return next;
  };

  const handleCreateNewEvent = (stageId?: string) => {
    const today = new Date().toISOString().split("T")[0];
    const newId = `evt-${Date.now()}`;
    const targetStageId =
      stageId ||
      (activeTab !== "profile" ? activeTab : metadata?.programStages?.[0]?.id) ||
      null;

    // Persist current event stage values, then open a blank event form
    setEventsList((prev) => {
      let list = prev;
      if (selectedEventId) {
        const current = prev.find((e) => e.id === selectedEventId);
        const dataValues = extractStageDataValues(
          formData,
          metadata,
          current?.programStage || targetStageId
        );
        list = list.map((e) =>
          e.id === selectedEventId
            ? { ...e, dataValues, date: formData.eventDate || e.date }
            : e
        );
      }
      return [
        ...list,
        {
          id: newId,
          date: today,
          status: "ACTIVE",
          dataValues: {},
          programStage: targetStageId,
        },
      ];
    });

    setFormData((prev) => {
      const next = clearStageFieldsFromForm(prev, metadata, targetStageId);
      next.eventDate = today;
      return next;
    });
    setSelectedEventId(newId);
    setManualUnlockedSlots(1);
    if (targetStageId) setActiveTab(targetStageId);
    setShowEventForm(true);
  };

  const handleOpenEvent = (evt: any) => {
    // Save current event stage data before switching
    if (selectedEventId && selectedEventId !== evt.id) {
      const current = eventsList.find((e) => e.id === selectedEventId);
      const dataValues = extractStageDataValues(
        formData,
        metadata,
        current?.programStage || evt.programStage
      );
      setEventsList((prev) =>
        prev.map((e) =>
          e.id === selectedEventId
            ? { ...e, dataValues, date: formData.eventDate || e.date }
            : e
        )
      );
    }

    setFormData((prev) => {
      const cleared = clearStageFieldsFromForm(prev, metadata, evt.programStage);
      return {
        ...cleared,
        ...(evt.dataValues || {}),
        eventDate: evt.date || cleared.eventDate,
      };
    });
    setSelectedEventId(evt.id);
    if (evt.programStage) setActiveTab(evt.programStage);
    setShowEventForm(true);
  };

  const promptDeleteEvent = (e: React.MouseEvent, eventId: string) => {
    e.stopPropagation();
    setEventsToDelete([eventId]);
  };

  const promptBulkDeleteEvents = () => {
    const ids = Array.from(selectedEventIds).filter((id) => {
      const evt = eventsList.find((e) => e.id === id);
      return evt && !isEventSynced(evt);
    });
    if (ids.length === 0) return;
    setEventsToDelete(ids);
  };

  const toggleEventSelection = (eventId: string, checked: boolean) => {
    setSelectedEventIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  };

  const executeDeleteEvents = async (eventIds: string[]) => {
    if (!hasDeleteRole || eventIds.length === 0) return;

    const deletableIds = eventIds.filter((id) => {
      const evt = eventsList.find((e) => e.id === id);
      return evt && !isEventSynced(evt);
    });
    if (deletableIds.length === 0) return;

    const deleteSet = new Set(deletableIds);
    const prevList = eventsList;
    const prevDeleted = deletedEventIds;
    const prevDeletedEvents = deletedEvents;
    const nextList = eventsList.filter((e) => !deleteSet.has(e.id));
    // Stage-scoped tombstones — deleting on Prevention Form must not hide Risk Assessment events
    const stageIdForDelete =
      (activeTab !== "profile" ? activeTab : null) ||
      eventsList.find((e) => deletableIds.includes(e.id))?.programStage ||
      null;
    const nextDeletedEvents = [
      ...deletedEvents,
      ...deletableIds.map((id) => {
        const evt = eventsList.find((e) => e.id === id);
        return {
          id: String(id),
          stageId: evt?.programStage || stageIdForDelete || null,
        };
      }),
    ];
    // Dedupe by id+stage
    const scopedMap = new Map<string, { id: string; stageId?: string | null }>();
    nextDeletedEvents.forEach((d) => {
      scopedMap.set(`${d.id}::${d.stageId || ""}`, d);
    });
    const nextScoped = Array.from(scopedMap.values());
    // Keep legacy array empty going forward (scoped only) so other stages can revive
    const nextDeleted: string[] = [];

    setDeletingEvents(true);
    try {
      if (selectedEventId && deleteSet.has(selectedEventId)) {
        const removed = eventsList.find((e) => e.id === selectedEventId);
        setSelectedEventId(null);
        setShowEventForm(false);
        if (removed) {
          setFormData((prev) => clearStageFieldsFromForm(prev, metadata, removed.programStage));
        }
      }

      setEventsList(nextList);
      setDeletedEventIds(nextDeleted);
      setDeletedEvents(nextScoped);
      setSelectedEventIds((prev) => {
        const next = new Set(prev);
        deletableIds.forEach((id) => next.delete(id));
        return next;
      });

      // In-memory only for brand-new records not yet saved
      if (!submissionId) {
        setEventsToDelete(null);
        return;
      }

      let enrollment: string | undefined;
      let trackedEntity: string | undefined;
      try {
        const d =
          typeof submissionData?.data === "string"
            ? JSON.parse(submissionData.data)
            : submissionData?.data;
        enrollment = d?.enrollment || formData.enrollment;
        trackedEntity = d?.trackedEntity || formData.trackedEntity;
      } catch {
        enrollment = formData.enrollment;
        trackedEntity = formData.trackedEntity;
      }
      if (!enrollment && String(submissionId).length === 11) {
        enrollment = submissionId;
      }

      const allApproved =
        nextList.length > 0 &&
        nextList.every((e) => isEventSynced(e));

      const payload = {
        orgUnit: effectiveOrgUnit,
        program: effectiveProgram,
        orgUnitId: effectiveOrgUnit,
        programId: effectiveProgram,
        ...formData,
        enrollment,
        trackedEntity,
        eventsList: nextList,
        deletedEventIds: nextDeleted,
        deletedEvents: nextScoped,
        status: allApproved ? "APPROVED" : "PENDING",
      };

      const res = await fetch(`/api/submissions/${submissionId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        setEventsList(prevList);
        setDeletedEventIds(prevDeleted);
        setDeletedEvents(prevDeletedEvents);
        toast.error(isKm ? "បរាជ័យក្នុងការលុប" : "Failed to delete event");
        return;
      }

      try {
        const cacheKey = `submission-cache:${submissionId}`;
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          const data =
            typeof parsed.data === "string" ? JSON.parse(parsed.data) : parsed.data || parsed;
          const nextData = {
            ...data,
            eventsList: nextList,
            deletedEventIds: nextDeleted,
            deletedEvents: nextScoped,
          };
          sessionStorage.setItem(
            cacheKey,
            JSON.stringify({
              ...parsed,
              data: typeof parsed.data === "string" ? JSON.stringify(nextData) : nextData,
              eventsCount: nextList.length,
            })
          );
        }
      } catch {
        /* ignore cache errors */
      }

      setEventsToDelete(null);
    } catch (err) {
      console.error(err);
      setEventsList(prevList);
      setDeletedEventIds(prevDeleted);
      setDeletedEvents(prevDeletedEvents);
      alert(isKm ? "មានបញ្ហាក្នុងការលុប" : "Error deleting event");
    } finally {
      setDeletingEvents(false);
    }
  };

  const isUpdate = !!submissionId;
  const effectiveOrgUnit = submissionData ? (submissionData.orgUnit || submissionData.orgUnitId) : orgUnitId;
  const effectiveProgram = submissionData ? (submissionData.program || submissionData.programId) : programId;

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      setLoading(true);
      try {
        let currentProgramId = programId;
        let loadedParsedData: Record<string, any> = {};

        if (submissionId) {
          let sub: any = null;

          // Open from list cache only for profile fields — never trust incomplete eventsList
          try {
            const cached = sessionStorage.getItem(`submission-cache:${submissionId}`);
            if (cached) {
              const cachedSub = JSON.parse(cached);
              if (isMounted && cachedSub) {
                setSubmissionData(cachedSub);
                currentProgramId = cachedSub.program || cachedSub.programId || programId;
                try {
                  loadedParsedData =
                    typeof cachedSub.data === "string" ? JSON.parse(cachedSub.data) : cachedSub.data || {};
                } catch {
                  loadedParsedData = {};
                }
                setFormData(loadedParsedData);
                const deletedSet = new Set(
                  (Array.isArray(loadedParsedData?.deletedEventIds)
                    ? loadedParsedData.deletedEventIds
                    : []
                  ).map(String)
                );
                setDeletedEventIds(Array.from(deletedSet));
                setDeletedEvents(
                  Array.isArray(loadedParsedData?.deletedEvents)
                    ? loadedParsedData.deletedEvents.map((d: any) => ({
                        id: String(d?.id || ""),
                        stageId: d?.stageId || null,
                      })).filter((d: any) => d.id)
                    : []
                );
                const cachedList = Array.isArray(loadedParsedData?.eventsList)
                  ? loadedParsedData.eventsList.filter((e: any) => !deletedSet.has(String(e?.id || "")))
                  : [];
                const listedCount = Number(cachedSub.eventsCount) || 0;
                // Only hydrate events if cache looks complete (matches list badge)
                if (cachedList.length > 0 && (listedCount === 0 || cachedList.length >= listedCount)) {
                  setEventsList(
                    cachedList.map((e: any) => ({
                      ...e,
                      status: String(e.status || "ACTIVE").toUpperCase(),
                    }))
                  );
                }
                // Instant optimistic render — stop spinner immediately!
                setLoading(false);
              }
              sub = cachedSub;
            }
          } catch (e) {}

          const subRes = await fetch(`/api/submissions/${submissionId}`);
          if (subRes.ok) {
            sub = await subRes.json();
          } else if (!sub) {
            try {
              const cached = sessionStorage.getItem(`submission-cache:${submissionId}`);
              if (cached) sub = JSON.parse(cached);
            } catch (e) {}
          }

          if (!sub) {
            throw new Error(
              subRes.status === 404
                ? "Submission not found (it may have been deleted or is only on DHIS2)"
                : "Failed to load submission"
            );
          }
          if (!isMounted) return;
          setSubmissionData(sub);
          currentProgramId = sub.program || sub.programId || programId;
          
          try {
            loadedParsedData = typeof sub.data === 'string' ? JSON.parse(sub.data) : (sub.data || {});
          } catch (e) {
            loadedParsedData = {};
          }
          // Reset hide-clear seeding so first rule pass after hydrate does not delete stage values
          hideClearSeededRef.current = false;
          prevHiddenFieldsRef.current = new Set();
          prevHiddenSectionsRef.current = new Set();
          setFormData(loadedParsedData);

          // Restore multi-event list if saved; otherwise wrap flat stage values as one event
          // Keep per-event status — do NOT force all events to submission APPROVED/SYNCED
          if (Array.isArray(loadedParsedData?.eventsList) && loadedParsedData.eventsList.length > 0) {
            const deletedSet = new Set(
              (Array.isArray(loadedParsedData.deletedEventIds)
                ? loadedParsedData.deletedEventIds
                : []
              ).map(String)
            );
            setDeletedEventIds(Array.from(deletedSet));
            setDeletedEvents(
              Array.isArray(loadedParsedData.deletedEvents)
                ? loadedParsedData.deletedEvents.map((d: any) => ({
                    id: String(d?.id || ""),
                    stageId: d?.stageId || null,
                  })).filter((d: any) => d.id)
                : []
            );
            let restored = loadedParsedData.eventsList
              .filter((e: any) => !deletedSet.has(String(e?.id || "")))
              .map((e: any) => ({
                ...e,
                status: String(e.status || "ACTIVE").toUpperCase(),
              }));
            // Repair older bug that stamped every event APPROVED on submission approve
            const allApprovedLike =
              restored.length > 1 &&
              restored.every((e: any) =>
                ["APPROVED", "SYNCED", "COMPLETED"].includes(String(e.status || "").toUpperCase())
              );
            if (allApprovedLike) {
              restored = restored.map((e: any, i: number) =>
                i === 0 ? { ...e, status: "APPROVED" } : { ...e, status: "ACTIVE" }
              );
            }
            setEventsList(restored);
            const first = restored[0];
            if (first) {
              setSelectedEventId(first.id);
              if (first.dataValues && typeof first.dataValues === "object") {
                setFormData((prev) => ({
                  ...prev,
                  ...first.dataValues,
                  eventDate: first.date || prev.eventDate,
                }));
              }
            } else {
              setSelectedEventId(null);
            }
          } else {
            setDeletedEventIds(
              Array.isArray(loadedParsedData?.deletedEventIds)
                ? loadedParsedData.deletedEventIds.map(String)
                : []
            );
            setDeletedEvents(
              Array.isArray(loadedParsedData?.deletedEvents)
                ? loadedParsedData.deletedEvents.map((d: any) => ({
                    id: String(d?.id || ""),
                    stageId: d?.stageId || null,
                  })).filter((d: any) => d.id)
                : []
            );
            // Legacy single flat record: use submission status only when there is one event
            const defaultEvt = {
              id: sub.id || "evt-1",
              date:
                loadedParsedData["eventDate"] ||
                sub.createdAt?.split("T")[0] ||
                new Date().toISOString().split("T")[0],
              status: String(sub.status || "ACTIVE").toUpperCase(),
              dataValues: {},
            };
            setEventsList([defaultEvt]);
            setSelectedEventId(defaultEvt.id);
          }
          // Stay on event list so "+ Create New Event" is reachable
          setShowEventForm(false);
        }

        if (!currentProgramId) {
          if (isMounted) setLoading(false);
          return;
        }

        // Kick off SMH early (parallel with metadata) so the field fills as soon as the form opens
        const smhPromise =
          !submissionId && currentProgramId
            ? fetch(`/api/submissions/next-smh?programId=${encodeURIComponent(currentProgramId)}&orgUnitId=${encodeURIComponent(effectiveOrgUnit || "")}`).then(async (r) =>
                r.ok ? r.json() : null
              )
            : Promise.resolve(null);

        // Fetch / retrieve program metadata from client cache
        const progCacheKey = `prog:${currentProgramId}:${language}`;
        let progData = clientMetadataCache.get(progCacheKey);
        if (!progData) {
          const progRes = await fetch(`/api/metadata?type=programs&programId=${currentProgramId}&lang=${language}`);
          progData = await progRes.json();
          if (progData?.id) clientMetadataCache.set(progCacheKey, progData);
        }
        if (!isMounted) return;
        setMetadata(progData);

        // Repair missing programStage so Risk Assessment / other stages get their events
        setEventsList((prev) => repairEventsProgramStages(prev, progData));

        // Backfill first event dataValues from flat form keys once DE ids are known
        if (submissionId && Object.keys(loadedParsedData).length > 0) {
          const deIds: string[] = [];
          (progData.programStages || []).forEach((ps: any) => {
            (ps.programStageDataElements || []).forEach((psde: any) => {
              if (psde?.dataElement?.id) deIds.push(psde.dataElement.id);
            });
          });
          const dataValues: Record<string, any> = {};
          deIds.forEach((id) => {
            if (loadedParsedData[id] !== undefined) dataValues[id] = loadedParsedData[id];
          });
          if (Object.keys(dataValues).length > 0) {
            setEventsList((prev) => {
              if (!prev.length) return prev;
              if (prev[0].dataValues && Object.keys(prev[0].dataValues).length > 0) return prev;
              return prev.map((e, i) => (i === 0 ? { ...e, dataValues } : e));
            });
          }
        }

        const neededOptionSets = new Set<string>();
        progData.programTrackedEntityAttributes?.forEach((pa: any) => {
          if (pa.trackedEntityAttribute?.optionSet?.id) {
            neededOptionSets.add(pa.trackedEntityAttribute.optionSet.id);
          }
        });
        progData.programStages?.forEach((ps: any) => {
          ps.programStageDataElements?.forEach((psde: any) => {
            if (psde.dataElement?.optionSet?.id) {
              neededOptionSets.add(psde.dataElement.optionSet.id);
            }
          });
        });

        // Fetch / retrieve option sets + rules + variables from client cache
        const rulesCacheKey = `rules:${currentProgramId}:${language}`;
        let rulesBundle = clientMetadataCache.get(rulesCacheKey);
        if (!rulesBundle) {
          const [optData, rulesData, varsData] = await Promise.all([
            neededOptionSets.size > 0
              ? fetch(`/api/metadata?type=optionSets&lang=${language}`).then((r) => r.json())
              : Promise.resolve({ optionSets: [] }),
            fetch(`/api/metadata?type=programRules&programId=${currentProgramId}`).then((r) => r.json()),
            fetch(`/api/metadata?type=programRuleVariables&programId=${currentProgramId}`).then((r) => r.json()),
          ]);
          rulesBundle = { optData, rulesData, varsData };
          clientMetadataCache.set(rulesCacheKey, rulesBundle);
        }
        const { optData, rulesData, varsData } = rulesBundle;
        if (!isMounted) return;

        if (neededOptionSets.size > 0) {
          const optionsMap: Record<string, any[]> = {};
          optData.optionSets?.forEach((os: any) => {
            if (neededOptionSets.has(os.id)) {
              optionsMap[os.id] = os.options;
            }
          });
          setOptionSets(optionsMap);
        }

        const allAttributes = progData.programTrackedEntityAttributes?.map((pa: any) => pa.trackedEntityAttribute) || [];

        // Collect data elements from ALL program stages (not just the first)
        const deMap: Record<string, any> = {};
        (progData.programStages || []).forEach((ps: any) => {
          (ps.programStageDataElements || []).forEach((psde: any) => {
            const de = psde.dataElement;
            if (de?.id) deMap[de.id] = de;
          });
        });

        // Build sectionIdToProgramStageId map so HIDESECTION actions are correctly scoped
        const sectionIdToProgramStageId: Record<string, string> = {};
        (progData.programStages || []).forEach((ps: any) => {
          (ps.programStageSections || []).forEach((sec: any) => {
            if (sec?.id && ps?.id) sectionIdToProgramStageId[sec.id] = ps.id;
          });
        });

        const normalizedVars = (varsData.programRuleVariables || []).map((v: any) => ({
          ...v,
          name: v.name || v.displayName,
        }));

        setRuleMetadata({
          programRules: rulesData.programRules || [],
          programRuleVariables: normalizedVars,
          attributes: allAttributes,
          dataElements: deMap,
          sectionIdToProgramStageId,
        });

        // Calculate smart fields (UUIC, Age/DOB, SMH) on loaded form data
        setFormData(prev => computeSmartFields(prev, progData));

        // Set initial tab if no profile attributes
        const hasProfile = (progData.programTrackedEntityAttributes?.length || 0) > 0;
        if (!hasProfile && progData.programStages?.[0]?.id) {
          setActiveTab(progData.programStages[0].id);
        }

        // Show form immediately — do not wait for SMH
        if (isMounted) setLoading(false);

        // Apply next SMH (started in parallel above)
        if (!submissionId) {
          try {
            const smhJson = await smhPromise;
            if (!smhJson?.nextSmh || !isMounted) return;

            const allF: any[] = [];
            (progData.programTrackedEntityAttributes || []).forEach((pa: any) => {
              if (pa?.trackedEntityAttribute) allF.push(pa.trackedEntityAttribute);
            });
            (progData.programStages || []).forEach((ps: any) => {
              (ps.programStageSections || []).forEach((sec: any) => {
                (sec.dataElements || []).forEach((de: any) => {
                  if (de) allF.push(de);
                });
              });
              (ps.programStageDataElements || []).forEach((psde: any) => {
                if (psde?.dataElement) allF.push(psde.dataElement);
              });
            });

            const smhId =
              (smhJson.smhAttributeId && allF.some((f: any) => f?.id === smhJson.smhAttributeId)
                ? smhJson.smhAttributeId
                : null) ||
              allF.find((f: any) => {
                const text = `${f?.id || ""} ${f?.name || ""} ${f?.displayName || ""} ${f?.shortName || ""} ${f?.formName || ""}`.toLowerCase();
                if (text.includes("uuic") || text.includes("nssf") || text.includes("partner smh") || text.includes("កូដដៃគូ")) return false;
                return (
                  text.includes("smh") ||
                  text.includes("ស.អ.ម") ||
                  text.includes("ស អ ម") ||
                  text.includes("លេខកូដsmh") ||
                  text.includes("លេខកូដ smh")
                );
              })?.id;

            if (!smhId) {
              console.warn("next-smh returned a code but no SMH field was found on the program", smhJson.nextSmh);
              return;
            }

            setFormData((prev) => {
              const current = prev[smhId];
              const looksLikeSmh =
                typeof current === "string" &&
                /^SMH[A-Za-z0-9]+[-_\s]+\d{3,}$/i.test(current.trim());
              if (looksLikeSmh) return prev;
              return { ...prev, [smhId]: smhJson.nextSmh };
            });
          } catch (err) {
            console.error("Failed to fetch next SMH code", err);
          }
        }

      } catch (e) {
        console.error("Failed to load form data", e);
        if (isMounted) setLoading(false);
      }
    }

    loadData();
    return () => { isMounted = false; };
  }, [submissionId, programId, language]);

  const handleInputChange = (id: string, value: string) => {
    setFormData(prev => ({ ...prev, [id]: value }));
  };

  const handleNavigateToField = (item: { id: string; name: string; tab: string }) => {
    setValidationErrors([]);

    const targetTab = item.tab || metadata?.programStages?.[0]?.id || "profile";
    setActiveTab(targetTab);

    if (targetTab !== "profile") {
      setShowEventForm(true);
      const stageEvts = eventsList.filter(
        (e) => e.programStage === targetTab || (!e.programStage && targetTab === metadata?.programStages?.[0]?.id)
      );
      if (stageEvts.length === 0) {
        handleCreateNewEvent(targetTab);
      } else if (!selectedEventId) {
        setSelectedEventId(stageEvts[0].id);
      }
    }

    let attempts = 0;
    const maxAttempts = 10;

    const findAndScroll = () => {
      attempts++;

      let targetEl = 
        document.getElementById(`field-container-${item.id}`) || 
        document.querySelector(`[data-field-id="${item.id}"]`) ||
        document.getElementById(`control-${item.id}`)?.closest('.flex-col') ||
        document.getElementById(`input-${item.id}`)?.closest('.flex-col');

      // Fallback: search by label text matching field name
      if (!targetEl && item.name) {
        const labels = Array.from(document.querySelectorAll('label'));
        const matchingLabel = labels.find(lbl => lbl.textContent?.toLowerCase().includes(item.name.toLowerCase()));
        if (matchingLabel) {
          targetEl = matchingLabel.closest('.flex-col, .paper-section-block, div') as HTMLElement;
        }
      }

      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });

        // Temporary pulse highlight ring
        targetEl.classList.add("ring-4", "ring-red-500", "ring-offset-2", "animate-pulse");
        setTimeout(() => {
          targetEl?.classList.remove("ring-4", "ring-red-500", "ring-offset-2", "animate-pulse");
        }, 3000);

        const inputEl = 
          document.getElementById(`control-${item.id}`) || 
          document.getElementById(`input-${item.id}`) ||
          document.getElementById(`control-${item.id}-dob`) ||
          document.getElementById(`control-${item.id}-age`) ||
          document.getElementById(`radio-${item.id}-false`) ||
          targetEl.querySelector("input:not([type='hidden']), select, button, textarea, [role='radio'], [role='combobox']");

        if (inputEl && typeof (inputEl as HTMLElement).focus === "function") {
          (inputEl as HTMLElement).focus();
        }
      } else if (attempts < maxAttempts) {
        setTimeout(findAndScroll, 100);
      }
    };

    setTimeout(findAndScroll, 80);
  };

  const handleSave = async (statusOverride?: string) => handleSaveRef.current(statusOverride);

  // 1. Global Keyboard Shortcut for Ctrl+S / Cmd+S to Save
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (!saving) {
          handleSave();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [formData, effectiveOrgUnit, effectiveProgram, submissionId, saving]);

  // Field Priority Ordering (All ID numbers/codes first, then Names & Demographics):
  // 1. លេខកូដ ID Poor
  // 2. លេខកូដ NSSF
  // 3. លេខកូដ UUIC
  // 4. លេខកូដ SMH
  // 5. នាមខ្លួន (First Name)
  // 6. នាមត្រកូល (Last Name)
  // 7. ភេទ / ភេទពីកំណើត (Sex)
  // 8. ថ្ងៃខែឆ្នាំកំណើត (Date of Birth)
  // 9. អាយុ (Age)
  // 10. លេខទូរស័ព្ទ / Other attributes
  const getFieldPriorityRank = (attr: any) => {
    const text = `${attr.id || ""} ${attr.name || ""} ${attr.displayName || ""} ${attr.shortName || ""}`.toLowerCase();
    if (text.includes("pmrs") || text.includes("pmsr")) return 5;
    if (text.includes("id poor") || text.includes("idpoor")) return 10;
    if (text.includes("nssf")) return 20;
    if (text.includes("uuic") || text.includes("u-uic") || text.includes("u-uis")) return 30;
    if (text.includes("smh") || text.includes("ស អ ម")) return 40;
    if (text.includes("last name") || text.includes("lastname") || text.includes("surname") || text.includes("គោត្តនាម") || text.includes("នាមត្រកូល")) return 50;
    if (text.includes("first name") || text.includes("firstname") || text.includes("នាមខ្លួន")) return 60;
    if (!text.includes("ប្រភេទ") && (text.includes("sex") || text.includes("gender") || text.includes("ភេទ"))) return 70;
    if (text.includes("date of birth") || text.includes("ថ្ងៃខែឆ្នាំកំណើត") || text.includes("dob")) return 80;
    if (text.includes("age") || text.includes("អាយុ")) return 90;
    if (text.includes("ប្រភេទអ្នកជំងឺ") || text.includes("population group") || text.includes("category")) return 95;
    if (text.includes("phone") || text.includes("ទូរស័ព្ទ") || text.includes("tel")) return 100;
    return 200;
  };

  // Show ALL TEAs on the capture form (like DHIS2 Capture).
  // displayInList is only for home-list columns — do not hide mandatory/form fields.
  const getActiveAttributes = (meta: any) => {
    const pteas = meta?.programTrackedEntityAttributes || [];

    const mapped = pteas
      .map((pa: any) => {
        const attr = pa.trackedEntityAttribute || {};
        const mandatory =
          pa.mandatory === true ||
          pa.mandatory === "true" ||
          pa.mandatory === 1 ||
          pa.mandatory === "1" ||
          attr.mandatory === true ||
          attr.mandatory === "true" ||
          attr.compulsory === true ||
          attr.compulsory === "true";
        return {
          ...attr,
          displayInList: pa.displayInList === true || pa.displayInList === "true",
          mandatory,
          compulsory: mandatory,
        };
      })
      .filter((a: any) => a?.id);

    return mapped.sort((a: any, b: any) => {
      const rankA = getFieldPriorityRank(a);
      const rankB = getFieldPriorityRank(b);
      if (rankA !== rankB) return rankA - rankB;
      return 0;
    });
  };

  // 2. UUIC Auto-Gen & Smart Field Calculation Logic (Age <-> DOB, UUIC, SMH)
  const computeSmartFields = (currentFormData: Record<string, any>, meta: any = metadata) => {
    const nextFormData: Record<string, any> = { ...currentFormData };
    const attributes = getActiveAttributes(meta);
    const stageElements = meta?.programStages?.[0]?.programStageDataElements?.map((psde: any) => ({
      ...psde.dataElement,
      compulsory: psde.compulsory,
      mandatory: psde.compulsory || psde.mandatory,
    })) || [];
    const allFields = [...attributes, ...stageElements];

    if (allFields.length === 0) return nextFormData;

    // Helper to find field by string needles
    const findFieldId = (needles: string[]) => {
      return allFields.find((f: any) => {
        const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""} ${f.displayShortName || ""}`.toLowerCase();
        return needles.some(n => text.includes(n.toLowerCase()));
      })?.id;
    };

    // 1. Resolve UUIC source attributes via standard resolver or fallback needles
    const uuicSources = resolveUuicSourceAttributeIds(allFields);

    // Collect all DOB fields
    const allDobFields = allFields.filter((f: any) => {
      const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""} ${f.displayShortName || ""}`.toLowerCase();
      return text.includes("date of birth") || text.includes("ថ្ងៃខែឆ្នាំកំណើត") || text.includes("dob") || text.includes("birth date");
    });

    // Pick active DOB field (prefer the one with a non-empty value, or uuicSources.dob, or first DOB field)
    const activeDobField = allDobFields.find((f: any) => nextFormData[f.id] && String(nextFormData[f.id]).trim() !== "")
                         || (uuicSources.dob ? allFields.find((f: any) => f.id === uuicSources.dob) : null)
                         || allDobFields[0];

    const dobFieldId = activeDobField?.id || uuicSources.dob || findFieldId(["date of birth", "ថ្ងៃខែឆ្នាំកំណើត", "dob", "birth date"]);
    const ageFieldId = findFieldId(["age", "អាយុ"]);
    const lastNameId = uuicSources.lastName || findFieldId(["last name", "lastname", "surname", "គោត្តនាម", "នាមត្រកូល"]);
    const firstNameId = uuicSources.firstName || findFieldId(["first name", "firstname", "នាមខ្លួន"]);
    const sexId = uuicSources.sex || findFieldId(["sex", "gender", "ភេទ", "ភេទពីកំណើត"]);
    const uuicAttrId = uuicSources.uuic || findFieldId(["uuic", "u-uic", "u-uis", "លេខកូដ uuic", "លេខកូដuuic"]);

    // 2. Auto-generate UUIC if target attribute exists
    // 2. Auto-generate UUIC if target UUIC attribute exists
    if (uuicAttrId) {
      const rawSexAttr = allFields.find((f: any) => f.id === sexId);
      const sexAttr = rawSexAttr ? {
        ...rawSexAttr,
        optionSet: rawSexAttr.optionSet?.id ? {
          ...rawSexAttr.optionSet,
          options: optionSets[rawSexAttr.optionSet.id] || rawSexAttr.optionSet.options || []
        } : rawSexAttr.optionSet
      } : null;

      const lastName = lastNameId ? nextFormData[lastNameId] : "";
      const firstName = firstNameId ? nextFormData[firstNameId] : "";
      const sex = sexId ? nextFormData[sexId] : "";
      const dob = dobFieldId ? nextFormData[dobFieldId] : "";

      const generatedUuic = formatUuic({
        lastName,
        firstName,
        sex,
        dob,
        sexAttribute: sexAttr
      });

      if (generatedUuic) {
        nextFormData[uuicAttrId] = generatedUuic;
      }
    }

    // 3. SMH is assigned by /api/submissions/next-smh — never fill it with UUIC
    const smhFieldId = findFieldId(["លេខកូដ smh", "លេខកូដsmh", "smh code", "smh id", "smh", "ស.អ.ម", "ស អ ម"]);
    if (smhFieldId && smhFieldId !== uuicAttrId) {
      const existingSmh = currentFormData[smhFieldId] || nextFormData[smhFieldId];
      // Keep a real SMH code; clear accidental non-SMH values so next-smh can apply
      if (existingSmh && !/^SMH[A-Za-z0-9]+[-_\s]+\d{3,}$/i.test(String(existingSmh).trim())) {
        delete nextFormData[smhFieldId];
      }
    }

    return nextFormData;
  };

  const handleInputChangeWithSmartLogic = (id: string, value: string, field: any) => {
    const fieldText = `${field?.id || ""} ${field?.name || ""} ${field?.displayName || ""} ${field?.shortName || ""}`.toLowerCase();
    const needsSmart =
      fieldText.includes("age") ||
      fieldText.includes("អាយុ") ||
      fieldText.includes("date of birth") ||
      fieldText.includes("ថ្ងៃខែឆ្នាំកំណើត") ||
      fieldText.includes("dob") ||
      fieldText.includes("uuic") ||
      fieldText.includes("u-uic") ||
      fieldText.includes("first name") ||
      fieldText.includes("last name") ||
      fieldText.includes("នាមខ្លួន") ||
      fieldText.includes("នាមត្រកូល") ||
      fieldText.includes("គោត្តនាម") ||
      (!fieldText.includes("ប្រភេទ") && (fieldText.includes("sex") || fieldText.includes("gender") || fieldText.includes("ភេទ")));

    // Fast path: most fields — update only this key, skip full smart-field rebuild
    if (!needsSmart) {
      setFormData((prev) => ({ ...prev, [id]: value }));
      if (invalidFieldIds.has(id) && value !== undefined && value !== null && String(value).trim() !== "") {
        setInvalidFieldIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
      return;
    }

    setFormData((prev) => {
      const nextFormData: Record<string, any> = { ...prev, [id]: value };
      const attributes = getActiveAttributes(metadata);
      const stageElements =
        metadata?.programStages?.[0]?.programStageDataElements?.map((psde: any) => psde.dataElement) ||
        [];
      const allFields = [...attributes, ...stageElements];

      // Explicit Age edit -> ALWAYS update all DOB fields
      if ((fieldText.includes("age") || fieldText.includes("អាយុ")) && value !== "") {
        const ageNum = parseInt(value, 10);
        if (!isNaN(ageNum) && ageNum >= 0 && ageNum < 120) {
          const birthYear = new Date().getFullYear() - ageNum;
          const allDobFields = allFields.filter((f: any) => {
            const n = `${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
            return n.includes("date of birth") || n.includes("ថ្ងៃខែឆ្នាំកំណើត") || n.includes("dob");
          });
          allDobFields.forEach((dobF: any) => {
            nextFormData[dobF.id] = `${birthYear}-01-01`;
          });
        }
      }
      // Explicit DOB edit -> ALWAYS update Age & sync other DOB fields
      else if (
        (fieldText.includes("date of birth") ||
          fieldText.includes("ថ្ងៃខែឆ្នាំកំណើត") ||
          fieldText.includes("dob")) &&
        value
      ) {
        const birthYear = new Date(value).getFullYear();
        if (!isNaN(birthYear) && birthYear > 1900) {
          const calculatedAge = new Date().getFullYear() - birthYear;
          const ageField = allFields.find((f: any) => {
            const n = `${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
            return n.includes("age") || n.includes("អាយុ");
          });
          if (ageField && calculatedAge >= 0) {
            nextFormData[ageField.id] = calculatedAge.toString();
          }
          const allDobFields = allFields.filter((f: any) => {
            const n = `${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
            return n.includes("date of birth") || n.includes("ថ្ងៃខែឆ្នាំកំណើត") || n.includes("dob");
          });
          allDobFields.forEach((dobF: any) => {
            if (!nextFormData[dobF.id]) {
              nextFormData[dobF.id] = value;
            }
          });
        }
      }

      return computeSmartFields(nextFormData);
    });

    if (invalidFieldIds.has(id) && value !== undefined && value !== null && String(value).trim() !== "") {
      setInvalidFieldIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  // 3. Ultra-Fast Sequential Focus Advance Helper
  const focusNext = (currentFieldId: string) => {
    setTimeout(() => {
      const container = document.getElementById("data-entry-container");
      if (!container) return;
      
      const selectors = "input:not([disabled]), textarea:not([disabled]), button[role='combobox']:not([disabled]), select:not([disabled])";
      const inputs = Array.from(container.querySelectorAll<HTMLElement>(selectors));
      
      const currentElement = inputs.find(el => el.id?.includes(currentFieldId) || el.getAttribute("id")?.includes(currentFieldId));
      if (!currentElement) return;

      const currentIndex = inputs.indexOf(currentElement);
      if (currentIndex > -1 && currentIndex < inputs.length - 1) {
        const nextEl = inputs[currentIndex + 1];
        nextEl.focus();
        nextEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  };

  const handleKeyDownAdvance = (e: React.KeyboardEvent<HTMLElement>, fieldId: string) => {
    if (e.key === "Enter") {
      e.preventDefault();
      focusNext(fieldId);
    }
  };

  const handleRadioGroupKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, fieldId: string, fieldObj: any) => {
    const key = e.key.toLowerCase();
    if (key === 'y' || key === '1' || e.key === 'ប') {
      e.preventDefault();
      handleInputChangeWithSmartLogic(fieldId, "true", fieldObj);
      focusNext(fieldId);
    } else if (key === 'n' || key === '0' || e.key === 'ទ') {
      e.preventDefault();
      handleInputChangeWithSmartLogic(fieldId, "false", fieldObj);
      focusNext(fieldId);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      focusNext(fieldId);
    }
  };

  const ruleEffects = useProgramRules(ruleMetadata, formData, {
    // Active stage id so HIDESECTION (male/female) scopes correctly per stage
    programStageId:
      (activeTab !== "profile" ? activeTab : null) ||
      metadata?.programStages?.[0]?.id ||
      null,
  });

  // Helper to detect medicine slot index (1..5) from field label (១-… / ២-…)
  const getFieldMedicineSlotIndex = (field: any) => {
    if (!field) return null;
    const label = String(field.displayName || field.name || "").trim();
    const match = label.match(/^([១២៣៤៥]|[1-5])[\s.]*[-–—]/);
    if (match) {
      const ch = match[1];
      const khmerMap: Record<string, number> = { "១": 1, "២": 2, "៣": 3, "៤": 4, "៥": 5 };
      if (khmerMap[ch] != null) return khmerMap[ch];
      const n = Number(ch);
      if (n >= 1 && n <= 5) return n;
    }
    return null;
  };

  const isTreatmentSection = (sec: any) =>
    /TREATMENT|ឱសថ|ព្យាបាល/i.test(sec?.displayName || sec?.name || "");

  // Precompute once per rules/metadata change — avoids O(stages×sections) per field render
  const { fieldsInHiddenSections, treatmentFieldIds } = useMemo(() => {
    const hidden = new Set<string>();
    const treatment = new Set<string>();
    const stages = metadata?.programStages || [];
    const hiddenSecs = ruleEffects.hiddenSectionIds;
    for (const stg of stages) {
      for (const sec of stg.programStageSections || []) {
        const ids = (sec.dataElements || [])
          .map((de: any) => (typeof de === "string" ? de : de?.id || de))
          .filter(Boolean) as string[];
        if (isTreatmentSection(sec)) {
          ids.forEach((id) => treatment.add(id));
        }
        if (
          hiddenSecs?.size > 0 &&
          (hiddenSecs.has(sec.id) || hiddenSecs.has(sec.name))
        ) {
          ids.forEach((id) => hidden.add(id));
        }
      }
    }
    return { fieldsInHiddenSections: hidden, treatmentFieldIds: treatment };
  }, [metadata, ruleEffects.hiddenSectionIds]);

  const isFieldHidden = (fieldId: string, fieldObj?: any) => {
    if (!fieldId) return true;
    if (ruleEffects.hiddenFields.has(fieldId)) return true;
    if (fieldObj?.id && ruleEffects.hiddenFields.has(fieldObj.id)) return true;
    if (fieldsInHiddenSections.has(fieldId)) return true;
    if (fieldObj?.id && fieldsInHiddenSections.has(fieldObj.id)) return true;

    // Medicine slot cascade — only for treatment-section fields (do not hide Risk Assessment etc.)
    if (fieldObj && treatmentFieldIds.has(fieldId)) {
      const slotIdx = getFieldMedicineSlotIndex(fieldObj);
      if (slotIdx != null && slotIdx > maxUnlockedSlotRef.current) return true;
    }

    return false;
  };

  // Clear values only when fields/sections newly become hidden (not on first hydrate)
  useEffect(() => {
    if (loading) return;

    const currFields = ruleEffects.hiddenFields || new Set<string>();
    const currSecs = ruleEffects.hiddenSectionIds || new Set<string>();

    // Seed previous hide sets from the first rule evaluation after load — do not delete data
    if (!hideClearSeededRef.current) {
      prevHiddenFieldsRef.current = new Set(currFields);
      prevHiddenSectionsRef.current = new Set(currSecs);
      hideClearSeededRef.current = true;
      return;
    }

    setFormData((prev) => {
      const next = { ...prev };
      let changed = false;

      currFields.forEach((hiddenFieldId: string) => {
        if (prevHiddenFieldsRef.current.has(hiddenFieldId)) return;
        if (next[hiddenFieldId] !== undefined && next[hiddenFieldId] !== "") {
          delete next[hiddenFieldId];
          changed = true;
        }
      });

      if (metadata?.programStages) {
        for (const stg of metadata.programStages) {
          for (const sec of stg.programStageSections || []) {
            const isHidden =
              currSecs.has(sec.id) || (sec.name && currSecs.has(sec.name));
            const wasHidden =
              prevHiddenSectionsRef.current.has(sec.id) ||
              (sec.name && prevHiddenSectionsRef.current.has(sec.name));
            if (!isHidden || wasHidden) continue;

            for (const de of sec.dataElements || []) {
              const deId = typeof de === "string" ? de : de?.id;
              if (deId && next[deId] !== undefined && next[deId] !== "") {
                delete next[deId];
                changed = true;
              }
            }
          }
        }
      }

      prevHiddenFieldsRef.current = new Set(currFields);
      prevHiddenSectionsRef.current = new Set(currSecs);
      return changed ? next : prev;
    });
  }, [ruleEffects.hiddenFields, ruleEffects.hiddenSectionIds, metadata, loading]);

  if (loading || (!metadata && !metadataError)) {
    return <Loading variant="page" label={isKm ? "កំពុងផ្ទុកទិន្នន័យ..." : "Loading data..."} />;
  }

  if (!effectiveOrgUnit || !effectiveProgram) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-4 font-khmer">
        <h2 className="text-xl font-semibold mb-2">បាត់ទិន្នន័យ (Context Missing)</h2>
        <p className="text-muted-foreground mb-6">សូមជ្រើសរើសទីតាំង និងកម្មវិធីពីម៉ឺនុយខាងលើជាមុនសិន។</p>
        <Button onClick={() => router.push("/")} variant="outline" className="rounded-full">
          <ArrowLeft className="mr-2 h-4 w-4" />
          ត្រឡប់ក្រោយ (Back)
        </Button>
      </div>
    );
  }

  if (!metadata) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-4 font-khmer">
        <AlertCircle className="h-8 w-8 text-destructive mb-3" />
        <h2 className="text-base font-semibold text-destructive mb-1">
          {isKm ? "បរាជ័យក្នុងការទាញយកទិន្នន័យ" : "Failed to fetch metadata"}
        </h2>
        <p className="text-xs text-muted-foreground mb-4">
          {isKm ? "សូមពិនិត្យមើលការភ្ជាប់អ៊ីនធឺណិត ឬសាកល្បងម្ដងទៀត" : "Please check your connection and try again"}
        </p>
        <Button onClick={() => window.location.reload()} size="sm" variant="outline" className="rounded-xl gap-2 font-khmer cursor-pointer">
          <RefreshCw className="h-3.5 w-3.5" />
          {isKm ? "ព្យាយាមម្ដងទៀត" : "Retry"}
        </Button>
      </div>
    );
  }

  const attributes = getActiveAttributes(metadata);
  // Stages already sorted by sortOrder from metadata API
  const allStages: any[] = metadata.programStages || [];
  const firstStageId = allStages[0]?.id || null;
  const activeStageId = activeTab !== "profile" ? activeTab : firstStageId;
  const stage =
    allStages.find((ps: any) => ps.id === activeStageId) || allStages[0] || null;
  // Attach DHIS2 compulsory/displayInReports onto each DE (PSDEs already sortOrder-sorted)
  const events =
    stage?.programStageDataElements?.map((psde: any) => ({
      ...psde.dataElement,
      sortOrder: psde.sortOrder,
      compulsory:
        psde.compulsory === true ||
        psde.compulsory === "true" ||
        psde.compulsory === 1 ||
        psde.compulsory === "1",
      mandatory:
        psde.compulsory === true ||
        psde.compulsory === "true" ||
        psde.compulsory === 1 ||
        psde.compulsory === "1" ||
        psde.mandatory === true ||
        psde.mandatory === "true" ||
        psde.mandatory === 1 ||
        psde.mandatory === "1",
      displayInReports: psde.displayInReports,
    })) || [];
  const eventsById = new Map<string, any>();
  events.forEach((e: any) => {
    if (e?.id) eventsById.set(e.id, e);
  });
  const orderedStageSections = (stage?.programStageSections || []).slice().sort((a: any, b: any) => {
    const sa = Number(a?.sortOrder);
    const sb = Number(b?.sortOrder);
    const na = Number.isFinite(sa) ? sa : 9999;
    const nb = Number.isFinite(sb) ? sb : 9999;
    if (na !== nb) return na - nb;
    return String(a?.id || "").localeCompare(String(b?.id || ""));
  });
  const deIdFromRef = (de: any): string | null => {
    if (!de) return null;
    if (typeof de === "string") return de;
    return de.id || null;
  };
  const resolveSectionFields = (sec: any) =>
    (sec.dataElements || [])
      .map((de: any) => {
        const id = deIdFromRef(de);
        if (!id) return null;
        return eventsById.get(id) || (typeof de === "object" && de.id ? de : null);
      })
      .filter(Boolean);
  const getTreatmentSectionSlotIndex = (sec: any) => {
    const title = sec?.displayName || sec?.name || "";
    if (/OTHER|ផ្សេង/i.test(title)) return 99;
    const m = title.match(/([១២៣៤៥]|[1-5])/);
    if (m) {
      const khmerMap: Record<string, number> = { "១": 1, "២": 2, "៣": 3, "៤": 4, "៥": 5 };
      return khmerMap[m[1]] || Number(m[1]) || 1;
    }
    return 1;
  };
  const isTreatmentSectionVisible = (sec: any, fields: any[]) => {
    const secSlotIndex = getTreatmentSectionSlotIndex(sec);
    const hasDataInSec = fields.some(
      (f: any) => formData[f.id] && String(formData[f.id]).trim() !== ""
    );
    return secSlotIndex === 1 || secSlotIndex <= manualUnlockedSlots || hasDataInSec;
  };
  const hasProfile = attributes.length > 0;
  const isStageTab = activeTab !== "profile";

  // Events for the selected stage (legacy events without programStage → first stage only)
  const stageEventsList = eventsList.filter((e) => {
    if (!stage?.id) return true;
    if (e.programStage) return e.programStage === stage.id;
    return stage.id === firstStageId;
  });

  const deletableStageEvents = stageEventsList.filter((e) => !isEventSynced(e));
  const deletableStageIds = deletableStageEvents.map((e) => e.id).filter(Boolean);
  const selectedDeletableCount = deletableStageIds.filter((id) => selectedEventIds.has(id)).length;
  const allDeletableSelected =
    deletableStageIds.length > 0 && selectedDeletableCount === deletableStageIds.length;

  const toggleSelectAllDeletable = (checked: boolean) => {
    setSelectedEventIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        deletableStageIds.forEach((id) => next.add(id));
      } else {
        deletableStageIds.forEach((id) => next.delete(id));
      }
      return next;
    });
  };

  const isMedicineNameField = (field: any) => {
    if (!field) return false;
    const label = String(field.displayName || field.name || "").trim();
    return /ឈ្មោះ\s*ឱសថ|medicine\s*name|drug\s*name/i.test(label);
  };

  // Compute highest unlocked medicine slot (1 to 5)
  const maxUnlockedSlot = (() => {
    let unlocked = 1;
    for (let s = 1; s <= 4; s++) {
      const slotNameField = events.find((f: any) => getFieldMedicineSlotIndex(f) === s && isMedicineNameField(f));
      if (slotNameField) {
        const val = formData[slotNameField.id];
        if (val && String(val).trim() !== "" && String(val).trim() !== "NA" && String(val).trim() !== "0") {
          unlocked = s + 1;
        } else {
          break;
        }
      }
    }
    return Math.min(Math.max(unlocked, manualUnlockedSlots), 5);
  })();
  maxUnlockedSlotRef.current = maxUnlockedSlot;

  // Persist save implementation on a ref so Ctrl+S / buttons always call the latest closure
  // (avoids TDZ on helpers declared later in this component).
  handleSaveRef.current = async (statusOverride?: string) => {
    // 0) Eligibility Validation (Prevent OW from saving/submitting ineligible clients)
    const userRoles = (session?.user as any)?.roles || [];
    const isOwUser = isOwRole(userRoles) && !isAdminRole(userRoles);
    const eligCheck = checkFormEligibility(formData, metadata, ruleEffects);

    if (isOwUser && !eligCheck.isEligible) {
      toast.error(
        isKm
          ? `មិនអាចរក្សាទុក ឬបញ្ជូនបានទេ ៖ ${eligCheck.reason}`
          : `Cannot save or submit: ${eligCheck.reason}`
      );
      return false;
    }

    // Submit → profile + all stages; Save → profile + current stage (always enforce *)
    const mode = statusOverride === "APPROVED" || statusOverride === "NEW" ? "submit" : "draft";
    let uniqueMissing: { id: string; name: string; tab: string }[] = [];
    try {
      uniqueMissing = collectMissingMandatoryFields({
        metadata,
        formData,
        assignedValues: (ruleEffects?.assignedValues || {}) as Record<string, any>,
        activeTab,
        mode,
        mandatoryFieldIds: ruleEffects?.mandatoryFieldIds,
        isFieldHidden,
        // Same field objects the form uses for * markers
        profileFields: attributes,
        stageFields: activeTab !== "profile" ? events : null,
      });
    } catch (err) {
      console.error("Mandatory validation failed", err);
      uniqueMissing = [
        {
          id: "_validation",
          name: isKm ? "មិនអាចផ្ទៀងផ្ទាត់វាលចាំបាច់" : "Could not validate mandatory fields",
          tab: activeTab || "profile",
        },
      ];
    }

    if (uniqueMissing.length > 0) {
      setInvalidFieldIds(new Set(uniqueMissing.map((m) => m.id).filter((id) => id !== "_validation")));
      setValidationErrors(uniqueMissing);
      return false;
    }

    setInvalidFieldIds(new Set());
    setSaving(true);
    try {
      let finalFormData = { ...formData };

      if (!submissionId) {
        try {
          const smhUrl = effectiveProgram
            ? `/api/submissions/next-smh?programId=${encodeURIComponent(effectiveProgram)}`
            : "/api/submissions/next-smh";
          const smhRes = await fetch(smhUrl);
          if (smhRes.ok) {
            const smhJson = await smhRes.json();
            if (smhJson.nextSmh) {
              const allF = [
                ...(metadata?.programTrackedEntityAttributes?.map(
                  (pa: any) => pa.trackedEntityAttribute
                ) || []),
                ...((metadata?.programStages || []).flatMap(
                  (ps: any) =>
                    (ps.programStageDataElements || []).map((psde: any) => psde.dataElement) || []
                )),
              ].filter(Boolean);
              const smhId =
                (smhJson.smhAttributeId && allF.some((f: any) => f?.id === smhJson.smhAttributeId)
                  ? smhJson.smhAttributeId
                  : null) ||
                allF.find((f: any) => {
                  const text = `${f?.id || ""} ${f?.name || ""} ${f?.displayName || ""} ${f?.shortName || ""}`.toLowerCase();
                  if (text.includes("uuic") || text.includes("nssf")) return false;
                  return text.includes("smh") || text.includes("ស.អ.ម") || text.includes("ស អ ម");
                })?.id;

              if (smhId) {
                const current = finalFormData[smhId];
                const looksLikeSmh =
                  typeof current === "string" &&
                  /^SMH[A-Za-z0-9]+[-_\s]+\d{3,}$/i.test(String(current).trim());
                if (!looksLikeSmh) {
                  finalFormData[smhId] = smhJson.nextSmh;
                }
              }
            }
          }
        } catch (err) {}
      }

      const payload = {
        orgUnit: effectiveOrgUnit,
        program: effectiveProgram,
        orgUnitId: effectiveOrgUnit,
        programId: effectiveProgram,
        ...(statusOverride ? { status: statusOverride } : {}),
        ...finalFormData,
        _currentEventId: selectedEventId,
        enrollment:
          finalFormData.enrollment ||
          (submissionData?.data &&
            (() => {
              try {
                const d =
                  typeof submissionData.data === "string"
                    ? JSON.parse(submissionData.data)
                    : submissionData.data;
                return d?.enrollment;
              } catch {
                return null;
              }
            })()) ||
          (submissionId && String(submissionId).length === 11 ? submissionId : undefined),
        trackedEntity:
          finalFormData.trackedEntity ||
          (() => {
            try {
              const d =
                typeof submissionData?.data === "string"
                  ? JSON.parse(submissionData.data)
                  : submissionData?.data;
              return d?.trackedEntity;
            } catch {
              return null;
            }
          })(),
        deletedEventIds,
        deletedEvents,
        eventsList: (() => {
          const stageIdForSave =
            eventsList.find((e) => e.id === selectedEventId)?.programStage ||
            (activeTab !== "profile" ? activeTab : metadata?.programStages?.[0]?.id) ||
            null;
          const dataValues = extractStageDataValues(finalFormData, metadata, stageIdForSave);
          const currentId = selectedEventId || `evt-${Date.now()}`;
          const list =
            eventsList.length > 0
              ? eventsList
              : [
                  {
                    id: currentId,
                    date: finalFormData.eventDate || new Date().toISOString().split("T")[0],
                    status: "ACTIVE",
                    dataValues: {},
                    programStage: stageIdForSave,
                  },
                ];
          return list.map((e) =>
            e.id === currentId || (!selectedEventId && e === list[0])
              ? {
                  ...e,
                  dataValues,
                  date: finalFormData.eventDate || e.date,
                  programStage: e.programStage || stageIdForSave,
                  status:
                    statusOverride === "APPROVED" || statusOverride === "SYNCED"
                      ? "APPROVED"
                      : statusOverride === "PENDING"
                        ? "PENDING"
                        : e.id === currentId && String(e.id).startsWith("evt-")
                          ? "ACTIVE"
                          : e.status || "ACTIVE",
                }
              : e
          );
        })(),
      };

      {
        const currentStatus = normalizeWorkflowStatus(submissionData?.status);
        const isComplete = statusOverride === "APPROVED" || statusOverride === "NEW";
        if (isComplete) {
          payload.status =
            currentStatus === WORKFLOW.REJECTED || currentStatus === WORKFLOW.CORRECTED
              ? WORKFLOW.CORRECTED
              : WORKFLOW.NEW;
        } else if (currentStatus === WORKFLOW.REJECTED) {
          payload.status = WORKFLOW.CORRECTED;
        } else if (
          currentStatus === WORKFLOW.APPROVED_L1 ||
          currentStatus === WORKFLOW.APPROVED_L2 ||
          currentStatus === WORKFLOW.SYNCED ||
          currentStatus === WORKFLOW.NEW ||
          currentStatus === WORKFLOW.CORRECTED
        ) {
          payload.status = currentStatus;
        } else {
          payload.status = WORKFLOW.DRAFT;
        }
      }

      const endpoint = submissionId ? `/api/submissions/${submissionId}` : `/api/submissions`;
      const method = submissionId ? "PUT" : "POST";

      const res = await fetch(endpoint, {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        toast.success(
          statusOverride === "APPROVED"
            ? isKm ? "បានដាក់ស្នើដោយជោគជ័យ!" : "Submitted successfully!"
            : isKm ? "បានរក្សាទុកដោយជោគជ័យ!" : "Saved successfully!"
        );
        router.push("/");
        return true;
      }
      toast.error(isKm ? "បរាជ័យក្នុងការរក្សាទុក" : "Failed to save record");
      return false;
    } catch (e) {
      console.error(e);
      toast.error(isKm ? "មានបញ្ហាក្នុងការរក្សាទុក" : "Error saving record");
      return false;
    } finally {
      setSaving(false);
    }
  };


  // Separate standalone control renderer for horizontal grid cells
  const getControlNodeOnly = (field: any) => {
    const isMandatory =
      field.mandatory === true ||
      field.compulsory === true ||
      ruleEffects.mandatoryFieldIds.has(field.id);
    const assignedValues = (ruleEffects.assignedValues || {}) as Record<string, any>;
    const assignedValue = assignedValues[field.id];
    const valueToUse = assignedValue !== undefined ? assignedValue : (formData[field.id] || "");
    const isDisabled = assignedValue !== undefined;
    const options = field.optionSet?.id ? optionSets[field.optionSet.id] : null;
    const valueType = field.valueType || "TEXT";
    const name = field.displayName || field.name;

    if (valueType === "BOOLEAN") {
      const isYes = valueToUse === "true" || valueToUse === true;
      const isNo = valueToUse === "false" || valueToUse === false;
      return (
        <RadioGroup
          value={String(valueToUse)}
          onValueChange={(val) => {
            handleInputChangeWithSmartLogic(field.id, val, field);
            focusNext(field.id);
          }}
          onKeyDown={(e) => handleRadioGroupKeyDown(e, field.id, field)}
          disabled={isDisabled}
          className="flex items-center space-x-3 py-1 outline-none focus:ring-2 focus:ring-blue-500/20 rounded p-0.5"
          id={`control-${field.id}`}
        >
          <div className="flex items-center space-x-1">
            <RadioGroupItem value="false" id={`grid-r-${field.id}-f`} className={`border-red-500 text-red-600 ${isNo ? 'bg-red-50' : ''}`} />
            <Label htmlFor={`grid-r-${field.id}-f`} className="text-xs font-medium cursor-pointer">ទេ</Label>
          </div>
          <div className="flex items-center space-x-1">
            <RadioGroupItem value="true" id={`grid-r-${field.id}-t`} className={`border-emerald-500 text-emerald-600 ${isYes ? 'bg-emerald-50' : ''}`} />
            <Label htmlFor={`grid-r-${field.id}-t`} className="text-xs font-medium cursor-pointer">បាទ/ចាស</Label>
          </div>
        </RadioGroup>
      );
    }
    if (options && options.length > 0) {
      if (options.length <= 8) {
        return (
          <Select 
            value={valueToUse} 
            onValueChange={(val) => {
              handleInputChangeWithSmartLogic(field.id, val, field);
              focusNext(field.id);
            }} 
            disabled={isDisabled}
          >
            <SelectTrigger id={`control-${field.id}`} className="w-full h-9 bg-white border-slate-200 text-xs shadow-none focus:ring-1 focus:ring-blue-500">
              <SelectValue placeholder="ជ្រើសរើស..." />
            </SelectTrigger>
            <SelectContent className="max-h-56 rounded-md">
              {options.map((opt: any) => (
                <SelectItem key={opt.id} value={opt.code || opt.name} className="cursor-pointer text-xs">
                  {opt.displayName || opt.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        );
      }
      const isMedicineField = (name || "").toLowerCase().includes("ឈ្មោះឱសថ") || (name || "").toLowerCase().includes("medicine name");
      return (
        <SearchableDrugSelect
          options={options}
          value={valueToUse}
          onChange={(val) => {
            handleInputChangeWithSmartLogic(field.id, val, field);
            focusNext(field.id);
          }}
          placeholder={isMedicineField ? "ជ្រើសរើសឱសថ/ថ្នាំ..." : "ជ្រើសរើស..."}
          isMedicine={isMedicineField}
          disabled={isDisabled}
          id={`control-${field.id}`}
        />
      );
    }
    return (
      <Input
        id={`input-${field.id}`}
        type={field.valueType === "NUMBER" || field.valueType === "INTEGER" ? "number" : "text"}
        value={valueToUse}
        onChange={(e) => handleInputChangeWithSmartLogic(field.id, e.target.value, field)}
        placeholder={name}
        disabled={isDisabled}
        className="w-full h-9 text-xs bg-white border-slate-200 shadow-none focus:ring-1 focus:ring-blue-500 font-khmer"
      />
    );
  };

  const renderFieldGridItem = (field: any, index: number, forceSingleCol = false) => {
    return (
      <FormFieldItem
        key={field.id}
        field={field}
        index={index}
        formData={formData}
        ruleEffects={ruleEffects}
        optionSets={optionSets}
        invalidFieldIds={invalidFieldIds}
        maxUnlockedSlot={maxUnlockedSlot}
        getFieldMedicineSlotIndex={getFieldMedicineSlotIndex}
        handleInputChangeWithSmartLogic={handleInputChangeWithSmartLogic}
        focusNext={focusNext}
        handleRadioGroupKeyDown={handleRadioGroupKeyDown}
        handleKeyDownAdvance={handleKeyDownAdvance}
        forceSingleCol={forceSingleCol}
      />
    );
  };

  // Helper to render profile attributes with a 3-column grid row for NSSF, UUIC, SMH
  const renderFieldsGridGrouped = (fields: any[]) => {
    const visibleFields = fields.filter((f: any) => f && !isFieldHidden(f.id, f));

    const nssfField = visibleFields.find((f: any) => {
      const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
      return text.includes("nssf");
    });
    const uuicField = visibleFields.find((f: any) => {
      const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
      return (text.includes("uuic") || text.includes("u-uic")) && !text.includes("smh");
    });
    const smhField = visibleFields.find((f: any) => {
      const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
      return (text.includes("smh") || text.includes("ស អ ម")) && !text.includes("nssf") && !text.includes("uuic");
    });

    const groupedList = [nssfField, uuicField, smhField].filter(Boolean);
    const groupedIds = new Set(groupedList.map((f: any) => f.id));

    const elements: React.ReactNode[] = [];
    let insertedGroup = false;

    fields.forEach((field: any, index: number) => {
      if (!field || isFieldHidden(field.id, field)) return;
      if (groupedIds.has(field.id)) {
        if (!insertedGroup) {
          insertedGroup = true;
          elements.push(
            <div key="grouped-3-ids" className="col-span-1 md:col-span-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 w-full">
              {groupedList.map((gField: any) => {
                const globalIndex = fields.findIndex((f) => f.id === gField.id);
                return renderFieldGridItem(gField, globalIndex >= 0 ? globalIndex : index, true);
              })}
            </div>
          );
        }
      } else {
        const item = renderFieldGridItem(field, index);
        if (item) elements.push(item);
      }
    });

    return elements;
  };

  const activeFields = (activeTab === "profile" && hasProfile) ? attributes : events;

  // Get display code for top bar (UUIC attribute, SMH, submission ID, or status)
  const uuicAttrId = metadata ? findUuicTrackedEntityAttributeId([...attributes, ...events]) : null;
  const smhAttrId = metadata ? [...attributes, ...events].find((f: any) => {
    const text = `${f.id || ""} ${f.name || ""} ${f.displayName || ""} ${f.shortName || ""}`.toLowerCase();
    return ["លេខកូដ smh", "លេខកូដsmh", "smh code", "smh id", "smh", "ស.អ.ម", "ស អ ម"].some(n => text.includes(n));
  })?.id : null;

  const uuicValue = (uuicAttrId && formData[uuicAttrId]) || formData["uuic"] || "";
  const smhValue = (smhAttrId && formData[smhAttrId]) || formData["SMH"] || "";
  // Prefer UUIC in header like the list identity columns; fall back to SMH
  const recordCode =
    uuicValue ||
    smhValue ||
    submissionId ||
    (isUpdate ? (isKm ? "កែប្រែ" : "Edit") : (isKm ? "បន្ថែមថ្មី" : "New"));

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background animate-in fade-in duration-300">
      {/* Top chrome — stacks cleanly on sm, single bar on lg */}
      <div className="z-20 shrink-0 border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-2 px-3 py-2 sm:px-4 lg:px-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (isStageTab && showEventForm) {
                    setShowEventForm(false);
                  } else {
                    router.push("/");
                  }
                }}
                className="h-8 shrink-0 cursor-pointer rounded-lg px-2.5 text-[12px] font-medium font-khmer border-border bg-background hover:bg-muted"
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5 text-foreground" />
                <span>{isKm ? "ត្រឡប់" : "Back"}</span>
              </Button>

              <h1 className="max-w-[9rem] truncate text-[13px] font-medium text-foreground font-khmer sm:max-w-[14rem] md:max-w-none">
                {recordCode}
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <WorkflowStatusExpand
                status={submissionData?.status || WORKFLOW.DRAFT}
                workflow={(() => {
                  try {
                    const d =
                      typeof submissionData?.data === "string"
                        ? JSON.parse(submissionData.data)
                        : submissionData?.data;
                    return d?.workflow;
                  } catch {
                    return undefined;
                  }
                })()}
                isKm={isKm}
              />

              {activeTab === "profile" && (
                <>
                  <Button
                    size="sm"
                    onClick={() => handleSave()}
                    disabled={saving}
                    className="h-8 cursor-pointer gap-1.5 rounded-lg px-2.5 text-[13px] font-khmer sm:px-3"
                  >
                    {saving ? (
                      <Loading variant="spinner" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {saving ? (isKm ? "កំពុងរក្សាទុក..." : "Saving...") : isKm ? "រក្សាទុក" : "Save"}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleSave("APPROVED")}
                    disabled={saving}
                    variant="outline"
                    className="h-8 cursor-pointer gap-1.5 rounded-lg border-emerald-600 px-2.5 text-[13px] text-emerald-700 hover:bg-emerald-600 hover:text-white font-khmer sm:px-3"
                  >
                    {saving ? (
                      <Loading variant="spinner" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isKm ? "ដាក់ស្នើ" : "Submit"}</span>
                  </Button>
                </>
              )}

              {isStageTab && !showEventForm && (
                <Button
                  size="sm"
                  onClick={() => handleCreateNewEvent(activeTab)}
                  className="h-8 cursor-pointer gap-1.5 rounded-lg px-2.5 text-[13px] font-khmer sm:px-3"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{isKm ? "ព្រឹត្តិការណ៍ថ្មី" : "New Event"}</span>
                  <span className="sm:hidden">{isKm ? "ថ្មី" : "New"}</span>
                </Button>
              )}

              {isStageTab && showEventForm && (
                <>
                  <Button
                    size="sm"
                    onClick={() => handleSave()}
                    disabled={saving}
                    className="h-8 cursor-pointer gap-1.5 rounded-lg px-2.5 text-[13px] font-khmer sm:px-3"
                  >
                    {saving ? (
                      <Loading variant="spinner" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {saving ? (isKm ? "កំពុងរក្សាទុក..." : "Saving...") : isKm ? "រក្សាទុក" : "Save"}
                    </span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={async () => {
                      const ok = await handleSave("APPROVED");
                      if (ok) setShowEventForm(false);
                    }}
                    disabled={saving}
                    variant="outline"
                    className="h-8 cursor-pointer gap-1.5 rounded-lg border-emerald-600 px-2.5 text-[13px] text-emerald-700 hover:bg-emerald-600 hover:text-white font-khmer sm:px-3"
                  >
                    {saving ? (
                      <Loading variant="spinner" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isKm ? "ដាក់ស្នើ" : "Submit"}</span>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Stage / profile tabs — horizontal scroll on sm */}
          <div className="relative -mx-3 px-3 sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {hasProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setShowEventForm(false);
                    setSelectedEventIds(new Set());
                    setActiveTab("profile");
                  }}
                  className={`h-8 shrink-0 cursor-pointer rounded-lg px-3 text-[13px] font-medium font-khmer transition-colors ${
                    activeTab === "profile"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {isKm ? "ប្រវត្តិរូប" : "Profile"}
                </button>
              )}
              {allStages.map((ps: any) => {
                const stageEventCount = eventsList.filter((e) => {
                  if (e.programStage) return e.programStage === ps.id;
                  return ps.id === firstStageId;
                }).length;
                const isActive = activeTab === ps.id;

                return (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => {
                      setShowEventForm(false);
                      setSelectedEventIds(new Set());
                      setActiveTab(ps.id);
                    }}
                    className={`inline-flex h-8 max-w-[12rem] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium font-khmer transition-colors sm:max-w-[14rem] ${
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                    title={`${ps.displayName || ps.name || "Stage"} (${stageEventCount})`}
                  >
                    <span className="truncate">
                      {ps.displayName || ps.name || (isKm ? "ដំណាក់កាល" : "Stage")}
                    </span>
                    <span
                      className={`inline-flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums ${
                        isActive
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "border border-border bg-background text-foreground"
                      }`}
                    >
                      {stageEventCount}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-card to-transparent sm:hidden" />
          </div>
        </div>
      </div>

      {/* Form container — h-0 + flex-1 forces a bounded height so overflow-y can scroll */}
      <div className="mx-auto h-0 min-h-0 w-full max-w-[1600px] flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 lg:px-6">
        {(() => {
          const eligCheck = checkFormEligibility(formData, metadata, ruleEffects);
          if (eligCheck.isEligible) return null;
          return (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-700 font-khmer shadow-2xs animate-in fade-in"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-red-800">
                    {isKm
                      ? "មិនបំពេញលក្ខខណ្ឌសិទ្ធិទទួលសេវា (Ineligible to Sync)"
                      : "Ineligible for Service / Sync"}
                  </p>
                  <p className="mt-0.5 text-[12px] opacity-90 leading-snug">
                    {eligCheck.reason}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-red-600/90">
                    {isKm
                      ? "(មន្ត្រីអនុវត្តផ្ទាល់ OW មិនអាចរក្សាទុក ឬបញ្ជូនកំណត់ត្រាដែលមិនបំពេញលក្ខខណ្ឌបានឡើយ)"
                      : "(Field officers are restricted from saving or submitting ineligible records)"}
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

        {validationErrors.length > 0 && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-800 font-khmer"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {isKm
                    ? `មានវាលចាំបាច់ ${validationErrors.length} មិនទាន់បំពេញ — មិនអាចរក្សាទុក`
                    : `${validationErrors.length} mandatory field(s) missing — save blocked`}
                </p>
                <ul className="mt-1 list-inside list-disc text-[12px] text-red-700">
                  {validationErrors.slice(0, 5).map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        className="underline hover:no-underline cursor-pointer"
                        onClick={() => handleNavigateToField(e)}
                      >
                        {e.name}
                      </button>
                    </li>
                  ))}
                  {validationErrors.length > 5 && (
                    <li>
                      {isKm
                        ? `…និង ${validationErrors.length - 5} ទៀត`
                        : `…and ${validationErrors.length - 5} more`}
                    </li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}
        <div id="data-entry-container" className="paper-doc paper-doc--wide paper-form-ui mx-auto w-full rounded-xl border border-border bg-card shadow-none overflow-hidden">

          {/* Stage events list — filtered by selected program stage */}
          {isStageTab && !showEventForm && (
            <div className="bg-card font-khmer">
              {stageEventsList.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-[13px] text-muted-foreground font-khmer mb-3">
                    {isKm ? "មិនទាន់មានព្រឹត្តិការណ៍នៅឡើយទេ" : "No events recorded yet"}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => handleCreateNewEvent(activeTab)}
                    className="gap-1.5 h-8 px-3 text-[13px] rounded-lg cursor-pointer font-khmer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isKm ? "ព្រឹត្តិការណ៍ថ្មី" : "New Event"}
                  </Button>
                </div>
              ) : (
                <div>
                  {hasDeleteRole && deletableStageIds.length > 0 && (
                    <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-border bg-muted/30">
                      <span className="text-[12px] text-muted-foreground font-khmer">
                        {selectedDeletableCount > 0
                          ? isKm
                            ? `បានជ្រើស ${selectedDeletableCount}`
                            : `${selectedDeletableCount} selected`
                          : isKm
                            ? "ជ្រើសរើសដើម្បីលុប"
                            : "Select to delete"}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={selectedDeletableCount === 0 || deletingEvents}
                        onClick={promptBulkDeleteEvents}
                        className="h-7 text-[11px] rounded-lg gap-1 cursor-pointer font-khmer border-destructive text-destructive hover:bg-destructive hover:text-white disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        {deletingEvents
                          ? t("Deleting...")
                          : isKm
                            ? `លុប (${selectedDeletableCount})`
                            : `Delete (${selectedDeletableCount})`}
                      </Button>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-muted/50">
                      <tr className="border-b border-border">
                        {hasDeleteRole && (
                          <th className="px-3 py-2 w-10">
                            <input
                              type="checkbox"
                              checked={allDeletableSelected}
                              disabled={deletableStageIds.length === 0}
                              onChange={(e) => toggleSelectAllDeletable(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-border cursor-pointer accent-primary"
                              aria-label={isKm ? "ជ្រើសទាំងអស់" : "Select all"}
                            />
                          </th>
                        )}
                        <th className="px-3 py-2 text-[13px] font-medium text-foreground">
                          {stage?.displayName || stage?.name || (isKm ? "ព្រឹត្តិការណ៍" : "Event")}
                        </th>
                        <th className="px-3 py-2 text-[13px] font-medium text-foreground whitespace-nowrap">
                          {isKm ? "កាលបរិច្ឆេទ" : "Date"}
                        </th>
                        <th className="px-3.5 py-2 text-left">
                          <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        </th>
                        <th className="px-3 py-2 text-[13px] font-medium text-foreground text-right">
                          {isKm ? "សកម្មភាព" : "Actions"}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {stageEventsList.map((evt, idx) => {
                        const rawStatus = String(evt.status || "ACTIVE").toUpperCase();
                        const displayStatus =
                          rawStatus === "SYNCED" || rawStatus === "COMPLETED" || rawStatus === "APPROVED"
                            ? "APPROVED"
                            : rawStatus === "PENDING"
                              ? "PENDING"
                              : "ACTIVE";
                        const canDelete = hasDeleteRole && !isEventSynced(evt);
                        const isChecked = selectedEventIds.has(evt.id);

                        return (
                          <tr
                            key={evt.id || idx}
                            onClick={() => handleOpenEvent(evt)}
                            className="group cursor-pointer border-b border-border last:border-0 hover:bg-muted/30 transition-colors"
                          >
                            {hasDeleteRole && (
                              <td
                                className="px-3 py-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={!canDelete}
                                  onChange={(e) => toggleEventSelection(evt.id, e.target.checked)}
                                  className="h-3.5 w-3.5 rounded border-border cursor-pointer accent-primary disabled:opacity-40 disabled:cursor-not-allowed"
                                  aria-label={isKm ? "ជ្រើស" : "Select"}
                                />
                              </td>
                            )}
                            <td className="px-3 py-2 text-[13px] font-normal text-muted-foreground group-hover:text-foreground font-khmer">
                              {(stage?.displayName || stage?.name || (isKm ? "ពិនិត្យនិងព្យាបាល STI" : "STI Check & Treatment")) + ` #${idx + 1}`}
                            </td>
                            <td className="px-3 py-2 text-[13px] font-normal text-muted-foreground whitespace-nowrap">
                              {evt.date || formData["eventDate"] || "—"}
                            </td>
                            <td className="px-3 py-2 text-[13px] whitespace-nowrap">
                              {displayStatus === "APPROVED" ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {isKm ? "បានអនុម័ត" : "Approved"}
                                </span>
                              ) : displayStatus === "PENDING" ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-600 border border-amber-500/20">
                                  {isKm ? "កំពុងរង់ចាំ" : "Pending"}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium bg-primary/10 text-primary border border-primary/20">
                                  {isKm ? "សកម្ម" : "Active"}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {canDelete && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={(e) => promptDeleteEvent(e, evt.id)}
                                    disabled={deletingEvents}
                                    className="h-7 text-[11px] rounded-lg gap-1 cursor-pointer font-khmer border-destructive text-destructive hover:bg-destructive hover:text-white"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    {t("Delete")}
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleOpenEvent(evt)}
                                  className="h-7 text-[11px] rounded-lg gap-1 cursor-pointer font-khmer"
                                >
                                  {isKm ? "បើក/កែប្រែ" : "Open/Edit"}
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
            </div>
          )}
          {activeTab === "profile" ? (
            <div className="p-4 md:p-6 bg-muted/20 grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeFields.length > 0 ? (
                renderFieldsGridGrouped(activeFields)
              ) : (
                <div className="col-span-full py-8 text-center text-muted-foreground text-[13px] font-khmer">
                  មិនមានវាលទិន្នន័យ
                </div>
              )}
            </div>
          ) : showEventForm ? (
            <div className="bg-card font-khmer">
              {orderedStageSections.length > 0 ? (
              <div className="divide-y divide-border">
                {(() => {
                  const sectionDeIds = new Set<string>();
                  orderedStageSections.forEach((sec: any) => {
                    (sec.dataElements || []).forEach((de: any) => {
                      const id = deIdFromRef(de);
                      if (id) sectionDeIds.add(id);
                    });
                  });
                  const orphanFields = events.filter(
                    (e: any) => e?.id && !sectionDeIds.has(e.id) && !isFieldHidden(e.id, e)
                  );
                  const treatmentSections = orderedStageSections.filter(isTreatmentSection);
                  const visibleTreatmentSecs = treatmentSections.filter((s: any) =>
                    isTreatmentSectionVisible(s, resolveSectionFields(s))
                  );

                  return (
                    <>
                {orderedStageSections.map((sec: any) => {
                  // Honor HIDESECTION (e.g. male/female sections) like DHIS2 Capture
                  if (
                    ruleEffects.hiddenSectionIds?.has(sec.id) ||
                    (sec.name && ruleEffects.hiddenSectionIds?.has(sec.name))
                  ) {
                    return null;
                  }

                  const secFields = resolveSectionFields(sec);
                  if (secFields.length === 0) return null;

                  const visibleSecFields = secFields.filter((f: any) => !isFieldHidden(f.id, f));

                  if (isTreatmentSection(sec)) {
                    const secSlotIndex = getTreatmentSectionSlotIndex(sec);
                    if (!isTreatmentSectionVisible(sec, secFields)) return null;

                    const isLastVisibleTreatmentSec =
                      visibleTreatmentSecs.length > 0 &&
                      visibleTreatmentSecs[visibleTreatmentSecs.length - 1].id === sec.id;

                    return (
                      <TreatmentSectionRow
                        key={sec.id}
                        sec={sec}
                        secFields={secFields}
                        formData={formData}
                        ruleEffects={ruleEffects}
                        invalidFieldIds={invalidFieldIds}
                        secSlotIndex={secSlotIndex}
                        isLastVisibleTreatmentSec={isLastVisibleTreatmentSec}
                        maxUnlockedSlot={maxUnlockedSlot}
                        onClearSectionData={(fieldsToClear) => {
                          const nextForm = { ...formData };
                          fieldsToClear.forEach((f: any) => { delete nextForm[f.id]; });
                          setFormData(nextForm);
                          setManualUnlockedSlots((prev) => Math.max(prev - 1, 1));
                        }}
                        onUnlockAllSlots={() => setManualUnlockedSlots(5)}
                        renderControlNodeOnly={getControlNodeOnly}
                      />
                    );
                  }

                  if (visibleSecFields.length === 0) return null;

                  return (
                    <div key={sec.id} className="bg-card">
                      <div className="bg-muted/50 border-b border-border px-3 md:px-4 py-2 flex items-center justify-between">
                        <h4 className="text-[13px] font-medium text-foreground font-khmer">
                          {sec.displayName || sec.name}
                        </h4>
                      </div>
                      <div className="p-4 md:p-6 bg-muted/20 grid grid-cols-1 md:grid-cols-2 gap-4">
                        {renderFieldsGridGrouped(secFields)}
                      </div>
                    </div>
                  );
                })}
                {orphanFields.length > 0 && (
                  <div className="bg-card">
                    <div className="bg-muted/50 border-b border-border px-3 md:px-4 py-2 flex items-center justify-between">
                      <h4 className="text-[13px] font-medium text-foreground font-khmer">
                        {isKm ? "ផ្សេងៗ" : "Other"}
                      </h4>
                    </div>
                    <div className="p-4 md:p-6 bg-muted/20 grid grid-cols-1 md:grid-cols-2 gap-4">
                      {renderFieldsGridGrouped(orphanFields)}
                    </div>
                  </div>
                )}
                    </>
                  );
                })()}
                </div>
              ) : (
                <div className="p-4 md:p-6 bg-muted/20 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {events.length > 0 ? (
                    renderFieldsGridGrouped(events)
                  ) : (
                    <div className="col-span-full py-8 text-center text-muted-foreground text-[13px] font-khmer">
                      មិនមានវាលទិន្នន័យ
                    </div>
                  )}
                </div>
              )}

              {/* Bottom bar — same density as header actions */}
              <div className="p-3 md:p-4 border-t border-border bg-muted/30 flex items-center justify-between gap-3 flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowEventForm(false)}
                  className="gap-1.5 h-8 px-3 text-[13px] rounded-lg cursor-pointer font-khmer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {isKm ? "ត្រឡប់ក្រោយ" : "Back"}
                </Button>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    onClick={() => handleSave()}
                    disabled={saving}
                    className="gap-1.5 h-8 px-3 text-[13px] rounded-lg cursor-pointer font-khmer"
                  >
                    {saving ? <Loading variant="spinner" /> : <Save className="h-3.5 w-3.5" />}
                    {saving ? (isKm ? "កំពុងរក្សាទុក..." : "Saving...") : (isKm ? "រក្សាទុក" : "Save")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={async () => {
                      const ok = await handleSave("APPROVED");
                      if (ok) setShowEventForm(false);
                    }}
                    disabled={saving}
                    variant="outline"
                    className="gap-1.5 h-8 px-3 text-[13px] rounded-lg border-emerald-600 text-emerald-700 hover:bg-emerald-600 hover:text-white cursor-pointer font-khmer"
                  >
                    {saving ? <Loading variant="spinner" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    {isKm ? "ដាក់ស្នើ" : "Submit"}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

        </div>

      </div>

      {/* Mandatory Validation Errors Dialog */}
      <ValidationErrorsDialog
        validationErrors={validationErrors}
        onClose={() => setValidationErrors([])}
        onNavigateToField={handleNavigateToField}
        isKm={isKm}
      />

      <Dialog open={!!eventsToDelete?.length} onOpenChange={(open) => !open && setEventsToDelete(null)}>
        <DialogContent className="font-khmer">
          <DialogHeader>
            <DialogTitle>{t("Confirm Deletion")}</DialogTitle>
            <DialogDescription>
              {(eventsToDelete?.length || 0) > 1
                ? isKm
                  ? `តើអ្នកពិតជាចង់លុបព្រឹត្តិការណ៍ ${eventsToDelete?.length} នេះមែនទេ? លុបបានតែព្រឹត្តិការណ៍ដែលមិនទាន់សមកាលកម្ម។`
                  : `Are you sure you want to delete ${eventsToDelete?.length} events? Only unsynced events can be deleted.`
                : t("Are you sure you want to delete this event? Only unsynced events can be deleted.")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setEventsToDelete(null)}
              disabled={deletingEvents}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => eventsToDelete && executeDeleteEvents(eventsToDelete)}
              disabled={deletingEvents}
            >
              {deletingEvents ? <Loading variant="spinner" label={t("Deleting...")} /> : t("Delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
