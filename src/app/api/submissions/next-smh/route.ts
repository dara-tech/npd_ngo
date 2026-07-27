import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

const DHIS2_URL = process.env.NEXT_PUBLIC_DHIS2_URL || "http://localhost:8080";
const SMH_NAME_NEEDLES = ["លេខកូដ smh", "លេខកូដsmh", "smh code", "smh id", "ស.អ.ម", "ស អ ម"];

/** In-memory max SMH so New Record gets a code instantly */
const smhCache = new Map<string, { maxNumber: number; prefix: string; at: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const refreshing = new Set<string>();

function isSmhAttribute(attr: any): boolean {
  const text = `${attr?.name || ""} ${attr?.displayName || ""} ${attr?.shortName || ""}`.toLowerCase();
  if (!text.trim()) return false;
  return SMH_NAME_NEEDLES.some((n) => text.includes(n)) || /(^|[^a-z])smh([^a-z]|$)/i.test(text);
}

function extractSmhParts(val: string): { prefix: string; number: number } | null {
  if (typeof val !== "string") return null;
  const match = val.trim().match(/^SMH([A-Za-z0-9]+?)[-_\s]+(\d{3,})$/i);
  if (!match) return null;
  const number = parseInt(match[2], 10);
  if (isNaN(number)) return null;
  return { prefix: match[1] || "9999", number };
}

function peekNextSmh(maxNumber: number, prefix: string) {
  const nextNumber = maxNumber > 0 ? maxNumber + 1 : 1;
  return {
    nextSmh: `SMH${prefix}-${String(nextNumber).padStart(6, "0")}`,
    nextNumber,
    maxNumber,
    prefix,
  };
}

async function scanLocalDb(smhAttributeId: string | null): Promise<{ maxNumber: number; prefix: string }> {
  let maxNumber = 0;
  let prefix = "9999";
  try {
    const [rows] = await db.query("SELECT data FROM submissions");
    for (const sub of rows as any[]) {
      if (!sub.data) continue;
      try {
        const data = typeof sub.data === "string" ? JSON.parse(sub.data) : sub.data;
        const values =
          smhAttributeId && data[smhAttributeId] != null
            ? [data[smhAttributeId]]
            : Object.values(data);
        for (const val of values) {
          if (typeof val !== "string" || !/^SMH/i.test(val)) continue;
          const parts = extractSmhParts(val);
          if (!parts) continue;
          if (parts.prefix) prefix = parts.prefix;
          if (parts.number > maxNumber) maxNumber = parts.number;
        }
      } catch (e) {}
    }
  } catch (dbErr) {
    console.error("DB query error in next-smh:", dbErr);
  }
  return { maxNumber, prefix };
}

async function resolveSmhAttributeId(
  headers: Record<string, string>,
  programId: string
): Promise<string | null> {
  if (!programId) return null;
  try {
    const progRes = await fetch(
      `${DHIS2_URL}/api/programs/${programId}?fields=programTrackedEntityAttributes[trackedEntityAttribute[id,name,displayName,shortName]]`,
      { headers, cache: "no-store" }
    );
    if (!progRes.ok) return null;
    const progData = await progRes.json();
    const attrs =
      progData.programTrackedEntityAttributes?.map((pa: any) => pa.trackedEntityAttribute) || [];
    return attrs.find(isSmhAttribute)?.id || null;
  } catch (e) {
    console.error("Failed to resolve SMH attribute from program:", e);
    return null;
  }
}

/** Background: refresh cache from DHIS2 (does not block the HTTP response) */
async function refreshFromDhis2(
  cacheKey: string,
  programId: string,
  headers: Record<string, string>,
  smhAttributeId: string | null,
  seedMax: number,
  seedPrefix: string
) {
  if (refreshing.has(cacheKey)) return;
  refreshing.add(cacheKey);
  try {
    let maxNumber = seedMax;
    let prefix = seedPrefix;
    const pageSize = 500;
    let page = 1;
    let totalPages = 1;
    const maxPages = 30;

    while (page <= totalPages && page <= maxPages) {
      const params = new URLSearchParams({
        pageSize: String(pageSize),
        page: String(page),
        totalPages: "true",
        ouMode: "ACCESSIBLE",
        order: "createdAt:desc",
        fields: "attributes[attribute,value]",
      });
      if (programId) params.set("program", programId);
      if (smhAttributeId) params.append("filter", `${smhAttributeId}:LIKE:SMH`);

      const dhisRes = await fetch(
        `${DHIS2_URL}/api/tracker/trackedEntities?${params.toString()}`,
        { headers, cache: "no-store" }
      );
      if (!dhisRes.ok) break;

      const dhisData = await dhisRes.json();
      const instances = dhisData.instances || dhisData.trackedEntities || [];
      const pager = dhisData.pager || {};
      totalPages = pager.pageCount || (instances.length < pageSize ? page : page + 1);

      let raised = false;
      for (const tei of instances) {
        for (const attr of tei.attributes || []) {
          if (smhAttributeId && attr.attribute && attr.attribute !== smhAttributeId) continue;
          const parts = extractSmhParts(attr.value);
          if (!parts) continue;
          if (parts.prefix) prefix = parts.prefix;
          if (parts.number > maxNumber) {
            maxNumber = parts.number;
            raised = true;
          }
        }
      }

      if (page >= 2 && !raised && maxNumber > 0) break;
      if (instances.length === 0) break;
      page += 1;
    }

    const existing = smhCache.get(cacheKey);
    // Keep allocated numbers ahead of discovered max
    const keepMax = Math.max(maxNumber, existing?.maxNumber ?? 0);
    smhCache.set(cacheKey, {
      maxNumber: keepMax,
      prefix,
      at: Date.now(),
    });
  } catch (e) {
    console.error("Background DHIS2 SMH refresh failed:", e);
  } finally {
    refreshing.delete(cacheKey);
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const programId = searchParams.get("programId") || "";
    const orgUnitId = searchParams.get("orgUnitId") || "";
    let orgUnitCode = searchParams.get("orgUnitCode") || "";
    const cacheKey = `${programId}:${orgUnitId || orgUnitCode || "_all"}`;

    const session = await getServerSession(authOptions);
    const dhis2Token = (session?.user as any)?.dhis2Token;
    const headers = dhis2Token ? { Authorization: `Basic ${dhis2Token}` } : null;

    if (headers && orgUnitId && !orgUnitCode) {
      try {
        const ouRes = await fetch(`${DHIS2_URL}/api/organisationUnits/${orgUnitId}?fields=code`, { headers, cache: "no-store" });
        if (ouRes.ok) {
          const ouData = await ouRes.json();
          if (ouData.code) orgUnitCode = String(ouData.code).trim();
        }
      } catch (e) {}
    }

    const effectivePrefix = orgUnitCode ? orgUnitCode.trim() : "9999";

    // 1) Instant path: memory cache
    const cached = smhCache.get(cacheKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      const allocated = peekNextSmh(cached.maxNumber, effectivePrefix);
      return NextResponse.json({
        ...allocated,
        smhAttributeId: null,
        programId: programId || null,
        orgUnitCode: effectivePrefix,
        source: "cache",
      });
    }

    // 2) Fast path: local DB only (usually <100ms), then allocate
    let smhAttributeId: string | null = null;
    if (headers && programId) {
      smhAttributeId = await Promise.race([
        resolveSmhAttributeId(headers, programId),
        new Promise<null>((r) => setTimeout(() => r(null), 800)),
      ]);
    }

    const local = await scanLocalDb(smhAttributeId);
    const maxVal = Math.max(local.maxNumber, cached?.maxNumber || 0);
    const allocated = peekNextSmh(maxVal, effectivePrefix);

    // 3) Warm cache from DHIS2 in background (do not block the form)
    if (headers) {
      void refreshFromDhis2(
        cacheKey,
        programId,
        headers,
        smhAttributeId,
        local.maxNumber,
        effectivePrefix
      );
    }

    return NextResponse.json({
      ...allocated,
      smhAttributeId,
      programId: programId || null,
      orgUnitCode: effectivePrefix,
      source: "local",
    });
  } catch (error) {
    console.error("Failed to generate next SMH code:", error);
    return NextResponse.json({ nextSmh: "SMH9999-000001", source: "fallback" });
  }
}
