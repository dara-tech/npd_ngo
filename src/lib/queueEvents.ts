export type QueueChangedPayload = {
  orgUnitId: string;
  programId: string;
  at: number;
  reason?: string;
  submissionId?: string;
  status?: string;
};

export function queueRoom(orgUnitId: string, programId: string) {
  return `queue:${orgUnitId}:${programId}`;
}
