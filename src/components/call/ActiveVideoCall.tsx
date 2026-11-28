"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Lock,
  Minimize2,
  PictureInPicture2,
  MicOff,
  VideoOff,
  X,
} from "lucide-react";
import {
  AudioOutputDevice,
  ConnectionStatusLabel,
  VideoFilter,
  formatCallDuration,
} from "@/lib/callTypes";
import { CallControls } from "@/components/call/CallControls";

const FILTER_CSS: Record<VideoFilter, string> = {
  none: "none",
  warm: "sepia(0.22) saturate(1.25) brightness(1.05)",
  rose: "hue-rotate(-12deg) saturate(1.25) brightness(1.04)",
  bw: "grayscale(1) contrast(1.12)",
  soft: "brightness(1.08) contrast(0.94) saturate(1.1)",
};

const FILTER_LABELS: { id: VideoFilter; label: string }[] = [
  { id: "none", label: "Normal" },
  { id: "warm", label: "Warm" },
  { id: "rose", label: "Rose" },
  { id: "bw", label: "B&W" },
  { id: "soft", label: "Soft" },
];

const CALL_REACTIONS = ["❤️", "😘", "😂", "🥹", "👏", "🔥"];

interface ActiveVideoCallProps {
  myName: string;
  partnerName: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isVideoOff: boolean;
  facingMode: "user" | "environment";
  partnerMuted: boolean;
  partnerVideoOff: boolean;
  callDurationSec: number;
  connectionLabel: ConnectionStatusLabel;
  audioOutputs: AudioOutputDevice[];
  selectedAudioOutputId: string;
  supportsAudioOutputSelection: boolean;
  activeFilter: VideoFilter;
  incomingReaction: { id: string; emoji: string } | null;
  onSelectAudioOutput: (deviceId: string) => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onFlipCamera: () => void;
  onChangeFilter: (filter: VideoFilter) => void;
  onSendReaction: (emoji: string) => void;
  onMinimize: () => void;
  onEndCall: () => void;
}

export function ActiveVideoCall({
  myName,
  partnerName,
  localStream,
  remoteStream,
  isMuted,
  isVideoOff,
  facingMode,
  partnerMuted,
  partnerVideoOff,
  callDurationSec,
  connectionLabel,
  audioOutputs,
  selectedAudioOutputId,
  supportsAudioOutputSelection,
  activeFilter,
  incomingReaction,
  onSelectAudioOutput,
  onToggleMute,
  onToggleVideo,
  onFlipCamera,
  onChangeFilter,
  onSendReaction,
  onMinimize,
  onEndCall,
}: ActiveVideoCallProps) {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const [swappedView, setSwappedView] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [reactions, setReactions] = useState<{ id: string; emoji: string; left: number }[]>([]);

  const supportsPiP =
    typeof document !== "undefined" &&
    "pictureInPictureEnabled" in document &&
    document.pictureInPictureEnabled;

  useEffect(() => {
    const mainEl = swappedView ? localVideoRef.current : remoteVideoRef.current;
    const pipEl = swappedView ? remoteVideoRef.current : localVideoRef.current;

    if (swappedView) {
      if (mainEl) mainEl.srcObject = localStream;
      if (pipEl) pipEl.srcObject = remoteStream;
    } else {
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
      if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [localStream, remoteStream, swappedView]);

  useEffect(() => {
    const el = remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el || !supportsAudioOutputSelection || typeof el.setSinkId !== "function") return;
    el.setSinkId(selectedAudioOutputId).catch(() => {});
  }, [selectedAudioOutputId, supportsAudioOutputSelection]);

  useEffect(() => {
    if (!incomingReaction) return;
    const id = incomingReaction.id;
    setReactions((prev) => [
      ...prev.slice(-10),
      { id, emoji: incomingReaction.emoji, left: 16 + Math.random() * 68 },
    ]);
    const t = setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 2400);
    return () => clearTimeout(t);
  }, [incomingReaction]);

  const handleNativePiP = async () => {
    const target = remoteVideoRef.current;
    if (!target || !supportsPiP) {
      onMinimize();
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await target.requestPictureInPicture();
      }
    } catch {
      onMinimize();
    }
  };

  const hasRemoteVideo =
    !!remoteStream &&
    remoteStream.getVideoTracks().some((t) => t.enabled && t.readyState === "live") &&
    !partnerVideoOff;

  const hasLocalVideo =
    !!localStream &&
    localStream.getVideoTracks().some((t) => t.enabled && t.readyState === "live") &&
    !isVideoOff;

  const mainIsLocal = swappedView;
  const mainHasVideo = mainIsLocal ? hasLocalVideo : hasRemoteVideo;
  const pipHasVideo = mainIsLocal ? hasRemoteVideo : hasLocalVideo;

  const partnerInitial = (partnerName || "P").charAt(0).toUpperCase();
  const myInitial = (myName || "M").charAt(0).toUpperCase();
  const mirrorLocal = facingMode === "user";

  return (
    <div
      className="fixed inset-0 z-[100] bg-[var(--bg-root)] text-[var(--text-main)] flex flex-col select-none overflow-hidden"
      onClick={() => {
        setControlsVisible((v) => !v);
        setEffectsOpen(false);
      }}
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Main Video Stage */}
      <div className="relative flex-1 w-full h-full bg-black flex items-center justify-center overflow-hidden">
        <video
          ref={mainIsLocal ? localVideoRef : remoteVideoRef}
          autoPlay
          playsInline
          muted
          style={{ filter: mainIsLocal ? FILTER_CSS[activeFilter] : "none" }}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            mainHasVideo ? "opacity-100" : "opacity-0"
          } ${mainIsLocal && mirrorLocal ? "scale-x-[-1]" : ""}`}
        />

        {!mainHasVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-[var(--bg-card)] to-[var(--bg-root)]">
            <div
              className="w-28 h-28 rounded-full flex items-center justify-center text-4xl font-extrabold shadow-2xl border-2 border-white/15 text-white"
              style={{ background: "var(--mine-bg)" }}
            >
              {mainIsLocal ? myInitial : partnerInitial}
            </div>
            <p className="mt-4 text-lg font-semibold">
              {mainIsLocal ? myName : partnerName}
            </p>
            <p className="text-xs text-[var(--text-sub)] mt-1">Camera is off</p>
          </div>
        )}

        {/* Floating Live Reactions */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
          {reactions.map((r) => (
            <span
              key={r.id}
              style={{ left: `${r.left}%` }}
              className="absolute bottom-28 text-4xl animate-bounce drop-shadow-lg"
            >
              {r.emoji}
            </span>
          ))}
        </div>

        {/* Top Bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-0 inset-x-0 z-30 p-4 sm:p-5 bg-gradient-to-b from-black/75 to-transparent flex items-start justify-between transition-opacity duration-200 ${
            controlsVisible ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        >
          <button
            onClick={onMinimize}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center text-white transition-colors"
            title="Minimize to chat"
            aria-label="Minimize to chat"
          >
            <Minimize2 className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center text-center text-white">
            <div className="flex items-center gap-1.5 text-[11px] text-white/75">
              <Lock className="w-3 h-3 text-emerald-400" />
              <span>End-to-end encrypted</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold leading-tight mt-0.5">{partnerName}</h3>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs font-mono text-white/90">
                {formatCallDuration(callDurationSec)}
              </span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                  connectionLabel === "Connected"
                    ? "bg-emerald-500/25 text-emerald-300"
                    : connectionLabel === "Poor connection" || connectionLabel === "Reconnecting..."
                    ? "bg-amber-500/25 text-amber-300"
                    : "bg-white/15 text-white/80"
                }`}
              >
                {connectionLabel}
              </span>
            </div>
          </div>

          {supportsPiP ? (
            <button
              onClick={handleNativePiP}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center text-white transition-colors"
              title="Picture-in-Picture"
              aria-label="Picture-in-Picture"
            >
              <PictureInPicture2 className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-10" />
          )}
        </div>

        {/* Partner Media Status Pills */}
        {(partnerMuted || partnerVideoOff) && (
          <div className="absolute top-24 inset-x-0 z-20 flex justify-center gap-2 pointer-events-none">
            {partnerMuted && (
              <div className="flex items-center gap-1.5 bg-black/65 backdrop-blur-md px-3 py-1.5 rounded-full text-xs text-white border border-white/10">
                <MicOff className="w-3.5 h-3.5 text-rose-400" />
                <span>{partnerName} muted</span>
              </div>
            )}
            {partnerVideoOff && (
              <div className="flex items-center gap-1.5 bg-black/65 backdrop-blur-md px-3 py-1.5 rounded-full text-xs text-white border border-white/10">
                <VideoOff className="w-3.5 h-3.5 text-amber-400" />
                <span>Camera off</span>
              </div>
            )}
          </div>
        )}

        {/* Floating Self/Partner Preview */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            setSwappedView((v) => !v);
          }}
          title="Tap to swap view"
          className={`absolute right-4 z-30 w-24 sm:w-32 md:w-36 aspect-[3/4] landscape:w-36 landscape:aspect-video rounded-2xl overflow-hidden bg-[var(--bg-card)] border-2 border-white/25 shadow-2xl cursor-pointer transition-all duration-300 ${
            controlsVisible ? "bottom-28" : "bottom-6"
          }`}
        >
          <video
            ref={mainIsLocal ? remoteVideoRef : localVideoRef}
            autoPlay
            playsInline
            muted
            style={{ filter: !mainIsLocal ? FILTER_CSS[activeFilter] : "none" }}
            className={`w-full h-full object-cover ${
              !mainIsLocal && mirrorLocal ? "scale-x-[-1]" : ""
            } ${pipHasVideo ? "opacity-100" : "opacity-0"}`}
          />
          {!pipHasVideo && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--bg-card)] text-[var(--text-main)]">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white"
                style={{ background: "var(--mine-bg)" }}
              >
                {mainIsLocal ? partnerInitial : myInitial}
              </div>
              <span className="text-[10px] text-[var(--text-sub)] mt-1">Cam off</span>
            </div>
          )}
        </div>

        {/* Effects & Reactions Popover */}
        {effectsOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-28 left-1/2 -translate-x-1/2 z-40 w-[90%] max-w-sm bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border)] rounded-2xl p-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[var(--text-sub)]">Send Reaction</span>
              <button onClick={() => setEffectsOpen(false)} className="text-[var(--text-sub)] hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-1 mb-3">
              {CALL_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => onSendReaction(emoji)}
                  className="text-2xl hover:scale-125 active:scale-95 transition-transform p-1"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="text-xs font-semibold text-[var(--text-sub)] mb-2">Video Filter</div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {FILTER_LABELS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => onChangeFilter(f.id)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                    activeFilter === f.id
                      ? "bg-[var(--accent)] text-white"
                      : "bg-white/10 text-[var(--text-main)] hover:bg-white/20"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Bottom Control Bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-5 inset-x-0 z-30 flex justify-center px-4 transition-all duration-200 ${
            controlsVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6 pointer-events-none"
          }`}
        >
          <CallControls
            callType="video"
            isMuted={isMuted}
            isVideoOff={isVideoOff}
            audioOutputs={audioOutputs}
            selectedAudioOutputId={selectedAudioOutputId}
            supportsAudioOutputSelection={supportsAudioOutputSelection}
            showEffectsToggle={true}
            effectsOpen={effectsOpen}
            onToggleMute={onToggleMute}
            onToggleVideo={onToggleVideo}
            onFlipCamera={onFlipCamera}
            onSelectAudioOutput={onSelectAudioOutput}
            onToggleEffects={() => setEffectsOpen((v) => !v)}
            onEndCall={onEndCall}
          />
        </div>
      </div>
    </div>
  );
}
