"use client";

import React, { useState, useEffect } from "react";
import { Trash2, EyeOff, Users, X, AlertTriangle, Loader2 } from "lucide-react";
import { ChatMessage } from "@/lib/types";

export type DeleteMode = "for_me" | "for_everyone";

interface DeleteMessageModalProps {
  message: ChatMessage | null;
  onClose: () => void;
  onConfirmDelete: (msgId: string, mode: DeleteMode) => Promise<{ ok: boolean; error?: string }>;
}

export function DeleteMessageModal({
  message,
  onClose,
  onConfirmDelete,
}: DeleteMessageModalProps) {
  const [selectedMode, setSelectedMode] = useState<DeleteMode | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedMode(null);
    setIsDeleting(false);
    setError(null);
  }, [message]);

  if (!message) return null;

  const previewText = message.content?.trim()
    ? message.content.trim()
    : message.image
    ? "📷 Live Moment"
    : message.audio
    ? "🎙️ Voice Note"
    : "Message";

  const handleConfirm = async () => {
    if (!selectedMode || isDeleting) return;
    setIsDeleting(true);
    setError(null);
    const res = await onConfirmDelete(message.id, selectedMode);
    if (res.ok) {
      onClose();
    } else {
      setIsDeleting(false);
      setError(res.error || "Failed to delete message. Please try again.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-fade-in"
      onClick={() => !isDeleting && onClose()}
    >
      <div
        className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-5 shadow-2xl flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[var(--text-main)]">
                {selectedMode ? "Confirm Deletion" : "Delete Message?"}
              </h3>
              <p className="text-[11px] text-[var(--text-sub)] line-clamp-1">
                {previewText}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[var(--text-sub)] hover:text-[var(--text-main)] hover:bg-white/5 transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!selectedMode ? (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setSelectedMode("for_me")}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl bg-[var(--bg-dark)] border border-[var(--border)] hover:border-[var(--accent)]/60 text-left transition-all active:scale-[0.98]"
            >
              <EyeOff className="w-4 h-4 text-[var(--text-sub)] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--text-main)]">Delete for me</div>
                <div className="text-[11px] text-[var(--text-sub)]">
                  Hides this message only on your screen.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode("for_everyone")}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-left transition-all active:scale-[0.98]"
            >
              <Users className="w-4 h-4 text-red-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-red-400">Delete for everyone</div>
                <div className="text-[11px] text-[var(--text-sub)]">
                  Removes the message for both of you.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="mt-1 w-full py-2.5 rounded-xl bg-transparent border border-[var(--border)] text-xs font-bold text-[var(--text-sub)] hover:text-[var(--text-main)] transition-colors"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-[var(--text-sub)] leading-relaxed">
              {selectedMode === "for_everyone" ? (
                <>
                  This will remove the message for <strong className="text-[var(--text-main)]">both you and your partner</strong> and replace it with{" "}
                  <span className="italic text-[var(--text-main)]">&ldquo;This message was deleted&rdquo;</span>.
                </>
              ) : (
                <>
                  This will hide the message <strong className="text-[var(--text-main)]">only for you</strong>. Your partner will still be able to see it.
                </>
              )}
            </p>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  setSelectedMode(null);
                  setError(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[var(--bg-dark)] border border-[var(--border)] text-xs font-bold text-[var(--text-main)] hover:opacity-90 transition-opacity disabled:opacity-40"
              >
                Back
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirm}
                className={`flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold shadow-md transition-all active:scale-95 flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                  selectedMode === "for_everyone"
                    ? "bg-red-600 hover:bg-red-500"
                    : "bg-[var(--accent)] hover:opacity-90"
                }`}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : selectedMode === "for_everyone" ? (
                  "Delete for Everyone"
                ) : (
                  "Delete for Me"
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
