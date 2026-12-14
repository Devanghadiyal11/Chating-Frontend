"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  CallMachineState,
  CallSignalEvent,
  CallType,
  ConnectionStatusLabel,
  VideoFilter,
} from "@/lib/callTypes";
import { useMediaDevices } from "@/hooks/useMediaDevices";
import { useCallSignaling } from "@/hooks/useCallSignaling";
import { startCallTone, stopCallTone, playCallEndTone, unlockAudio } from "@/lib/audio";

const RING_TIMEOUT_MS = Number(process.env.NEXT_PUBLIC_CALL_RING_TIMEOUT_MS) || 45_000;

function generateCallId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `call_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

const TERMINAL_STATES = new Set<CallMachineState>([
  "ENDED",
  "REJECTED",
  "BUSY",
  "TIMEOUT",
  "FAILED",
  "CANCELLED",
]);

interface UseWebRTCOptions {
  wsRef: React.RefObject<WebSocket | null>;
  sessionTokenRef: React.RefObject<string>;
  currentUserRef: React.RefObject<string>;
  soundEnabledRef: React.RefObject<boolean>;
  onSendQuickReply?: (text: string) => void;
}

export function useWebRTC({
  wsRef,
  sessionTokenRef,
  currentUserRef,
  soundEnabledRef,
  onSendQuickReply,
}: UseWebRTCOptions) {
  const [callState, setCallState] = useState<CallMachineState>("IDLE");
  const [callType, setCallType] = useState<CallType>("video");
  const [isIncoming, setIsIncoming] = useState(false);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [partnerMuted, setPartnerMuted] = useState(false);
  const [partnerVideoOff, setPartnerVideoOff] = useState(false);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [connectionLabel, setConnectionLabel] = useState<ConnectionStatusLabel>("Connecting...");
  const [isMinimized, setIsMinimized] = useState(false);
  const [activeFilter, setActiveFilter] = useState<VideoFilter>("none");
  const [incomingReaction, setIncomingReaction] = useState<{ id: string; emoji: string } | null>(null);
  const [callBanner, setCallBanner] = useState<string | null>(null);

  const media = useMediaDevices();
  const { stopAllTracks } = media;
  const signaling = useCallSignaling(wsRef, sessionTokenRef, currentUserRef);
  const { sendSignal } = signaling;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const activeCallIdRef = useRef<string | null>(null);
  const callTypeRef = useRef<CallType>("video");
  const callStateRef = useRef<CallMachineState>("IDLE");
  const isInitiatorRef = useRef<boolean>(false);
  const isIncomingRef = useRef<boolean>(false);
  const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terminalResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartAttemptedRef = useRef<boolean>(false);
  const prefetchedIceRef = useRef<Promise<RTCIceServer[]> | null>(null);

  callStateRef.current = callState;
  callTypeRef.current = callType;
  isIncomingRef.current = isIncoming;

  const clearTimers = useCallback(() => {
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (connectTimeoutRef.current) {
      clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  const showNotice = useCallback((msg: string) => {
    setCallBanner(msg);
    setTimeout(() => {
      setCallBanner((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const releaseResources = useCallback(
    (playEnd = false) => {
      stopCallTone();
      if (playEnd) {
        playCallEndTone(true);
      }
      clearTimers();

      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }

      stopAllTracks();
      remoteStreamRef.current = null;
      iceQueueRef.current = [];
      activeCallIdRef.current = null;
      isInitiatorRef.current = false;
      iceRestartAttemptedRef.current = false;
      prefetchedIceRef.current = null;

      setRemoteStream(null);
      setIsIncoming(false);
      setPartnerMuted(false);
      setPartnerVideoOff(false);
      setCallDurationSec(0);
      setIsMinimized(false);
      setActiveFilter("none");
      setConnectionLabel("Connecting...");
    },
    [clearTimers, stopAllTracks]
  );

  const transitionToTerminal = useCallback(
    (nextState: CallMachineState, bannerText?: string, playEnd = true) => {
      if (terminalResetRef.current) {
        clearTimeout(terminalResetRef.current);
      }
      releaseResources(playEnd);
      setCallState(nextState);
      if (bannerText) showNotice(bannerText);

      terminalResetRef.current = setTimeout(() => {
        setCallState((cur) => (TERMINAL_STATES.has(cur) ? "IDLE" : cur));
      }, 1800);
    },
    [releaseResources, showNotice]
  );

  const attemptIceRestart = useCallback(async () => {
    const pc = pcRef.current;
    const callId = activeCallIdRef.current;
    if (!pc || !callId || iceRestartAttemptedRef.current) return;
    if (!isInitiatorRef.current) return;

    iceRestartAttemptedRef.current = true;
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      signaling.sendSignal("call_offer", callId, callTypeRef.current, {
        sdp: offer,
        renegotiate: true,
      });
    } catch {
      // Handled by reconnect timeout if recovery fails
    }
  }, [signaling]);

  const createPeerConnection = useCallback(
    (iceServers: RTCIceServer[], callId: string) => {
      const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });

      pc.onicecandidate = (event) => {
        if (event.candidate && activeCallIdRef.current === callId) {
          signaling.sendSignal("ice_candidate", callId, callTypeRef.current, {
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        const stream = remoteStreamRef.current;
        const incomingTracks = event.streams[0]?.getTracks() ?? (event.track ? [event.track] : []);
        incomingTracks.forEach((track) => {
          if (!stream.getTracks().some((t) => t.id === track.id)) {
            stream.addTrack(track);
          }
        });
        setRemoteStream(new MediaStream(stream.getTracks()));
      };

      const handleConnChange = () => {
        if (activeCallIdRef.current !== callId) return;
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;

        if (iceState === "checking" || connState === "connecting") {
          setCallState((prev) =>
            prev === "CONNECTED" || prev === "RECONNECTING" ? prev : "CONNECTING"
          );
          setConnectionLabel("Connecting...");
          if (!connectTimeoutRef.current) {
            connectTimeoutRef.current = setTimeout(() => {
              if (activeCallIdRef.current === callId && callStateRef.current === "CONNECTING") {
                setConnectionLabel("Connection failed");
                signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_timeout" });
                transitionToTerminal("FAILED", "Connection timed out. Check network.", true);
              }
            }, 25_000);
          }
        } else if (iceState === "connected" || iceState === "completed" || connState === "connected") {
          iceRestartAttemptedRef.current = false;
          if (connectTimeoutRef.current) {
            clearTimeout(connectTimeoutRef.current);
            connectTimeoutRef.current = null;
          }
          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
          }
          setCallState("CONNECTED");
          setConnectionLabel("Connected");
          signaling.sendSignal("call_media_state", callId, callTypeRef.current, {
            muted: media.isMutedRef.current,
            videoOff: media.isVideoOffRef.current,
          });
        } else if (iceState === "disconnected" || connState === "disconnected") {
          setCallState("RECONNECTING");
          setConnectionLabel("Reconnecting...");
          attemptIceRestart();
          if (!reconnectTimeoutRef.current) {
            reconnectTimeoutRef.current = setTimeout(() => {
              if (activeCallIdRef.current === callId && callStateRef.current === "RECONNECTING") {
                setConnectionLabel("Connection failed");
                signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_failed" });
                transitionToTerminal("FAILED", "Connection failed.", true);
              }
            }, 12_000);
          }
        } else if (iceState === "failed" || connState === "failed") {
          if (!iceRestartAttemptedRef.current && isInitiatorRef.current) {
            setCallState("RECONNECTING");
            setConnectionLabel("Reconnecting...");
            attemptIceRestart();
            if (!reconnectTimeoutRef.current) {
              reconnectTimeoutRef.current = setTimeout(() => {
                if (activeCallIdRef.current === callId && callStateRef.current === "RECONNECTING") {
                  setConnectionLabel("Connection failed");
                  signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_failed" });
                  transitionToTerminal("FAILED", "Connection failed.", true);
                }
              }, 12_000);
            }
          } else if (!isInitiatorRef.current && !reconnectTimeoutRef.current) {
            // Give the initiator a chance to trigger ICE restart before failing
            setCallState("RECONNECTING");
            setConnectionLabel("Reconnecting...");
            reconnectTimeoutRef.current = setTimeout(() => {
              if (activeCallIdRef.current === callId && callStateRef.current === "RECONNECTING") {
                setConnectionLabel("Connection failed");
                signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_failed" });
                transitionToTerminal("FAILED", "Connection failed.", true);
              }
            }, 12_000);
          } else if (isInitiatorRef.current) {
            setConnectionLabel("Connection failed");
            signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_failed" });
            transitionToTerminal("FAILED", "Connection failed.", true);
          }
        }
      };

      pc.oniceconnectionstatechange = handleConnChange;
      pc.onconnectionstatechange = handleConnChange;

      pcRef.current = pc;
      return pc;
    },
    [attemptIceRestart, signaling, transitionToTerminal]
  );

  // ── 1. Initiate Outgoing Call ──
  const initiateCall = useCallback(
    async (type: CallType) => {
      // Unlock AudioContext synchronously inside user click gesture before async getUserMedia
      unlockAudio();
      if (callStateRef.current !== "IDLE" && !TERMINAL_STATES.has(callStateRef.current)) {
        return;
      }
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        showNotice("Connect to chat before calling.");
        return;
      }

      const callId = generateCallId();
      activeCallIdRef.current = callId;
      isInitiatorRef.current = true;
      setCallType(type);
      callTypeRef.current = type;
      setIsIncoming(false);
      setCallState("CALLING");
      setConnectionLabel("Connecting...");

      // Prefetch ICE/TURN servers in parallel with camera/mic permission
      prefetchedIceRef.current = signaling.fetchIceServers();

      try {
        // Request local media strictly on user action
        await media.requestMedia(type, "user");
      } catch (err) {
        showNotice(err instanceof Error ? err.message : "Media permission required.");
        releaseResources(false);
        setCallState("IDLE");
        return;
      }

      // If caller cancelled while media permission prompt was open, abort cleanly
      if (activeCallIdRef.current !== callId) {
        media.stopAllTracks();
        return;
      }

      const sent = signaling.sendSignal("call_initiate", callId, type, {});
      if (!sent) {
        showNotice("Connection lost. Could not place call.");
        releaseResources(false);
        setCallState("IDLE");
        return;
      }

      startCallTone("outgoing", true);

      ringTimeoutRef.current = setTimeout(() => {
        if (
          activeCallIdRef.current === callId &&
          (callStateRef.current === "CALLING" || callStateRef.current === "RINGING")
        ) {
          signaling.sendSignal("call_timeout", callId, type, { reason: "no_answer" });
          transitionToTerminal("TIMEOUT", "No answer.", true);
        }
      }, RING_TIMEOUT_MS);
    },
    [media, releaseResources, showNotice, signaling, soundEnabledRef, transitionToTerminal, wsRef]
  );

  // ── 2. Accept Incoming Call ──
  const acceptCall = useCallback(async () => {
    unlockAudio();
    const callId = activeCallIdRef.current;
    if (!callId || callStateRef.current !== "RINGING" || !isIncoming) return;

    stopCallTone();
    clearTimers();
    setCallState("CONNECTING");
    setConnectionLabel("Connecting...");

    connectTimeoutRef.current = setTimeout(() => {
      if (activeCallIdRef.current === callId && callStateRef.current === "CONNECTING") {
        setConnectionLabel("Connection failed");
        signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_timeout" });
        transitionToTerminal("FAILED", "Connection timed out. Check network.", true);
      }
    }, 25_000);

    try {
      const [stream, iceServers] = await Promise.all([
        media.requestMedia(callTypeRef.current, "user"),
        signaling.fetchIceServers(),
      ]);
      if (activeCallIdRef.current !== callId) {
        media.stopAllTracks();
        return;
      }
      const pc = createPeerConnection(iceServers, callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      signaling.sendSignal("call_accept", callId, callTypeRef.current, {});
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Could not access microphone/camera.");
      signaling.sendSignal("call_reject", callId, callTypeRef.current, { reason: "media_error" });
      transitionToTerminal("FAILED", "Media access failed.", false);
    }
  }, [clearTimers, createPeerConnection, isIncoming, media, showNotice, signaling, transitionToTerminal]);

  // ── 3. Reject Incoming Call ──
  const rejectCall = useCallback(
    (quickReply?: string) => {
      const callId = activeCallIdRef.current;
      if (callId) {
        signaling.sendSignal("call_reject", callId, callTypeRef.current, { reason: "declined" });
      }
      if (quickReply && quickReply.trim() && onSendQuickReply) {
        onSendQuickReply(quickReply.trim());
      }
      transitionToTerminal("REJECTED", undefined, false);
    },
    [onSendQuickReply, signaling, transitionToTerminal]
  );

  // ── 4. Cancel Outgoing / End Active Call ──
  const endCall = useCallback(() => {
    const callId = activeCallIdRef.current;
    const state = callStateRef.current;
    if (callId) {
      signaling.sendSignal("call_end", callId, callTypeRef.current, {
        reason: state === "CALLING" || state === "RINGING" ? "cancelled" : "hangup",
      });
    }
    const nextState: CallMachineState =
      state === "CALLING" || (state === "RINGING" && !isIncoming) ? "CANCELLED" : "ENDED";
    transitionToTerminal(nextState, undefined, true);
  }, [isIncoming, signaling, transitionToTerminal]);

  // ── 5. Media Controls ──
  const handleToggleMute = useCallback(() => {
    const nextMuted = media.toggleMute();
    if (activeCallIdRef.current) {
      signaling.sendSignal("call_media_state", activeCallIdRef.current, callTypeRef.current, {
        muted: nextMuted,
        videoOff: media.isVideoOffRef.current,
      });
    }
  }, [media, signaling]);

  const handleToggleVideo = useCallback(async () => {
    const pc = pcRef.current;
    const callId = activeCallIdRef.current;
    const nextOff = await media.toggleVideo(pc, async () => {
      if (pc && callId) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        setCallType("video");
        callTypeRef.current = "video";
        signaling.sendSignal("call_offer", callId, "video", { sdp: offer, renegotiate: true });
      }
    });
    if (callId) {
      signaling.sendSignal("call_media_state", callId, callTypeRef.current, {
        muted: media.isMutedRef.current,
        videoOff: nextOff,
      });
    }
  }, [media, signaling]);

  const handleFlipCamera = useCallback(async () => {
    await media.flipCamera(pcRef.current);
  }, [media]);

  const sendReaction = useCallback(
    (emoji: string) => {
      const id = `${Date.now()}_${Math.random()}`;
      setIncomingReaction({ id, emoji });
      if (activeCallIdRef.current) {
        signaling.sendSignal("call_reaction", activeCallIdRef.current, callTypeRef.current, {
          emoji,
        });
      }
    },
    [signaling]
  );

  // ── 6. Handle Incoming WebSocket Signaling Events ──
  const handleSignalEvent = useCallback(
    async (event: CallSignalEvent) => {
      const { type, call_id: callId, call_type: eventCallType, payload = {} } = event;

      if (type === "call_initiate") {
        // Busy if already in a non-idle call
        if (
          callStateRef.current !== "IDLE" &&
          !TERMINAL_STATES.has(callStateRef.current) &&
          activeCallIdRef.current !== callId
        ) {
          signaling.sendSignal("call_busy", callId, eventCallType, { reason: "busy" });
          return;
        }
        // Ignore duplicate initiate for same call_id
        if (activeCallIdRef.current === callId) return;

        activeCallIdRef.current = callId;
        isInitiatorRef.current = false;
        setCallType(eventCallType === "audio" ? "audio" : "video");
        callTypeRef.current = eventCallType === "audio" ? "audio" : "video";
        setIsIncoming(true);
        setCallState("RINGING");
        startCallTone("incoming", true);
        signaling.sendSignal("call_ringing", callId, callTypeRef.current, {});
        return;
      }

      // Reject events for stale or ended calls
      if (!activeCallIdRef.current || activeCallIdRef.current !== callId) {
        return;
      }

      if (type === "call_ringing") {
        if (callStateRef.current === "CALLING" && !isIncomingRef.current) {
          setCallState("RINGING");
        }
        return;
      }

      if (type === "call_accept") {
        if (callStateRef.current !== "CALLING" && callStateRef.current !== "RINGING") return;
        stopCallTone();
        clearTimers();
        setCallState("CONNECTING");
        setConnectionLabel("Connecting...");

        connectTimeoutRef.current = setTimeout(() => {
          if (activeCallIdRef.current === callId && callStateRef.current === "CONNECTING") {
            setConnectionLabel("Connection failed");
            signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "ice_timeout" });
            transitionToTerminal("FAILED", "Connection timed out. Check network.", true);
          }
        }, 25_000);

        try {
          const iceServers = await (prefetchedIceRef.current || signaling.fetchIceServers());
          prefetchedIceRef.current = null;
          if (activeCallIdRef.current !== callId) return;
          const pc = createPeerConnection(iceServers, callId);
          const stream = media.localStreamRef.current;
          if (stream) {
            stream.getTracks().forEach((track) => pc.addTrack(track, stream));
          }
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          signaling.sendSignal("call_offer", callId, callTypeRef.current, { sdp: offer });
        } catch {
          signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "offer_failed" });
          transitionToTerminal("FAILED", "Failed to establish call.", true);
        }
        return;
      }

      if (type === "call_offer" && payload.sdp) {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          if (pc.signalingState !== "stable") {
            await pc.setLocalDescription({ type: "rollback" }).catch(() => {});
          }
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          for (const cand of iceQueueRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          iceQueueRef.current = [];
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (eventCallType === "video" && callTypeRef.current === "audio") {
            setCallType("video");
            callTypeRef.current = "video";
          }
          signaling.sendSignal("call_answer", callId, callTypeRef.current, { sdp: answer });
        } catch {
          signaling.sendSignal("call_end", callId, callTypeRef.current, { reason: "answer_failed" });
          transitionToTerminal("FAILED", "Failed to negotiate media.", true);
        }
        return;
      }

      if (type === "call_answer" && payload.sdp) {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          for (const cand of iceQueueRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          iceQueueRef.current = [];
        } catch {
          transitionToTerminal("FAILED", "Failed to complete handshake.", true);
        }
        return;
      }

      if (type === "ice_candidate" && payload.candidate) {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
        } else {
          iceQueueRef.current.push(payload.candidate);
        }
        return;
      }

      if (type === "call_reject") {
        transitionToTerminal("REJECTED", "Call declined.", true);
        return;
      }

      if (type === "call_busy") {
        transitionToTerminal("BUSY", "Partner is busy on another call.", true);
        return;
      }

      if (type === "call_timeout") {
        transitionToTerminal("TIMEOUT", isIncoming ? "Missed call." : "No answer.", false);
        return;
      }

      if (type === "call_unavailable") {
        transitionToTerminal("ENDED", "Partner is offline right now.", true);
        return;
      }

      if (type === "call_end") {
        const reason = payload.reason;
        const msg =
          reason === "cancelled"
            ? "Missed call."
            : reason === "peer_disconnected"
            ? "Partner disconnected."
            : "Call ended.";
        transitionToTerminal("ENDED", msg, true);
        return;
      }

      if (type === "call_error") {
        const reason = String(payload.reason || "");
        const errorMap: Record<string, string> = {
          invalid_session_token: "Session expired. Please log out and log back in.",
          unauthorized_participant: "Only Him and Her can place calls.",
          call_already_in_progress: "A call is already in progress.",
          invalid_receiver: "Invalid call recipient.",
          invalid_or_ended_call: "Call already ended.",
        };
        transitionToTerminal("FAILED", errorMap[reason] || "Call interrupted. Please try again.", true);
        return;
      }

      if (type === "call_media_state") {
        if (typeof payload.muted === "boolean") setPartnerMuted(payload.muted);
        if (typeof payload.videoOff === "boolean") setPartnerVideoOff(payload.videoOff);
        return;
      }

      if (type === "call_reaction" && payload.emoji) {
        setIncomingReaction({ id: `${Date.now()}_${Math.random()}`, emoji: payload.emoji });
      }
    },
    [
      clearTimers,
      createPeerConnection,
      isIncoming,
      media.localStreamRef,
      signaling,
      soundEnabledRef,
      transitionToTerminal,
    ]
  );

  // ── 7. Duration Timer & Connection Quality Polling ──
  useEffect(() => {
    if (callState !== "CONNECTED") return;
    const secTimer = setInterval(() => {
      setCallDurationSec((s) => s + 1);
    }, 1000);

    const statsTimer = setInterval(async () => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        const stats = await pc.getStats();
        let rtt = 0;
        stats.forEach((report) => {
          if (
            report.type === "candidate-pair" &&
            report.state === "succeeded" &&
            typeof report.currentRoundTripTime === "number"
          ) {
            rtt = report.currentRoundTripTime;
          }
        });
        if (callStateRef.current === "CONNECTED") {
          setConnectionLabel(rtt > 0.35 ? "Poor connection" : "Connected");
        }
      } catch {}
    }, 3000);

    return () => {
      clearInterval(secTimer);
      clearInterval(statsTimer);
    };
  }, [callState]);

  const sendSignalRef = useRef(sendSignal);
  sendSignalRef.current = sendSignal;
  const stopAllTracksRef = useRef(stopAllTracks);
  stopAllTracksRef.current = stopAllTracks;
  const releaseResourcesRef = useRef(releaseResources);
  releaseResourcesRef.current = releaseResources;

  // ── 8. Unlock Audio on First Gesture & Tab Refresh / Browser Close Cleanup ──
  useEffect(() => {
    const onFirstInteraction = () => unlockAudio();
    window.addEventListener("pointerdown", onFirstInteraction, { passive: true });

    const onBeforeUnload = () => {
      const callId = activeCallIdRef.current;
      if (callId && !TERMINAL_STATES.has(callStateRef.current) && callStateRef.current !== "IDLE") {
        sendSignalRef.current("call_end", callId, callTypeRef.current, { reason: "tab_closed" });
      }
      stopAllTracksRef.current();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("pointerdown", onFirstInteraction);
      window.removeEventListener("beforeunload", onBeforeUnload);
      releaseResourcesRef.current(false);
    };
  }, []);

  return {
    callState,
    callType,
    isIncoming,
    localStream: media.localStream,
    remoteStream,
    isMuted: media.isMuted,
    isVideoOff: media.isVideoOff,
    facingMode: media.facingMode,
    audioOutputs: media.audioOutputs,
    selectedAudioOutputId: media.selectedAudioOutputId,
    setSelectedAudioOutputId: media.setSelectedAudioOutputId,
    supportsAudioOutputSelection: media.supportsAudioOutputSelection,
    partnerMuted,
    partnerVideoOff,
    callDurationSec,
    connectionLabel,
    isMinimized,
    setIsMinimized,
    activeFilter,
    setActiveFilter,
    incomingReaction,
    callBanner,
    initiateCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute: handleToggleMute,
    toggleVideo: handleToggleVideo,
    flipCamera: handleFlipCamera,
    sendReaction,
    handleSignalEvent,
  };
}
