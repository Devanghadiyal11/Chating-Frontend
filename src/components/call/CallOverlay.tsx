"use client";

import React from "react";
import {
  AudioOutputDevice,
  CallMachineState,
  CallType,
  ConnectionStatusLabel,
  VideoFilter,
} from "@/lib/callTypes";
import { IncomingCall } from "@/components/call/IncomingCall";
import { OutgoingCall } from "@/components/call/OutgoingCall";
import { ActiveVideoCall } from "@/components/call/ActiveVideoCall";
import { ActiveAudioCall } from "@/components/call/ActiveAudioCall";
import { MinimizedCall } from "@/components/call/MinimizedCall";

interface CallOverlayProps {
  callState: CallMachineState;
  callType: CallType;
  isIncoming: boolean;
  myName: string;
  partnerName: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isVideoOff: boolean;
  facingMode: "user" | "environment";
  audioOutputs: AudioOutputDevice[];
  selectedAudioOutputId: string;
  supportsAudioOutputSelection: boolean;
  partnerMuted: boolean;
  partnerVideoOff: boolean;
  callDurationSec: number;
  connectionLabel: ConnectionStatusLabel;
  isMinimized: boolean;
  activeFilter: VideoFilter;
  incomingReaction: { id: string; emoji: string } | null;
  callBanner: string | null;
  onAccept: () => void;
  onReject: (quickReply?: string) => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onFlipCamera: () => void;
  onSelectAudioOutput: (deviceId: string) => void;
  onChangeFilter: (filter: VideoFilter) => void;
  onSendReaction: (emoji: string) => void;
  onSetMinimized: (minimized: boolean) => void;
}

export function CallOverlay({
  callState,
  callType,
  isIncoming,
  myName,
  partnerName,
  localStream,
  remoteStream,
  isMuted,
  isVideoOff,
  facingMode,
  audioOutputs,
  selectedAudioOutputId,
  supportsAudioOutputSelection,
  partnerMuted,
  partnerVideoOff,
  callDurationSec,
  connectionLabel,
  isMinimized,
  activeFilter,
  incomingReaction,
  callBanner,
  onAccept,
  onReject,
  onEndCall,
  onToggleMute,
  onToggleVideo,
  onFlipCamera,
  onSelectAudioOutput,
  onChangeFilter,
  onSendReaction,
  onSetMinimized,
}: CallOverlayProps) {
  const renderCallView = () => {
    if (callState === "RINGING" && isIncoming) {
      return (
        <IncomingCall
          callerName={partnerName}
          callType={callType}
          onAccept={onAccept}
          onReject={onReject}
        />
      );
    }

    if (
      callState === "CALLING" ||
      (callState === "RINGING" && !isIncoming) ||
      callState === "CONNECTING"
    ) {
      return (
        <OutgoingCall
          receiverName={partnerName}
          callType={callType}
          callState={callState}
          localStream={localStream}
          isVideoOff={isVideoOff}
          onCancel={onEndCall}
        />
      );
    }

    if (callState === "CONNECTED" || callState === "RECONNECTING") {
      if (isMinimized) {
        return (
          <MinimizedCall
            partnerName={partnerName}
            callType={callType}
            remoteStream={remoteStream}
            partnerVideoOff={partnerVideoOff}
            isMuted={isMuted}
            isVideoOff={isVideoOff}
            callDurationSec={callDurationSec}
            onRestore={() => onSetMinimized(false)}
            onToggleMute={onToggleMute}
            onToggleVideo={onToggleVideo}
            onEndCall={onEndCall}
          />
        );
      }

      if (callType === "audio") {
        return (
          <ActiveAudioCall
            partnerName={partnerName}
            remoteStream={remoteStream}
            isMuted={isMuted}
            partnerMuted={partnerMuted}
            callDurationSec={callDurationSec}
            connectionLabel={connectionLabel}
            audioOutputs={audioOutputs}
            selectedAudioOutputId={selectedAudioOutputId}
            supportsAudioOutputSelection={supportsAudioOutputSelection}
            onSelectAudioOutput={onSelectAudioOutput}
            onToggleMute={onToggleMute}
            onMinimize={() => onSetMinimized(true)}
            onEndCall={onEndCall}
          />
        );
      }

      return (
        <ActiveVideoCall
          myName={myName}
          partnerName={partnerName}
          localStream={localStream}
          remoteStream={remoteStream}
          isMuted={isMuted}
          isVideoOff={isVideoOff}
          facingMode={facingMode}
          partnerMuted={partnerMuted}
          partnerVideoOff={partnerVideoOff}
          callDurationSec={callDurationSec}
          connectionLabel={connectionLabel}
          audioOutputs={audioOutputs}
          selectedAudioOutputId={selectedAudioOutputId}
          supportsAudioOutputSelection={supportsAudioOutputSelection}
          activeFilter={activeFilter}
          incomingReaction={incomingReaction}
          onSelectAudioOutput={onSelectAudioOutput}
          onToggleMute={onToggleMute}
          onToggleVideo={onToggleVideo}
          onFlipCamera={onFlipCamera}
          onChangeFilter={onChangeFilter}
          onSendReaction={onSendReaction}
          onMinimize={() => onSetMinimized(true)}
          onEndCall={onEndCall}
        />
      );
    }

    return null;
  };

  return (
    <>
      {callBanner && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[110] bg-[var(--bg-card)]/95 text-[var(--text-main)] text-xs sm:text-sm font-medium px-4 py-2 rounded-full border border-[var(--border)] shadow-xl backdrop-blur-md">
          {callBanner}
        </div>
      )}
      {renderCallView()}
    </>
  );
}
