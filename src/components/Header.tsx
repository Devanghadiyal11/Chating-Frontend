"use client";

import React, { useState, useEffect } from "react";
import { Video, Phone } from "lucide-react";

interface ActivityPattern {
  label: string;  // e.g. "Usually active at night"
  emoji: string;  // e.g. "🌙"
}

interface HeaderProps {
  coupleName: string;
  nudgeCooldown: number;
  soundEnabled: boolean;
  connectionStatus?: "connected" | "reconnecting" | "offline";
  pendingCount?: number;
  partnerName?: string | null;
  partnerLastSeenTs?: number | null;       // Unix epoch seconds
  partnerActivityPattern?: ActivityPattern | null;
  photoCount?: number;
  callActive?: boolean;
  onOpenSidebar: () => void;
  onEditCoupleName?: () => void;
  onSendNudge: () => void;
  onToggleSound: () => void;
  onOpenVault?: () => void;
  onStartVideoCall?: () => void;
  onStartVoiceCall?: () => void;
}

/** Format a unix timestamp (seconds) into a human-readable "last seen" string */
function formatLastSeen(ts: number): string {
  const diffSec = Math.floor(Date.now() / 1000 - ts);
  if (diffSec < 5)   return "last seen just now";
  if (diffSec < 60)  return `last seen ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60)  return `last seen ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24)   return `last seen ${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "last seen yesterday";
  return `last seen ${diffDay} days ago`;
}

export function Header({
  coupleName,
  nudgeCooldown,
  soundEnabled,
  connectionStatus = "connected",
  pendingCount = 0,
  partnerName = null,
  partnerLastSeenTs = null,
  partnerActivityPattern = null,
  photoCount = 0,
  callActive = false,
  onOpenSidebar,
  onEditCoupleName,
  onSendNudge,
  onToggleSound,
  onOpenVault,
  onStartVideoCall,
  onStartVoiceCall,
}: HeaderProps) {
  // Live-updating "last seen" label — re-renders every 30s so relative time stays fresh
  const [lastSeenLabel, setLastSeenLabel] = useState<string>("");

  useEffect(() => {
    if (partnerLastSeenTs == null || partnerName != null) {
      setLastSeenLabel("");
      return;
    }
    setLastSeenLabel(formatLastSeen(partnerLastSeenTs));
    const timer = setInterval(() => {
      setLastSeenLabel(formatLastSeen(partnerLastSeenTs));
    }, 30_000);
    return () => clearInterval(timer);
  }, [partnerLastSeenTs, partnerName]);

  // Show activity pattern only when partner is offline and we have enough data
  const showActivity = !partnerName && partnerActivityPattern?.label;

  return (
    <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[var(--border)] bg-[var(--bg-dark)] flex items-center justify-between shrink-0 z-10">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onOpenSidebar}
          className="lg:hidden w-8 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] flex items-center justify-center text-sm active:scale-95 transition-transform"
          aria-label="Open menu"
        >
          ☰
        </button>
        <div className="flex flex-col min-w-0">
          <button
            type="button"
            onClick={onEditCoupleName}
            className="flex items-center gap-1.5 text-left active:scale-95 transition-transform cursor-pointer"
            title="Click to edit couple name 💕"
          >
            <span className="text-sm sm:text-base font-extrabold text-white truncate max-w-[180px] sm:max-w-xs md:max-w-md">
              {coupleName}
            </span>
            <span className="text-xs sm:text-sm">💕</span>
          </button>

          {/* Presence / Status Row */}
          <div className="flex items-center gap-1.5 text-[10px] mt-0.5 flex-wrap">
            {partnerName ? (
              /* ── Partner is ONLINE ── */
              <span className="text-emerald-400 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Connected with {partnerName}
              </span>
            ) : lastSeenLabel ? (
              /* ── Partner is OFFLINE — last seen + activity pattern ── */
              <>
                <span className="text-[#9ca3af] font-medium flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                  {lastSeenLabel}
                </span>
                {showActivity && (
                  <span className="text-[#6b7280] flex items-center gap-0.5">
                    <span className="opacity-50">·</span>
                    <span>{partnerActivityPattern!.emoji}</span>
                    <span>{partnerActivityPattern!.label}</span>
                  </span>
                )}
              </>
            ) : connectionStatus === "connected" ? (
              <span className="text-emerald-400 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Connected
              </span>
            ) : connectionStatus === "reconnecting" ? (
              <span className="text-amber-400 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                Reconnecting...
              </span>
            ) : (
              <span className="text-rose-400 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                Offline
              </span>
            )}

            {pendingCount > 0 && (
              <span className="text-amber-300 font-bold pl-0.5">
                • {pendingCount} queued
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Action Buttons: Video/Voice Call, Memories Vault, Love Nudge & Notification Sound */}
      <div className="flex items-center gap-1.5 shrink-0">
        {onStartVideoCall && (
          <button
            onClick={onStartVideoCall}
            disabled={callActive || connectionStatus !== "connected"}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-transform active:scale-92 ${
              partnerName && !callActive
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25"
                : "bg-[var(--bg-card)] border-[var(--border)] text-white/60 opacity-70"
            }`}
            title={partnerName ? "Live Video Call 📹" : "Video Call (partner offline)"}
            aria-label="Start video call"
          >
            <Video className="w-4 h-4" />
          </button>
        )}

        {onStartVoiceCall && (
          <button
            onClick={onStartVoiceCall}
            disabled={callActive || connectionStatus !== "connected"}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-transform active:scale-92 ${
              partnerName && !callActive
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25"
                : "bg-[var(--bg-card)] border-[var(--border)] text-white/60 opacity-70"
            }`}
            title={partnerName ? "Voice Call 📞" : "Voice Call (partner offline)"}
            aria-label="Start voice call"
          >
            <Phone className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          onClick={onOpenVault}
          className="relative px-2.5 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs flex items-center gap-1 font-bold active:scale-92 transition-transform hover:border-[var(--accent)] text-white/90"
          title="Memories & Media Vault 💕"
        >
          <span>📸</span>
          <span className="hidden sm:inline text-[11px]">Vault</span>
          {photoCount > 0 && (
            <span className="text-[10px] bg-[var(--accent-dim)] text-[var(--accent)] px-1.5 py-0.2 rounded-full font-extrabold">
              {photoCount}
            </span>
          )}
        </button>

        <button
          onClick={onSendNudge}
          disabled={nudgeCooldown > 0}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center text-xs transition-transform active:scale-92 ${
            nudgeCooldown > 0
              ? "bg-[var(--bg-card)] border-[var(--border)] text-[var(--accent)] font-bold cursor-not-allowed opacity-75"
              : "bg-[var(--accent-dim)] border-[var(--accent)] text-[var(--accent)] hover:scale-105"
          }`}
          title="Thinking of You! 💖"
        >
          {nudgeCooldown > 0 ? `${nudgeCooldown}s` : "💖"}
        </button>

        <button
          onClick={onToggleSound}
          className="w-8 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs flex items-center justify-center active:scale-92 transition-transform hover:border-[var(--accent)]"
          title={soundEnabled ? "Sound: ON" : "Sound: Muted"}
        >
          {soundEnabled ? "🔔" : "🔕"}
        </button>
      </div>
    </header>
  );
}
