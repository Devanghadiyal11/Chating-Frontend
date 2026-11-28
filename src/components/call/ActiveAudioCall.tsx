"use client";

import React, { useEffect, useRef } from "react";
import { Lock, Minimize2, MicOff } from "lucide-react";
import {
  AudioOutputDevice,
  ConnectionStatusLabel,
  formatCallDuration,
} from "@/lib/callTypes";
import { CallControls } from "@/components/call/CallControls";

interface ActiveAudioCallProps {
  partnerName: string;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  partnerMuted: boolean;
  callDurationSec: number;
  connectionLabel: ConnectionStatusLabel;
  audioOutputs: AudioOutputDevice[];
  selectedAudioOutputId: string;
  supportsAudioOutputSelection: boolean;
  onSelectAudioOutput: (deviceId: string) => void;
  onToggleMute: () => void;
  onMinimize: () => void;
  onEndCall: () => void;
}

export function ActiveAudioCall({
  partnerName,
  remoteStream,
  isMuted,
  partnerMuted,
  callDurationSec,
  connectionLabel,
  audioOutputs,
  selectedAudioOutputId,
  supportsAudioOutputSelection,
  onSelectAudioOutput,
  onToggleMute,
  onMinimize,
  onEndCall,
}: ActiveAudioCallProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const initial = (partnerName || "P").charAt(0).toUpperCase();

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.srcObject = remoteStream;
    el.play().catch(() => {});
  }, [remoteStream]);

  useEffect(() => {
    const el = audioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || !supportsAudioOutputSelection || typeof el.setSinkId !== "function") return;
    el.setSinkId(selectedAudioOutputId).catch(() => {});
  }, [selectedAudioOutputId, supportsAudioOutputSelection]);

  return (
    <div className="fixed inset-0 z-[100] bg-[var(--bg-root)] text-[var(--text-main)] flex flex-col items-center justify-between py-8 px-6">
      <audio ref={audioRef} autoPlay playsInline className="sr-only" />

      {/* Top Bar */}
      <div className="w-full max-w-lg flex items-center justify-between">
        <button
          onClick={onMinimize}
          className="w-10 h-10 rounded-full bg-[var(--bg-card)] border border-[var(--border)] flex items-center justify-center hover:border-[var(--accent)] transition-colors"
          title="Minimize call"
          aria-label="Minimize call"
        >
          <Minimize2 className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium bg-emerald-500/10 px-3 py-1 rounded-full border border-emerald-500/20">
          <Lock className="w-3 h-3" />
          <span>End-to-end encrypted</span>
        </div>

        <div className="w-10" />
      </div>

      {/* Center Avatar & Status */}
      <div className="flex flex-col items-center gap-4">
        <div className="relative flex items-center justify-center">
          <span className="absolute w-40 h-40 rounded-full bg-[var(--accent-dim)] animate-pulse" />
          <div
            className="relative w-32 h-32 rounded-full flex items-center justify-center text-4xl font-extrabold shadow-2xl border-2 border-white/20 text-white"
            style={{ background: "var(--mine-bg)" }}
          >
            {initial}
          </div>
        </div>

        <div className="text-center">
          <h2 className="text-2xl sm:text-3xl font-bold">{partnerName}</h2>
          <p className="text-sm font-mono text-[var(--text-sub)] mt-1">
            {connectionLabel === "Connected" ? formatCallDuration(callDurationSec) : connectionLabel}
          </p>
          {connectionLabel !== "Connected" && (
            <span className="inline-block mt-1.5 text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
              {connectionLabel}
            </span>
          )}
          {partnerMuted && (
            <div className="mt-3 inline-flex items-center gap-1.5 bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1 rounded-full text-xs">
              <MicOff className="w-3.5 h-3.5 text-rose-400" />
              <span>{partnerName} is muted</span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="mb-2">
        <CallControls
          callType="audio"
          isMuted={isMuted}
          isVideoOff={true}
          audioOutputs={audioOutputs}
          selectedAudioOutputId={selectedAudioOutputId}
          supportsAudioOutputSelection={supportsAudioOutputSelection}
          onToggleMute={onToggleMute}
          onSelectAudioOutput={onSelectAudioOutput}
          onEndCall={onEndCall}
        />
      </div>
    </div>
  );
}
