"use client";

import React, { useState } from "react";
import { Phone, PhoneOff, Video, Lock, MessageSquare, X } from "lucide-react";
import { CallType } from "@/lib/callTypes";

interface IncomingCallProps {
  callerName: string;
  callType: CallType;
  onAccept: () => void;
  onReject: (quickReply?: string) => void;
}

const QUICK_REPLIES = [
  "Can't talk right now, text me! 💬",
  "I'll call you right back 💕",
  "Busy for a few minutes 🙏",
];

export function IncomingCall({ callerName, callType, onAccept, onReject }: IncomingCallProps) {
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const initial = (callerName || "P").charAt(0).toUpperCase();

  return (
    <div className="fixed inset-0 z-[100] bg-[var(--bg-root)]/95 backdrop-blur-xl flex flex-col items-center justify-between py-12 px-6 text-[var(--text-main)]">
      <div className="flex flex-col items-center gap-2 mt-4">
        <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
          <Lock className="w-3 h-3" />
          <span>End-to-end encrypted</span>
        </div>
        <p className="text-sm text-[var(--text-sub)] mt-2 font-medium tracking-wide">
          {callType === "video" ? "Incoming Video Call" : "Incoming Audio Call"}
        </p>
      </div>

      <div className="flex flex-col items-center gap-5">
        <div className="relative flex items-center justify-center">
          <span className="absolute w-40 h-40 rounded-full bg-[var(--accent-dim)] animate-ping" />
          <span className="absolute w-32 h-32 rounded-full bg-[var(--accent-dim)] animate-pulse" />
          <div
            className="relative w-28 h-28 rounded-full flex items-center justify-center text-4xl font-extrabold shadow-2xl border-2 border-white/20 text-white"
            style={{ background: "var(--mine-bg)" }}
          >
            {initial}
          </div>
        </div>
        <div className="text-center">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">{callerName}</h2>
          <p className="text-sm text-[var(--text-sub)] mt-1 flex items-center justify-center gap-1.5">
            {callType === "video" ? (
              <Video className="w-4 h-4 text-emerald-400" />
            ) : (
              <Phone className="w-4 h-4 text-emerald-400" />
            )}
            <span>{callType === "video" ? "Our Sweet Space Video" : "Our Sweet Space Audio"}</span>
          </p>
        </div>
      </div>

      <div className="w-full max-w-sm flex flex-col items-center gap-5 mb-4">
        {showQuickReplies && (
          <div className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-2 flex flex-col gap-1 shadow-2xl">
            <div className="flex items-center justify-between px-2 py-1 text-xs text-[var(--text-sub)]">
              <span>Reject with message</span>
              <button onClick={() => setShowQuickReplies(false)} className="hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {QUICK_REPLIES.map((msg) => (
              <button
                key={msg}
                onClick={() => onReject(msg)}
                className="text-left text-xs sm:text-sm px-3 py-2.5 rounded-xl hover:bg-[var(--accent-dim)] transition-colors"
              >
                {msg}
              </button>
            ))}
          </div>
        )}

        <div className="w-full flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => onReject()}
            className="flex-1 max-w-[150px] h-13 rounded-full bg-[var(--danger)] hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg text-white font-semibold text-sm cursor-pointer"
            aria-label="Cancel call"
          >
            <PhoneOff className="w-5 h-5" />
            <span>Cancel</span>
          </button>

          <button
            type="button"
            onClick={() => setShowQuickReplies((v) => !v)}
            className="w-12 h-12 shrink-0 rounded-full bg-[var(--bg-card)] hover:bg-[var(--accent-dim)] active:scale-95 transition-all flex items-center justify-center border border-[var(--border)] cursor-pointer"
            aria-label="Decline with message"
            title="Decline with message"
          >
            <MessageSquare className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onAccept}
            className="flex-1 max-w-[150px] h-13 rounded-full bg-emerald-500 hover:bg-emerald-400 active:scale-95 transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/35 text-white font-semibold text-sm cursor-pointer"
            aria-label="Accept call"
          >
            {callType === "video" ? (
              <Video className="w-5 h-5" />
            ) : (
              <Phone className="w-5 h-5" />
            )}
            <span>Accept</span>
          </button>
        </div>
      </div>
    </div>
  );
}
