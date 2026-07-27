"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import { useSession, signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useCaptureContext } from "@/app/context/CaptureContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OrgUnitModalSelect } from "@/components/OrgUnitModalSelect";
import { Loading } from "@/components/ui/loading";
import Link from "next/link";
import { ChevronDown, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/app/context/LanguageContext";
import { LanguageFlag } from "@/components/ui/LanguageFlag";
import { getUserRoleDisplay } from "@/lib/workflow";
import { NotificationCenter } from "@/components/NotificationCenter";

interface OrgUnit {
  id: string;
  name: string;
  path: string;
}

interface Program {
  id: string;
  name: string;
  organisationUnits?: { id: string }[];
}

function Dhis2LogoIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8.05655 23.9707L6.86383 24.7066C5.64458 25.4588 5.58843 27.2114 6.75703 28.0401L22.8484 39.4514C23.5388 39.941 24.4626 39.943 25.1551 39.4565L41.3962 28.0455C42.5744 27.2177 42.5181 25.4536 41.2895 24.7026L39.8479 23.8214L38.0784 25.0838L40.2464 26.409L24.0054 37.82L7.91396 26.4087L9.84309 25.2185L8.05655 23.9707ZM33.4418 22.2497L24.0049 16.4814L14.4796 22.358L12.693 21.1102L22.9547 14.7793C23.596 14.3837 24.4051 14.382 25.0479 14.7749L35.2113 20.9873L33.4418 22.2497Z"
        fill="currentColor"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M24.0048 9.48139L7.91391 19.4087L24.0053 30.82L40.2464 19.4091L24.0048 9.48139ZM6.86378 17.7066C5.64453 18.4588 5.58838 20.2114 6.75698 21.0401L22.8484 32.4514C23.5388 32.941 24.4626 32.943 25.1551 32.4565L41.3961 21.0455C42.5744 20.2177 42.518 18.4536 41.2894 17.7026L25.0479 7.77494C24.4051 7.38199 23.5959 7.38367 22.9547 7.77927L6.86378 17.7066Z"
        fill="currentColor"
      />
    </svg>
  );
}

export default function CaptureHeader() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const { orgUnitId, setOrgUnitId, programId, setProgramId } = useCaptureContext();
  const { language, setLanguage, t } = useLanguage();

  const [orgUnits, setOrgUnits] = useState<OrgUnit[]>([]);
  const [allPrograms, setAllPrograms] = useState<Program[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const isFormActive =
    pathname.startsWith("/submissions/new") ||
    pathname.startsWith("/submissions/edit") ||
    (pathname.startsWith("/submissions/") && pathname !== "/submissions");

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Fetch metadata on load
  useEffect(() => {
    async function loadMetadata() {
      try {
        const [orgRes, progRes] = await Promise.all([
          fetch(`/api/metadata?type=orgUnits&lang=${language}`),
          fetch(`/api/metadata?type=programs&lang=${language}`),
        ]);

        if (orgRes.ok && progRes.ok) {
          const orgData = await orgRes.json();
          const progData = await progRes.json();

          const fetchedOrgs = orgData.organisationUnits || [];
          const fetchedProgs = progData.programs || [];

          setOrgUnits(fetchedOrgs);
          setAllPrograms(fetchedProgs);

          if (!orgUnitId && fetchedOrgs.length > 0) {
            setOrgUnitId(fetchedOrgs[0].id);
          }

          if (!programId && fetchedProgs.length > 0) {
            setProgramId(fetchedProgs[0].id);
          }
        }
      } catch (error) {
        console.error("Failed to fetch header metadata:", error);
      } finally {
        setIsLoading(false);
      }
    }

    loadMetadata();
  }, [language]);

  const availablePrograms = useMemo(() => {
    if (!orgUnitId) return allPrograms;
    return allPrograms.filter((p) => {
      if (!p.organisationUnits || p.organisationUnits.length === 0) return true;
      return p.organisationUnits.some((ou) => ou.id === orgUnitId);
    });
  }, [allPrograms, orgUnitId]);

  useEffect(() => {
    if (orgUnitId && availablePrograms.length > 0) {
      const isCurrentAvailable = availablePrograms.some((p) => p.id === programId);
      if (!isCurrentAvailable) {
        setProgramId(availablePrograms[0].id);
      }
    }
  }, [orgUnitId, availablePrograms, programId, setProgramId]);

  const initials = session?.user?.name
    ? session.user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .substring(0, 2)
        .toUpperCase()
    : "U";

  const userRoles = (session?.user as any)?.roles || [];
  const userRoleDisplay = getUserRoleDisplay(userRoles, language === "km");

  return (
    <header className="z-50 w-full shrink-0 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 sm:px-4 lg:flex-nowrap lg:px-6">
        
        {/* Logo */}
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 py-1 focus:outline-none"
        >
          <Dhis2LogoIcon className="h-6 w-6 shrink-0 text-primary" />
          <div className="flex items-center gap-1 font-sans">
            <span className="text-sm font-bold tracking-tight text-foreground">NPD</span>
            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-primary uppercase">
              NGO
            </span>
          </div>
        </Link>

        {/* Single Mounted User Controls (Placed right after Logo on mobile/tablet via order, or on far right on desktop) */}
        <div className="order-2 flex shrink-0 items-center gap-1.5 lg:order-3 sm:gap-2">
          <button
            type="button"
            onClick={() => setLanguage(language === "en" ? "km" : "en")}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-lg hover:bg-muted/50 transition-colors"
            title={language === "en" ? "Switch to Khmer" : "Switch to English"}
            aria-label={language === "en" ? "Switch to Khmer" : "Switch to English"}
          >
            <LanguageFlag
              code={language === "km" ? "km" : "en"}
              className="h-4 w-5 shrink-0"
            />
          </button>

          {/* EXACTLY ONE NotificationCenter instance mounted in React DOM tree */}
          <NotificationCenter />

          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className="group flex h-[34px] items-center gap-2 rounded-lg px-1.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-ring sm:px-2"
              aria-label="User menu"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary transition-colors group-hover:bg-primary/20">
                {initials}
              </div>
              <span className="hidden items-center gap-1.5 md:flex">
                <span className="flex flex-col text-left">
                  <span className="max-w-[7rem] truncate text-[12px] font-semibold leading-tight text-foreground lg:max-w-[10rem]">
                    {session?.user?.name || "User"}
                  </span>
                  <span className="truncate text-[10px] font-medium leading-tight text-primary font-khmer">
                    {userRoleDisplay}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
                    isUserMenuOpen && "rotate-180"
                  )}
                />
              </span>
            </button>

            {isUserMenuOpen && (
              <div className="absolute right-0 z-50 mt-2 w-52 overflow-hidden rounded-xl border border-border bg-popover shadow-lg animate-in fade-in slide-in-from-top-2">
                <div className="border-b border-border bg-muted/20 px-3.5 py-2.5">
                  <p className="truncate text-xs font-bold text-foreground font-khmer">{session?.user?.name || "User"}</p>
                  <div className="mt-1 inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary font-khmer">
                    {userRoleDisplay}
                  </div>
                </div>
                <div className="p-1">
                  <button
                    type="button"
                    onClick={() => signOut({ callbackUrl: "/login" })}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Center Selects (Order-3 / full width on mobile, Order-2 / flex-1 on desktop) */}
        <div className="order-3 w-full min-w-0 basis-full lg:order-2 lg:flex-1 lg:basis-auto lg:max-w-2xl">
          {isLoading ? (
            <Loading variant="inline" label={t("Loading...")} />
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="min-w-0">
                <OrgUnitModalSelect
                  orgUnits={orgUnits}
                  selectedId={orgUnitId}
                  onSelect={setOrgUnitId}
                  disabled={isFormActive}
                />
              </div>
              <div className="min-w-0">
                <Select
                  value={programId}
                  onValueChange={(val) => setProgramId(val || "")}
                  disabled={isFormActive || !orgUnitId || availablePrograms.length === 0}
                >
                  <SelectTrigger
                    className={cn(
                      "h-[34px] w-full rounded-lg border-transparent bg-muted/50 px-3 py-1.5 text-[13px] font-medium text-foreground shadow-none",
                      isFormActive
                        ? "cursor-not-allowed pointer-events-none select-none opacity-60"
                        : "hover:bg-muted focus:border-border focus:bg-background"
                    )}
                  >
                    <SelectValue placeholder={!orgUnitId ? "Select Org Unit first" : "Select Program"}>
                      {programId
                        ? allPrograms.find((p) => p.id === programId)?.name || "Loading..."
                        : undefined}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {availablePrograms.map((prog) => (
                      <SelectItem key={prog.id} value={prog.id} className="text-[13px]">
                        {prog.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </div>

      </div>
    </header>
  );
}
