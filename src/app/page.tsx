"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { API_BASE, getWsUrl, getAuthHeaders } from "@/lib/config";
import {
  ChatMessage,
  ThemeType,
  PendingMessage,
  AppEvent,
} from "@/lib/types";
import {
  savePendingMessage,
  getPendingMessages,
  removePendingMessage,
  updatePendingMessageContent,
  clearPendingMessages,
} from "@/lib/indexedDb";
import { encryptPhoto, decryptPhoto, decryptMessages } from "@/lib/crypto";
import {
  playMessageChime,
  playLoveNudgeChime,
  burstHearts,
} from "@/lib/audio";
import { Header } from "@/components/Header";
import { MessageList } from "@/components/MessageList";
import { ChatInput } from "@/components/ChatInput";
import { Sidebar } from "@/components/Sidebar";
import { CallOverlay } from "@/components/call/CallOverlay";
import { useWebRTC } from "@/hooks/useWebRTC";
import { CallSignalEvent } from "@/lib/callTypes";

// Modals
import { ThemeModal } from "@/components/modals/ThemeModal";
import { PhotoLightboxModal } from "@/components/modals/PhotoLightboxModal";
import { AnniversaryModal } from "@/components/modals/AnniversaryModal";
import { LoginModal } from "@/components/modals/LoginModal";
import { ClearConfirmModal } from "@/components/modals/ClearConfirmModal";
import { DeleteMessageModal, DeleteMode } from "@/components/modals/DeleteMessageModal";
import { MediaVaultModal } from "@/components/modals/MediaVaultModal";

// Helper: Determine if two message representations refer to the exact same message
function isSameMessage(a: ChatMessage, b: ChatMessage): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  if (a.clientMessageId && b.clientMessageId && a.clientMessageId === b.clientMessageId) return true;
  if (a.id && b.clientMessageId && a.id === b.clientMessageId) return true;
  if (a.clientMessageId && b.id && a.clientMessageId === b.id) return true;
  return false;
}

// Helper: Extract absolute calendar datetime in milliseconds
function getMessageDatetimeMs(m: ChatMessage): number {
  if (m.datetime) {
    const parsed = Date.parse(m.datetime);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  if (typeof m.created_at === "string") {
    const parsed = Date.parse(m.created_at);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  } else if (typeof m.created_at === "number" && m.created_at > 0) {
    return m.created_at;
  }
  if (m.time_ms && Number(m.time_ms) > 0) {
    return Number(m.time_ms);
  }
  if (m.seq && Number(m.seq) > 0) {
    return Number(m.seq);
  }
  return 0;
}

// Helper: Merge and deduplicate messages seamlessly without ghost duplicates or empty bubbles, strictly respecting clear boundary
function mergeMessages(
  current: ChatMessage[],
  incoming: ChatMessage[],
  clearedBeforeSeq: number = 0,
  clearedAtMs: number = 0,
  currentUser: string = ""
): ChatMessage[] {
  const userLower = currentUser.trim().toLowerCase();
  const isPostClear = (m: ChatMessage) => {
    if (userLower && Array.isArray(m.deletedFor) && m.deletedFor.some((u) => u.toLowerCase() === userLower)) {
      return false;
    }
    if (!Boolean(m.isDeletedForEveryone || m.content?.trim() || m.image || m.audio)) return false;
    const mSeq = Number(m.seq) || 0;
    const mTime = Number(m.time_ms) || getMessageDatetimeMs(m);
    if (clearedBeforeSeq > 0 && mSeq > 0 && mSeq <= clearedBeforeSeq) return false;
    if (clearedAtMs > 0 && mTime > 0 && mTime <= clearedAtMs) return false;
    return true;
  };

  const validIncoming = incoming.filter(isPostClear);
  const result = current.filter(isPostClear);
  if (validIncoming.length === 0) return result;

  // Build fast-lookup index map for O(1) lookups
  const map = new Map<string, number>();

  result.forEach((m, idx) => {
    if (m.id) map.set(m.id, idx);
    if (m.clientMessageId) map.set(m.clientMessageId, idx);
  });

  for (const item of validIncoming) {
    let existingIndex = -1;
    if (item.id && map.has(item.id)) {
      existingIndex = map.get(item.id)!;
    } else if (item.clientMessageId && map.has(item.clientMessageId)) {
      existingIndex = map.get(item.clientMessageId)!;
    }

    if (existingIndex !== -1 && existingIndex < result.length) {
      const existing = result[existingIndex];
      const isDeleted = Boolean(item.isDeletedForEveryone || existing.isDeletedForEveryone);
      const merged: ChatMessage = isDeleted
        ? {
            ...existing,
            ...item,
            isDeletedForEveryone: true,
            deletedAt: item.deletedAt || existing.deletedAt,
            content: "",
            image: null,
            audio: null,
            audio_duration: undefined,
            reactions: {},
            isEdited: false,
            type: "chat",
            datetime: item.datetime || existing.datetime,
            created_at: item.created_at || existing.created_at,
          }
        : {
            ...existing,
            ...item,
            // Preserve decrypted photo if incoming item has encrypted or missing photo
            image:
              existing.image && !existing.image.startsWith("enc:v1:") && (!item.image || item.image.startsWith("enc:v1:"))
                ? existing.image
                : item.image || existing.image,
            // Preserve existing datetime if incoming lacks it
            datetime: item.datetime || existing.datetime,
            created_at: item.created_at || existing.created_at,
            isEdited: Boolean(item.isEdited || existing.isEdited),
            updatedAt: item.updatedAt || existing.updatedAt,
            status:
              item.status === "seen" || existing.status === "seen"
                ? "seen"
                : item.status === "delivered" || existing.status === "delivered"
                ? "delivered"
                : item.status || existing.status,
            reactions: { ...existing.reactions, ...item.reactions },
          };
      result[existingIndex] = merged;
      if (merged.id) map.set(merged.id, existingIndex);
      if (merged.clientMessageId) map.set(merged.clientMessageId, existingIndex);
    } else {
      const newIdx = result.length;
      result.push(item);
      if (item.id) map.set(item.id, newIdx);
      if (item.clientMessageId) map.set(item.clientMessageId, newIdx);
    }
  }

  // Consistent, transitive chronological sort by full calendar datetime -> sequence -> ID
  return result
    .filter(isPostClear)
    .sort((a, b) => {
      const aDt = getMessageDatetimeMs(a);
      const bDt = getMessageDatetimeMs(b);
      if (aDt !== bDt) {
        return aDt - bDt;
      }
      const aSeq = Number(a.seq) || 0;
      const bSeq = Number(b.seq) || 0;
      if (aSeq !== bSeq) {
        return aSeq - bSeq;
      }
      return (a.id || "").localeCompare(b.id || "");
    });
}

export default function ChatPage() {
  const [mounted, setMounted] = useState(false);

  // Session & User
  const [currentUser, setCurrentUser] = useState("");
  const [currentAvatar, setCurrentAvatar] = useState("🐻");
  const [sessionToken, setSessionToken] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Room State
  const [coupleName, setCoupleName] = useState("Our Sweet Space 💕");
  const [anniversaryDate, setAnniversaryDate] = useState("2024-02-14");
  const [daysTogether, setDaysTogether] = useState(0);
  const [disappearingMode, setDisappearingMode] = useState(0);
  const [currentTheme, setCurrentTheme] = useState<ThemeType>("rose");
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(false);

  // Love Nudge Cooldown
  const [nudgeCooldown, setNudgeCooldown] = useState(0);

  // Messages State
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Modals & Drawers
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [activePhoto, setActivePhoto] = useState<{ src: string; sender: string; time: string } | null>(null);
  const [anniversaryModalOpen, setAnniversaryModalOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [deleteTargetMsg, setDeleteTargetMsg] = useState<ChatMessage | null>(null);
  const [vaultOpen, setVaultOpen] = useState(false);

  // Connection & Offline Queue
  const [connectionStatus, setConnectionStatus] = useState<"connected" | "reconnecting" | "offline">("reconnecting");
  const [pendingCount, setPendingCount] = useState(0);

  // Partner last-seen timestamp (unix epoch seconds, null = unknown)
  const [partnerLastSeenTs, setPartnerLastSeenTs] = useState<number | null>(null);

  // Partner activity pattern (e.g. "Usually active at night 🌙")
  const [partnerActivityPattern, setPartnerActivityPattern] = useState<{ label: string; emoji: string } | null>(null);

  // Reply Target State
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);

  // Stable references for async callbacks and WebSocket listeners
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const sessionTokenRef = useRef(sessionToken);
  sessionTokenRef.current = sessionToken;

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const currentThemeRef = useRef(currentTheme);
  currentThemeRef.current = currentTheme;

  const wsRef = useRef<WebSocket | null>(null);
  const maxEventSeqRef = useRef<number>(0);
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const connectTimeRef = useRef<number>(0);

  // Server-controlled chat clear boundary
  const clearedBeforeSeqRef = useRef<number>(0);

  const sendQuickReplyRef = useRef<(text: string) => void>(() => {});
  const webrtc = useWebRTC({
    wsRef,
    sessionTokenRef,
    currentUserRef,
    soundEnabledRef,
    onSendQuickReply: (text) => sendQuickReplyRef.current(text),
  });
  const handleCallSignalRef = useRef<(msg: CallSignalEvent) => void>(() => {});
  handleCallSignalRef.current = webrtc.handleSignalEvent;
  const clearedAtMsRef = useRef<number>(0);

  // Helper to update clear boundary and prune stale messages
  const updateClearBoundary = useCallback((cSeq: number, cMs: number) => {
    let changed = false;
    if (cSeq && cSeq > clearedBeforeSeqRef.current) {
      clearedBeforeSeqRef.current = cSeq;
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("couple_cleared_seq", String(cSeq));
      }
      changed = true;
    }
    if (cMs && cMs > clearedAtMsRef.current) {
      clearedAtMsRef.current = cMs;
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("couple_cleared_at_ms", String(cMs));
      }
      changed = true;
    }
    if (changed) {
      setMessages((prev) =>
        prev.filter((m) => {
          const mSeq = Number(m.seq) || 0;
          const mTime = Number(m.time_ms) || getMessageDatetimeMs(m);
          if (mSeq > 0 && mSeq <= clearedBeforeSeqRef.current) return false;
          if (mTime > 0 && mTime <= clearedAtMsRef.current) return false;
          return true;
        })
      );
    }
  }, []);

  // Refresh pending items count from IndexedDB
  const refreshPendingCount = useCallback(async () => {
    try {
      const items = await getPendingMessages();
      setPendingCount(items.length);
    } catch {}
  }, []);

  // Calculate days together
  const calcDays = useCallback((dateStr: string) => {
    const start = new Date(dateStr);
    const now = new Date();
    const diff = Math.floor(Math.abs(now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    setDaysTogether(diff);
  }, []);

  // Stable Set Theme Helper
  const applyThemeStyle = useCallback((theme: ThemeType) => {
    if (currentThemeRef.current === theme && typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === theme) {
      return;
    }
    currentThemeRef.current = theme;
    setCurrentTheme(theme);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("couple_theme", theme);
    }
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", theme);
    }
  }, []);

  // Initial Load & Session Initialization
  useEffect(() => {
    setMounted(true);
    connectTimeRef.current = Date.now();
    refreshPendingCount();

    const savedUser = localStorage.getItem("couple_user");
    const savedToken = localStorage.getItem("couple_token");
    const savedAv = localStorage.getItem("couple_avatar") || "🐻";
    const savedTheme = (localStorage.getItem("couple_theme") as ThemeType) || "rose";
    const savedClearSeq = Number(localStorage.getItem("couple_cleared_seq") || "0");
    const savedClearMs = Number(localStorage.getItem("couple_cleared_at_ms") || "0");
    if (savedClearSeq > 0) clearedBeforeSeqRef.current = savedClearSeq;
    if (savedClearMs > 0) clearedAtMsRef.current = savedClearMs;

    applyThemeStyle(savedTheme);

    if (savedUser && savedToken) {
      const lower = savedUser.trim().toLowerCase();
      if (lower === "him" || lower === "her") {
        const canonical = lower === "him" ? "Him" : "Her";
        setCurrentUser(canonical);
        setSessionToken(savedToken);
        setCurrentAvatar(savedAv);
        setIsLoggedIn(true);
      } else {
        localStorage.removeItem("couple_user");
        localStorage.removeItem("couple_token");
      }
    }

    const onOnline = () => setConnectionStatus("reconnecting");
    const onOffline = () => setConnectionStatus("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onLeave = () => {
      const u = currentUserRef.current;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.close();
        } catch {}
      }
      if (u && typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon(`${API_BASE}/api/leave?username=${encodeURIComponent(u)}`);
      }
    };
    window.addEventListener("beforeunload", onLeave);
    window.addEventListener("pagehide", onLeave);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeunload", onLeave);
      window.removeEventListener("pagehide", onLeave);
    };
  }, [refreshPendingCount, applyThemeStyle]);

  // Send ACK for partner's message
  const sendAck = useCallback((msgId: string, status: "delivered" | "seen" = "delivered") => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "ack", msg_id: msgId, status }));
    } else {
      fetch(`${API_BASE}/api/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionTokenRef.current) },
        body: JSON.stringify({ msg_id: msgId, status }),
      }).catch(() => {});
    }
  }, []);

  // Unified Event Processor (Deduplication + Strict Sequence Ordering)
  const processEvent = useCallback((event: AppEvent, isCatchUp = false) => {
    if (!event) return;

    if (event.eventId && processedEventIdsRef.current.has(event.eventId)) {
      return;
    }
    if (event.eventId) {
      processedEventIdsRef.current.add(event.eventId);
    }

    if (event.seq) {
      maxEventSeqRef.current = Math.max(maxEventSeqRef.current, event.seq);
    }

    const { type, actorId, payload } = event;
    const isLive =
      !isCatchUp &&
      (!event.createdAt ||
        (Date.now() - event.createdAt < 10000 && event.createdAt >= connectTimeRef.current - 3000));

    switch (type) {
      case "message.created": {
        const chatItem: ChatMessage = payload as ChatMessage;
        if (!chatItem?.id) break;
        if (!chatItem.isDeletedForEveryone && !chatItem.content?.trim() && !chatItem.image && !chatItem.audio) break;
        if (
          Array.isArray(chatItem.deletedFor) &&
          chatItem.deletedFor.some((u) => u.toLowerCase() === currentUserRef.current.toLowerCase())
        ) {
          break;
        }

        const mSeq = Number(chatItem.seq) || 0;
        const mTime = Number(chatItem.time_ms) || getMessageDatetimeMs(chatItem);
        if (mSeq > 0 && mSeq <= clearedBeforeSeqRef.current) break;
        if (mTime > 0 && mTime <= clearedAtMsRef.current) break;

        const handleIncoming = (item: ChatMessage) => {
          const itemSeq = Number(item.seq) || 0;
          const itemTime = Number(item.time_ms) || getMessageDatetimeMs(item);
          if (itemSeq > 0 && itemSeq <= clearedBeforeSeqRef.current) return;
          if (itemTime > 0 && itemTime <= clearedAtMsRef.current) return;

          setMessages((prev) =>
            mergeMessages(prev, [item], clearedBeforeSeqRef.current, clearedAtMsRef.current, currentUserRef.current)
          );
          if (item.clientMessageId) {
            removePendingMessage(item.clientMessageId).then(() => refreshPendingCount());
          }
          if (!item.isDeletedForEveryone && actorId.toLowerCase() !== currentUserRef.current.toLowerCase() && isLive) {
            sendAck(item.id, "delivered");
            playMessageChime(soundEnabledRef.current);
          }
        };

        if (chatItem.image && chatItem.image.startsWith("enc:v1:")) {
          decryptPhoto(chatItem.image).then((decrypted) => {
            handleIncoming({ ...chatItem, image: decrypted });
          });
        } else {
          handleIncoming(chatItem);
        }
        break;
      }

      case "reaction.updated": {
        if (payload?.msg_id) {
          setMessages((prev) =>
            prev.map((m) => (m.id === payload.msg_id ? { ...m, reactions: payload.reactions } : m))
          );
          if (actorId.toLowerCase() !== currentUserRef.current.toLowerCase() && isLive) {
            burstHearts(12);
          }
        }
        break;
      }

      case "nudge.created": {
        if (isLive) {
          burstHearts(40);
          playLoveNudgeChime(soundEnabledRef.current);
        }
        break;
      }

      case "theme.updated": {
        if (payload?.theme && payload.theme !== currentThemeRef.current) {
          applyThemeStyle(payload.theme);
        }
        break;
      }

      case "settings.updated": {
        const conf = payload?.settings || {};
        if (conf.couple_name) setCoupleName(conf.couple_name);
        if (conf.anniversary_date) {
          setAnniversaryDate(conf.anniversary_date);
          calcDays(conf.anniversary_date);
        }
        if (conf.disappearing_mode !== undefined) setDisappearingMode(conf.disappearing_mode);
        if (conf.theme && conf.theme !== currentThemeRef.current) {
          applyThemeStyle(conf.theme);
        }
        const serverClearSeq = Number(conf.cleared_before_seq) || 0;
        const serverClearMs = Number(conf.cleared_at_ms) || 0;
        if (serverClearSeq > 0 || serverClearMs > 0) {
          updateClearBoundary(serverClearSeq, serverClearMs);
        }
        break;
      }

      case "message.deleted": {
        if (payload?.msg_id) {
          setMessages((prev) => prev.filter((m) => m.id !== payload.msg_id));
        }
        break;
      }

      case "message.edited": {
        const targetId = payload?.msg_id || payload?.id;
        if (targetId && typeof payload?.content === "string") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === targetId || m.clientMessageId === targetId
                ? {
                    ...m,
                    content: payload.content,
                    isEdited: true,
                    updatedAt: payload.updatedAt || new Date().toISOString(),
                  }
                : m
            )
          );
          updatePendingMessageContent(targetId, payload.content).catch(() => {});
        }
        break;
      }

      case "message.deleted_for_me": {
        const targetId = payload?.msg_id || payload?.id;
        const deletedForUser = payload?.deleted_for;
        if (
          targetId &&
          (!deletedForUser || deletedForUser.toLowerCase() === currentUserRef.current.toLowerCase())
        ) {
          setMessages((prev) => prev.filter((m) => m.id !== targetId && m.clientMessageId !== targetId));
          removePendingMessage(targetId).catch(() => {});
        }
        break;
      }

      case "message.deleted_for_everyone": {
        const targetId = payload?.msg_id || payload?.id;
        if (targetId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === targetId || m.clientMessageId === targetId
                ? {
                    ...m,
                    isDeletedForEveryone: true,
                    deletedAt: payload.deletedAt || new Date().toISOString(),
                    content: "",
                    image: null,
                    audio: null,
                    audio_duration: undefined,
                    reactions: {},
                    isEdited: false,
                    type: "chat",
                  }
                : m
            )
          );
          removePendingMessage(targetId).catch(() => {});
        }
        break;
      }

      case "chat.cleared": {
        const cSeq = Number(payload?.cleared_before_seq) || 0;
        const cMs = Number(payload?.cleared_at_ms) || 0;
        if (cSeq > 0 || cMs > 0) {
          updateClearBoundary(cSeq, cMs);
        }
        setMessages([]);
        clearPendingMessages().catch(() => {});
        refreshPendingCount();
        break;
      }

      default:
        break;
    }
  }, [sendAck, applyThemeStyle, calcDays, refreshPendingCount, updateClearBoundary]);

  // Catch-up Missed Events upon reconnect
  const syncMissedEvents = useCallback(async () => {
    const token = sessionTokenRef.current;
    if (!token) return;
    try {
      const afterSeq = Math.max(maxEventSeqRef.current, clearedBeforeSeqRef.current);
      const res = await fetch(`${API_BASE}/api/events?after_seq=${afterSeq}`, {
        headers: getAuthHeaders(token),
      });
      if (res.ok) {
        const data = await res.json();
        const serverClearSeq = Number(data.cleared_before_seq) || 0;
        const serverClearMs = Number(data.cleared_at_ms) || 0;
        if (serverClearSeq > 0 || serverClearMs > 0) {
          updateClearBoundary(serverClearSeq, serverClearMs);
        }
        if (data.events && Array.isArray(data.events)) {
          for (const ev of data.events) {
            processEvent(ev, true);
          }
        }
      }
    } catch {}
  }, [processEvent, updateClearBoundary]);

  // Part 1: Reload Chat Messages & Reactions (Runs every 5s at offset 0s)
  const syncMessages = useCallback(async () => {
    const user = currentUserRef.current;
    const token = sessionTokenRef.current;
    if (!user) return;

    try {
      const url = `${API_BASE}/api/messages?username=${encodeURIComponent(user)}`;
      const res = await fetch(url, { headers: getAuthHeaders(token) });
      if (res.ok) {
        const data = await res.json();
        const serverClearSeq = Number(data.cleared_before_seq) || 0;
        const serverClearMs = Number(data.cleared_at_ms) || 0;
        if (serverClearSeq > 0 || serverClearMs > 0) {
          updateClearBoundary(serverClearSeq, serverClearMs);
        }

        let incoming: ChatMessage[] = (data.messages || []).filter(
          (m: ChatMessage) => Boolean(m.isDeletedForEveryone || m.content?.trim() || m.image || m.audio)
        );
        const incomingIds = new Set(incoming.map((m) => m.id));
        if (incoming.length > 0) {
          incoming = await decryptMessages(incoming);
          incoming.forEach((m) => {
            if (!m.isDeletedForEveryone && m.sender.toLowerCase() !== user.toLowerCase() && m.status !== "delivered" && m.status !== "seen") {
              sendAck(m.id, "delivered");
            }
          });
          setMessages((prev) => {
            const pruned = prev.filter((m) => m.status === "pending" || incomingIds.has(m.id));
            return mergeMessages(pruned, incoming, clearedBeforeSeqRef.current, clearedAtMsRef.current, user);
          });
        } else {
          setMessages((prev) =>
            prev.filter((m) => m.status === "pending" && !clearedAtMsRef.current)
          );
        }
      }
    } catch {}
  }, [sendAck, updateClearBoundary]);

  // Part 2: Reload Partner Presence (Runs every 5s at offset 1s)
  const syncPresence = useCallback(async () => {
    const user = currentUserRef.current;
    const token = sessionTokenRef.current;
    if (!user) return;

    try {
      const usersRes = await fetch(`${API_BASE}/api/users?username=${encodeURIComponent(user)}`, {
        headers: getAuthHeaders(token),
      });
      if (usersRes.ok) {
        const data = await usersRes.json();
        if (data.users && Array.isArray(data.users)) {
          setOnlineUsers(data.users);
        }
      }

      // Fetch last-seen timestamps for partner
      const lsRes = await fetch(`${API_BASE}/api/last-seen?username=${encodeURIComponent(user)}`, {
        headers: getAuthHeaders(token),
      });
      if (lsRes.ok) {
        const lsData = await lsRes.json();
        const partnerKey = user.toLowerCase() === "him" ? "Her" : "Him";
        const partnerTs = lsData.last_seen?.[partnerKey];
        if (partnerTs) {
          setPartnerLastSeenTs(partnerTs as number);
        }
      }

      // Fetch partner's activity pattern (which time of day they're usually online)
      const partnerKey = user.toLowerCase() === "him" ? "Her" : "Him";
      const apRes = await fetch(`${API_BASE}/api/activity-pattern?username=${encodeURIComponent(partnerKey)}`, {
        headers: getAuthHeaders(token),
      });
      if (apRes.ok) {
        const apData = await apRes.json();
        const pattern = apData.patterns?.[partnerKey];
        if (pattern?.label) {
          setPartnerActivityPattern({ label: pattern.label, emoji: pattern.emoji });
        }
      }
    } catch {}
  }, []);

  // Part 3: Reload Couple Settings, Days Together & Theme (Runs every 5s at offset 2s)
  const syncSettings = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/settings`);
      if (res.ok) {
        const conf = await res.json();
        if (conf.couple_name) setCoupleName(conf.couple_name);
        if (conf.anniversary_date) {
          setAnniversaryDate(conf.anniversary_date);
          calcDays(conf.anniversary_date);
        }
        if (conf.disappearing_mode !== undefined) setDisappearingMode(conf.disappearing_mode);
        if (conf.theme && conf.theme !== currentThemeRef.current) {
          applyThemeStyle(conf.theme);
        }
        const serverClearSeq = Number(conf.cleared_before_seq) || 0;
        const serverClearMs = Number(conf.cleared_at_ms) || 0;
        if (serverClearSeq > 0 || serverClearMs > 0) {
          updateClearBoundary(serverClearSeq, serverClearMs);
        }
      }
    } catch {}
  }, [calcDays, applyThemeStyle, updateClearBoundary]);

  // Persistent Chat: Initial fetch of full chat history on join / rejoin
  const loadHistory = useCallback(async () => {
    const user = currentUserRef.current;
    const token = sessionTokenRef.current;
    if (!user) return;

    try {
      const url = `${API_BASE}/api/messages?username=${encodeURIComponent(user)}`;
      const res = await fetch(url, { headers: getAuthHeaders(token) });
      if (res.ok) {
        const data = await res.json();
        const serverClearSeq = Number(data.cleared_before_seq) || 0;
        const serverClearMs = Number(data.cleared_at_ms) || 0;
        if (serverClearSeq > 0 || serverClearMs > 0) {
          updateClearBoundary(serverClearSeq, serverClearMs);
        }

        let incoming: ChatMessage[] = (data.messages || []).filter(
          (m: ChatMessage) => Boolean(m.isDeletedForEveryone || m.content?.trim() || m.image || m.audio)
        );
        const incomingIds = new Set(incoming.map((m) => m.id));
        if (incoming.length > 0) {
          incoming = await decryptMessages(incoming);
          incoming.forEach((m) => {
            if (!m.isDeletedForEveryone && m.sender.toLowerCase() !== user.toLowerCase() && m.status !== "delivered" && m.status !== "seen") {
              sendAck(m.id, "delivered");
            }
          });
          setMessages((prev) => {
            const pruned = prev.filter((m) => m.status === "pending" || incomingIds.has(m.id));
            return mergeMessages(pruned, incoming, clearedBeforeSeqRef.current, clearedAtMsRef.current, user);
          });
        } else {
          setMessages((prev) =>
            prev.filter((m) => m.status === "pending" && !clearedAtMsRef.current)
          );
        }
      }
    } catch {}
  }, [sendAck, updateClearBoundary]);

  const loadSettings = syncSettings;

  // Flush Outgoing Offline IndexedDB Queue
  const flushQueue = useCallback(async () => {
    try {
      const queue = await getPendingMessages();
      if (!queue.length) return;
      for (const item of queue) {
        if (!item.content?.trim() && !item.image && !item.audio) {
          await removePendingMessage(item.clientMessageId);
          continue;
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify(item));
          await removePendingMessage(item.clientMessageId);
          setMessages((prev) =>
            prev.map((m) => (m.clientMessageId === item.clientMessageId || m.id === item.clientMessageId ? { ...m, status: "sent" } : m))
          );
        } else {
          const res = await fetch(`${API_BASE}/api/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionTokenRef.current) },
            body: JSON.stringify(item),
          });
          if (res.ok) {
            await removePendingMessage(item.clientMessageId);
            setMessages((prev) =>
              prev.map((m) => (m.clientMessageId === item.clientMessageId || m.id === item.clientMessageId ? { ...m, status: "sent" } : m))
            );
          }
        }
      }
      refreshPendingCount();
    } catch (e) {
      console.warn("[Queue] Error flushing offline items:", e);
    }
  }, [refreshPendingCount]);

  // Connect WebSocket & Wire Event Stream
  useEffect(() => {
    if (!isLoggedIn) return;

    let ws: WebSocket | null = null;
    let heartbeat: NodeJS.Timeout | null = null;
    let reconnectTimeout: NodeJS.Timeout | null = null;
    let isCleanedUp = false;

    const connect = () => {
      const user = currentUserRef.current;
      const token = sessionTokenRef.current;
      if (!user) return;

      const url = getWsUrl(user, token);
      ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (isCleanedUp) return;
        connectTimeRef.current = Date.now();
        setConnectionStatus("connected");
        fetch(`${API_BASE}/api/purge_dummies`).catch(() => {});
        flushQueue();
        loadHistory();
        syncMissedEvents();
        loadSettings();

        heartbeat = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 15000);
      };

      ws.onmessage = (e) => {
        if (isCleanedUp) return;
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "pong") return;

          // 1. Process Unified Event Envelope
          if (msg.type === "event" && msg.event) {
            processEvent(msg.event, false);
            return;
          }

          // 2. Presence & Delivery Status Updates
          if (msg.type === "msg_status") {
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.msg_id ? { ...m, status: msg.status } : m))
            );
            return;
          }

          if (msg.type === "partner_online") {
            const partnerUser = msg.username || (currentUserRef.current.toLowerCase() === "him" ? "Her" : "Him");
            setOnlineUsers((prev) => Array.from(new Set([...prev, partnerUser])));
            setMessages((prev) =>
              prev.map((m) => (m.status === "sent" ? { ...m, status: "delivered" } : m))
            );
            return;
          }

          if (msg.type === "partner_offline") {
            const offlineUser = msg.username ? msg.username.toLowerCase() : "";
            setOnlineUsers((prev) => prev.filter((u) => u.toLowerCase() !== offlineUser));
            if (msg.last_seen_ts) {
              setPartnerLastSeenTs(msg.last_seen_ts as number);
            }
            return;
          }

          if (msg.type === "users_update") {
            const users: string[] = msg.users || [];
            setOnlineUsers(users);
            return;
          }

          if (msg.type === "theme_update") {
            if (msg.theme && msg.theme !== currentThemeRef.current) {
              applyThemeStyle(msg.theme);
            }
            return;
          }

          if (msg.type === "settings_update") {
            const conf = msg.settings || {};
            if (conf.couple_name) setCoupleName(conf.couple_name);
            if (conf.anniversary_date) {
              setAnniversaryDate(conf.anniversary_date);
              calcDays(conf.anniversary_date);
            }
            if (conf.theme && conf.theme !== currentThemeRef.current) {
              applyThemeStyle(conf.theme);
            }
            const serverClearSeq = Number(conf.cleared_before_seq) || 0;
            const serverClearMs = Number(conf.cleared_at_ms) || 0;
            if (serverClearSeq > 0 || serverClearMs > 0) {
              updateClearBoundary(serverClearSeq, serverClearMs);
            }
            return;
          }

          if (msg.type === "chat_cleared") {
            const cSeq = Number(msg.cleared_before_seq) || 0;
            const cMs = Number(msg.cleared_at_ms) || 0;
            if (cSeq > 0 || cMs > 0) {
              updateClearBoundary(cSeq, cMs);
            }
            setMessages([]);
            clearPendingMessages().catch(() => {});
            refreshPendingCount();
            return;
          }

          if (msg.type === "nudge") {
            burstHearts(40);
            playLoveNudgeChime(soundEnabledRef.current);
            return;
          }

          if (msg.type === "delete_message") {
            setMessages((prev) => prev.filter((m) => m.id !== msg.msg_id));
            return;
          }

          if (msg.type === "message_edited") {
            const targetId = msg.msg_id || msg.id;
            if (targetId && typeof msg.content === "string") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === targetId || m.clientMessageId === targetId
                    ? {
                        ...m,
                        content: msg.content,
                        isEdited: true,
                        updatedAt: msg.updatedAt || new Date().toISOString(),
                      }
                    : m
                )
              );
            }
            return;
          }

          if (msg.type === "message_deleted_for_me") {
            const targetId = msg.msg_id || msg.id;
            if (
              targetId &&
              (!msg.deleted_for || msg.deleted_for.toLowerCase() === currentUserRef.current.toLowerCase())
            ) {
              setMessages((prev) => prev.filter((m) => m.id !== targetId && m.clientMessageId !== targetId));
              removePendingMessage(targetId).catch(() => {});
            }
            return;
          }

          if (msg.type === "message_deleted_for_everyone") {
            const targetId = msg.msg_id || msg.id;
            if (targetId) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === targetId || m.clientMessageId === targetId
                    ? {
                        ...m,
                        isDeletedForEveryone: true,
                        deletedAt: msg.deletedAt || new Date().toISOString(),
                        content: "",
                        image: null,
                        audio: null,
                        audio_duration: undefined,
                        reactions: {},
                        isEdited: false,
                        type: "chat",
                      }
                    : m
                )
              );
              removePendingMessage(targetId).catch(() => {});
            }
            return;
          }

          if (msg.type === "reaction_update") {
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.msg_id ? { ...m, reactions: msg.reactions } : m))
            );
            return;
          }

          if (
            typeof msg.type === "string" &&
            (msg.type.startsWith("call_") || msg.type === "ice_candidate")
          ) {
            handleCallSignalRef.current(msg);
            return;
          }

          // Legacy chat / photo / audio payload fallback
          const chatItem: ChatMessage = msg;
          if (chatItem.id) {
            if (!chatItem.isDeletedForEveryone && !chatItem.content?.trim() && !chatItem.image && !chatItem.audio) return;

            const mSeq = Number(chatItem.seq) || 0;
            const mTime = Number(chatItem.time_ms) || getMessageDatetimeMs(chatItem);
            if (mSeq > 0 && mSeq <= clearedBeforeSeqRef.current) return;
            if (mTime > 0 && mTime <= clearedAtMsRef.current) return;

            const handleLegacyIncoming = (item: ChatMessage) => {
              const itemSeq = Number(item.seq) || 0;
              const itemTime = Number(item.time_ms) || getMessageDatetimeMs(item);
              if (itemSeq > 0 && itemSeq <= clearedBeforeSeqRef.current) return;
              if (itemTime > 0 && itemTime <= clearedAtMsRef.current) return;

              setMessages((prev) => mergeMessages(prev, [item], clearedBeforeSeqRef.current, clearedAtMsRef.current));

              if (item.clientMessageId) {
                removePendingMessage(item.clientMessageId).then(() => refreshPendingCount());
              }

              if (item.sender && item.sender.toLowerCase() !== currentUserRef.current.toLowerCase()) {
                sendAck(item.id, "delivered");
                playMessageChime(soundEnabledRef.current);
              }
            };

            if (chatItem.image && chatItem.image.startsWith("enc:v1:")) {
              decryptPhoto(chatItem.image).then((dec) => {
                handleLegacyIncoming({ ...chatItem, image: dec });
              });
            } else {
              handleLegacyIncoming(chatItem);
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        if (isCleanedUp) return;
        setConnectionStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "reconnecting");
        if (heartbeat) clearInterval(heartbeat);
        reconnectTimeout = setTimeout(() => connect(), 2000);
      };

      ws.onerror = () => {
        if (isCleanedUp) return;
        setConnectionStatus("reconnecting");
      };
    };

    connect();
    loadHistory();
    syncPresence();

    // Dedicated 3-Second Reload: "In Our Space" partner presence reloads every 3 seconds
    const presenceInterval = setInterval(() => {
      syncPresence();
    }, 3000);

    // Staggered 5-Second Dispatcher: Reloads other parts of the app every 5 seconds, but NOT at the same time
    let tick = 0;
    const staggeredInterval = setInterval(() => {
      const phase = tick % 5;
      tick++;

      switch (phase) {
        case 0:
          // Part 1: Reload Chat Messages & Reactions (runs at t = 0s, 5s, 10s...)
          syncMessages();
          break;
        case 1:
          // Part 2: Heartbeat Ping / WebSocket Health
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: "ping" }));
          }
          break;
        case 2:
          // Part 3: Reload Couple Settings, Days Counter & Synced Theme (runs at t = 2s, 7s, 12s...)
          syncSettings();
          break;
        case 3:
          // Part 4: Reload Connection Health & Queue Flush (runs at t = 3s, 8s, 13s...)
          flushQueue();
          break;
        case 4:
          // Part 5: Smooth network breathing room (runs at t = 4s, 9s, 14s...)
          break;
      }
    }, 1000);

    return () => {
      isCleanedUp = true;
      if (ws) ws.close();
      if (heartbeat) clearInterval(heartbeat);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      clearInterval(staggeredInterval);
      clearInterval(presenceInterval);
    };
  }, [isLoggedIn, flushQueue, loadHistory, syncMessages, syncPresence, syncSettings, syncMissedEvents, loadSettings, calcDays, sendAck, applyThemeStyle, refreshPendingCount, processEvent, updateClearBoundary]);

  // Login handler
  const handleLogin = async (name: string, pin: string, avatar: string, remember: boolean) => {
    try {
      const res = await fetch(`${API_BASE}/api/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: name, pin }),
      });
      const data = await res.json();
      if (res.ok) {
        setCurrentUser(data.username);
        setSessionToken(data.token);
        setCurrentAvatar(avatar);
        setIsLoggedIn(true);

        if (remember) {
          localStorage.setItem("couple_user", data.username);
          localStorage.setItem("couple_token", data.token);
          localStorage.setItem("couple_avatar", avatar);
        }
        if (data.settings?.theme) applyThemeStyle(data.settings.theme);
        return { success: true };
      }
      return { success: false, error: data.detail || "Access denied" };
    } catch (e: unknown) {
      return { success: false, error: "Connection error: " + (e instanceof Error ? e.message : String(e)) };
    }
  };

  // Logout handler
  const handleLogout = () => {
    if (!confirm("Leave and lock your private chat?")) return;
    if (wsRef.current) wsRef.current.close();
    localStorage.removeItem("couple_user");
    localStorage.removeItem("couple_token");
    setMessages([]);
    clearPendingMessages().catch(() => {});
    setIsLoggedIn(false);
    setCurrentUser("");
    setSessionToken("");
  };

  // Send Message (Instant WebSocket dispatch, non-blocking background IndexedDB write)
  const handleSendMessage = async (content: string, stagedPhoto: string | null) => {
    if (!content?.trim() && !stagedPhoto) return; // Drop empty attempts

    const clientMessageId = "m_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const nowMs = Date.now();
    const nowIso = new Date().toISOString();
    const replyDoc = replyTarget
      ? {
          id: replyTarget.id,
          sender: replyTarget.sender,
          content: replyTarget.content,
          type: replyTarget.type,
        }
      : null;

    // 1. Instant optimistic local render with original photo so sender sees it with 0ms delay
    const localPayload: ChatMessage = {
      id: clientMessageId,
      clientMessageId,
      msg_id: clientMessageId,
      sender: currentUser,
      content,
      image: stagedPhoto,
      type: stagedPhoto ? "image" : "chat",
      timestamp: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      time_ms: nowMs,
      datetime: nowIso,
      created_at: nowIso,
      seq: nowMs,
      reply_to: replyDoc,
      status: "pending",
      reactions: {},
    };

    setMessages((prev) => mergeMessages(prev, [localPayload]));
    setReplyTarget(null);

    // 2. Encrypt photo payload before dispatching over the network
    let wireImage = stagedPhoto;
    if (stagedPhoto) {
      wireImage = await encryptPhoto(stagedPhoto);
    }

    const networkPayload: ChatMessage = {
      ...localPayload,
      image: wireImage,
    };

    // 3. Dispatch over WebSocket or HTTP IMMEDIATELY
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(networkPayload));
      setMessages((prev) =>
        prev.map((m) => (m.id === clientMessageId ? { ...m, status: "sent" } : m))
      );
    } else {
      fetch(`${API_BASE}/api/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify(networkPayload),
      }).then(async (res) => {
        if (res.ok) {
          removePendingMessage(clientMessageId).catch(() => {});
          refreshPendingCount();
          setMessages((prev) =>
            prev.map((m) => (m.id === clientMessageId ? { ...m, status: "sent" } : m))
          );
        }
      }).catch(() => {});
    }

    // 4. Asynchronously write encrypted payload to durable IndexedDB queue in background
    savePendingMessage(networkPayload as PendingMessage).then(refreshPendingCount).catch(() => {});
  };

  sendQuickReplyRef.current = (text: string) => {
    handleSendMessage(text, null);
  };

  // Send Audio Note (Instant WebSocket dispatch)
  const handleSendAudio = (audioBase64: string, durationSec: number) => {
    if (!audioBase64) return; // Drop empty attempts

    const clientMessageId = "m_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const nowMs = Date.now();
    const nowIso = new Date().toISOString();
    const replyDoc = replyTarget
      ? {
          id: replyTarget.id,
          sender: replyTarget.sender,
          content: replyTarget.content,
          type: replyTarget.type,
        }
      : null;

    const payload: ChatMessage = {
      id: clientMessageId,
      clientMessageId,
      msg_id: clientMessageId,
      sender: currentUser,
      audio: audioBase64,
      audio_duration: durationSec,
      type: "audio",
      timestamp: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
      time_ms: nowMs,
      datetime: nowIso,
      created_at: nowIso,
      seq: nowMs,
      reply_to: replyDoc,
      status: "pending",
      reactions: {},
    };

    setMessages((prev) => mergeMessages(prev, [payload]));
    setReplyTarget(null);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      setMessages((prev) =>
        prev.map((m) => (m.id === clientMessageId ? { ...m, status: "sent" } : m))
      );
    } else {
      fetch(`${API_BASE}/api/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify(payload),
      }).then(async (res) => {
        if (res.ok) {
          removePendingMessage(clientMessageId).catch(() => {});
          refreshPendingCount();
          setMessages((prev) =>
            prev.map((m) => (m.id === clientMessageId ? { ...m, status: "sent" } : m))
          );
        }
      }).catch(() => {});
    }

    savePendingMessage(payload as PendingMessage).then(refreshPendingCount).catch(() => {});
  };

  // Love Nudge with 5s Cooldown
  const handleSendNudge = () => {
    if (nudgeCooldown > 0) return;
    setNudgeCooldown(5);
    burstHearts(30);
    playLoveNudgeChime(soundEnabled);

    const interval = setInterval(() => {
      setNudgeCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "nudge" }));
    } else {
      fetch(`${API_BASE}/api/nudge`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify({ sender: currentUser }),
      });
    }
  };

  // Select Synced Theme
  const handleSelectTheme = (theme: ThemeType) => {
    applyThemeStyle(theme);
    burstHearts(18);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "theme_change", theme }));
    }
    fetch(`${API_BASE}/api/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
      body: JSON.stringify({ theme }),
    }).catch(() => {});
  };

  // Toggle Reaction
  const handleToggleReaction = async (msgId: string, emoji: string) => {
    burstHearts(10);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "reaction", msg_id: msgId, emoji }));
    } else {
      fetch(`${API_BASE}/api/reaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify({ msg_id: msgId, emoji, sender: currentUser }),
      });
    }
  };

  // Edit Message
  const handleEditMessage = async (
    msgId: string,
    newContent: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = newContent.trim();
    if (!trimmed) {
      return { ok: false, error: "Message cannot be empty" };
    }

    const target = messages.find((m) => m.id === msgId || m.clientMessageId === msgId);
    if (target?.status === "pending") {
      const nowIso = new Date().toISOString();
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId || m.clientMessageId === msgId
            ? { ...m, content: trimmed, isEdited: true, updatedAt: nowIso }
            : m
        )
      );
      await updatePendingMessageContent(target.clientMessageId || msgId, trimmed);
      return { ok: true };
    }

    try {
      const res = await fetch(`${API_BASE}/api/messages/${encodeURIComponent(msgId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(sessionTokenRef.current),
        },
        body: JSON.stringify({ content: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data?.detail || "Failed to edit message" };
      }

      const updated = data?.message;
      const nowIso = updated?.updatedAt || new Date().toISOString();
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId || m.clientMessageId === msgId
            ? {
                ...m,
                content: updated?.content ?? trimmed,
                isEdited: true,
                updatedAt: nowIso,
              }
            : m
        )
      );
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error while editing message" };
    }
  };

  // Delete Message Modal Trigger
  const handleDeleteMessage = (msg: ChatMessage) => {
    setDeleteTargetMsg(msg);
  };

  // Execute Delete Message (for_me or for_everyone)
  const handleConfirmDeleteMessage = async (
    msgId: string,
    mode: DeleteMode
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = messages.find((m) => m.id === msgId || m.clientMessageId === msgId);
    if (target?.status === "pending") {
      await removePendingMessage(target.clientMessageId || msgId);
      refreshPendingCount();
      setMessages((prev) => prev.filter((m) => m.id !== msgId && m.clientMessageId !== msgId));
      return { ok: true };
    }

    try {
      const res = await fetch(
        `${API_BASE}/api/messages/${encodeURIComponent(msgId)}?mode=${encodeURIComponent(mode)}`,
        {
          method: "DELETE",
          headers: getAuthHeaders(sessionTokenRef.current),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data?.detail || "Failed to delete message" };
      }

      await removePendingMessage(msgId).catch(() => {});
      if (mode === "for_me") {
        setMessages((prev) => prev.filter((m) => m.id !== msgId && m.clientMessageId !== msgId));
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId || m.clientMessageId === msgId
              ? {
                  ...m,
                  isDeletedForEveryone: true,
                  deletedAt: new Date().toISOString(),
                  content: "",
                  image: null,
                  audio: null,
                  audio_duration: undefined,
                  reactions: {},
                  isEdited: false,
                  type: "chat",
                }
              : m
          )
        );
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Network error while deleting message" };
    }
  };

  // Clear Chat Modal Trigger
  const handleClearChat = () => {
    setClearConfirmOpen(true);
  };

  // Execute Clear Chat for both partners
  const handleExecuteClear = async () => {
    setClearConfirmOpen(false);
    setMessages([]);
    await clearPendingMessages().catch(() => {});
    refreshPendingCount();

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "chat_clear" }));
    }
    try {
      const res = await fetch(`${API_BASE}/api/messages`, {
        method: "DELETE",
        headers: getAuthHeaders(sessionTokenRef.current),
      });
      if (res.ok) {
        const data = await res.json();
        const cSeq = Number(data.cleared_before_seq) || 0;
        const cMs = Number(data.cleared_at_ms) || 0;
        if (cSeq > 0 || cMs > 0) {
          updateClearBoundary(cSeq, cMs);
        }
      }
    } catch {}
  };

  // Save Anniversary & Couple Name
  const handleSaveAnniversary = async (date: string, name: string) => {
    burstHearts(20);
    try {
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify({ anniversary_date: date, couple_name: name }),
      });
      if (res.ok) {
        setAnniversaryDate(date);
        setCoupleName(name);
        calcDays(date);
      }
    } catch {}
  };

  // Change Disappearing Mode
  const handleChangeDisappearing = async (seconds: number) => {
    setDisappearingMode(seconds);
    try {
      await fetch(`${API_BASE}/api/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders(sessionToken) },
        body: JSON.stringify({ disappearing_mode: seconds }),
      });
    } catch {}
  };

  // Photos count for Vault & Badges
  const photoCount = React.useMemo(() => {
    return messages.filter((m) => Boolean(m.image && m.image.trim())).length;
  }, [messages]);

  if (!mounted) {
    return (
      <div className="flex w-full h-[100dvh] items-center justify-center bg-[#0c0a10] text-[#e11d48]">
        <span className="text-4xl animate-bounce">💖</span>
      </div>
    );
  }

  return (
    <div className="flex w-full h-full h-[100dvh] overflow-hidden bg-[var(--bg-root)] text-[var(--text-main)]">
      {/* Login Modal */}
      <LoginModal isOpen={!isLoggedIn} onLogin={handleLogin} />

      {/* Sidebar Drawer */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        coupleName={coupleName}
        daysTogether={daysTogether}
        currentUser={currentUser}
        currentAvatar={currentAvatar}
        onlineUsers={onlineUsers}
        currentTheme={currentTheme}
        disappearingMode={disappearingMode}
        photoCount={photoCount}
        onSelectTheme={handleSelectTheme}
        onChangeDisappearing={handleChangeDisappearing}
        onOpenAnniversary={() => setAnniversaryModalOpen(true)}
        onOpenVault={() => setVaultOpen(true)}
        onClearChat={handleClearChat}
        onLogout={handleLogout}
      />

      {/* Main Chat Stream */}
      <main className="flex-1 min-w-0 min-h-0 h-full flex flex-col overflow-hidden relative">
        {(() => {
          const isPartnerOnline = onlineUsers.some((u) => u.toLowerCase() !== currentUser.toLowerCase());
          const partnerDisplayName = currentUser.toLowerCase() === "him"
            ? "Her"
            : currentUser.toLowerCase() === "her"
            ? "Him"
            : (onlineUsers.find((u) => u.toLowerCase() !== currentUser.toLowerCase()) || "Partner");

          return (
            <>
              <Header
                coupleName={coupleName}
                nudgeCooldown={nudgeCooldown}
                soundEnabled={soundEnabled}
                connectionStatus={connectionStatus}
                pendingCount={pendingCount}
                partnerName={isPartnerOnline ? partnerDisplayName : null}
                partnerLastSeenTs={isPartnerOnline ? null : partnerLastSeenTs}
                partnerActivityPattern={isPartnerOnline ? null : partnerActivityPattern}
                photoCount={photoCount}
                callActive={webrtc.callState !== "IDLE"}
                onOpenSidebar={() => setSidebarOpen(true)}
                onEditCoupleName={() => setAnniversaryModalOpen(true)}
                onSendNudge={handleSendNudge}
                onToggleSound={() => setSoundEnabled((prev) => !prev)}
                onOpenVault={() => setVaultOpen(true)}
                onStartVideoCall={() => webrtc.initiateCall("video")}
                onStartVoiceCall={() => webrtc.initiateCall("audio")}
              />

              <MessageList
                messages={messages}
                currentUser={currentUser}
                partnerName={partnerDisplayName}
                onToggleReaction={handleToggleReaction}
                onDeleteMessage={handleDeleteMessage}
                onEditMessage={handleEditMessage}
                onOpenPhoto={(src, sender, time) => setActivePhoto({ src, sender, time })}
                onReplyMessage={(msg) => setReplyTarget(msg)}
              />

              <ChatInput
                onSendMessage={handleSendMessage}
                onSendAudio={handleSendAudio}
                onSendNudge={handleSendNudge}
                nudgeCooldown={nudgeCooldown}
                replyTarget={replyTarget}
                onCancelReply={() => setReplyTarget(null)}
              />
            </>
          );
        })()}
      </main>

      {/* Memories & Media Vault Modal */}
      <MediaVaultModal
        isOpen={vaultOpen}
        onClose={() => setVaultOpen(false)}
        messages={messages}
        currentUser={currentUser}
        onOpenPhoto={(src, sender, time) => setActivePhoto({ src, sender, time })}
      />

      {/* Theme Modal */}
      <ThemeModal
        isOpen={themeModalOpen}
        onClose={() => setThemeModalOpen(false)}
        currentTheme={currentTheme}
        onSelectTheme={handleSelectTheme}
      />

      {/* Photo Lightbox */}
      <PhotoLightboxModal
        photo={activePhoto}
        onClose={() => setActivePhoto(null)}
      />

      {/* Anniversary & Couple Name Modal */}
      <AnniversaryModal
        isOpen={anniversaryModalOpen}
        onClose={() => setAnniversaryModalOpen(false)}
        currentDate={anniversaryDate}
        currentName={coupleName}
        onSave={handleSaveAnniversary}
      />

      {/* Protected Clear Chat Confirmation Modal */}
      <ClearConfirmModal
        isOpen={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        onConfirm={handleExecuteClear}
      />

      {/* Delete Single Message Modal (Delete for me / Delete for everyone) */}
      <DeleteMessageModal
        message={deleteTargetMsg}
        onClose={() => setDeleteTargetMsg(null)}
        onConfirmDelete={handleConfirmDeleteMessage}
      />

      {/* Live Audio & Video Call Overlay */}
      <CallOverlay
        callState={webrtc.callState}
        callType={webrtc.callType}
        isIncoming={webrtc.isIncoming}
        myName={currentUser || "Me"}
        partnerName={
          currentUser.toLowerCase() === "him"
            ? "Her"
            : currentUser.toLowerCase() === "her"
            ? "Him"
            : "Partner"
        }
        localStream={webrtc.localStream}
        remoteStream={webrtc.remoteStream}
        isMuted={webrtc.isMuted}
        isVideoOff={webrtc.isVideoOff}
        facingMode={webrtc.facingMode}
        audioOutputs={webrtc.audioOutputs}
        selectedAudioOutputId={webrtc.selectedAudioOutputId}
        supportsAudioOutputSelection={webrtc.supportsAudioOutputSelection}
        partnerMuted={webrtc.partnerMuted}
        partnerVideoOff={webrtc.partnerVideoOff}
        callDurationSec={webrtc.callDurationSec}
        connectionLabel={webrtc.connectionLabel}
        isMinimized={webrtc.isMinimized}
        activeFilter={webrtc.activeFilter}
        incomingReaction={webrtc.incomingReaction}
        callBanner={webrtc.callBanner}
        onAccept={webrtc.acceptCall}
        onReject={webrtc.rejectCall}
        onEndCall={webrtc.endCall}
        onToggleMute={webrtc.toggleMute}
        onToggleVideo={webrtc.toggleVideo}
        onFlipCamera={webrtc.flipCamera}
        onSelectAudioOutput={webrtc.setSelectedAudioOutputId}
        onChangeFilter={webrtc.setActiveFilter}
        onSendReaction={webrtc.sendReaction}
        onSetMinimized={webrtc.setIsMinimized}
      />
    </div>
  );
}
