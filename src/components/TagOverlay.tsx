"use client";

import { useState } from "react";
import { Tag as TagIcon, ExternalLink, Layers, Plus } from "lucide-react";

interface TagOverlayProps {
  title?: string | null;
  tags: string[];
  activeTags: string[];
  onToggleTag: (tagSlug: string) => void;
  onOpenTagDrawer: () => void;
  onQuickAddTag?: () => void;
  mediaType?: "IMAGE" | "VIDEO";
  isFromGallery?: boolean;
  galleryIndex?: number;
  galleryTotal?: number;
  onOpenFullGallery?: () => void;
}

// Hàm phân tích và chuyển đổi URL thành Hyperlink có thể nhấp trực tiếp
function renderTextWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);

  return parts.map((part, index) => {
    if (part.match(urlRegex)) {
      return (
        <a
          key={index}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={`Mở liên kết: ${part}`}
          className="text-blue-400 hover:text-blue-300 hover:underline underline-offset-2 break-all font-semibold inline-flex items-center gap-0.5 mx-0.5 pointer-events-auto bg-blue-500/10 px-1 py-0.5 rounded border border-blue-400/20"
        >
          <span>{part}</span>
          <ExternalLink className="w-3 h-3 inline-block shrink-0" />
        </a>
      );
    }
    return part;
  });
}

export default function TagOverlay({
  title,
  tags,
  activeTags,
  onToggleTag,
  onOpenTagDrawer,
  onQuickAddTag,
  mediaType = "IMAGE",
  isFromGallery,
  galleryIndex,
  galleryTotal,
  onOpenFullGallery,
}: TagOverlayProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="absolute left-0 bottom-14 sm:bottom-16 right-14 sm:right-16 pb-2 px-4 sm:px-5 pointer-events-none z-20 flex flex-col justify-end max-w-xl">
      {/* Huy hiệu nếu ảnh hoặc video thuộc Album / Gallery */}
      {(isFromGallery || (onOpenFullGallery && galleryTotal && galleryTotal > 1)) && (
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-white text-[11px] font-medium mb-2.5 shadow-sm border border-white/15 w-fit pointer-events-auto">
          <Layers className={`w-3.5 h-3.5 ${mediaType === "VIDEO" ? "text-purple-400" : "text-sky-400"}`} />
          <span className="font-semibold">{mediaType === "VIDEO" ? "Album Video" : "Album"}</span>
          <span className="text-white/60">•</span>
          <span>
            {galleryIndex && galleryTotal
              ? `${mediaType === "VIDEO" ? "Video" : "Ảnh"} ${galleryIndex}/${galleryTotal}`
              : galleryTotal
              ? `${galleryTotal} ${mediaType === "VIDEO" ? "video" : "ảnh"}`
              : "Từ Album"}
          </span>
          {onOpenFullGallery && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenFullGallery();
              }}
              className={`ml-1 font-semibold underline underline-offset-2 transition ${
                mediaType === "VIDEO"
                  ? "text-purple-300 hover:text-purple-200"
                  : "text-sky-400 hover:text-sky-300"
              }`}
            >
              {mediaType === "VIDEO" ? "Xem cả danh sách" : "Xem cả album"}
            </button>
          )}
        </div>
      )}

      {/* Tiêu đề & Hyperlinks nếu có */}
      {title && (
        <div className="text-white text-xs sm:text-sm font-medium mb-2.5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] pointer-events-auto leading-relaxed">
          <div
            className={
              isExpanded
                ? "whitespace-pre-line max-h-56 overflow-y-auto no-scrollbar bg-black/75 p-3 rounded-2xl backdrop-blur-xl border border-white/15 shadow-xl"
                : "line-clamp-2"
            }
          >
            {renderTextWithLinks(title)}
          </div>

          {(title.length > 80 || title.includes("\n")) && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setIsExpanded((prev) => !prev);
              }}
              className="text-neutral-300 hover:text-white text-[11px] font-semibold mt-1.5 inline-flex items-center gap-1 bg-black/40 hover:bg-black/60 px-2.5 py-0.5 rounded-full backdrop-blur-md border border-white/10 transition"
            >
              {isExpanded ? "Thu gọn ▲" : "Xem thêm ▼"}
            </button>
          )}
        </div>
      )}

      {/* Danh sách Tags */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pointer-events-auto">
        {tags.map((tag) => {
          const slug = tag.toLowerCase().trim().replace(/\s+/g, "-");
          const isSelected = activeTags.includes(slug);
          return (
            <button
              key={tag}
              onClick={() => onToggleTag(slug)}
              className={`px-3 py-1 rounded-full text-xs font-semibold backdrop-blur-md transition-all active:scale-95 shadow-sm ${
                isSelected
                  ? "bg-white text-black font-bold shadow-md"
                  : "bg-black/40 text-neutral-200 hover:text-white hover:bg-black/60 border border-white/15"
              }`}
            >
              #{tag}
            </button>
          );
        })}

        {/* Nút mở danh sách toàn bộ tag */}
        <button
          onClick={onOpenTagDrawer}
          title="Xem tất cả tag"
          className="p-1.5 rounded-full bg-black/40 hover:bg-black/60 text-neutral-300 hover:text-white backdrop-blur-md border border-white/15 transition active:scale-95 shadow-sm"
        >
          <TagIcon className="w-3.5 h-3.5" />
        </button>

        {/* Nút thêm tag nhanh (chỉ hiển thị cho Admin) */}
        {onQuickAddTag && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onQuickAddTag();
            }}
            title="Thêm / sửa tag nhanh (Admin)"
            className="px-2.5 py-1 rounded-full bg-blue-600/80 hover:bg-blue-500 text-white text-xs font-semibold backdrop-blur-md border border-blue-400/40 inline-flex items-center gap-1 transition active:scale-95 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tag</span>
          </button>
        )}
      </div>
    </div>
  );
}
