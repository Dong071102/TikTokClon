"use client";

import { useEffect, useState } from "react";
import { Download, X, Plus, Loader2, CheckCircle2, AlertCircle, Tag as TagIcon, GripVertical } from "lucide-react";
import { groupTagsAlphabetically } from "@/lib/mediaUtils";

interface TagOption {
  id: string;
  name: string;
  slug: string;
  count: number;
}

export default function ExtensionModal({
  availableTags,
  onClose,
}: {
  availableTags: TagOption[];
  onClose: () => void;
}) {
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const reorderQuickTags = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    setQuickTags((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      if (moved === undefined) return prev;
      next.splice(toIdx, 0, moved);
      return next;
    });
    setFeedback(null);
  };

  useEffect(() => {
    fetch("/api/admin/extension/config", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.quickTags)) {
          setQuickTags(data.quickTags);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const toggleTag = (tagName: string) => {
    setFeedback(null);
    setQuickTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === tagName.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== tagName.toLowerCase());
      }
      if (prev.length >= 23) {
        setFeedback({ type: "error", text: "Tối đa 23 tag hiển thị nhanh (8 vòng trong + 15 vòng ngoài)." });
        return prev;
      }
      return [...prev, tagName];
    });
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const added = customInput
      .split(",")
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean);
    if (added.length === 0) return;

    setQuickTags((prev) => {
      const merged = [...prev];
      for (const t of added) {
        if (merged.length >= 23) break;
        if (!merged.some((x) => x.toLowerCase() === t.toLowerCase())) {
          merged.push(t);
        }
      }
      return merged;
    });
    setCustomInput("");
    setFeedback(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/extension/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ quickTags }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể lưu cấu hình");
      setQuickTags(data.quickTags || []);
      setFeedback({
        type: "success",
        text:
          data.quickTags.length > 0
            ? `Đã lưu ${data.quickTags.length} tag nhanh cho Extension (vòng trong 1–8, vòng ngoài 9–23). Bấm "Làm mới Tag" trên Extension để đồng bộ ngay.`
            : "Đã chuyển về chế độ tự động lấy top 23 tag nhiều video nhất (2 vòng).",
      });
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl space-y-5 max-h-[88vh] flex flex-col select-text"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/20">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">TikTokMedia Extension (v2.4)</h3>
              <p className="text-xs text-neutral-400">Cấu hình tag nhanh &amp; tải bộ cài Extension</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1">
          {/* 1. CẤU HÌNH TAG HIỂN THỊ TRONG QUICK ADD EXTENSION */}
          <div className="space-y-3 p-4 rounded-xl bg-neutral-950/70 border border-neutral-800">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                <TagIcon className="w-3.5 h-3.5 text-blue-400" />
                <span>Tag hiển thị trên 2 vòng Quick Add ({quickTags.length}/23)</span>
              </h4>
              {quickTags.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickTags([]);
                    setFeedback(null);
                  }}
                  className="text-[11px] text-neutral-400 hover:text-white underline"
                >
                  Đặt về tự động
                </button>
              )}
            </div>

            <p className="text-[11px] text-neutral-400">
              Để trống nếu muốn Extension tự động lấy top 23 tag nhiều video nhất. Hoặc chọn tối đa 23 tag cố định (tag 1–8 nằm vòng trong, tag 9–23 nằm vòng ngoài):
            </p>

            {feedback && (
              <div
                className={`p-2.5 rounded-xl text-xs flex items-center gap-2 border ${
                  feedback.type === "success"
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                    : "bg-red-500/10 border-red-500/25 text-red-400"
                }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {/* Các tag đã chọn (kéo thả để sắp xếp STT từ đỉnh 12h theo chiều kim đồng hồ) */}
            <div className="space-y-2">
              {quickTags.length > 0 && (
                <div className="text-[10px] text-neutral-400 flex items-center justify-between gap-2">
                  <span>Kéo thả để sắp xếp STT (từ đỉnh 12h xoay theo chiều kim đồng hồ):</span>
                  <span className="shrink-0">
                    <span className="text-white font-semibold">1–8</span> trong ·{" "}
                    <span className="text-sky-300 font-semibold">9–23</span> ngoài
                  </span>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5 min-h-[30px]">
                {loading ? (
                  <span className="text-xs text-neutral-500 inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Đang tải cấu hình...
                  </span>
                ) : quickTags.length === 0 ? (
                  <span className="text-xs text-neutral-500 italic">
                    Đang dùng chế độ tự động (top 23 tag nhiều video nhất · 2 vòng)
                  </span>
                ) : (
                  quickTags.map((tag, idx) => {
                    const isOuter = idx >= 8;
                    const isDragging = dragIdx === idx;
                    const isOver = dragOverIdx === idx && dragIdx !== null && dragIdx !== idx;
                    return (
                      <span
                        key={tag}
                        draggable
                        onDragStart={(e) => {
                          setDragIdx(idx);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", String(idx));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverIdx !== idx) setDragOverIdx(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverIdx === idx) setDragOverIdx(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = dragIdx ?? Number(e.dataTransfer.getData("text/plain"));
                          if (!isNaN(from)) reorderQuickTags(from, idx);
                          setDragIdx(null);
                          setDragOverIdx(null);
                        }}
                        onDragEnd={() => {
                          setDragIdx(null);
                          setDragOverIdx(null);
                        }}
                        title={`STT #${idx + 1} (${isOuter ? "Vòng ngoài" : "Vòng trong"}) — Kéo thả để đổi vị trí`}
                        className={`px-2 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-grab active:cursor-grabbing select-none transition ${
                          isOuter
                            ? "bg-sky-500/20 text-sky-100 border border-sky-400/40"
                            : "bg-white text-black border border-white"
                        } ${isDragging ? "opacity-40 scale-95" : ""} ${
                          isOver ? "ring-2 ring-blue-400 ring-offset-1 ring-offset-neutral-900" : ""
                        }`}
                      >
                        <GripVertical className="w-3 h-3 opacity-50 shrink-0" />
                        <span
                          className={`min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-bold inline-flex items-center justify-center ${
                            isOuter ? "bg-sky-400/30 text-sky-200" : "bg-black/15 text-black"
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleTag(tag);
                          }}
                          className={`rounded-full p-0.5 transition ${
                            isOuter ? "hover:bg-white/15" : "hover:bg-black/15"
                          }`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>
            </div>

            {/* Thêm tag tùy chỉnh */}
            <form onSubmit={handleAddCustom} className="flex gap-2">
              <input
                type="text"
                placeholder="Thêm tag mới (cách nhau bằng dấu phẩy)..."
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                className="flex-1 px-3 py-2 bg-neutral-900 border border-neutral-700 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!customInput.trim()}
                className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm</span>
              </button>
            </form>

            {/* Chọn nhanh từ tag có sẵn trong DB (Top 5 + A->Z) */}
            {availableTags.length > 0 && (
              <div className="max-h-44 overflow-y-auto space-y-2.5 pt-1">
                <div className="pb-2 border-b border-neutral-800 space-y-1.5">
                  <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                    🔥 Top 5 nhiều nhất
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {availableTags.slice(0, 5).map((t) => {
                      const selected = quickTags.some((q) => q.toLowerCase() === t.name.toLowerCase());
                      return (
                        <button
                          key={`ext-top-${t.id}`}
                          type="button"
                          onClick={() => toggleTag(t.name)}
                          className={`px-2.5 py-1 rounded-full text-xs border transition ${
                            selected
                              ? "bg-amber-400 border-amber-300 text-black font-bold"
                              : "bg-amber-500/10 border-amber-500/35 text-amber-300 hover:bg-amber-500/25"
                          }`}
                        >
                          #{t.name} <span className="opacity-70 text-[10px]">({t.count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  {groupTagsAlphabetically(availableTags).map(({ letter, tags: groupTags }) => (
                    <div key={letter} className="flex items-start gap-2">
                      <span className="w-5 h-5 mt-0.5 shrink-0 rounded-md bg-neutral-800 border border-neutral-700 text-[10px] font-bold text-neutral-300 flex items-center justify-center">
                        {letter}
                      </span>
                      <div className="flex flex-wrap gap-1.5 flex-1">
                        {groupTags.map((t) => {
                          const selected = quickTags.some((q) => q.toLowerCase() === t.name.toLowerCase());
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => toggleTag(t.name)}
                              className={`px-2.5 py-1 rounded-full text-xs border transition ${
                                selected
                                  ? "bg-blue-600 border-blue-400 text-white font-semibold"
                                  : "bg-neutral-900 border-neutral-800 text-neutral-300 hover:border-neutral-600 hover:text-white"
                              }`}
                            >
                              #{t.name} <span className="opacity-60 text-[10px]">({t.count})</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || loading}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Lưu cấu hình Tag</span>
              </button>
            </div>
          </div>

          {/* 2. HƯỚNG DẪN CÀI ĐẶT */}
          <div className="space-y-3 text-xs text-neutral-300 leading-relaxed">
            <div className="p-3 rounded-xl bg-neutral-950/60 border border-neutral-800 space-y-1">
              <div className="font-bold text-white">Chrome / Edge / Android (Mises, Kiwi)</div>
              <p>
                1. Tải <code>tiktokmedia-extension.zip</code> và giải nén (trên Android chọn Load from .zip).
              </p>
              <p>
                2. Mở <code>chrome://extensions</code> → bật <strong>Developer mode</strong> → <strong>Load unpacked</strong>.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-neutral-950/60 border border-neutral-800 space-y-1">
              <div className="font-bold text-white">Safari trên iPhone / iPad (iOS / iPadOS)</div>
              <p>
                1. Cài app miễn phí <strong>Userscripts</strong> (hoặc <strong>Stay</strong>) trên App Store.
              </p>
              <p>
                2. Vào <em>Cài đặt → Safari → Phần mở rộng</em>, bật <strong>Userscripts</strong> và cho phép chạy trên <em>Mọi trang web</em>.
              </p>
              <p>
                3. Bấm <strong>Tải Safari iOS (.user.js)</strong> bên dưới → lưu vào thư mục của <strong>Userscripts</strong> → mở X / Pornhub trên Safari và bấm nút ⚡ để nhập server{" "}
                <code className="px-1 py-0.5 rounded bg-neutral-800 text-blue-300">
                  {typeof window !== "undefined" ? window.location.origin : "http://localhost:6789"}
                </code>{" "}
                &amp; đăng nhập Admin.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-neutral-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-300 transition"
          >
            Đóng
          </button>
          <a
            href="/api/admin/extension/userscript"
            download="tiktokmedia-crawler.user.js"
            className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Tải Safari iOS (.user.js)</span>
          </a>
          <a
            href="/api/admin/extension/download"
            download="tiktokmedia-extension.zip"
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition shadow-lg shadow-blue-600/20"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Tải Chrome (.zip)</span>
          </a>
        </div>
      </div>
    </div>
  );
}
