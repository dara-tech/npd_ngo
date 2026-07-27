/** Sort helper — missing sortOrder goes last */
function bySortOrder(a: any, b: any) {
  const sa = Number(a?.sortOrder);
  const sb = Number(b?.sortOrder);
  const na = Number.isFinite(sa) ? sa : 9999;
  const nb = Number.isFinite(sb) ? sb : 9999;
  if (na !== nb) return na - nb;
  return String(a?.id || a?.dataElement?.id || "").localeCompare(
    String(b?.id || b?.dataElement?.id || "")
  );
}

/**
 * Normalize DHIS2 program metadata:
 * - displayName → name
 * - sort stages / sections / stage DEs / TEAs by sortOrder
 * - ensure section DEs that are missing from programStageDataElements are appended
 */
export function normalizeProgramMetadata(data: any) {
  if (!data?.id) return data;

  data.name = data.displayName || data.name;

  if (Array.isArray(data.programTrackedEntityAttributes)) {
    data.programTrackedEntityAttributes = data.programTrackedEntityAttributes
      .slice()
      .sort(bySortOrder)
      .map((pa: any) => {
        if (pa.trackedEntityAttribute) {
          pa.trackedEntityAttribute.name =
            pa.trackedEntityAttribute.name || pa.trackedEntityAttribute.displayName;
          pa.trackedEntityAttribute.shortName =
            pa.trackedEntityAttribute.shortName ||
            pa.trackedEntityAttribute.displayName;
        }
        return pa;
      });
  }

  if (Array.isArray(data.programStages)) {
    data.programStages = data.programStages
      .slice()
      .sort(bySortOrder)
      .map((ps: any) => {
        ps.name = ps.displayName || ps.name;

        // Index PSDEs by DE id
        const psdeByDeId = new Map<string, any>();
        (ps.programStageDataElements || []).forEach((psde: any) => {
          const de = psde?.dataElement;
          if (!de?.id) return;
          de.name = de.name || de.displayName;
          de.shortName = de.shortName || de.displayName;
          psdeByDeId.set(de.id, psde);
        });

        // Sort sections and keep section DE order; pull missing DEs into stage list
        const sections = (ps.programStageSections || [])
          .slice()
          .sort(bySortOrder)
          .map((sec: any) => {
            sec.name = sec.displayName || sec.name;
            const deList = (sec.dataElements || []).map((de: any) => {
              const id = typeof de === "string" ? de : de?.id;
              if (!id) return de;
              // Prefer full DE object from PSDE map when section only has {id}
              const fromStage = psdeByDeId.get(id)?.dataElement;
              if (fromStage) return { ...fromStage, id };
              if (typeof de === "object") {
                return {
                  ...de,
                  id,
                  name: de.name || de.displayName,
                  displayName: de.displayName || de.name,
                };
              }
              return { id };
            });
            return { ...sec, dataElements: deList };
          });

        // Append section-only DEs that were not in programStageDataElements
        let maxOrder = 0;
        (ps.programStageDataElements || []).forEach((psde: any) => {
          const n = Number(psde?.sortOrder);
          if (Number.isFinite(n) && n > maxOrder) maxOrder = n;
        });

        const mergedPsdes = [...(ps.programStageDataElements || [])];
        sections.forEach((sec: any) => {
          (sec.dataElements || []).forEach((de: any) => {
            const id = de?.id;
            if (!id || psdeByDeId.has(id)) return;
            maxOrder += 1;
            const row = {
              compulsory: false,
              displayInReports: false,
              sortOrder: maxOrder,
              dataElement: {
                id,
                name: de.name || de.displayName || id,
                displayName: de.displayName || de.name || id,
                shortName: de.shortName || de.displayName || de.name,
                valueType: de.valueType,
                optionSet: de.optionSet,
              },
            };
            mergedPsdes.push(row);
            psdeByDeId.set(id, row);
          });
        });

        return {
          ...ps,
          programStageSections: sections,
          programStageDataElements: mergedPsdes.slice().sort(bySortOrder),
        };
      });
  }

  return data;
}
