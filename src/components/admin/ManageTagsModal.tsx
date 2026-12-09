"use client";

import { useState } from "react";
import { Tag as TagIcon, X, Pencil, Check, Trash2, Search, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { groupTagsAlphabetically } from "@/lib/mediaUtils";

interface TagItem {
  id: string;
  name: string;
  slug: string;
  count: number;
}

export default function ManageTagsModal({
  tags,
  onClose,
  onChanged,
}: {
  tags: TagItem[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? tags.filter((t) => t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q))
    : tags;

  const startEdit = (t: TagItem) => {
    setFeedback(null);
    setEditingId(t.id);
    setEditingName(t.name);
  };

  const handleSaveRename = async (id: string) => {
    const trimmed = editingName.trim().replace(/^#/, "").replace(/\s+/g, " ");
    if (!trimmed) {
      setFeedback({ type: "error", text: "Tên tag không được để trống" });
      return;
    }

    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/tags/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể sửa tên tag");
      setEditingId(null);
      setEditingName("");
      setFeedback({ type: "success", text: data.message || "Đã cập nhật tên tag." });
      onChanged();
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (t: TagItem) => {
    if (!window.confirm(`Xóa tag "#${t.name}" khỏi hệ thống (${t.count} bài viết sẽ bị gỡ tag này)?`)) {
      return;
    }
    setBusyId(t.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/tags/${t.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa tag");
      setFeedback({ type: "success", text: data.message || "Đã xóa tag." });
      onChanged();
    } catch (err: any) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const alphaGroups = groupTagsAlphabetically(filtered);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-neutral-900 border-t sm:border border-neutral-800 rounded-t-3xl sm:rounded-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4 max-h-[88dvh] flex flex-col select-text"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/20">
              <TagIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Quản lý &amp; Sửa tên Tag ({tags.length})</h3>
              <p className="text-xs text-neutral-400">
                Hỗ trợ tiếng Việt có dấu &amp; khoảng trắng. Đổi trùng tên tag có sẵn sẽ tự động gộp.
              </p>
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

        {feedback && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border shrink-0 ${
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

        <div className="relative shrink-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            type="text"
            placeholder="Tìm tag cần sửa..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-2 bg-neutral-950 border border-neutral-800 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {alphaGroups.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">Không tìm thấy tag nào.</p>
          ) : (
            alphaGroups.map(({ letter, tags: groupTags }) => (
              <div key={letter} className="space-y-1.5">
                <div className="text-[11px] font-bold text-neutral-400 px-1 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center">
                    {letter}
                  </span>
                  <span className="text-[10px] text-neutral-500">({groupTags.length})</span>
                </div>
                <div className="divide-y divide-neutral-800/70 bg-neutral-950/60 border border-neutral-800 rounded-xl">
                  {groupTags.map((t) => {
                    const isEditing = editingId === t.id;
                    const isBusy = busyId === t.id;
                    return (
                      <div key={t.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        {isEditing ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleSaveRename(t.id);
                            }}
                            className="flex-1 flex items-center gap-2"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              disabled={isBusy}
                              className="flex-1 px-2.5 py-1 bg-neutral-900 border border-blue-500 rounded-lg text-xs text-white focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                              title="Lưu tên mới"
                            >
                              {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300"
                              title="Hủy"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="text-xs font-semibold text-white truncate">#{t.name}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-800 text-neutral-400 shrink-0">
                                {t.count} bài
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => startEdit(t)}
                                className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium inline-flex items-center gap-1 transition"
                                title="Sửa tên tag"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Sửa</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(t)}
                                className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 transition"
                                title="Xóa tag"
                              >
                                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
