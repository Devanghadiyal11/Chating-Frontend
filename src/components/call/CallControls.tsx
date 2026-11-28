"use client";

import React, { useState } from "react";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  SwitchCamera,
  PhoneOff,
  Volume2,
  Sparkles,
  Check,
} from "lucide-react";
import { AudioOutputDevice, CallType } from "@/lib/callTypes";

interface CallControlsProps {
  callType: CallType;
  isMuted: boolean;
  isVideoOff: boolean;
  audioOutputs?: AudioOutputDevice[];
  selectedAudioOutputId?: string;
  supportsAudioOutputSelection?: boolean;
  showEffectsToggle?: boolean;
  effectsOpen?: boolean;
  onToggleMute: () => void;
  onToggleVideo?: () => void;
  onFlipCamera?: () => void;
  onSelectAudioOutput?: (deviceId: string) => void;
  onToggleEffects?: () => void;
  onEndCall: () => void;
}

export function CallControls({
  callType,
  isMuted,
  isVideoOff,
  audioOutputs = [],
  selectedAudioOutputId = "default",
  supportsAudioOutputSelection = false,
  showEffectsToggle = false,
  effectsOpen = false,
  onToggleMute,
  onToggleVideo,
  onFlipCamera,
  onSelectAudioOutput,
  onToggleEffects,
  onEndCall,
}: CallControlsProps) {
  const [speakerMenuOpen, setSpeakerMenuOpen] = useState(false);

  return (
    <div className="relative flex flex-col items-center">
      {speakerMenuOpen && supportsAudioOutputSelection && audioOutputs.length > 0 && (
        <div className="mb-3 w-64 rounded-2xl bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border)] p-2 shadow-2xl text-[var(--text-main)]">
          <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-sub)]">
            Audio Output
          </div>
          {audioOutputs.map((dev) => (
            <button
              key={dev.deviceId}
              onClick={() => {
                onSelectAudioOutput?.(dev.deviceId);
                setSpeakerMenuOpen(false);
              }}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs hover:bg-[var(--accent-dim)] transition-colors text-left"
            >
              <span className="truncate pr-2">{dev.label}</span>
              {selectedAudioOutputId === dev.deviceId && (
                <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="bg-[var(--bg-card)]/85 backdrop-blur-xl border border-[var(--border)] rounded-full px-4 py-2.5 flex items-center gap-3 sm:gap-4 shadow-2xl">
        {callType === "video" && onFlipCamera && (
          <button
            onClick={onFlipCamera}
            disabled={isVideoOff}
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 text-[var(--text-main)] flex items-center justify-center transition-all active:scale-95"
            title="Switch Camera"
            aria-label="Switch Camera"
          >
            <SwitchCamera className="w-5 h-5" />
          </button>
        )}

        {onToggleVideo && (
          <button
            onClick={onToggleVideo}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              isVideoOff
                ? "bg-white text-[var(--bg-dark)]"
                : "bg-white/10 hover:bg-white/20 text-[var(--text-main)]"
            }`}
            title={isVideoOff ? "Enable Camera" : "Disable Camera"}
            aria-label={isVideoOff ? "Enable Camera" : "Disable Camera"}
          >
            {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>
        )}

        <button
          onClick={onToggleMute}
          className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
            isMuted
              ? "bg-white text-[var(--bg-dark)]"
              : "bg-white/10 hover:bg-white/20 text-[var(--text-main)]"
          }`}
          title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
          aria-label={isMuted ? "Unmute Microphone" : "Mute Microphone"}
        >
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {supportsAudioOutputSelection && audioOutputs.length > 0 && (
          <button
            onClick={() => setSpeakerMenuOpen((v) => !v)}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              speakerMenuOpen
                ? "bg-[var(--accent)] text-white"
                : "bg-white/10 hover:bg-white/20 text-[var(--text-main)]"
            }`}
            title="Select Audio Output"
            aria-label="Select Audio Output"
          >
            <Volume2 className="w-5 h-5" />
          </button>
        )}

        {showEffectsToggle && onToggleEffects && (
          <button
            onClick={onToggleEffects}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              effectsOpen
                ? "bg-[var(--accent)] text-white"
                : "bg-white/10 hover:bg-white/20 text-[var(--text-main)]"
            }`}
            title="Filters & Reactions"
            aria-label="Filters & Reactions"
          >
            <Sparkles className="w-5 h-5" />
          </button>
        )}

        <button
          onClick={onEndCall}
          className="w-13 h-11 sm:w-14 sm:h-11 rounded-full bg-[var(--danger)] hover:brightness-110 flex items-center justify-center shadow-lg transition-all active:scale-95"
          title="End Call"
          aria-label="End Call"
        >
          <PhoneOff className="w-5 h-5 text-white" />
        </button>
      </div>
    </div>
  );
}
