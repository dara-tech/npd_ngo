import type { Server as SocketIOServer } from "socket.io";
import { queueRoom, type QueueChangedPayload } from "@/lib/queueEvents";

export type { QueueChangedPayload };
export { queueRoom };

export function getIO(): SocketIOServer | null {
  return ((globalThis as any).__io as SocketIOServer | undefined) || null;
}

/** Broadcast that queue counts/list should refresh for this org+program. */
export function emitQueueChanged(
  orgUnitId: string | null | undefined,
  programId: string | null | undefined,
  extra?: Partial<QueueChangedPayload>
) {
  if (!orgUnitId || !programId) return;
  const io = getIO();
  if (!io) return;

  const payload: QueueChangedPayload = {
    orgUnitId,
    programId,
    at: Date.now(),
    ...extra,
  };

  io.to(queueRoom(orgUnitId, programId)).emit("queue:changed", payload);
}
