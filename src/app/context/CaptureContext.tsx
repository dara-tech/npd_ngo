"use client";

import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";

interface CaptureContextType {
  orgUnitId: string;
  setOrgUnitId: (id: string) => void;
  programId: string;
  setProgramId: (id: string) => void;
  isReady: boolean;
}

const CaptureContext = createContext<CaptureContextType | undefined>(undefined);

export function CaptureProvider({ children }: { children: ReactNode }) {
  const [orgUnitId, setOrgUnitState] = useState<string>("");
  const [programId, setProgramState] = useState<string>("");
  const [isReady, setIsReady] = useState(false);

  // Initialize from localStorage
  useEffect(() => {
    const savedOrg = localStorage.getItem("dhis2_ngo_orgUnitId");
    const savedProgram = localStorage.getItem("dhis2_ngo_programId");
    
    if (savedOrg) setOrgUnitState(savedOrg);
    if (savedProgram) setProgramState(savedProgram);
    
    setIsReady(true);
  }, []);

  const setOrgUnitId = (id: string) => {
    setOrgUnitState(id);
    localStorage.setItem("dhis2_ngo_orgUnitId", id);
  };

  const setProgramId = (id: string) => {
    setProgramState(id);
    localStorage.setItem("dhis2_ngo_programId", id);
  };

  return (
    <CaptureContext.Provider value={{ orgUnitId, setOrgUnitId, programId, setProgramId, isReady }}>
      {children}
    </CaptureContext.Provider>
  );
}

export function useCaptureContext() {
  const context = useContext(CaptureContext);
  if (context === undefined) {
    throw new Error("useCaptureContext must be used within a CaptureProvider");
  }
  return context;
}
