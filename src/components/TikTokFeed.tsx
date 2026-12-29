"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import VideoPlayer from "./VideoPlayer";
import ImageViewer from "./ImageViewer";
import GalleryViewer from "./GalleryViewer";
import TagOverlay from "./TagOverlay";
import {
  Tag as TagIcon,
  X,
  Loader2,
  Lock,
  Heart,
  Shuffle,
  Calendar,
  SlidersHorizontal,
  Clock,
  Sparkles,
  RotateCcw,
  Menu,
  ChevronRight,
  Film,
  Layers,
  Image as ImageIcon,
  Search,
  LogOut,
  User as UserIcon,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { groupTagsAlphabetically } from "@/lib/mediaUtils";

export type MediaFormat = "VIDEO" | "GALLERY" | "IMAGE";

interface MediaItem {
  id: string;
  originalId?: string; // ID bài viết gốc nếu là ảnh được tách từ Gallery
  type: "IMAGE" | "VIDEO";
  mediaUrl: string;
  sourceUrl?: string | null;
  galleryUrls?: string[];
  thumbnailUrl?: string;
  title?: string;
  isLandscape?: boolean;
  defaultRotate?: number;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  tags: string[];
  createdAt?: string;
  feedKey?: string; // Khóa duy nhất cho infinite loop
  isFromGallery?: boolean; // Đánh dấu ảnh đơn được bung từ Album / Gallery
  galleryIndex?: number; // Số thứ tự ảnh trong Album gốc
  galleryTotal?: number; // Tổng số ảnh của Album gốc
}

/**
 * Xử lý tách các Album (Gallery) nhiều ảnh thành từng slide ảnh đơn độc lập
 * và trộn xen kẽ vào luồng cuộn dọc của TikTok Feed, tránh sự nhàm chán khi 1 bài có quá nhiều hình.
 */
function processFeedItems(
  rawItems: MediaItem[],
  mixGallery: boolean,
  sort: "random" | "newest" | "oldest"
): MediaItem[] {
  if (!mixGallery) return rawItems;

  const result: MediaItem[] = [];
  const galleryPhotos: MediaItem[] = [];

  for (const item of rawItems) {
    if (item.type === "IMAGE" && item.galleryUrls && item.galleryUrls.length > 1) {
      // Tách từng ảnh trong galleryUrls thành các item ảnh đơn độc lập
      item.galleryUrls.forEach((url, gIdx) => {
        galleryPhotos.push({
          ...item,
          id: `${item.id}-g-${gIdx}`,
          originalId: item.id,
          type: "IMAGE",
          mediaUrl: url,
          thumbnailUrl: url,
          isFromGallery: true,
          galleryIndex: gIdx + 1,
          galleryTotal: item.galleryUrls!.length,
        });
      });
    } else {
      result.push(item);
    }
  }

  // Nếu không có ảnh gallery nào cần tách
  if (galleryPhotos.length === 0) {
    return result;
  }

function fisherYatesShuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

  // Nếu toàn bộ rawItems là gallery
  if (result.length === 0) {
    return sort === "random" ? fisherYatesShuffle(galleryPhotos) : galleryPhotos;
  }

  // Nếu bật random: khi feed có video, giới hạn số ảnh bung ra từ Album để giữ nhịp ~2-3 Video xen kẽ 1 Ảnh
  // (bấm "Xem cả album" vẫn mở đủ 100% ảnh gốc của Album)
  const videoCount = result.filter((r) => r.type === "VIDEO").length;
  const orderedGallery =
    sort === "random"
      ? videoCount > 0
        ? fisherYatesShuffle(galleryPhotos).slice(0, Math.max(2, Math.round(videoCount * 0.4)))
        : fisherYatesShuffle(galleryPhotos)
      : galleryPhotos;

  const mixed: MediaItem[] = [];
  let gPtr = 0;

  if (sort === "random" && videoCount > 0) {
    // Rải đều ảnh gallery giữa các video/ảnh đơn (2-3 video mới xen 1 ảnh)
    const step = Math.max(1, result.length / Math.max(1, orderedGallery.length));
    const offset = Math.random() * step;
    for (let i = 0; i < result.length; i++) {
      mixed.push(result[i]);
      if (gPtr < orderedGallery.length && i + 1 >= Math.floor(gPtr * step + offset) + 1) {
        mixed.push(orderedGallery[gPtr++]);
      }
    }
    while (gPtr < orderedGallery.length) {
      mixed.push(orderedGallery[gPtr++]);
    }
    return mixed;
  }

  const ratio = Math.max(1, Math.floor(orderedGallery.length / result.length));

  for (let i = 0; i < result.length; i++) {
    mixed.push(result[i]);
    for (let k = 0; k < ratio && gPtr < orderedGallery.length; k++) {
      mixed.push(orderedGallery[gPtr++]);
    }
  }

  while (gPtr < orderedGallery.length) {
    mixed.push(orderedGallery[gPtr++]);
  }

  return mixed;
}

interface TagItem {
  id: string;
  name: string;
  slug: string;
  count: number;
}

interface CurrentUser {
  userId: string;
  username: string;
  email: string;
  role: "ADMIN" | "CLIENT";
}

export default function TikTokFeed({
  currentUser,
  initialFavorites = [],
}: {
  currentUser: CurrentUser;
  initialFavorites?: string[];
}) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [basePool, setBasePool] = useState<MediaItem[]>([]); // Lưu pool gốc để loop vô tận
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<"OR" | "AND">("OR");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(initialFavorites);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [allTags, setAllTags] = useState<TagItem[]>([]);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const seenRandomIdsRef = useRef<string[]>([]);

  // Bộ lọc Sắp xếp & Thời gian & Tiêu đề
  const [sortMode, setSortMode] = useState<"random" | "newest" | "oldest">("random");
  const [datePreset, setDatePreset] = useState<"all" | "today" | "7days" | "30days" | "custom">("all");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [titleQuery, setTitleQuery] = useState<string>("");
  const [activeTitle, setActiveTitle] = useState<string>("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setActiveTitle(titleQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [titleQuery]);

  // Bộ lọc Định dạng nội dung (Video / Album / Ảnh đơn)
  const [selectedFormats, setSelectedFormats] = useState<MediaFormat[]>(["VIDEO", "GALLERY", "IMAGE"]);

  // Chế độ Trộn ảnh từ Album (Gallery) thành từng slide ảnh đơn cuộn dọc
  const [mixGallery, setMixGallery] = useState(true);
  const [viewingGallery, setViewingGallery] = useState<{
    images: string[];
    initialIndex: number;
    title?: string;
  } | null>(null);
  const [viewingVideoGallery, setViewingVideoGallery] = useState<{
    videos: string[];
    activeIndex: number;
    title?: string;
    sourceUrl?: string | null;
  } | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    id: string;
    title?: string | null;
    label: string;
    removeGalleryUrl?: string;
    slideId?: string;
  } | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);

  const handleConfirmDeleteMedia = async () => {
    if (!confirmDeleteTarget || isDeletingItem) return;
    setIsDeletingItem(true);
    try {
      const qs = confirmDeleteTarget.removeGalleryUrl
        ? `?removeGalleryUrl=${encodeURIComponent(confirmDeleteTarget.removeGalleryUrl)}`
        : "";
      const res = await fetch(`/api/admin/media/${confirmDeleteTarget.id}${qs}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Không thể xóa mục này");
      }
      const deletedId = confirmDeleteTarget.id;
      if (confirmDeleteTarget.removeGalleryUrl) {
        const removedUrl = confirmDeleteTarget.removeGalleryUrl;
        setItems((prev) =>
          prev
            .filter((it) => it.id !== confirmDeleteTarget.slideId && it.mediaUrl !== removedUrl)
            .map((it) =>
              it.originalId === deletedId && it.galleryUrls
                ? { ...it, galleryUrls: it.galleryUrls.filter((u) => u !== removedUrl) }
                : it
            )
        );
        setBasePool((prev) =>
          prev.map((it) =>
            it.id === deletedId && it.galleryUrls
              ? { ...it, galleryUrls: it.galleryUrls.filter((u) => u !== removedUrl) }
              : it
          )
        );
      } else {
        setItems((prev) =>
          prev.filter((it) => it.id !== deletedId && it.originalId !== deletedId)
        );
        setBasePool((prev) =>
          prev.filter((it) => it.id !== deletedId && it.originalId !== deletedId)
        );
      }
      setConfirmDeleteTarget(null);
    } catch (err: any) {
      alert(err?.message || "Lỗi khi xóa");
    } finally {
      setIsDeletingItem(false);
    }
  };

  // Thêm / sửa tag nhanh trực tiếp trên Client (chỉ dành cho tài khoản ADMIN)
  const [quickTagTarget, setQuickTagTarget] = useState<{
    id: string;
    title?: string;
    tags: string[];
  } | null>(null);
  const [quickTagInput, setQuickTagInput] = useState("");
  const [isSavingQuickTag, setIsSavingQuickTag] = useState(false);

  const saveQuickTags = async (targetId: string, nextTags: string[]) => {
    const cleanTags = Array.from(
      new Set(nextTags.map((t) => t.trim().replace(/^#/, "")).filter(Boolean))
    );
    setIsSavingQuickTag(true);
    try {
      const res = await fetch("/api/admin/media", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ids: [targetId],
          tags: cleanTags,
          mode: "REPLACE",
        }),
      });
      if (!res.ok) throw new Error("Không thể cập nhật tag");

      setItems((prev) =>
        prev.map((it) =>
          (it.originalId || it.id) === targetId ? { ...it, tags: cleanTags } : it
        )
      );
      setBasePool((prev) =>
        prev.map((it) => (it.id === targetId ? { ...it, tags: cleanTags } : it))
      );
      setQuickTagTarget((prev) => (prev && prev.id === targetId ? { ...prev, tags: cleanTags } : prev));
      loadTags();
    } catch (err) {
      console.error(err);
    } finally {
      setIsSavingQuickTag(false);
    }
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Đồng bộ Yêu thích cũ từ LocalStorage (nếu có) lên DB & đọc cài đặt Trộn Gallery
  useEffect(() => {
    try {
      const storedMix = localStorage.getItem("tiktok_clone_mix_gallery");
      if (storedMix !== null) {
        setMixGallery(storedMix === "true");
      }

      const legacyFavsRaw = localStorage.getItem("tiktok_clone_favorites");
      if (legacyFavsRaw) {
        const legacyIds = JSON.parse(legacyFavsRaw);
        if (Array.isArray(legacyIds) && legacyIds.length > 0) {
          fetch("/api/favorites", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ syncIds: legacyIds }),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (data?.favoriteIds) {
                setFavorites(data.favoriteIds);
                localStorage.removeItem("tiktok_clone_favorites");
              }
            })
            .catch(() => {});
        } else {
          localStorage.removeItem("tiktok_clone_favorites");
        }
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const toggleMixGallery = () => {
    setMixGallery((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("tiktok_clone_mix_gallery", String(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  // Chuyển đổi Yêu thích (Favorite) - Lưu bền vững vào DB theo tài khoản người dùng
  const toggleFavorite = async (id: string, originalId?: string) => {
    const targetId = originalId || id;
    const wasFavorite = favorites.includes(targetId);

    // Cập nhật giao diện ngay lập tức (Optimistic UI)
    setFavorites((prev) =>
      wasFavorite ? prev.filter((item) => item !== targetId) : [...prev, targetId]
    );

    if (showFavoritesOnly && wasFavorite) {
      setItems((prev) => prev.filter((item) => item.id !== id && item.originalId !== targetId));
      setBasePool((prev) => prev.filter((item) => item.id !== targetId));
    }

    try {
      const res = await fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ mediaItemId: targetId }),
      });

      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }

      if (!res.ok) {
        throw new Error("Không thể lưu yêu thích");
      }
    } catch (err) {
      console.error(err);
      // Hoàn tác nếu lưu thất bại
      setFavorites((prev) =>
        wasFavorite
          ? prev.includes(targetId)
            ? prev
            : [...prev, targetId]
          : prev.filter((item) => item !== targetId)
      );
    }
  };

  // Hàm tạo feedKey duy nhất để lặp vô tận không bị trùng React Key
  const attachFeedKeys = (list: MediaItem[]): MediaItem[] => {
    return list.map((item) => ({
      ...item,
      feedKey: `${item.id}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    }));
  };

  // Tải danh sách media từ API
  const loadMedia = useCallback(
    async (
      tags: string[] = [],
      favOnly = false,
      favList: string[] = [],
      sort: "random" | "newest" | "oldest" = "random",
      sDate = "",
      eDate = "",
      formats: MediaFormat[] = ["VIDEO", "GALLERY", "IMAGE"],
      cursor: string | null = null,
      append = false,
      targetId: string | null = null,
      title = "",
      tMode: "OR" | "AND" = "OR"
    ) => {
      // Nếu đang lọc mục yêu thích mà danh sách rỗng
      if (favOnly && favList.length === 0) {
        setItems([]);
        setBasePool([]);
        setNextCursor(null);
        return;
      }

      setIsLoading(true);
      try {
        const params = new URLSearchParams();
        params.set("limit", "12");
        params.set("sort", sort);
        if (tags.length > 0) {
          params.set("tags", tags.join(","));
          params.set("tagMode", tMode);
        }
        if (title) params.set("title", title);
        if (favOnly) params.set("favoritesOnly", "true");
        if (sDate) params.set("startDate", sDate);
        if (eDate) params.set("endDate", eDate);
        if (formats.length > 0 && formats.length < 3) {
          params.set("formats", formats.join(","));
        }
        if (cursor && cursor !== "random-infinite") params.set("cursor", cursor);
        if (targetId && !append) params.set("id", targetId);
        if (sort === "random" && append && seenRandomIdsRef.current.length > 0) {
          params.set("excludeIds", seenRandomIdsRef.current.slice(-150).join(","));
        }

        params.set("mixGallery", mixGallery ? "true" : "false");

        const res = await fetch(`/api/feed?${params.toString()}`);
        if (res.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (!res.ok) throw new Error("Lỗi tải dữ liệu feed");
        const data = await res.json();

        const rawItems: MediaItem[] = data.items || [];
        const fetchedIds = rawItems.map((it) => it.originalId || it.id);
        if (append) {
          seenRandomIdsRef.current = [...seenRandomIdsRef.current, ...fetchedIds].slice(-150);
        } else {
          seenRandomIdsRef.current = fetchedIds.slice(-150);
        }
        const processed = processFeedItems(rawItems, mixGallery, sort);
        const newItemsWithKeys = attachFeedKeys(processed);

        if (append) {
          setItems((prev) => [...prev, ...newItemsWithKeys]);
          setBasePool((prev) => [...prev, ...rawItems]);
        } else {
          setItems(newItemsWithKeys);
          setBasePool(rawItems);
          setActiveIndex(0);
          if (containerRef.current) {
            containerRef.current.scrollTop = 0;
          }
        }
        setNextCursor(data.nextCursor);
      } catch (err) {
        console.error(err);
      } finally {
        setIsLoading(false);
      }
    },
    [mixGallery]
  );

  // Tải danh sách tags
  const loadTags = async () => {
    try {
      const res = await fetch("/api/tags");
      if (res.ok) {
        const data = await res.json();
        setAllTags(data.tags || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Tải lại khi thay đổi bộ lọc
  useEffect(() => {
    let initialTargetId: string | null = null;
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      initialTargetId = sp.get("id") || sp.get("mediaId");
    }

    loadMedia(
      activeTags,
      showFavoritesOnly,
      favorites,
      sortMode,
      startDate,
      endDate,
      selectedFormats,
      null,
      false,
      initialTargetId,
      activeTitle,
      tagMode
    );
    loadTags();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTags, tagMode, activeTitle, showFavoritesOnly, sortMode, startDate, endDate, selectedFormats, mixGallery, loadMedia]);

  // Cuộn vô tận không bao giờ hết (Endless Infinite Scroll / Loop):
  // Khi cuộn gần đến cuối danh sách (còn 2-3 bài), tự động nạp tiếp hoặc loop lại
  const handleInfiniteTrigger = useCallback(() => {
    if (isLoading || items.length === 0) return;

    // Trường hợp 1: Còn cursor tiếp theo hoặc đang ở chế độ random
    if (nextCursor) {
      loadMedia(
        activeTags,
        showFavoritesOnly,
        favorites,
        sortMode,
        startDate,
        endDate,
        selectedFormats,
        nextCursor,
        true,
        null,
        activeTitle,
        tagMode
      );
      return;
    }

    // Trường hợp 2: Đã tải hết database (nextCursor === null)
    // -> Loop lại danh sách từ basePool để người dùng cuộn mãi không bao giờ bị dừng!
    if (basePool.length > 0) {
      const loopedItems = sortMode === "random"
        ? [...basePool].sort(() => Math.random() - 0.5)
        : [...basePool];
      const processedLooped = processFeedItems(loopedItems, mixGallery, sortMode);
      const withNewKeys = attachFeedKeys(processedLooped);
      setItems((prev) => [...prev, ...withNewKeys]);
    }
  }, [isLoading, items.length, nextCursor, basePool, sortMode, activeTags, tagMode, activeTitle, showFavoritesOnly, favorites, startDate, endDate, selectedFormats, mixGallery, loadMedia]);

  // Intersection Observer theo dõi vị trí bài viết đang xem
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const index = Number(entry.target.getAttribute("data-index"));
            if (!isNaN(index)) {
              setActiveIndex(index);

              // Kích hoạt nạp thêm bài khi còn cách đáy 3 bài
              if (index >= items.length - 3) {
                handleInfiniteTrigger();
              }
            }
          }
        });
      },
      {
        root: container,
        threshold: 0.6,
      }
    );

    itemRefs.current.forEach((ref) => {
      if (ref) observer.observe(ref);
    });

    return () => observer.disconnect();
  }, [items, handleInfiniteTrigger]);

  // Xử lý chọn Preset ngày
  const handleSelectDatePreset = (preset: "all" | "today" | "7days" | "30days") => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    if (preset === "all") {
      setStartDate("");
      setEndDate("");
    } else if (preset === "today") {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === "7days") {
      const past = new Date();
      past.setDate(past.getDate() - 7);
      setStartDate(past.toISOString().split("T")[0]);
      setEndDate(todayStr);
    } else if (preset === "30days") {
      const past = new Date();
      past.setDate(past.getDate() - 30);
      setStartDate(past.toISOString().split("T")[0]);
      setEndDate(todayStr);
    }
  };

  // Xử lý chọn / gộp bộ lọc định dạng (Video / Album / Ảnh đơn)
  const handleToggleFormat = (format: MediaFormat) => {
    if (selectedFormats.length === 3) {
      // Khi đang ở trạng thái Tất cả -> chuyển sang chỉ chọn riêng mục vừa click
      setSelectedFormats([format]);
      return;
    }

    if (selectedFormats.includes(format)) {
      if (selectedFormats.length === 1) {
        // Nếu đang là mục duy nhất, click lại sẽ quay về chọn Tất cả
        setSelectedFormats(["VIDEO", "GALLERY", "IMAGE"]);
      } else {
        // Bỏ chọn mục này
        setSelectedFormats(selectedFormats.filter((f) => f !== format));
      }
    } else {
      // Gộp thêm mục này vào bộ lọc (Multi-select / Gộp filter)
      setSelectedFormats([...selectedFormats, format]);
    }
  };

  const handleSelectAllFormats = () => {
    setSelectedFormats(["VIDEO", "GALLERY", "IMAGE"]);
  };

  const getFormatLabel = () => {
    if (selectedFormats.length === 3) return "Tất cả";
    const labels: string[] = [];
    if (selectedFormats.includes("VIDEO")) labels.push("Video");
    if (selectedFormats.includes("GALLERY")) labels.push("Album");
    if (selectedFormats.includes("IMAGE")) labels.push("Ảnh đơn");
    return labels.join(" + ");
  };

  // Chọn / bỏ chọn nhiều tag cùng lúc (Multi-select)
  const handleToggleTag = (slug: string) => {
    const clean = slug.toLowerCase().trim().replace(/\s+/g, "-");
    if (!clean) return;
    setShowFavoritesOnly(false);
    setActiveTags((prev) =>
      prev.includes(clean) ? prev.filter((t) => t !== clean) : [...prev, clean]
    );
  };

  // Đặt lại toàn bộ bộ lọc
  const handleResetAllFilters = () => {
    setActiveTags([]);
    setTagMode("OR");
    setTitleQuery("");
    setActiveTitle("");
    setShowFavoritesOnly(false);
    setSortMode("random");
    setDatePreset("all");
    setStartDate("");
    setEndDate("");
    setSelectedFormats(["VIDEO", "GALLERY", "IMAGE"]);
  };

  // Kiểm tra xem có bộ lọc nào đang được kích hoạt không
  const isAllFormats = selectedFormats.length === 3;
  const hasActiveFilter = Boolean(
    activeTags.length > 0 || activeTitle || showFavoritesOnly || startDate || endDate || sortMode !== "random" || !isAllFormats
  );

  // Phím tắt bàn phím
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(activeIndex + 1, items.length - 1);
        itemRefs.current[next]?.scrollIntoView({ behavior: "smooth" });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = Math.max(activeIndex - 1, 0);
        itemRefs.current[prev]?.scrollIntoView({ behavior: "smooth" });
      } else if (e.key.toLowerCase() === "m") {
        setIsMuted((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeIndex, items.length]);

  return (
    <div className="relative w-full h-[100dvh] bg-black text-white overflow-hidden select-none">
      {/* Top Bar Tối Giản: Chỉ hiển thị huy hiệu bộ lọc đang bật (nếu có) + 1 Nút Menu duy nhất */}
      <header className="absolute top-0 left-0 right-0 p-3 sm:p-4 z-40 flex items-center justify-between pointer-events-none gap-2">
        {/* Vùng hiển thị tag / bộ lọc đang kích hoạt */}
        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto flex-wrap">
          {!isAllFormats && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-xl text-white text-xs font-medium border border-white/15 shadow-lg">
              <span>Định dạng: {getFormatLabel()}</span>
              <button
                onClick={handleSelectAllFormats}
                className="hover:bg-white/20 rounded-full p-0.5 transition active:scale-90"
                title="Bỏ lọc định dạng, xem tất cả"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTitle && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-xl text-white text-xs font-medium border border-white/15 shadow-lg max-w-[200px]">
              <Search className="w-3 h-3 text-neutral-300 shrink-0" />
              <span className="truncate">{activeTitle}</span>
              <button
                onClick={() => {
                  setTitleQuery("");
                  setActiveTitle("");
                }}
                className="hover:bg-white/20 rounded-full p-0.5 transition active:scale-90 shrink-0"
                title="Bỏ lọc tiêu đề"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTags.map((tagSlug) => (
            <div
              key={tagSlug}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-xl text-white text-xs font-medium border border-white/15 shadow-lg"
            >
              <span>#{tagSlug}</span>
              <button
                onClick={() => handleToggleTag(tagSlug)}
                className="hover:bg-white/20 rounded-full p-0.5 transition active:scale-90"
                title="Bỏ lọc tag này"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {showFavoritesOnly && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 backdrop-blur-xl text-rose-300 text-xs font-semibold border border-rose-500/30 shadow-lg">
              <Heart className="w-3.5 h-3.5 fill-current text-rose-400" />
              <span>Yêu thích ({favorites.length})</span>
              <button
                onClick={() => setShowFavoritesOnly(false)}
                className="hover:bg-white/20 rounded-full p-0.5 transition active:scale-90"
                title="Bỏ xem yêu thích"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {(startDate || endDate) && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-xl text-white text-xs font-medium border border-white/15 shadow-lg">
              <Calendar className="w-3.5 h-3.5 text-neutral-300" />
              <span>
                {datePreset === "today"
                  ? "Hôm nay"
                  : datePreset === "7days"
                  ? "7 ngày qua"
                  : datePreset === "30days"
                  ? "30 ngày qua"
                  : `${startDate || "..."} → ${endDate || "..."}`}
              </span>
              <button
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setDatePreset("all");
                }}
                className="hover:bg-white/20 rounded-full p-0.5 transition active:scale-90"
                title="Bỏ lọc ngày"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {sortMode !== "random" && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-xl text-neutral-200 text-xs font-medium border border-white/15 shadow-lg">
              {sortMode === "newest" ? (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  <span>Mới nhất</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Cũ nhất</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* 1 Ô NÚT MENU TỔNG HỢP DUY NHẤT */}
        <div className="flex items-center gap-2 pointer-events-auto ml-auto shrink-0">
          <button
            onClick={() => setIsMenuOpen(true)}
            className={`flex items-center gap-2 h-10 px-4 rounded-full backdrop-blur-xl text-xs font-semibold transition-all active:scale-95 border shadow-xl ${
              hasActiveFilter
                ? "bg-neutral-900/90 border-white/30 text-white hover:bg-neutral-800"
                : "bg-black/45 hover:bg-black/75 border-white/15 text-white"
            }`}
            title="Mở menu bộ lọc và tuỳ chọn"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
            {hasActiveFilter && (
              <span className="w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)] ml-0.5" />
            )}
          </button>
        </div>
      </header>

      {/* Main Container với Scroll Snap dọc 100dvh */}
      <main
        ref={containerRef}
        className="w-full h-full overflow-y-scroll snap-y-mandatory no-scrollbar"
      >
        {items.length === 0 && !isLoading && (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white/70">
            {showFavoritesOnly ? (
              <>
                <div className="p-4 rounded-full bg-red-500/10 text-red-400 mb-3">
                  <Heart className="w-10 h-10" />
                </div>
                <p className="text-lg font-medium mb-2">Chưa có bài viết yêu thích nào.</p>
                <p className="text-sm text-white/40 mb-4 max-w-xs">
                  Hãy nhấn biểu tượng trái tim ❤️ ở bên phải màn hình khi xem để lưu các video/ảnh bạn thích vào đây!
                </p>
                <button
                  onClick={() => setShowFavoritesOnly(false)}
                  className="px-4 py-2 rounded-lg bg-white/20 hover:bg-white/30 text-white font-medium transition text-sm"
                >
                  Xem tất cả bài viết
                </button>
              </>
            ) : (
              <>
                <p className="text-lg font-medium mb-2">Không tìm thấy bài viết hoặc video phù hợp.</p>
                <p className="text-sm text-white/40 mb-4">
                  {startDate || endDate || activeTags.length > 0 || activeTitle || selectedFormats.length < 3
                    ? "Hãy thử xoá bộ lọc tiêu đề, ngày, tag hoặc định dạng để xem thêm bài viết."
                    : "Vui lòng vào trang quản trị để thêm link từ X hoặc tải lên video/ảnh."}
                </p>
                <div className="flex gap-2">
                  {(startDate || endDate || activeTags.length > 0 || activeTitle || selectedFormats.length < 3) && (
                    <button
                      onClick={handleResetAllFilters}
                      className="px-4 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white text-sm font-medium transition"
                    >
                      Đặt lại bộ lọc
                    </button>
                  )}
                  {currentUser.role === "ADMIN" && (
                    <Link
                      href="/admin"
                      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition text-sm"
                    >
                      Đến trang Admin
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {items.map((item, idx) => {
          // Chỉ mount Video/Gallery trong phạm vi ±1 slide xung quanh activeIndex để tiết kiệm RAM & ngăn AbortError
          const isNear = Math.abs(idx - activeIndex) <= 1;

          return (
            <div
              key={item.feedKey || item.id}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              data-index={idx}
              className="w-full h-[100dvh] snap-start relative flex items-center justify-center bg-black overflow-hidden"
            >
              {isNear ? (
                item.type === "VIDEO" ? (
                  <VideoPlayer
                    src={item.mediaUrl}
                    isActive={idx === activeIndex && !viewingVideoGallery && !viewingGallery && !confirmDeleteTarget}
                    isMuted={isMuted}
                    toggleMute={() => setIsMuted((prev) => !prev)}
                    defaultRotate={item.defaultRotate}
                    isLandscape={item.isLandscape}
                    isFavorite={favorites.includes(item.originalId || item.id)}
                    onToggleFavorite={() => toggleFavorite(item.id, item.originalId)}
                    initialDuration={item.duration}
                    width={item.width}
                    height={item.height}
                    sourceUrl={item.sourceUrl}
                    onDelete={
                      currentUser.role === "ADMIN"
                        ? () =>
                            setConfirmDeleteTarget({
                              id: item.originalId || item.id,
                              title: item.title,
                              label: "video",
                            })
                        : undefined
                    }
                  />
                ) : item.galleryUrls && item.galleryUrls.length > 1 && !item.isFromGallery ? (
                  <GalleryViewer
                    images={item.galleryUrls}
                    alt={item.title || "Gallery"}
                    isActive={idx === activeIndex}
                    isFavorite={favorites.includes(item.originalId || item.id)}
                    onToggleFavorite={() => toggleFavorite(item.id, item.originalId)}
                    sourceUrl={item.sourceUrl}
                    onDelete={
                      currentUser.role === "ADMIN"
                        ? () =>
                            setConfirmDeleteTarget({
                              id: item.originalId || item.id,
                              title: item.title,
                              label: `Album (${item.galleryUrls?.length || 0} ảnh)`,
                            })
                        : undefined
                    }
                  />
                ) : (
                  <ImageViewer
                    src={item.mediaUrl}
                    alt={item.title || "Image"}
                    isActive={idx === activeIndex}
                    isFavorite={favorites.includes(item.originalId || item.id)}
                    onToggleFavorite={() => toggleFavorite(item.id, item.originalId)}
                    sourceUrl={item.sourceUrl}
                    onDelete={
                      currentUser.role === "ADMIN"
                        ? () =>
                            setConfirmDeleteTarget({
                              id: item.originalId || item.id,
                              title: item.title,
                              label: item.isFromGallery ? "ảnh này khỏi Album" : "hình ảnh",
                              removeGalleryUrl: item.isFromGallery ? item.mediaUrl : undefined,
                              slideId: item.id,
                            })
                        : undefined
                    }
                  />
                )
              ) : (
                <div className="w-full h-full bg-neutral-950 flex items-center justify-center select-none pointer-events-none">
                  {item.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title || "thumbnail"}
                      className="w-full h-full object-contain opacity-30 select-none pointer-events-none"
                      loading="lazy"
                    />
                  )}
                </div>
              )}

              {/* Overlay hiển thị tags & title */}
              {isNear && (
                <TagOverlay
                  title={item.title}
                  tags={item.tags}
                  activeTags={activeTags}
                  onToggleTag={handleToggleTag}
                  onOpenTagDrawer={() => setIsMenuOpen(true)}
                  onQuickAddTag={
                    currentUser.role === "ADMIN"
                      ? () => {
                          setQuickTagInput("");
                          setQuickTagTarget({
                            id: item.originalId || item.id,
                            title: item.title,
                            tags: item.tags || [],
                          });
                        }
                      : undefined
                  }
                  mediaType={item.type}
                  isFromGallery={item.isFromGallery}
                  galleryIndex={item.galleryIndex || (item.galleryUrls && item.galleryUrls.length > 1 ? 1 : undefined)}
                  galleryTotal={item.galleryTotal || (item.galleryUrls && item.galleryUrls.length > 1 ? item.galleryUrls.length : undefined)}
                  onOpenFullGallery={
                    item.galleryUrls && item.galleryUrls.length > 1
                      ? () => {
                          if (item.type === "VIDEO") {
                            setViewingVideoGallery({
                              videos: item.galleryUrls || [],
                              activeIndex: Math.max(0, (item.galleryIndex || 1) - 1),
                              title: item.title,
                              sourceUrl: item.sourceUrl,
                            });
                          } else {
                            setViewingGallery({
                              images: item.galleryUrls || [],
                              initialIndex: (item.galleryIndex || 1) - 1,
                              title: item.title,
                            });
                          }
                        }
                      : undefined
                  }
                />
              )}
            </div>
          );
        })}

        {isLoading && (
          <div className="w-full h-20 flex items-center justify-center text-white/50">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        )}
      </main>

      {/* DRAWER / MODAL MENU TỔNG HỢP (Bộ lọc Ngẫu nhiên, Ngày, Tag, Yêu thích & Admin) */}
      {isMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setIsMenuOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-neutral-950/95 border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl backdrop-blur-2xl max-h-[85vh] flex flex-col space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Menu */}
            <div className="flex items-center justify-between pb-3.5 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-white/10 text-white border border-white/10">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white tracking-tight">Bộ lọc & Tuỳ chọn</h3>
                  <p className="text-[11px] text-neutral-400">Tuỳ chỉnh định dạng, thứ tự và quản trị</p>
                </div>
              </div>
              <button
                onClick={() => setIsMenuOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Nội dung menu cuộn được */}
            <div className="flex-1 overflow-y-auto space-y-5 pr-1 no-scrollbar">
              {/* 0. LỌC THEO TIÊU ĐỀ (TITLE) */}
              <div>
                <span className="block text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                  Tìm theo tiêu đề
                </span>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Nhập từ khóa tiêu đề..."
                    value={titleQuery}
                    onChange={(e) => setTitleQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        setActiveTitle(titleQuery.trim());
                        setIsMenuOpen(false);
                      }
                    }}
                    className="w-full pl-9 pr-9 py-2.5 bg-neutral-900 border border-white/15 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white transition"
                  />
                  {titleQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setTitleQuery("");
                        setActiveTitle("");
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition"
                      title="Xoá từ khóa"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 1. BỘ LỌC ĐỊNH DẠNG NỘI DUNG */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                    Định dạng nội dung
                  </span>
                  <span className="text-[11px] text-neutral-400">
                    {selectedFormats.length === 3
                      ? "Tất cả định dạng"
                      : getFormatLabel()}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {/* Nút Tất cả */}
                  <button
                    type="button"
                    onClick={handleSelectAllFormats}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      selectedFormats.length === 3
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Tất cả</span>
                  </button>

                  {/* Nút Video */}
                  <button
                    type="button"
                    onClick={() => handleToggleFormat("VIDEO")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      selectedFormats.length < 3 && selectedFormats.includes("VIDEO")
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Film className="w-4 h-4" />
                    <span>Video</span>
                  </button>

                  {/* Nút Album / Gallery */}
                  <button
                    type="button"
                    onClick={() => handleToggleFormat("GALLERY")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      selectedFormats.length < 3 && selectedFormats.includes("GALLERY")
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>Album</span>
                  </button>

                  {/* Nút Ảnh đơn */}
                  <button
                    type="button"
                    onClick={() => handleToggleFormat("IMAGE")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex flex-col items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      selectedFormats.length < 3 && selectedFormats.includes("IMAGE")
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>Ảnh đơn</span>
                  </button>
                </div>

                {/* Tùy chọn Trộn ảnh Album thành cuộn dọc */}
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-900/80 border border-white/10 mt-3.5">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-white/10 text-white">
                      <Shuffle className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <span>Trộn ảnh từ Album</span>
                        {mixGallery && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] bg-white/20 text-white font-bold border border-white/20">
                            Bật
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-400 leading-tight mt-0.5">
                        Tách album thành từng slide cuộn dọc xen kẽ
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mixGallery}
                    onClick={toggleMixGallery}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      mixGallery ? "bg-white" : "bg-neutral-800 border border-white/20"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                        mixGallery ? "translate-x-5 bg-black" : "translate-x-0 bg-neutral-400"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* 2. CHẾ ĐỘ HIỂN THỊ / SẮP XẾP */}
              <div className="pt-3 border-t border-white/10">
                <span className="block text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-2.5">
                  Chế độ lướt
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSortMode("random")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      sortMode === "random"
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Ngẫu nhiên</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSortMode("newest")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      sortMode === "newest"
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Mới nhất</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSortMode("oldest")}
                    className={`py-2.5 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all active:scale-95 ${
                      sortMode === "oldest"
                        ? "bg-white text-black font-bold border-white shadow-md"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Cũ nhất</span>
                  </button>
                </div>
              </div>

              {/* 3. BỘ LỌC THỜI GIAN */}
              <div className="pt-3 border-t border-white/10">
                <span className="block text-[11px] font-semibold text-neutral-400 uppercase tracking-wider mb-2.5">
                  Thời gian
                </span>
                <div className="grid grid-cols-4 gap-1.5 mb-3">
                  {(
                    [
                      { key: "all", label: "Tất cả" },
                      { key: "today", label: "Hôm nay" },
                      { key: "7days", label: "7 ngày" },
                      { key: "30days", label: "30 ngày" },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => handleSelectDatePreset(preset.key)}
                      className={`py-2 px-1.5 rounded-xl text-xs font-medium border text-center transition-all active:scale-95 ${
                        datePreset === preset.key
                          ? "bg-white text-black font-bold border-white"
                          : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {/* Khoảng ngày tuỳ chọn */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-neutral-400 block mb-1">Từ ngày</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        setDatePreset("custom");
                      }}
                      className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-white transition"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-neutral-400 block mb-1">Đến ngày</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setDatePreset("custom");
                      }}
                      className="w-full px-2.5 py-1.5 bg-neutral-900 border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-white transition"
                    />
                  </div>
                </div>
              </div>

              {/* 4. MỤC YÊU THÍCH & DANH SÁCH TAGS */}
              <div className="pt-3 border-t border-white/10">
                <div className="flex items-center justify-between mb-2.5 gap-2">
                  <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                    Chủ đề & Yêu thích {activeTags.length > 0 ? `(${activeTags.length} tag)` : ""}
                  </span>
                  {activeTags.length > 1 && (
                    <div className="inline-flex rounded-lg bg-neutral-900 border border-white/10 p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setTagMode("OR")}
                        className={`px-2 py-0.5 rounded-md font-semibold transition ${
                          tagMode === "OR" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
                        }`}
                        title="Hiện bài có ít nhất 1 trong các tag đã chọn"
                      >
                        Gộp (OR)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTagMode("AND")}
                        className={`px-2 py-0.5 rounded-md font-semibold transition ${
                          tagMode === "AND" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
                        }`}
                        title="Chỉ hiện bài có đủ tất cả các tag đã chọn"
                      >
                        Tất cả (AND)
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTags([]);
                      setShowFavoritesOnly(false);
                      setIsMenuOpen(false);
                    }}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-all border active:scale-95 ${
                      activeTags.length === 0 && !showFavoritesOnly
                        ? "bg-white text-black font-bold border-white shadow-sm"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    Tất cả bài viết
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowFavoritesOnly(true);
                      setActiveTags([]);
                      setIsMenuOpen(false);
                    }}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border active:scale-95 ${
                      showFavoritesOnly
                        ? "bg-rose-500 border-rose-400 text-white font-bold shadow-md shadow-rose-500/20"
                        : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800"
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${showFavoritesOnly ? "fill-white" : "text-rose-400"}`} />
                    <span>Yêu thích ({favorites.length})</span>
                  </button>
                </div>

                {/* Danh sách Tags: Top 5 ở trên + Nhóm A->Z xuống dòng theo từng chữ cái */}
                <div className="max-h-60 overflow-y-auto no-scrollbar p-2.5 bg-neutral-900/60 rounded-2xl border border-white/10 space-y-2.5">
                  {allTags.length === 0 ? (
                    <div className="text-xs text-neutral-500 italic p-2">Chưa có tag nào được tạo.</div>
                  ) : (
                    <>
                      {/* Top 5 tag nhiều nhất */}
                      <div className="pb-2 border-b border-white/10 space-y-1.5">
                        <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                          🔥 Top 5 nhiều nhất
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {allTags.slice(0, 5).map((t) => {
                            const isSelected = activeTags.includes(t.slug) && !showFavoritesOnly;
                            return (
                              <button
                                key={`top-${t.id}`}
                                type="button"
                                onClick={() => handleToggleTag(t.slug)}
                                className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 border transition-all active:scale-95 ${
                                  isSelected
                                    ? "bg-amber-400 border-amber-300 text-black font-bold shadow-sm"
                                    : "bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25"
                                }`}
                              >
                                <span>#{t.name}</span>
                                <span
                                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                                    isSelected ? "bg-black/20 text-black font-bold" : "bg-amber-500/25 text-amber-100"
                                  }`}
                                >
                                  {t.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Toàn bộ tag sắp xếp A -> Z, xuống dòng theo từng chữ cái */}
                      <div className="space-y-2">
                        {groupTagsAlphabetically(allTags).map(({ letter, tags: groupTags }) => (
                          <div key={letter} className="flex items-start gap-2">
                            <span className="w-5 h-5 mt-0.5 shrink-0 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold text-neutral-200 flex items-center justify-center">
                              {letter}
                            </span>
                            <div className="flex flex-wrap gap-1.5 flex-1">
                              {groupTags.map((t) => {
                                const isSelected = activeTags.includes(t.slug) && !showFavoritesOnly;
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => handleToggleTag(t.slug)}
                                    className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 border transition-all active:scale-95 ${
                                      isSelected
                                        ? "bg-white border-white text-black font-semibold shadow-sm"
                                        : "bg-neutral-800/70 border-white/10 text-neutral-300 hover:bg-neutral-800 hover:text-white"
                                    }`}
                                  >
                                    <span>#{t.name}</span>
                                    <span
                                      className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                                        isSelected ? "bg-black/20 text-black font-bold" : "bg-white/10 text-neutral-400"
                                      }`}
                                    >
                                      {t.count}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 5. TÀI KHOẢN & QUẢN TRỊ ADMIN */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-900/90 border border-white/10">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-white/10 text-white shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <span className="truncate">{currentUser.username}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/15 text-neutral-200 font-semibold shrink-0">
                          {currentUser.role}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {currentUser.email}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/auth/logout", { method: "POST" });
                      window.location.href = "/login";
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-red-500/20 text-neutral-200 hover:text-red-300 border border-white/10 text-xs font-semibold flex items-center gap-1.5 transition shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Đăng xuất</span>
                  </button>
                </div>

                {currentUser.role === "ADMIN" && (
                  <Link
                    href="/admin"
                    onClick={() => setIsMenuOpen(false)}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-neutral-900/90 hover:bg-neutral-900 border border-white/10 hover:border-white/25 transition group"
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-white/10 text-white group-hover:bg-white group-hover:text-black transition">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-white">
                          Trang Quản trị Admin
                        </div>
                        <div className="text-[11px] text-neutral-400 mt-0.5">
                          Bóc tách URL, quét media, phân quyền và quản lý hệ thống
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-white transition shrink-0" />
                  </Link>
                )}
              </div>
            </div>

            {/* Footer Nút hành động */}
            <div className="flex gap-2.5 pt-3.5 border-t border-white/10 shrink-0">
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="flex-1 py-3 rounded-2xl bg-neutral-900 hover:bg-neutral-800 border border-white/10 text-xs font-semibold text-neutral-300 flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt lại</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMenuOpen(false)}
                className="flex-1 py-3 rounded-2xl bg-white hover:bg-neutral-100 text-xs font-bold text-black flex items-center justify-center transition shadow-lg active:scale-95"
              >
                <span>Áp dụng & Đóng</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL THÊM / SỬA TAG NHANH CHO ADMIN */}
      {quickTagTarget && currentUser.role === "ADMIN" && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setQuickTagTarget(null)}
        >
          <div
            className="w-full max-w-md bg-neutral-950 border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <TagIcon className="w-4 h-4 text-blue-400" />
                  <span>Gắn tag nhanh (Admin)</span>
                </h3>
                {quickTagTarget.title && (
                  <p className="text-[11px] text-neutral-400 truncate mt-0.5">{quickTagTarget.title}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setQuickTagTarget(null)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Nhập tag mới */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const added = quickTagInput
                  .split(",")
                  .map((s) => s.trim().replace(/^#/, ""))
                  .filter(Boolean);
                if (added.length === 0) return;
                setQuickTagInput("");
                saveQuickTags(quickTagTarget.id, [...quickTagTarget.tags, ...added]);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                placeholder="Nhập tag mới (cách nhau bằng dấu phẩy)..."
                value={quickTagInput}
                onChange={(e) => setQuickTagInput(e.target.value)}
                disabled={isSavingQuickTag}
                className="flex-1 px-3.5 py-2 bg-neutral-900 border border-white/15 rounded-xl text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={isSavingQuickTag || !quickTagInput.trim()}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1 transition shrink-0"
              >
                {isSavingQuickTag ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Thêm</span>
              </button>
            </form>

            {/* Tag hiện có trên bài */}
            <div>
              <span className="block text-[10px] font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                Tag của bài viết ({quickTagTarget.tags.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {quickTagTarget.tags.length === 0 ? (
                  <span className="text-xs text-neutral-500 italic">Chưa có tag nào</span>
                ) : (
                  quickTagTarget.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-full bg-white text-black text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <span>#{tag}</span>
                      <button
                        type="button"
                        disabled={isSavingQuickTag}
                        onClick={() =>
                          saveQuickTags(
                            quickTagTarget.id,
                            quickTagTarget.tags.filter((t) => t !== tag)
                          )
                        }
                        className="hover:bg-black/15 rounded-full p-0.5 transition"
                        title="Gỡ tag này"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Chọn nhanh từ danh sách tag có sẵn (Top 5 + A->Z) */}
            <div className="flex-1 overflow-y-auto no-scrollbar space-y-2.5">
              {allTags.length > 0 && (
                <div className="pb-2 border-b border-white/10 space-y-1.5">
                  <span className="block text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                    🔥 Top 5 nhiều nhất
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {allTags.slice(0, 5).map((t) => {
                      const hasTag = quickTagTarget.tags.some(
                        (existing) => existing.toLowerCase() === t.name.toLowerCase()
                      );
                      return (
                        <button
                          key={`qt-top-${t.id}`}
                          type="button"
                          disabled={isSavingQuickTag}
                          onClick={() => {
                            const next = hasTag
                              ? quickTagTarget.tags.filter(
                                  (existing) => existing.toLowerCase() !== t.name.toLowerCase()
                                )
                              : [...quickTagTarget.tags, t.name];
                            saveQuickTags(quickTagTarget.id, next);
                          }}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition active:scale-95 ${
                            hasTag
                              ? "bg-amber-400 border-amber-300 text-black font-bold"
                              : "bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25"
                          }`}
                        >
                          #{t.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {groupTagsAlphabetically(allTags).map(({ letter, tags: groupTags }) => (
                  <div key={letter} className="flex items-start gap-2">
                    <span className="w-5 h-5 mt-0.5 shrink-0 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold text-neutral-200 flex items-center justify-center">
                      {letter}
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {groupTags.map((t) => {
                        const hasTag = quickTagTarget.tags.some(
                          (existing) => existing.toLowerCase() === t.name.toLowerCase()
                        );
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={isSavingQuickTag}
                            onClick={() => {
                              const next = hasTag
                                ? quickTagTarget.tags.filter(
                                    (existing) => existing.toLowerCase() !== t.name.toLowerCase()
                                  )
                                : [...quickTagTarget.tags, t.name];
                              saveQuickTags(quickTagTarget.id, next);
                            }}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition active:scale-95 ${
                              hasTag
                                ? "bg-blue-600 border-blue-400 text-white font-semibold"
                                : "bg-neutral-900 border-white/10 text-neutral-300 hover:bg-neutral-800 hover:text-white"
                            }`}
                          >
                            #{t.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal xác nhận xóa video khi đang lướt Feed */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            if (!isDeletingItem) setConfirmDeleteTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-neutral-950 border border-white/15 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white">Xác nhận xóa {confirmDeleteTarget.label}?</h3>
                <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                  {confirmDeleteTarget.removeGalleryUrl
                    ? "Ảnh này sẽ bị gỡ khỏi Album (các ảnh khác trong Album vẫn được giữ nguyên)."
                    : "Mục này sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu và không thể khôi phục."}
                </p>
                {confirmDeleteTarget.title && (
                  <p className="text-xs text-neutral-300 mt-2 line-clamp-2 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5">
                    {confirmDeleteTarget.title}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={() => setConfirmDeleteTarget(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 disabled:opacity-50 text-xs font-semibold text-neutral-200 transition active:scale-95"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isDeletingItem}
                onClick={handleConfirmDeleteMedia}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white transition active:scale-95 flex items-center gap-1.5 shadow-lg shadow-rose-600/25"
              >
                {isDeletingItem ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>Xóa vĩnh viễn</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal xem toàn bộ Album Video (Playlist liên kết) */}
      {viewingVideoGallery && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col animate-fade-in backdrop-blur-md">
          <div className="p-3 sm:p-4 flex items-center justify-between gap-2 border-b border-white/10 z-10 bg-black/60">
            <div className="flex items-center gap-2 text-white font-semibold text-sm min-w-0">
              <Layers className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="truncate">{viewingVideoGallery.title || "Album Video"}</span>
              <span className="text-xs text-purple-300 font-normal shrink-0">
                ({viewingVideoGallery.activeIndex + 1}/{viewingVideoGallery.videos.length})
              </span>
            </div>
            <button
              onClick={() => setViewingVideoGallery(null)}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition active:scale-95 shrink-0"
              title="Đóng danh sách video"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 relative overflow-hidden">
            <VideoPlayer
              key={viewingVideoGallery.videos[viewingVideoGallery.activeIndex]}
              src={viewingVideoGallery.videos[viewingVideoGallery.activeIndex]}
              isActive={true}
              isMuted={isMuted}
              toggleMute={() => setIsMuted((prev) => !prev)}
              sourceUrl={viewingVideoGallery.sourceUrl}
            />
          </div>

          {/* Thanh chọn nhanh từng video trong Album Video */}
          <div className="shrink-0 border-t border-white/10 bg-neutral-950/95 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] flex items-center gap-2">
            <button
              type="button"
              disabled={viewingVideoGallery.activeIndex <= 0}
              onClick={() =>
                setViewingVideoGallery((prev) =>
                  prev ? { ...prev, activeIndex: Math.max(0, prev.activeIndex - 1) } : null
                )
              }
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white text-xs font-semibold transition active:scale-95 shrink-0"
            >
              ‹ Trước
            </button>

            <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {viewingVideoGallery.videos.map((vUrl, vIdx) => {
                const isCur = vIdx === viewingVideoGallery.activeIndex;
                return (
                  <button
                    key={`${vUrl}-${vIdx}`}
                    type="button"
                    onClick={() =>
                      setViewingVideoGallery((prev) => (prev ? { ...prev, activeIndex: vIdx } : null))
                    }
                    className={`min-w-[44px] px-3 py-2 rounded-xl text-xs font-bold transition active:scale-95 shrink-0 ${
                      isCur
                        ? "bg-purple-600 text-white shadow-md shadow-purple-600/30"
                        : "bg-white/10 text-neutral-300 hover:bg-white/20"
                    }`}
                  >
                    #{vIdx + 1}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={viewingVideoGallery.activeIndex >= viewingVideoGallery.videos.length - 1}
              onClick={() =>
                setViewingVideoGallery((prev) =>
                  prev
                    ? { ...prev, activeIndex: Math.min(prev.videos.length - 1, prev.activeIndex + 1) }
                    : null
                )
              }
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white text-xs font-semibold transition active:scale-95 shrink-0"
            >
              Sau ›
            </button>
          </div>
        </div>
      )}

      {/* Modal xem toàn bộ Album / Gallery khi người dùng nhấp "Xem cả album" từ ảnh được trộn */}
      {viewingGallery && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col animate-fade-in backdrop-blur-md">
          <div className="p-3 sm:p-4 flex items-center justify-between border-b border-white/10 z-10 bg-black/50">
            <div className="flex items-center gap-2 text-white font-semibold text-sm">
              <Layers className="w-4 h-4 text-blue-400" />
              <span className="line-clamp-1">{viewingGallery.title || "Toàn bộ Album"}</span>
              <span className="text-xs text-neutral-400 font-normal">
                ({viewingGallery.images.length} ảnh)
              </span>
            </div>
            <button
              onClick={() => setViewingGallery(null)}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition active:scale-95"
              title="Đóng xem album"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 relative overflow-hidden">
            <GalleryViewer
              images={viewingGallery.images}
              alt={viewingGallery.title || "Gallery"}
              isActive={true}
            />
          </div>
        </div>
      )}
    </div>
  );
}
