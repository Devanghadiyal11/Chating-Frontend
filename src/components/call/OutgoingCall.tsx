"use client";

import React, { useEffect, useRef } from "react";
import { PhoneOff, Lock, Video, Phone } from "lucide-react";
import { CallMachineState, CallType } from "@/lib/callTypes";

interface OutgoingCallProps {
  receiverName: string;
  callType: CallType;
  callState: CallMachineState;
  localStream: MediaStream | null;
  isVideoOff: boolean;
  onCancel: () => void;
}

export function OutgoingCall({
  receiverName,
  callType,
  callState,
  localStream,
  isVideoOff,
  onCancel,
}: OutgoingCallProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const initial = (receiverName || "P").charAt(0).toUpperCase();

  useEffect(() => {
    if (videoRef.current && localStream && callType === "video") {
      videoRef.current.srcObject = localStream;
      videoRef.current.play().catch(() => {});
    }
  }, [localStream, callType]);

  const statusText =
    callState === "CONNECTING"
      ? "Connecting..."
      : callState === "RINGING"
      ? "Ringing..."
      : "Calling...";

  return (
    <div className="fixed inset-0 z-[100] bg-[var(--bg-root)] text-[var(--text-main)] flex flex-col items-center justify-between py-12 px-6 overflow-hidden">
      {callType === "video" && localStream && !isVideoOff && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover opacity-45 scale-x-[-1]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/45 to-black/85" />

      <div className="relative z-10 flex flex-col items-center gap-2 mt-4">
        <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
          <Lock className="w-3 h-3" />
          <span>End-to-end encrypted</span>
        </div>
        <p className="text-xs text-[var(--text-sub)] mt-1 flex items-center gap-1.5">
          {callType === "video" ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          <span>{callType === "video" ? "Video Call" : "Audio Call"}</span>
        </p>
      </div>

      <div className="relative z-10 flex flex-col items-center gap-4">
        <div className="relative flex items-center justify-center">
          <span className="absolute w-36 h-36 rounded-full bg-[var(--accent-dim)] animate-ping" />
          <div
            className="relative w-24 h-24 rounded-full flex items-center justify-center text-3xl font-extrabold shadow-2xl border-2 border-white/20 text-white"
            style={{ background: "var(--mine-bg)" }}
          >
            {initial}
          </div>
        </div>
        <div className="text-center">
          <h2 className="text-2xl sm:text-3xl font-bold">{receiverName}</h2>
          <p className="text-sm text-[var(--text-sub)] mt-1 animate-pulse">{statusText}</p>
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center gap-2 mb-4">
        <button
          onClick={onCancel}
          className="w-16 h-16 rounded-full bg-[var(--danger)] hover:brightness-110 active:scale-95 transition-all flex items-center justify-center shadow-xl"
          aria-label="Cancel call"
        >
          <PhoneOff className="w-7 h-7 text-white" />
        </button>
        <span className="text-xs text-[var(--text-sub)] font-medium">Cancel</span>
      </div>
    </div>
  );
}
