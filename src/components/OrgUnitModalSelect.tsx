"use client";

import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, ChevronRight, Check } from "lucide-react";
import { useOrgUnitTree, OrgUnitNode, OrgUnit, orgUnitLabel } from "@/hooks/useOrgUnitTree";
import { cn } from "@/lib/utils";

interface OrgUnitModalSelectProps {
  orgUnits: OrgUnit[];
  selectedId: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
}

const INDENT_PX = 18;

function OrgNode({
  node,
  selectedId,
  expanded,
  toggle,
  onPick,
  depth = 0,
}: {
  node: OrgUnitNode;
  selectedId: string;
  expanded: Set<string>;
  toggle: (id: string) => void;
  onPick: (id: string) => void;
  depth?: number;
}) {
  const hasChildren = node.children && node.children.length > 0;
  const isExpanded = expanded.has(node.id);
  const isSelected = selectedId === node.id;

  return (
    <div className="select-none">
      <div
        className={cn(
          "group flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors cursor-pointer",
          isSelected ? "bg-primary/10" : "hover:bg-muted/50"
        )}
        style={{ marginLeft: `${depth * INDENT_PX}px` }}
      >
        <div className="flex h-5 w-5 shrink-0 items-center justify-center">
          {hasChildren ? (
            <button
              type="button"
              className="flex h-5 w-5 items-center justify-center rounded-md transition-colors hover:bg-muted text-muted-foreground hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation();
                toggle(node.id);
              }}
            >
              <ChevronRight
                className={cn("h-4 w-4 transition-transform duration-200", isExpanded && "rotate-90")}
              />
            </button>
          ) : (
            <span className="h-1 w-1 rounded-full bg-muted-foreground/30" />
          )}
        </div>

        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => onPick(node.id)}
        >
          <span
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
              isSelected ? "border-primary bg-primary" : "border-muted-foreground/30 bg-background"
            )}
          >
            {isSelected && <Check className="h-3 w-3 text-white" />}
          </span>
          <span
            className={cn(
              "truncate text-sm leading-snug",
              isSelected ? "font-semibold text-foreground" : "font-normal text-muted-foreground group-hover:text-foreground"
            )}
          >
            {orgUnitLabel(node)}
          </span>
        </button>
      </div>

      {hasChildren && isExpanded && (
        <div
          className="border-l border-border"
          style={{ marginLeft: `${depth * INDENT_PX + 10}px` }}
        >
          {node.children.map((child) => (
            <OrgNode
              key={child.id}
              node={child}
              selectedId={selectedId}
              expanded={expanded}
              toggle={toggle}
              onPick={onPick}
              depth={0} // Render relative to the border
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OrgUnitModalSelect({ orgUnits, selectedId, onSelect, disabled }: OrgUnitModalSelectProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(selectedId);
  
  const {
    filteredRoots,
    selectedOrg,
    orgSearch,
    setOrgSearch,
    expanded,
    toggle,
    expandToId,
  } = useOrgUnitTree(orgUnits, selectedId);

  useEffect(() => {
    if (open) {
      setDraft(selectedId);
      expandToId(selectedId);
    } else {
      setOrgSearch("");
    }
  }, [open, selectedId, expandToId, setOrgSearch]);

  const displayLabel = selectedOrg ? orgUnitLabel(selectedOrg) : "Select Organization";

  const handleApply = () => {
    if (draft) {
      onSelect(draft);
    }
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen(true)}
        className={cn(
          "w-full text-left px-3 py-1.5 rounded-lg bg-muted/50 border border-transparent text-sm transition-all truncate font-medium text-foreground",
          disabled 
            ? "opacity-60 cursor-not-allowed pointer-events-none select-none" 
            : "hover:bg-muted focus:bg-background focus:border-border focus:ring-1 focus:ring-ring focus:outline-none cursor-pointer"
        )}
        title={displayLabel}
      >
        {displayLabel}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden flex flex-col max-h-[85vh]">
        <DialogHeader className="p-6 pb-2 glass">
          <DialogTitle className="text-xl font-bold">Select Organization Unit</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Choose an organization unit to begin capturing data.
          </p>
        </DialogHeader>

        <div className="px-6 py-2 border-b border-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Filter sites..."
              value={orgSearch}
              onChange={(e) => setOrgSearch(e.target.value)}
              className="pl-9 bg-background/50"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-2 min-h-[300px]">
          {filteredRoots.length > 0 ? (
            <div className="space-y-0.5">
              {filteredRoots.map((node) => (
                <OrgNode
                  key={node.id}
                  node={node}
                  selectedId={draft}
                  expanded={expanded}
                  toggle={toggle}
                  onPick={setDraft}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <p className="text-muted-foreground text-sm">No organizations match your search.</p>
            </div>
          )}
        </div>

        <div className="p-4 bg-background border-t border-border flex justify-end gap-3 z-10 relative">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handleApply} disabled={!draft}>
            Apply Selection
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
