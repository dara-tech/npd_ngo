import React, { useMemo, useState, useCallback } from 'react';

export interface OrgUnit {
  id: string;
  name: string;
  path?: string;
  parent?: { id: string };
}

export interface OrgUnitNode extends OrgUnit {
  children: OrgUnitNode[];
}

export const orgUnitLabel = (ou?: OrgUnit | null) => {
  return (ou?.name && String(ou.name).trim()) || '';
};

export const buildTree = (orgUnits: OrgUnit[]): OrgUnitNode[] => {
  const map = new Map<string, OrgUnitNode>();
  
  for (const ou of orgUnits) {
    map.set(ou.id, { ...ou, children: [] });
  }
  
  const roots: OrgUnitNode[] = [];
  
  for (const ou of orgUnits) {
    const node = map.get(ou.id)!;
    
    // In DHIS2, path looks like /parent_id/child_id
    // Wait, the API we hit returns `path` not `parent`.
    // Let's deduce parent from path if parent is missing
    let parentId = ou.parent?.id;
    if (!parentId && ou.path) {
      const parts = ou.path.split('/').filter(Boolean);
      if (parts.length > 1) {
        // The last part is itself, the second to last is the parent
        parentId = parts[parts.length - 2];
      }
    }
    
    if (parentId && map.has(parentId)) {
      map.get(parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots.sort((a, b) => orgUnitLabel(a).localeCompare(orgUnitLabel(b)));
};

export const getAncestorIds = (orgUnits: OrgUnit[], targetId: string): string[] => {
  if (!targetId) return [];
  const byId = new Map(orgUnits.map((ou) => [ou.id, ou]));
  const ancestors: string[] = [];
  
  let current = byId.get(targetId);
  while (current) {
    let parentId = current.parent?.id;
    if (!parentId && current.path) {
      const parts = current.path.split('/').filter(Boolean);
      if (parts.length > 1) {
        parentId = parts[parts.length - 2];
      }
    }
    
    if (parentId && byId.has(parentId)) {
      ancestors.push(parentId);
      current = byId.get(parentId);
    } else {
      break;
    }
  }
  return ancestors;
};

export const filterTree = (nodes: OrgUnitNode[], query: string): OrgUnitNode[] => {
  if (!query) {
    return nodes;
  }
  const lower = query.toLowerCase();
  const next: OrgUnitNode[] = [];
  
  for (const node of nodes) {
    const childMatches = filterTree(node.children || [], query);
    const label = orgUnitLabel(node).toLowerCase();
    const selfMatch = label.includes(lower);
    if (selfMatch || childMatches.length > 0) {
      next.push({ ...node, children: childMatches });
    }
  }
  return next;
};

export const findById = (nodes: OrgUnitNode[], id: string): OrgUnitNode | null => {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findById(node.children || [], id);
    if (child) return child;
  }
  return null;
};

export const useOrgUnitTree = (orgUnits: OrgUnit[], selectedId: string) => {
  const [orgSearch, setOrgSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const treeRoots = useMemo(() => buildTree(orgUnits), [orgUnits]);
  const filteredRoots = useMemo(() => filterTree(treeRoots, orgSearch), [treeRoots, orgSearch]);
  const selectedOrg = useMemo(() => findById(treeRoots, selectedId), [treeRoots, selectedId]);

  const toggle = React.useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const expandToId = React.useCallback((id: string) => {
    setExpanded(new Set(getAncestorIds(orgUnits, id)));
  }, [orgUnits]);

  return {
    treeRoots,
    filteredRoots,
    selectedOrg,
    orgSearch,
    setOrgSearch,
    expanded,
    toggle,
    expandToId,
  };
};
