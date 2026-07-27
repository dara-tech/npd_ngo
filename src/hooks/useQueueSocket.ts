"use client";

import { useEffect, useRef } from "react";
import { io, type Socket } from "socket.io-client";
import { queueRoom, type QueueChangedPayload } from "@/lib/queueEvents";

let sharedSocket: Socket | null = null;

function getSocket() {
  if (typeof window === "undefined") return null;
  if (!sharedSocket) {
    sharedSocket = io({
      path: "/api/socketio",
      transports: ["websocket", "polling"],
      autoConnect: true,
    });
  }
  return sharedSocket;
}

/**
 * Join org+program room and call onChange when the queue updates.
 */
export function useQueueSocket(
  orgUnitId: string | undefined,
  programId: string | undefined,
  onChange: (payload: QueueChangedPayload) => void
) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!orgUnitId || !programId) return;

    const socket = getSocket();
    if (!socket) return;

    const room = queueRoom(orgUnitId, programId);

    const join = () => socket.emit("queue:join", room);
    if (socket.connected) join();
    else socket.on("connect", join);

    const handler = (payload: QueueChangedPayload) => {
      if (payload.orgUnitId !== orgUnitId || payload.programId !== programId) return;
      onChangeRef.current(payload);
    };

    socket.on("queue:changed", handler);

    return () => {
      socket.off("queue:changed", handler);
      socket.off("connect", join);
      socket.emit("queue:leave", room);
    };
  }, [orgUnitId, programId]);
}
