import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { normalizeProgramMetadata } from "@/lib/normalizeProgramMetadata";

const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
const metadataServerCache = new Map<string, { data: any; timestamp: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes cache for metadata

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || !(session.user as any).dhis2Token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type"); // e.g., 'optionSets', 'orgUnits', 'programs'
    const programId = searchParams.get("programId");
    const lang = searchParams.get("lang") || "km";

    const cacheKey = `${type}:${programId || ""}:${lang}`;
    const cached = metadataServerCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(cached.data);
    }

    const headers: any = {
      Authorization: `Basic ${(session.user as any).dhis2Token}`,
    };
    if (lang) {
      headers["Accept-Language"] = lang === "km" ? "km,en;q=0.9" : "en";
    }

    let url = "";

    switch (type) {
      case "optionSets":
        url = `${DHIS2_URL}/api/optionSets?fields=id,displayName,options[id,name,displayName,code]&paging=false&locale=${lang}`;
        break;
      case "orgUnits":
        // First get the user's root org units
        const meRes = await fetch(`${DHIS2_URL}/api/me?fields=organisationUnits[id,name,code,path,level,parent[id]]`, { headers });
        if (!meRes.ok) throw new Error("Failed to fetch user org units");
        const meData = await meRes.json();
        const roots = meData.organisationUnits || [];
        
        // Then fetch all descendants for each root
        const descendantsPromises = roots.filter((r: any) => r.path).map((root: any) => 
          fetch(`${DHIS2_URL}/api/organisationUnits?fields=id,displayName,code,path,level,parent[id]&filter=path:like:${root.path}&paging=false&locale=${lang}`, { headers })
            .then(res => res.json())
            .then(data => data.organisationUnits || [])
        );
        
        const descendantGroups = await Promise.all(descendantsPromises);
        
        // Merge them uniquely by ID
        const orgMap = new Map();
        for (const root of roots) {
          root.name = root.displayName || root.name;
          orgMap.set(root.id, root);
        }
        for (const group of descendantGroups) {
          for (const ou of group as any[]) {
            ou.name = ou.displayName || ou.name;
            orgMap.set(ou.id, ou);
          }
        }
        
        return NextResponse.json({ organisationUnits: Array.from(orgMap.values()) });
      case "programs":
        if (programId) {
          // Include sortOrder + full section DE payloads (same shape as Capture) so stage forms order correctly
          url =
            `${DHIS2_URL}/api/programs/${programId}?fields=` +
            [
              "id,name,displayName,shortName",
              "programTrackedEntityAttributes[displayInList,mandatory,sortOrder,trackedEntityAttribute[id,name,displayName,shortName,valueType,optionSet[id,options[id,code,name,displayName]]]]",
              "programStages[id,name,displayName,sortOrder," +
                "programStageSections[id,name,displayName,description,formName,sortOrder,dataElements[id,name,displayName,shortName,valueType,optionSet[id,options[id,code,name,displayName]]]]," +
                "programStageDataElements[compulsory,displayInReports,sortOrder,dataElement[id,name,displayName,shortName,valueType,optionSet[id,options[id,code,name,displayName]]]]" +
                "]",
              "programRuleVariables[id,name]",
            ].join(",") +
            `&locale=${lang}`;
        } else {
          url = `${DHIS2_URL}/api/programs?fields=id,displayName,organisationUnits[id,path]&filter=programType:eq:WITH_REGISTRATION&paging=false&locale=${lang}`;
        }
        break;
      case "programRules":
        if (!programId) return NextResponse.json({ error: "Missing programId" }, { status: 400 });
        url = `${DHIS2_URL}/api/programRules?fields=id,name,displayName,priority,condition,programStage[id],programRuleActions[id,programRuleActionType,location,data,content,displayContent,dataElement[id],trackedEntityAttribute[id],programStage[id],programStageSection[id],option[id,code,name]]&filter=program.id:eq:${programId}&paging=false`;
        break;
      case "programRuleVariables":
        if (!programId) return NextResponse.json({ error: "Missing programId" }, { status: 400 });
        url = `${DHIS2_URL}/api/programRuleVariables?fields=id,name,displayName,programRuleVariableSourceType,useCodeForOptionSet,program[id],dataElement[id],trackedEntityAttribute[id],programStage[id]&filter=program.id:eq:${programId}&paging=false`;
        break;
      default:
        return NextResponse.json({ error: "Invalid type requested" }, { status: 400 });
    }

    const isProgramDetail = type === "programs" && !!programId;
    const response = await fetch(url, {
      headers,
      // Rules/variables + program detail must stay fresh (section order / HIDESECTION)
      cache:
        type === "programRules" || type === "programRuleVariables" || isProgramDetail
          ? "no-store"
          : undefined,
      next:
        type === "programRules" || type === "programRuleVariables" || isProgramDetail
          ? undefined
          : { revalidate: 3600 },
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`DHIS2 API Error (${response.status}) fetching ${url}:`, errText);
      return NextResponse.json({ error: `DHIS2 API responded with status ${response.status}`, details: errText }, { status: response.status });
    }

    const data = await response.json();

    // Ensure program rule variables expose technical `name` used in #{...} conditions
    if (type === "programRuleVariables" && Array.isArray(data.programRuleVariables)) {
      data.programRuleVariables = data.programRuleVariables.map((v: any) => ({
        ...v,
        name: v.name || v.displayName,
      }));
    } 
    // Normalize displayName to name for frontend compatibility + DHIS2 sortOrder
    if (type === "programs" && Array.isArray(data.programs)) {
      data.programs = data.programs.map((p: any) => ({ ...p, name: p.displayName || p.name }));
    } else if (type === "programs" && data.id) {
      normalizeProgramMetadata(data);
    } else if (type === "optionSets" && Array.isArray(data.optionSets)) {
      data.optionSets = data.optionSets.map((os: any) => ({ ...os, name: os.displayName || os.name }));
    }

    metadataServerCache.set(cacheKey, { data, timestamp: Date.now() });
    return NextResponse.json(data);
  } catch (error) {
    console.error("Metadata Fetch Error:", error);
    return NextResponse.json({ error: "Failed to fetch metadata" }, { status: 500 });
  }
}
