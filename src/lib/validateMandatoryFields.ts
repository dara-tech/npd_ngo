export type MissingFieldInfo = {
  id: string;
  name: string;
  tab: string;
};

export function isEmptyValue(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === "boolean") return false;
  if (typeof val === "number") return Number.isNaN(val);
  return String(val).trim() === "";
}

/** DHIS2 may send boolean, "true"/"false", 1/0, or mixed casing */
export function isTruthyMandatoryFlag(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value == null) return false;
  const s = String(value).trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes";
}

export function isFieldMandatory(
  flags: { mandatory?: unknown; compulsory?: unknown } | null | undefined,
  fieldId: string | undefined,
  ruleMandatoryIds?: Set<string> | null
): boolean {
  if (fieldId && ruleMandatoryIds?.has(fieldId)) return true;
  if (!flags) return false;
  return (
    isTruthyMandatoryFlag(flags.mandatory) ||
    isTruthyMandatoryFlag(flags.compulsory)
  );
}

export type ValidateMandatoryOptions = {
  metadata: any;
  formData: Record<string, any>;
  /** Program-rule ASSIGN values count as filled */
  assignedValues?: Record<string, any>;
  activeTab: string;
  /** draft = profile + current stage; submit = profile + all stages */
  mode: "draft" | "submit";
  mandatoryFieldIds?: Set<string> | null;
  isFieldHidden?: (fieldId: string, fieldObj?: any) => boolean;
  /**
   * Fields as rendered on the form (already have mandatory/compulsory copied).
   * Prefer these so UI asterisks match validation.
   */
  profileFields?: any[] | null;
  /** Current stage DEs as rendered (events array) */
  stageFields?: any[] | null;
};

function resolveValue(
  fieldId: string,
  formData: Record<string, any>,
  assignedValues?: Record<string, any>
) {
  if (assignedValues && assignedValues[fieldId] !== undefined) {
    return assignedValues[fieldId];
  }
  return formData[fieldId];
}

function pushMissingFromFields(
  fields: any[],
  tab: string,
  formData: Record<string, any>,
  assignedValues: Record<string, any> | undefined,
  ruleMandatoryIds: Set<string> | null | undefined,
  hidden: (fieldId: string, fieldObj?: any) => boolean,
  missing: MissingFieldInfo[]
) {
  for (const field of fields) {
    const id = field?.id;
    if (!id) continue;
    try {
      if (hidden(id, field)) continue;
    } catch {
      // If hide-check throws, still require the field
    }
    if (!isFieldMandatory(field, id, ruleMandatoryIds)) continue;
    const val = resolveValue(id, formData, assignedValues);
    if (isEmptyValue(val)) {
      missing.push({
        id,
        name: field.displayName || field.name || id,
        tab,
      });
    }
  }
}

/**
 * Collect visible mandatory TEAs / stage DEs that are empty.
 * Prefers rendered `profileFields` / `stageFields` (same flags as UI asterisks).
 */
export function collectMissingMandatoryFields(
  options: ValidateMandatoryOptions
): MissingFieldInfo[] {
  const {
    metadata,
    formData,
    assignedValues,
    activeTab,
    mode,
    mandatoryFieldIds,
    isFieldHidden,
    profileFields,
    stageFields,
  } = options;

  const missing: MissingFieldInfo[] = [];
  const hidden = isFieldHidden || (() => false);

  // —— Profile: always required on Save and Submit (enrollment data) ——
  if (Array.isArray(profileFields) && profileFields.length > 0) {
    pushMissingFromFields(
      profileFields,
      "profile",
      formData,
      assignedValues,
      mandatoryFieldIds,
      hidden,
      missing
    );
  } else {
    const pteas = metadata?.programTrackedEntityAttributes || [];
    for (const pa of pteas) {
      const attr = pa?.trackedEntityAttribute || pa;
      const attrId = attr?.id || pa?.id;
      if (!attrId) continue;
      try {
        if (hidden(attrId, attr)) continue;
      } catch {
        /* still validate */
      }

      const mandatory = isFieldMandatory(
        {
          mandatory: pa?.mandatory ?? attr?.mandatory,
          compulsory: pa?.compulsory ?? attr?.compulsory,
        },
        attrId,
        mandatoryFieldIds
      );
      if (!mandatory) continue;

      if (isEmptyValue(resolveValue(attrId, formData, assignedValues))) {
        missing.push({
          id: attrId,
          name: attr?.displayName || attr?.name || pa?.displayName || pa?.name || attrId,
          tab: "profile",
        });
      }
    }
  }

  // —— Stages ——
  if (mode === "submit") {
    const stages = metadata?.programStages || [];
    for (const ps of stages) {
      const psdes = ps.programStageDataElements || [];
      const fields = psdes.map((psde: any) => {
        const de = psde?.dataElement || {};
        return {
          ...de,
          id: de?.id || psde?.id,
          mandatory: psde?.mandatory ?? de?.mandatory,
          compulsory: psde?.compulsory ?? de?.compulsory,
          displayName: de?.displayName || de?.name,
          name: de?.name || de?.displayName,
        };
      });
      pushMissingFromFields(
        fields,
        ps.id || activeTab,
        formData,
        assignedValues,
        mandatoryFieldIds,
        hidden,
        missing
      );
    }
  } else if (activeTab && activeTab !== "profile") {
    // Draft on a stage tab: current stage only
    if (Array.isArray(stageFields) && stageFields.length > 0) {
      pushMissingFromFields(
        stageFields,
        activeTab,
        formData,
        assignedValues,
        mandatoryFieldIds,
        hidden,
        missing
      );
    } else {
      const ps =
        (metadata?.programStages || []).find((s: any) => s.id === activeTab) ||
        null;
      const psdes = ps?.programStageDataElements || [];
      for (const psde of psdes) {
        const de = psde?.dataElement || psde;
        const deId = de?.id || psde?.id;
        if (!deId) continue;
        try {
          if (hidden(deId, de)) continue;
        } catch {
          /* still validate */
        }
        const mandatory = isFieldMandatory(
          {
            mandatory: psde?.mandatory ?? de?.mandatory,
            compulsory: psde?.compulsory ?? de?.compulsory,
          },
          deId,
          mandatoryFieldIds
        );
        if (!mandatory) continue;
        if (isEmptyValue(resolveValue(deId, formData, assignedValues))) {
          missing.push({
            id: deId,
            name: de?.displayName || de?.name || deId,
            tab: activeTab,
          });
        }
      }
    }
  }

  const unique = new Map<string, MissingFieldInfo>();
  missing.forEach((m) => unique.set(m.id, m));
  return Array.from(unique.values());
}
