"use client";

import React, { useRef, useEffect, useState, useCallback } from "react";
import { ArrowDown, MoreVertical, Reply, Pencil, Trash2, Check, X, Ban, Loader2 } from "lucide-react";
import { ChatMessage, DeliveryStatus } from "@/lib/types";
import { burstHearts } from "@/lib/audio";

interface MessageListProps {
  messages: ChatMessage[];
  currentUser: string;
  partnerName?: string | null;
  onToggleReaction: (msgId: string, emoji: string) => void;
  onDeleteMessage: (msg: ChatMessage) => void;
  onEditMessage: (msgId: string, newContent: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenPhoto: (src: string, sender: string, time: string) => void;
  onReplyMessage?: (msg: ChatMessage) => void;
}

function WhatsAppReplyIcon({ active }: { active: boolean }) {
  return (
    <div
      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center transition-all duration-200 shadow-md ${
        active
          ? "bg-[var(--accent)] text-white scale-110 shadow-lg ring-2 ring-[var(--accent)]/50"
          : "bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-sub)] scale-90"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="currentColor"
        className={`transition-transform duration-200 ${active ? "scale-110 rotate-[-10deg]" : ""}`}
      >
        <path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z" />
      </svg>
    </div>
  );
}

interface SwipeableBubbleProps {
  children: React.ReactNode;
  onReply?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  className?: string;
  onClick?: () => void;
  isMine: boolean;
}

function SwipeableBubble({ children, onReply, onLongPress, disabled = false, className, onClick, isMine }: SwipeableBubbleProps) {
  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isReady, setIsReady] = useState(false);

  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const isHorizontalRef = useRef<boolean | null>(null);
  const hasTriggeredRef = useRef(false);
  const isPointerDownRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);

  const THRESHOLD = 38;
  const MAX_PULL = 68;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearLongPress();
  }, [clearLongPress]);

  const onStart = (clientX: number, clientY: number, pointerId?: number) => {
    if (disabled) return;
    startXRef.current = clientX;
    startYRef.current = clientY;
    isHorizontalRef.current = null;
    hasTriggeredRef.current = false;
    longPressTriggeredRef.current = false;
    isPointerDownRef.current = true;
    if (pointerId !== undefined) pointerIdRef.current = pointerId;

    if (onLongPress) {
      clearLongPress();
      longPressTimerRef.current = setTimeout(() => {
        longPressTriggeredRef.current = true;
        isPointerDownRef.current = false;
        setSwipeOffset(0);
        setIsDragging(false);
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          try {
            navigator.vibrate(18);
          } catch {}
        }
        onLongPress();
      }, 480);
    }
  };

  const onMove = (clientX: number, clientY: number, e?: any) => {
    if (!isPointerDownRef.current || disabled) return;

    const diffX = clientX - startXRef.current;
    const diffY = clientY - startYRef.current;

    if (Math.abs(diffX) > 10 || Math.abs(diffY) > 10) {
      clearLongPress();
    }

    // Detect gesture direction
    if (isHorizontalRef.current === null) {
      if (Math.abs(diffX) > 6 && Math.abs(diffX) > Math.abs(diffY)) {
        if (diffX > 0) {
          isHorizontalRef.current = true;
          setIsDragging(true);
        } else {
          isHorizontalRef.current = false;
        }
      } else if (Math.abs(diffY) > 6) {
        isHorizontalRef.current = false;
      }
    }

    if (isHorizontalRef.current && diffX > 0) {
      if (e && e.cancelable && typeof e.preventDefault === "function") {
        e.preventDefault();
      }

      // Smooth resistance curve
      const clamped = Math.min(diffX * 0.5, MAX_PULL);
      setSwipeOffset(clamped);

      const ready = clamped >= THRESHOLD;
      setIsReady(ready);

      if (ready && !hasTriggeredRef.current) {
        hasTriggeredRef.current = true;
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          try {
            navigator.vibrate(15);
          } catch {}
        }
      } else if (!ready && hasTriggeredRef.current) {
        hasTriggeredRef.current = false;
      }
    }
  };

  const onEnd = () => {
    clearLongPress();
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    setIsDragging(false);

    if (!disabled && swipeOffset >= THRESHOLD && onReply) {
      onReply();
    }

    setSwipeOffset(0);
    setIsReady(false);
    startXRef.current = 0;
    startYRef.current = 0;
    isHorizontalRef.current = null;
    hasTriggeredRef.current = false;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, a, textarea, input")) return;

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    onStart(e.clientX, e.clientY, e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    onMove(e.clientX, e.clientY, e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    onEnd();
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    onEnd();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    const t = e.touches[0];
    onStart(t.clientX, t.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const t = e.touches[0];
    onMove(t.clientX, t.clientY, e);
  };

  const handleTouchEnd = () => {
    onEnd();
  };

  return (
    <div className="relative select-none flex items-center">
      {/* WhatsApp-Style Curved Reply Icon inside the swipe gap */}
      <div
        className="absolute left-1 pointer-events-none z-10 transition-transform duration-75 flex items-center justify-center"
        style={{
          opacity: swipeOffset > 4 ? Math.min(swipeOffset / 20, 1) : 0,
          transform: `translateX(${Math.max((swipeOffset - 30) / 2, 2)}px) scale(${
            swipeOffset > 4 ? Math.min(0.4 + (swipeOffset / THRESHOLD) * 0.7, 1.1) : 0
          })`,
        }}
      >
        <WhatsAppReplyIcon active={isReady} />
      </div>

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={(e) => {
          if (disabled || longPressTriggeredRef.current || hasTriggeredRef.current || swipeOffset > 6) {
            e.stopPropagation();
            return;
          }
          onClick?.();
        }}
        onContextMenu={(e) => {
          if (!disabled && onLongPress) {
            e.preventDefault();
          }
        }}
        className={className}
        style={{
          transform: `translateX(${swipeOffset}px)`,
          transition: isDragging ? "none" : "transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
          touchAction: "pan-y",
          cursor: disabled ? "default" : "grab",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export const MessageList = React.memo(function MessageList({
  messages,
  currentUser,
  partnerName = null,
  onToggleReaction,
  onDeleteMessage,
  onEditMessage,
  onOpenPhoto,
  onReplyMessage,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevMsgIdsRef = useRef<Set<string>>(new Set());
  const hasInitializedScrollRef = useRef<boolean>(false);

  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const lastTapRef = useRef<number>(0);

  // Contextual Menu & Inline Editing State
  const [menuMsgId, setMenuMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  useEffect(() => {
    if (!menuMsgId) return;
    const handleClose = () => setMenuMsgId(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuMsgId(null);
    };
    window.addEventListener("click", handleClose);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("click", handleClose);
      window.removeEventListener("keydown", handleKey);
    };
  }, [menuMsgId]);

  const startEditing = useCallback((msg: ChatMessage) => {
    setMenuMsgId(null);
    setEditingMsgId(msg.id);
    setEditDraft(msg.content || "");
    setEditError(null);
    setIsSavingEdit(false);
  }, []);

  const cancelEditing = useCallback(() => {
    setEditingMsgId(null);
    setEditDraft("");
    setEditError(null);
    setIsSavingEdit(false);
  }, []);

  const saveEdit = useCallback(
    async (msgId: string) => {
      const trimmed = editDraft.trim();
      if (!trimmed) {
        setEditError("Message cannot be empty");
        return;
      }
      if (isSavingEdit) return;
      setIsSavingEdit(true);
      setEditError(null);
      const res = await onEditMessage(msgId, trimmed);
      if (res.ok) {
        setEditingMsgId(null);
        setEditDraft("");
        setIsSavingEdit(false);
      } else {
        setIsSavingEdit(false);
        setEditError(res.error || "Failed to save edit");
      }
    },
    [editDraft, isSavingEdit, onEditMessage]
  );

  // Filter valid messages to prevent empty bubbles (memoized for performance)
  const validMessages = React.useMemo(() => {
    return messages.filter((msg) =>
      Boolean(msg.isDeletedForEveryone || msg.content?.trim() || msg.image || msg.audio)
    );
  }, [messages]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onScroll = () => {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const nearBottom = distanceFromBottom <= 100;
      isNearBottomRef.current = nearBottom;

      if (nearBottom) {
        setShowScrollBtn((prev) => (prev ? false : prev));
        setUnreadCount((prev) => (prev !== 0 ? 0 : prev));
      } else {
        setShowScrollBtn((prev) => (!prev ? true : prev));
      }
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (validMessages.length === 0) {
      prevMsgIdsRef.current.clear();
      setUnreadCount(0);
      setShowScrollBtn(false);
      return;
    }

    if (!hasInitializedScrollRef.current) {
      validMessages.forEach((m) => prevMsgIdsRef.current.add(m.id));
      hasInitializedScrollRef.current = true;
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      isNearBottomRef.current = true;
      setShowScrollBtn(false);
      setUnreadCount(0);
      return;
    }

    const newMessages = validMessages.filter((m) => !prevMsgIdsRef.current.has(m.id));
    prevMsgIdsRef.current = new Set(validMessages.map((m) => m.id));

    if (newMessages.length === 0) return;

    const sentByMe = newMessages.some(
      (m) => m.sender?.toLowerCase() === currentUser.toLowerCase()
    );

    if (sentByMe || isNearBottomRef.current) {
      bottomRef.current?.scrollIntoView({
        behavior: newMessages.length > 5 ? "auto" : "smooth",
      });
      isNearBottomRef.current = true;
      setUnreadCount(0);
      setShowScrollBtn(false);
    } else {
      setUnreadCount((prev) => prev + newMessages.length);
      setShowScrollBtn(true);
    }
  }, [validMessages, currentUser]);

  const scrollToLatest = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    isNearBottomRef.current = true;
    setUnreadCount(0);
    setShowScrollBtn(false);
  }, []);

  const formatTime = (ms: number) => {
    return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  };

  const formatDateLabel = (ms: number) => {
    const d = new Date(ms);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: d.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
    });
  };

  const getStatusIcon = (status?: DeliveryStatus) => {
    if (status === "pending") return "🕒";
    if (status === "delivered" || status === "seen") return "✓✓";
    return "✓";
  };

  const handleBubbleClick = (msgId: string) => {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      burstHearts(12);
      onToggleReaction(msgId, "❤️");
    }
    lastTapRef.current = now;
  };

  const toggleAudio = (msgId: string, src: string) => {
    if (playingAudioId === msgId) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
    } else {
      if (!audioPlayerRef.current) {
        audioPlayerRef.current = new Audio();
      }
      audioPlayerRef.current.src = src;
      audioPlayerRef.current.onended = () => setPlayingAudioId(null);
      audioPlayerRef.current.play().catch(() => {});
      setPlayingAudioId(msgId);
    }
  };

  const getSenderRole = (sender: string) => {
    const isMine = sender.toLowerCase() === currentUser.toLowerCase();
    if (isMine) {
      return currentUser.toLowerCase() === "him" ? "Him (You)" : currentUser.toLowerCase() === "her" ? "Her (You)" : "You";
    }
    if (currentUser.toLowerCase() === "him") return "Her 💕";
    if (currentUser.toLowerCase() === "her") return "Him 💕";
    if (sender.toLowerCase() === "him") return "Him 🤴";
    if (sender.toLowerCase() === "her") return "Her 👸";
    return sender;
  };

  const getSenderAvatar = (sender: string) => {
    const isMine = sender.toLowerCase() === currentUser.toLowerCase();
    if (isMine) {
      return currentUser.toLowerCase() === "him" ? "🤴" : currentUser.toLowerCase() === "her" ? "👸" : "👑";
    }
    if (currentUser.toLowerCase() === "him") return "👸";
    if (currentUser.toLowerCase() === "her") return "🤴";
    if (sender.toLowerCase() === "him") return "🤴";
    if (sender.toLowerCase() === "her") return "👸";
    return "💕";
  };

  // Date divider tracking
  let lastDateLabel = "";

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col bg-transparent"
      >
      <div className="max-w-3xl xl:max-w-4xl mx-auto w-full flex flex-col flex-1">
        {/* Subtle Welcome Header */}
        {validMessages.length > 0 ? (
          <div className="text-center text-[11px] text-[var(--text-sub)] py-1.5 px-3 rounded-full bg-[var(--bg-card)]/80 border border-[var(--border)] max-w-xs mx-auto shadow-sm mb-3">
            🔒 Private couple space • Double-tap to send love 💕
          </div>
        ) : (
          <div className="text-center text-xs text-[var(--text-sub)] py-8 px-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-sm mx-auto shadow-sm my-auto">
            <div className="text-3xl mb-2">💌</div>
            <div className="font-semibold text-white mb-1">Welcome to Our Sweet Space</div>
            <div>Say hello or send a photo to start your conversation! 💕</div>
          </div>
        )}

        {validMessages.map((msg, idx) => {
          const hasText = Boolean(msg.content && msg.content.trim().length > 0);
          const timeMs = (msg.datetime ? Date.parse(msg.datetime) : 0) || Number(msg.time_ms) || Date.now();
          const dateLabel = formatDateLabel(timeMs);
          const showDivider = dateLabel !== lastDateLabel;
          if (showDivider) lastDateLabel = dateLabel;

          const isMine = msg.sender.toLowerCase() === currentUser.toLowerCase();

          const prevMsg = idx > 0 ? validMessages[idx - 1] : null;
          const nextMsg = idx < validMessages.length - 1 ? validMessages[idx + 1] : null;

          const prevTime = prevMsg ? ((prevMsg.datetime ? Date.parse(prevMsg.datetime) : 0) || Number(prevMsg.time_ms) || 0) : 0;
          const nextTime = nextMsg ? ((nextMsg.datetime ? Date.parse(nextMsg.datetime) : 0) || Number(nextMsg.time_ms) || 0) : 0;

          // Check if next message would trigger a date divider
          const nextDateLabel = nextMsg ? formatDateLabel(nextTime) : null;
          const nextHasDivider = nextDateLabel !== dateLabel;

          const sameSenderAsPrev = Boolean(
            prevMsg &&
              prevMsg.sender.toLowerCase() === msg.sender.toLowerCase() &&
              Math.abs(timeMs - prevTime) < 3 * 60 * 1000 &&
              !showDivider
          );

          const sameSenderAsNext = Boolean(
            nextMsg &&
              nextMsg.sender.toLowerCase() === msg.sender.toLowerCase() &&
              Math.abs(nextTime - timeMs) < 3 * 60 * 1000 &&
              !nextHasDivider
          );

          const isFirstInGroup = !sameSenderAsPrev;
          const isLastInGroup = !sameSenderAsNext;

          // Corner radius styling for grouped consecutive messages
          let bubbleCorners = "rounded-2xl";
          if (isMine) {
            if (isFirstInGroup && isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-br-sm";
            } else if (isFirstInGroup && !isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-br-md";
            } else if (!isFirstInGroup && !isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-r-md";
            } else {
              bubbleCorners = "rounded-2xl rounded-tr-md rounded-br-sm";
            }
          } else {
            if (isFirstInGroup && isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-bl-sm";
            } else if (isFirstInGroup && !isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-bl-md";
            } else if (!isFirstInGroup && !isLastInGroup) {
              bubbleCorners = "rounded-2xl rounded-l-md";
            } else {
              bubbleCorners = "rounded-2xl rounded-tl-md rounded-bl-sm";
            }
          }

          return (
            <React.Fragment key={msg.id}>
              {showDivider && (
                <div className="text-center my-3">
                  <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[var(--text-sub)] bg-[var(--bg-card)] px-3.5 py-1 rounded-full border border-[var(--border)]">
                    {dateLabel}
                  </span>
                </div>
              )}

              <div
                className={`flex items-end gap-2.5 max-w-[85%] sm:max-w-[75%] lg:max-w-[70%] ${
                  isMine ? "self-end flex-row-reverse" : "self-start"
                } ${isFirstInGroup ? "mt-3" : "mt-1"}`}
              >
                {/* Avatar for incoming messages: only show on the last message in a group */}
                {!isMine && (
                  isLastInGroup ? (
                    <div
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-sm shrink-0 border bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-main)] mb-0.5"
                      title={getSenderRole(msg.sender)}
                    >
                      {getSenderAvatar(msg.sender)}
                    </div>
                  ) : (
                    <div className="w-7 sm:w-8 shrink-0" aria-hidden="true" />
                  )
                )}

                {/* Message Bubble Column */}
                <div className="flex flex-col min-w-0">
                  {/* Sender name on first message of an incoming group */}
                  {!isMine && isFirstInGroup && (
                    <div className="text-[11px] font-semibold text-[var(--accent)] mb-0.5 px-1">
                      {getSenderRole(msg.sender)}
                    </div>
                  )}

                  {/* Content Bubble with Native Swipe-to-Reply & Mobile Long-Press */}
                  {(() => {
                    const isDeleted = Boolean(msg.isDeletedForEveryone);
                    const isEditing = editingMsgId === msg.id;
                    const canEdit = isMine && !isDeleted && !msg.image && !msg.audio && msg.type === "chat";
                    const canDelete = isMine && !isDeleted;
                    const isMenuOpen = menuMsgId === msg.id;

                    return (
                  <SwipeableBubble
                    onReply={() => onReplyMessage?.(msg)}
                    onLongPress={() => setMenuMsgId(msg.id)}
                    disabled={isDeleted || isEditing}
                    onClick={() => {
                      if (!isDeleted && !isEditing) handleBubbleClick(msg.id);
                    }}
                    isMine={isMine}
                    className={`relative group px-3.5 py-2 shadow-sm text-sm sm:text-[15px] leading-relaxed break-words select-text ${bubbleCorners} ${
                      isMine
                        ? "bg-[var(--mine-bg)] text-white"
                        : "bg-[var(--theirs-bg)] text-[var(--theirs-text)] border border-[var(--border)]"
                    }`}
                  >
                    {isDeleted ? (
                      <div className="flex items-center gap-1.5 italic opacity-70 text-xs sm:text-sm py-0.5">
                        <Ban className="w-3.5 h-3.5 shrink-0" />
                        <span>This message was deleted</span>
                      </div>
                    ) : isEditing ? (
                      <div
                        className="flex flex-col gap-2 min-w-[200px] sm:min-w-[260px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <textarea
                          value={editDraft}
                          onChange={(e) => {
                            setEditDraft(e.target.value);
                            if (editError) setEditError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              saveEdit(msg.id);
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              cancelEditing();
                            }
                          }}
                          rows={2}
                          autoFocus
                          disabled={isSavingEdit}
                          className="w-full rounded-xl bg-black/25 border border-white/20 px-2.5 py-1.5 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-[var(--accent)] resize-none"
                          placeholder="Edit message..."
                        />
                        {editError && (
                          <div className="text-[11px] text-red-300 font-medium">{editError}</div>
                        )}
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isSavingEdit}
                            onClick={cancelEditing}
                            className="px-2.5 py-1 rounded-lg bg-black/25 hover:bg-black/40 text-xs font-semibold flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSavingEdit}
                            onClick={() => saveEdit(msg.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:opacity-90 text-white text-xs font-bold flex items-center gap-1 transition-opacity disabled:opacity-50"
                          >
                            {isSavingEdit ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Replied Quote */}
                        {msg.reply_to && (
                          <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-black/25 border-l-2 border-[var(--accent)] text-xs text-left max-w-full">
                            <div className="font-bold text-[var(--accent)] text-[11px] truncate">
                              {msg.reply_to.sender}
                            </div>
                            <div className="text-white/80 truncate text-[11px]">
                              {msg.reply_to.content ||
                                (msg.reply_to.type === "image"
                                  ? "📷 Live Moment"
                                  : msg.reply_to.type === "audio"
                                  ? "🎙️ Voice Note"
                                  : "Message")}
                            </div>
                          </div>
                        )}

                        {/* Photo with Photo-Shield */}
                        {msg.image && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenPhoto(msg.image!, msg.sender, formatTime(timeMs));
                            }}
                            className="relative overflow-hidden rounded-xl border border-white/10 mb-1.5 max-w-[260px] max-h-[220px] cursor-pointer"
                            onContextMenu={(e) => e.preventDefault()}
                          >
                            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-[10px] text-white font-bold flex items-center gap-1 z-10">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                              Live Moment
                            </div>
                            <img
                              src={msg.image}
                              alt="Moment"
                              className="w-full h-full object-cover pointer-events-none"
                              draggable={false}
                            />
                            <div className="photo-shield" />
                          </div>
                        )}

                        {/* Audio Note */}
                        {msg.audio && (
                          <div className="flex items-center gap-3 py-1 min-w-[180px]">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleAudio(msg.id, msg.audio!);
                              }}
                              className="w-8 h-8 rounded-full bg-white/20 text-white flex items-center justify-center text-xs font-bold active:scale-95 transition-transform shrink-0"
                            >
                              {playingAudioId === msg.id ? "⏸" : "▶"}
                            </button>
                            <div className="flex flex-col flex-1">
                              <div className="flex items-center gap-1 h-3">
                                <span className="w-1 bg-white/70 h-2 rounded-full animate-pulse"></span>
                                <span className="w-1 bg-white/90 h-3 rounded-full animate-pulse"></span>
                                <span className="w-1 bg-white/60 h-1.5 rounded-full animate-pulse"></span>
                                <span className="w-1 bg-white h-3 rounded-full animate-pulse"></span>
                                <span className="w-1 bg-white/80 h-2 rounded-full animate-pulse"></span>
                              </div>
                              <span className="text-[10px] opacity-80 mt-1">
                                🎙️ Voice Note {msg.audio_duration ? `• ${msg.audio_duration}s` : ""}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Text Content */}
                        {hasText && (
                          <div className="whitespace-pre-wrap leading-relaxed">
                            {msg.content!.trim()}
                          </div>
                        )}
                      </>
                    )}

                    {/* Integrated Time, Edited Label & Delivery Ticks beside message */}
                    <div
                      className={`flex items-center gap-1 text-[10px] select-none mt-1 ${
                        isMine ? "justify-end text-white/70" : "justify-end text-[var(--text-sub)]"
                      }`}
                    >
                      {msg.isEdited && !isDeleted && (
                        <span
                          className="italic opacity-80 mr-0.5"
                          title={msg.updatedAt ? `Edited ${new Date(msg.updatedAt).toLocaleString()}` : "Edited"}
                        >
                          Edited
                        </span>
                      )}
                      <span>{formatTime(timeMs)}</span>
                      {isMine && !isDeleted && (
                        <span
                          className={`text-[10px] font-bold tracking-tighter ${
                            msg.status === "seen"
                              ? "text-cyan-300"
                              : msg.status === "delivered"
                              ? "text-white"
                              : "opacity-60"
                          }`}
                          title={msg.status}
                        >
                          {getStatusIcon(msg.status)}
                        </span>
                      )}
                    </div>

                    {/* Desktop Three-Dot Menu Trigger */}
                    {!isDeleted && !isEditing && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuMsgId((prev) => (prev === msg.id ? null : msg.id));
                        }}
                        aria-label="Message actions"
                        className={`hidden sm:flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-card)]/95 border border-[var(--border)] text-[var(--text-sub)] hover:text-[var(--text-main)] shadow-md transition-opacity absolute -top-2.5 ${
                          isMine ? "-left-2.5" : "-right-2.5"
                        } ${isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"} z-20`}
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* WhatsApp-Style Contextual Menu */}
                    {isMenuOpen && !isDeleted && !isEditing && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute bottom-full mb-2 ${
                          isMine ? "right-0" : "left-0"
                        } z-30 min-w-[176px] bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl p-1.5 flex flex-col gap-0.5 text-[var(--text-main)]`}
                      >
                        {/* Quick Reactions */}
                        <div className="flex items-center justify-between px-2 py-1.5 border-b border-[var(--border)] mb-0.5">
                          {["❤️", "🥰", "😂", "🥺"].map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                onToggleReaction(msg.id, emoji);
                                setMenuMsgId(null);
                              }}
                              className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-base hover:scale-125 transition-transform"
                              title={`React ${emoji}`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setMenuMsgId(null);
                            onReplyMessage?.(msg);
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 transition-colors text-left"
                        >
                          <Reply className="w-3.5 h-3.5 text-[var(--text-sub)]" />
                          <span>Reply</span>
                        </button>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => startEditing(msg)}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 transition-colors text-left"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span>Edit</span>
                          </button>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuMsgId(null);
                              onDeleteMessage(msg);
                            }}
                            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-red-400 hover:bg-red-500/15 transition-colors text-left"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    )}
                  </SwipeableBubble>
                    );
                  })()}

                  {/* Reactions Pill Display */}
                  {!msg.isDeletedForEveryone && msg.reactions && Object.keys(msg.reactions).length > 0 && (
                    <div
                      className={`flex flex-wrap gap-1 mt-1 px-1 ${
                        isMine ? "justify-end" : "justify-start"
                      }`}
                    >
                      {Object.entries(msg.reactions).map(([emoji, users]) => (
                        <button
                          key={emoji}
                          onClick={() => onToggleReaction(msg.id, emoji)}
                          className={`text-xs px-2 py-0.5 rounded-full border flex items-center gap-1 active:scale-95 transition-transform ${
                            users.includes(currentUser)
                              ? "bg-[var(--accent-dim)] border-[var(--accent)] text-white"
                              : "bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-main)]"
                          }`}
                        >
                          <span>{emoji}</span>
                          <span className="text-[10px] font-bold">{users.length}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}

        <div ref={bottomRef} />
      </div>
      </div>

      {/* WhatsApp-Style Floating Scroll to Latest Button */}
      {showScrollBtn && (
        <button
          type="button"
          onClick={scrollToLatest}
          aria-label={unreadCount > 0 ? `Scroll to ${unreadCount} unread messages` : "Scroll to latest message"}
          className="absolute bottom-4 right-4 sm:right-6 z-20 min-w-[42px] h-[42px] px-2.5 rounded-full bg-[var(--bg-card)]/95 border border-[var(--border)] text-[var(--text-main)] shadow-xl backdrop-blur-md flex items-center justify-center gap-1 hover:border-[var(--accent)] hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer"
        >
          <ArrowDown className="w-4 h-4 text-[var(--accent)]" />
          {unreadCount > 0 && (
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent)] text-white text-[10px] font-bold flex items-center justify-center leading-none">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
});
