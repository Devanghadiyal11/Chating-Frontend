"use client";

import { useCallback } from "react";
import { API_BASE, getAuthHeaders } from "@/lib/config";
import { CallSignalEvent, CallSignalType, CallType } from "@/lib/callTypes";

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  {
    urls: [
      "stun:stun.l.google.com:19302",
      "stun:stun1.l.google.com:19302",
      "stun:stun2.l.google.com:19302",
    ],
  },
];

export function useCallSignaling(
  wsRef: React.RefObject<WebSocket | null>,
  sessionTokenRef: React.RefObject<string>,
  currentUserRef: React.RefObject<string>
) {
  const sendSignal = useCallback(
    (
      type: CallSignalType,
      callId: string,
      callType: CallType,
      payload: Record<string, any> = {}
    ): boolean => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }

      const me = (currentUserRef.current || "").trim().toLowerCase();
      const isHim = ["him", "he", "boy", "boyfriend", "hubby"].includes(me);
      const receiver = isHim ? "Her" : "Him";

      const event: CallSignalEvent = {
        type,
        call_id: callId,
        receiver,
        call_type: callType,
        payload,
      };

      ws.send(JSON.stringify(event));
      return true;
    },
    [wsRef, currentUserRef]
  );

  const fetchIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    try {
      const res = await fetch(`${API_BASE}/api/turn-credentials`, {
        method: "GET",
        headers: getAuthHeaders(sessionTokenRef.current),
      });
      if (!res.ok) {
        return DEFAULT_STUN_SERVERS;
      }
      const data = await res.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        return data.iceServers;
      }
    } catch {
      // Fallback to default STUN servers if TURN endpoint is unreachable
    }
    return DEFAULT_STUN_SERVERS;
  }, [sessionTokenRef]);

  return {
    sendSignal,
    fetchIceServers,
  };
}
