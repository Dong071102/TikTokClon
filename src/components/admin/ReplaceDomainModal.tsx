"use client";

import { useState } from "react";
import { Globe, X, Loader2, ArrowRight, CheckCircle2, AlertCircle, Search } from "lucide-react";

type ReplaceField = "sourceUrl" | "mediaUrl" | "thumbnailUrl" | "galleryUrls";

const FIELD_OPTIONS: Array<{ key: ReplaceField; label: string }> = [
  { key: "sourceUrl", label: "Link gốc (sourceUrl)" },
  { key: "mediaUrl", label: "Link Media (mediaUrl)" },
  { key: "thumbnailUrl", label: "Ảnh bìa (thumbnailUrl)" },
  { key: "galleryUrls", label: "Ảnh Album (galleryUrls)" },
];

export default function ReplaceDomainModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [oldDomain, setOldDomain] = useState("");
  const [newDomain, setNewDomain] = useState("");
  const [fields, setFields] = useState<ReplaceField[]>([
    "sourceUrl",
    "mediaUrl",
    "thumbnailUrl",
    "galleryUrls",
  ]);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [preview, setPreview] = useState<{
    oldDomain: string;
    newDomain: string;
    matchedCount: number;
    fieldCounts: Record<ReplaceField, number>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleField = (key: ReplaceField) => {
    setPreview(null);
    setFields((prev) => (prev.includes(key) ? prev.filter((f) => f !== key) : [...prev, key]));
  };

  const handleCheck = async () => {
    setError(null);
    setPreview(null);
    setChecking(true);
    try {
      const res = await fetch("/api/admin/media/replace-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ oldDomain, newDomain, fields, dryRun: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể kiểm tra domain");
      setPreview(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  };

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setApplying(true);
    try {
      const res = await fetch("/api/admin/media/replace-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ oldDomain, newDomain, fields, dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật domain");
      onSuccess(data.message);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Đổi domain hàng loạt</h3>
              <p className="text-xs text-neutral-400">
                Cập nhật nhanh tên miền cho tất cả bài viết có chung domain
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

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleApply} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                Domain cũ
              </label>
              <input
                type="text"
                required
                placeholder="hyz.abc"
                value={oldDomain}
                onChange={(e) => {
                  setOldDomain(e.target.value);
                  setPreview(null);
                }}
                className="w-full px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="hidden sm:flex items-center justify-center pb-2.5 text-neutral-500">
              <ArrowRight className="w-4 h-4" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                Domain mới
              </label>
              <input
                type="text"
                required
                placeholder="hyz.uat"
                value={newDomain}
                onChange={(e) => {
                  setNewDomain(e.target.value);
                  setPreview(null);
                }}
                className="w-full px-3.5 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-neutral-400 mb-2">
              Phạm vi trường URL cần cập nhật
            </span>
            <div className="grid grid-cols-2 gap-2">
              {FIELD_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-neutral-800/70 border border-neutral-700/80 text-xs text-neutral-200 cursor-pointer hover:border-neutral-600 transition"
                >
                  <input
                    type="checkbox"
                    checked={fields.includes(opt.key)}
                    onChange={() => toggleField(opt.key)}
                    className="rounded accent-blue-500"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {preview && (
            <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                <span>
                  Tìm thấy <strong className="text-white">{preview.matchedCount}</strong> bài viết chứa domain{" "}
                  <code className="text-white">{preview.oldDomain}</code> →{" "}
                  <code className="text-emerald-300">{preview.newDomain}</code>
                </span>
              </div>
              {preview.matchedCount > 0 && (
                <div className="text-[11px] text-blue-300/80 pl-5">
                  sourceUrl: {preview.fieldCounts.sourceUrl} · mediaUrl: {preview.fieldCounts.mediaUrl} · thumbnailUrl:{" "}
                  {preview.fieldCounts.thumbnailUrl} · galleryUrls: {preview.fieldCounts.galleryUrls}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking || applying || !oldDomain.trim() || !newDomain.trim() || fields.length === 0}
              className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 disabled:opacity-50 flex items-center gap-1.5 transition"
            >
              {checking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Kiểm tra trước</span>
            </button>

            <button
              type="submit"
              disabled={applying || checking || !oldDomain.trim() || !newDomain.trim() || fields.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 transition shadow-lg shadow-emerald-600/20"
            >
              {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              <span>Cập nhật hàng loạt</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
