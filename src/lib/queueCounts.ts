import {
  matchesQueueFilter,
  type QueueFilter,
} from "@/lib/workflow";

export type QueueCounts = Record<QueueFilter, number>;

export const EMPTY_QUEUE_COUNTS: QueueCounts = {
  all: 0,
  mine: 0,
  draft: 0,
  manager: 0,
  nchad: 0,
  rejected: 0,
  synced: 0,
};

const FILTERS: QueueFilter[] = [
  "all",
  "mine",
  "draft",
  "manager",
  "nchad",
  "rejected",
  "synced",
];

export function computeQueueCounts(
  rows: { status?: unknown; isDhis2?: boolean }[],
  roles: string[]
): QueueCounts {
  const counts: QueueCounts = { ...EMPTY_QUEUE_COUNTS };

  for (const row of rows) {
    for (const filter of FILTERS) {
      if (matchesQueueFilter(row.status, filter, roles, !!row.isDhis2)) {
        counts[filter] += 1;
      }
    }
  }

  return counts;
}
