export type CallMachineState =
  | "IDLE"
  | "CALLING"
  | "RINGING"
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING"
  | "ENDED"
  | "REJECTED"
  | "BUSY"
  | "TIMEOUT"
  | "FAILED"
  | "CANCELLED";

export type CallType = "audio" | "video";

export type VideoFilter = "none" | "warm" | "rose" | "bw" | "soft";

export type ConnectionStatusLabel =
  | "Connecting..."
  | "Connected"
  | "Poor connection"
  | "Reconnecting..."
  | "Connection failed";

export type CallSignalType =
  | "call_initiate"
  | "call_ringing"
  | "call_accept"
  | "call_reject"
  | "call_offer"
  | "call_answer"
  | "ice_candidate"
  | "call_end"
  | "call_busy"
  | "call_timeout"
  | "call_unavailable"
  | "call_error"
  | "call_media_state"
  | "call_reaction";

export interface CallSignalEvent {
  type: CallSignalType;
  call_id: string;
  sender?: string;
  receiver?: string;
  call_type: CallType;
  payload?: Record<string, any>;
}

export interface AudioOutputDevice {
  deviceId: string;
  label: string;
}

export function formatCallDuration(sec: number): string {
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
