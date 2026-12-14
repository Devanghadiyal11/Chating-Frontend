"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { AudioOutputDevice, CallType } from "@/lib/callTypes";

function mapMediaError(err: unknown, callType: CallType): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return callType === "video"
      ? "Camera or microphone permission was denied. Please allow access in your browser settings."
      : "Microphone permission was denied. Please allow microphone access in your browser settings.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return callType === "video"
      ? "No camera or microphone was found on this device."
      : "No microphone was found on this device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera or microphone is already in use by another app.";
  }
  if (name === "OverconstrainedError") {
    return "Requested camera settings are not supported by this device.";
  }
  return "Unable to access media devices. Please check browser permissions.";
}

export function useMediaDevices() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [audioOutputs, setAudioOutputs] = useState<AudioOutputDevice[]>([]);
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState<string>("default");
  const [mediaError, setMediaError] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isVideoOffRef = useRef(isVideoOff);
  isVideoOffRef.current = isVideoOff;

  const supportsAudioOutputSelection =
    typeof window !== "undefined" &&
    typeof HTMLMediaElement !== "undefined" &&
    "setSinkId" in HTMLMediaElement.prototype;

  const refreshAudioOutputs = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === "audiooutput")
        .map((d, idx) => ({
          deviceId: d.deviceId || `output-${idx}`,
          label: d.label || `Speaker ${idx + 1}`,
        }));
      setAudioOutputs(outputs);
    } catch {
      // Ignore enumeration errors on restricted browsers
    }
  }, []);

  const stopAllTracks = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setIsMuted(false);
    setIsVideoOff(false);
    setFacingMode("user");
  }, []);

  const requestMedia = useCallback(
    async (callType: CallType, facing: "user" | "environment" = "user"): Promise<MediaStream> => {
      setMediaError(null);
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        const msg = "WebRTC media APIs are not supported in this browser (HTTPS required).";
        setMediaError(msg);
        throw new Error(msg);
      }

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

      // Audio-only calls MUST NOT request camera permissions
      if (callType === "audio") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: false,
          });
          stream.getTracks().forEach((t) => {
            t.onended = () => setMediaError("Microphone was disconnected.");
          });
          localStreamRef.current = stream;
          setLocalStream(stream);
          setIsMuted(false);
          setIsVideoOff(true);
          setFacingMode("user");
          refreshAudioOutputs();
          return stream;
        } catch (err) {
          const msg = mapMediaError(err, "audio");
          setMediaError(msg);
          throw new Error(msg);
        }
      }

      // Video call: request audio + video with graceful fallbacks for devices/webcams
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: {
              facingMode: facing,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          });
        } catch (primaryErr) {
          const primaryName = primaryErr instanceof DOMException ? primaryErr.name : "";
          if (primaryName === "NotAllowedError" || primaryName === "PermissionDeniedError") {
            throw primaryErr;
          }
          // Fallback 1: relaxed constraints (works on desktop webcams & older Android/iOS)
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: true,
            });
          } catch (relaxedErr) {
            const relaxedName = relaxedErr instanceof DOMException ? relaxedErr.name : "";
            if (relaxedName === "NotAllowedError" || relaxedName === "PermissionDeniedError") {
              throw relaxedErr;
            }
            // Fallback 2: video-only if device has no microphone
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: true,
              });
            } catch {
              throw primaryErr;
            }
          }
        }

        const hasVideo = stream.getVideoTracks().length > 0;
        stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        stream.getTracks().forEach((t) => {
          t.onended = () => {
            if (t.kind === "video") setIsVideoOff(true);
            else setMediaError("Microphone was disconnected.");
          };
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
        setIsMuted(false);
        setIsVideoOff(!hasVideo);
        setFacingMode(facing);
        refreshAudioOutputs();
        return stream;
      } catch (err) {
        const msg = mapMediaError(err, "video");
        setMediaError(msg);
        throw new Error(msg);
      }
    },
    [refreshAudioOutputs]
  );

  const toggleMute = useCallback((): boolean => {
    const stream = localStreamRef.current;
    if (!stream) return isMuted;
    const nextMuted = !isMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    return nextMuted;
  }, [isMuted]);

  const toggleVideo = useCallback(
    async (
      pc: RTCPeerConnection | null,
      onNeedsRenegotiation?: () => Promise<void>
    ): Promise<boolean> => {
      const stream = localStreamRef.current;
      if (!stream) return isVideoOff;

      const videoTracks = stream.getVideoTracks();
      const nextOff = !isVideoOff;

      if (videoTracks.length > 0) {
        videoTracks.forEach((t) => {
          t.enabled = !nextOff;
        });
        setIsVideoOff(nextOff);
        return nextOff;
      }

      // Upgrade audio-only stream to include camera if user enables video
      if (!nextOff && pc && navigator.mediaDevices?.getUserMedia) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          const newTrack = camStream.getVideoTracks()[0];
          if (newTrack) {
            stream.addTrack(newTrack);
            pc.addTrack(newTrack, stream);
            setLocalStream(new MediaStream(stream.getTracks()));
            setIsVideoOff(false);
            if (onNeedsRenegotiation) await onNeedsRenegotiation();
            return false;
          }
        } catch (err) {
          setMediaError(mapMediaError(err, "video"));
        }
      }
      return isVideoOff;
    },
    [facingMode, isVideoOff]
  );

  const flipCamera = useCallback(
    async (pc: RTCPeerConnection | null) => {
      const stream = localStreamRef.current;
      if (!stream || !pc || !navigator.mediaDevices?.getUserMedia) return;

      const nextFacing = facingMode === "user" ? "environment" : "user";
      try {
        // Stop existing video tracks before opening the other camera (required on many mobile devices)
        stream.getVideoTracks().forEach((oldTrack) => {
          stream.removeTrack(oldTrack);
          oldTrack.stop();
        });

        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const newTrack = camStream.getVideoTracks()[0];
        if (!newTrack) return;

        newTrack.enabled = !isVideoOffRef.current;
        const sender = pc.getSenders().find((s) => s.track?.kind === "video");
        if (sender) {
          await sender.replaceTrack(newTrack);
        }

        stream.addTrack(newTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
        setFacingMode(nextFacing);
      } catch (err) {
        setMediaError(mapMediaError(err, "video"));
      }
    },
    [facingMode]
  );

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.addEventListener) return;
    const handler = () => refreshAudioOutputs();
    navigator.mediaDevices.addEventListener("devicechange", handler);
    return () => navigator.mediaDevices.removeEventListener("devicechange", handler);
  }, [refreshAudioOutputs]);

  return {
    localStream,
    localStreamRef,
    isMuted,
    isMutedRef,
    isVideoOff,
    isVideoOffRef,
    facingMode,
    audioOutputs,
    selectedAudioOutputId,
    setSelectedAudioOutputId,
    supportsAudioOutputSelection,
    mediaError,
    setMediaError,
    requestMedia,
    toggleMute,
    toggleVideo,
    flipCamera,
    stopAllTracks,
  };
}
