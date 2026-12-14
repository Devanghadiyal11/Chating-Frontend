"use client";

import React, { useEffect, useRef } from "react";
import { Maximize2, Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";
import { CallType, formatCallDuration } from "@/lib/callTypes";

interface MinimizedCallProps {
  partnerName: string;
  callType: CallType;
  remoteStream: MediaStream | null;
  partnerVideoOff: boolean;
  isMuted: boolean;
  isVideoOff: boolean;
  callDurationSec: number;
  onRestore: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onEndCall: () => void;
}

export function MinimizedCall({
  partnerName,
  callType,
  remoteStream,
  partnerVideoOff,
  isMuted,
  isVideoOff,
  callDurationSec,
  onRestore,
  onToggleMute,
  onToggleVideo,
  onEndCall,
}: MinimizedCallProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const hasRemoteVideo =
    callType === "video" &&
    !!remoteStream &&
    remoteStream.getVideoTracks().some((t) => t.enabled && t.readyState === "live") &&
    !partnerVideoOff;

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = remoteStream;
      videoRef.current.play().catch(() => {});
    }
    if (audioRef.current) {
      audioRef.current.srcObject = remoteStream;
      audioRef.current.play().catch(() => {});
    }
  }, [remoteStream, hasRemoteVideo]);

  const initial = (partnerName || "P").charAt(0).toUpperCase();

  return (
    <div className="fixed bottom-20 right-4 z-[95] w-40 sm:w-48 rounded-2xl overflow-hidden bg-[var(--bg-card)] border border-[var(--border)] shadow-2xl">
      <audio ref={audioRef} autoPlay playsInline className="sr-only" />

      <div onClick={onRestore} className="relative aspect-[4/3] bg-black cursor-pointer">
        {hasRemoteVideo ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[var(--bg-card)] to-[var(--bg-root)] text-[var(--text-main)]">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center text-base font-bold text-white"
              style={{ background: "var(--mine-bg)" }}
            >
              {initial}
            </div>
            <span className="text-[11px] mt-1 font-medium truncate max-w-[90%]">{partnerName}</span>
          </div>
        )}

        <div className="absolute top-1.5 left-1.5 bg-black/65 backdrop-blur-sm text-white text-[10px] px-1.5 py-0.5 rounded-md font-mono">
          {formatCallDuration(callDurationSec)}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRestore();
          }}
          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85"
          title="Restore call"
          aria-label="Restore call"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-around py-1.5 px-2 bg-[var(--bg-dark)] border-t border-[var(--border)]">
        <button
          onClick={onToggleMute}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
            isMuted ? "bg-white text-[var(--bg-dark)]" : "bg-white/10 text-[var(--text-main)] hover:bg-white/20"
          }`}
          title={isMuted ? "Unmute" : "Mute"}
          aria-label={isMuted ? "Unmute" : "Mute"}
        >
          {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        {callType === "video" && (
          <button
            onClick={onToggleVideo}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
              isVideoOff ? "bg-white text-[var(--bg-dark)]" : "bg-white/10 text-[var(--text-main)] hover:bg-white/20"
            }`}
            title={isVideoOff ? "Enable Camera" : "Disable Camera"}
            aria-label={isVideoOff ? "Enable Camera" : "Disable Camera"}
          >
            {isVideoOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
          </button>
        )}

        <button
          onClick={onEndCall}
          className="w-8 h-8 rounded-full bg-[var(--danger)] hover:brightness-110 text-white flex items-center justify-center"
          title="End call"
          aria-label="End call"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
