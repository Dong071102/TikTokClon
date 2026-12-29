"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Hls from "hls.js";
import {
  Link as LinkIcon,
  Upload,
  List,
  LogOut,
  PlaySquare,
  Image as ImageIcon,
  Check,
  AlertCircle,
  Loader2,
  Trash2,
  ExternalLink,
  RotateCw,
  Search,
  HardDrive,
  Globe,
  Pencil,
  X,
  Plus,
  Layers,
  Film,
  Video,
  Tag,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CheckSquare,
  Square,
  Sparkles,
  Wand2,
  Clock,
  Users,
  Download,
} from "lucide-react";
import Link from "next/link";
import AdminUsersTab from "@/components/admin/AdminUsersTab";
import ReplaceDomainModal from "@/components/admin/ReplaceDomainModal";
import ExtensionModal from "@/components/admin/ExtensionModal";
import ManageTagsModal from "@/components/admin/ManageTagsModal";
import { formatDuration, getQualityTag, formatResolutionText, formatFileSize, groupTagsAlphabetically } from "@/lib/mediaUtils";

function renderAdminTextWithLinks(text?: string | null) {
  if (!text) return null;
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
          title={`Mở trang: ${part}`}
          className="text-blue-400 hover:text-blue-300 underline underline-offset-2 break-all font-semibold inline-flex items-center gap-0.5 mx-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          <span>{part}</span>
          <ExternalLink className="w-3 h-3 inline-block shrink-0" />
        </a>
      );
    }
    return part;
  });
}

interface AdminVideoPreviewProps {
  item: any;
  isUnplayable: boolean;
  activeMobilePreviewId: string | null;
  onSetMobilePreview: (id: string | null) => void;
  onJumpToVideo: (item: any) => void;
}

function AdminVideoPreview({
  item,
  isUnplayable,
  activeMobilePreviewId,
  onSetMobilePreview,
  onJumpToVideo,
}: AdminVideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const isMobileActive = activeMobilePreviewId === item.id;

  // Dọn dẹp HLS và timer khi unmount
  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, []);

  // Đồng bộ khi mobile chuyển sang xem trước card khác
  useEffect(() => {
    if (activeMobilePreviewId !== null && activeMobilePreviewId !== item.id && isPreviewing) {
      stopPreview();
    }
  }, [activeMobilePreviewId, item.id]);

  const startPreview = () => {
    if (isUnplayable) return;
    const video = videoRef.current;
    if (!video) return;

    setIsPreviewing(true);
    const src = item.mediaUrl;
    const isHls = src.includes(".m3u8");
    const effectiveHlsSrc =
      isHls && !src.startsWith("/api/proxy") && src.startsWith("http")
        ? `/api/proxy?url=${encodeURIComponent(src)}&_v=2`
        : src;

    if (isHls) {
      if (Hls.isSupported()) {
        if (hlsRef.current) {
          hlsRef.current.destroy();
          hlsRef.current = null;
        }
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hls.loadSource(effectiveHlsSrc);
        hls.attachMedia(video);
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.currentTime = 0;
          video
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
          }
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = effectiveHlsSrc;
        video.currentTime = 0;
        video
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => {});
      }
    } else {
      if (!video.src || video.src === "") {
        video.src = src;
      }
      video.currentTime = 0;
      video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    }
  };

  const stopPreview = () => {
    setIsPreviewing(false);
    setIsPlaying(false);
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
    }
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  };

  // Hover cho thiết bị Desktop có chuột
  const handleMouseEnter = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches) {
      hoverTimerRef.current = setTimeout(() => {
        startPreview();
      }, 120);
    }
  };

  const handleMouseLeave = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches) {
      stopPreview();
    }
  };

  // Xử lý Click: Desktop mở ngay, Mobile lần 1 xem frame, lần 2 mở video
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();

    const isTouchDevice =
      typeof window !== "undefined" &&
      window.matchMedia("(hover: none) and (pointer: coarse)").matches;

    if (isTouchDevice) {
      // Thiết bị di động / cảm ứng
      if (!isMobileActive && !isPreviewing) {
        // Chạm lần 1: Kích hoạt xem trước frame video
        onSetMobilePreview(item.id);
        startPreview();
      } else {
        // Chạm lần 2: Nhảy tới xem video full trên feed
        stopPreview();
        onSetMobilePreview(null);
        onJumpToVideo(item);
      }
    } else {
      // Máy tính Desktop: Click là nhảy tới video
      stopPreview();
      onJumpToVideo(item);
    }
  };

  return (
    <div
      onClick={handleClick}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative w-full h-full flex items-center justify-center bg-black cursor-pointer group/vid overflow-hidden select-none"
      title="Hover để xem trước những frame đầu, bấm để nhảy tới video"
    >
      {/* Video Element để phát preview các frame đầu */}
      <video
        ref={videoRef}
        muted
        playsInline
        loop
        preload="none"
        onTimeUpdate={() => {
          // Lặp lại 4.5 giây đầu tiên làm đoạn teaser / preview
          if (videoRef.current && videoRef.current.currentTime >= 4.5) {
            videoRef.current.currentTime = 0;
          }
        }}
        onError={(e) => {
          const target = e.currentTarget;
          if (!item.mediaUrl.includes(".m3u8") && !target.src.includes("/api/proxy")) {
            target.src = `/api/proxy?url=${encodeURIComponent(item.mediaUrl)}`;
            target.play().then(() => setIsPlaying(true)).catch(() => {});
          }
        }}
        className={`w-full h-full object-contain pointer-events-none transition-opacity duration-200 ${
          isPreviewing ? "opacity-100" : "opacity-0 absolute inset-0 pointer-events-none"
        }`}
        style={{ transform: `rotate(${item.defaultRotate}deg)` }}
      />

      {/* Poster / Thumbnail khi chưa preview */}
      {(!isPreviewing || !isPlaying) && (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {item.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.thumbnailUrl}
              alt={item.title || "video poster"}
              referrerPolicy="no-referrer"
              loading="lazy"
              className="max-w-full max-h-full w-auto h-auto object-contain select-none pointer-events-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-neutral-950">
              <Film className="w-8 h-8 text-neutral-600" />
            </div>
          )}

          {/* Icon Play phủ mờ */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/20 group-hover/vid:bg-black/10 transition-colors">
            <div className="p-2 rounded-full bg-black/60 text-white backdrop-blur-xs border border-white/20 shadow-lg group-hover/vid:scale-110 transition-transform">
              <Film className="w-4 h-4 text-amber-400" />
            </div>
          </div>
        </div>
      )}

      {/* Badge hướng dẫn khi đang phát preview */}
      {isPreviewing && (
        <div className="absolute top-2 right-2 z-20 pointer-events-none flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-600/90 text-white text-[10px] font-bold backdrop-blur-md shadow-lg animate-fade-in border border-blue-400/40">
          <ExternalLink className="w-3 h-3 animate-pulse" />
          <span className="hidden sm:inline">Click để mở video</span>
          <span className="sm:hidden">Chạm lần 2 để mở</span>
        </div>
      )}

      {/* Thanh tiến trình preview animated */}
      {isPreviewing && isPlaying && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500/30 overflow-hidden pointer-events-none z-20">
          <div className="h-full bg-blue-400 animate-pulse w-full origin-left" />
        </div>
      )}
    </div>
  );
}

function ParsedVideoPlayer({
  mediaUrl,
  defaultRotate,
  isLandscape,
  setIsLandscape,
  setLinkDuration,
  setLinkWidth,
  setLinkHeight,
  setLinkPlayStatus,
  setLinkPlayError,
  setLinkUsedProxy,
}: {
  mediaUrl: string;
  defaultRotate: number;
  isLandscape: boolean;
  setIsLandscape: (v: boolean) => void;
  setLinkDuration: (v: number | null) => void;
  setLinkWidth: (v: number | null) => void;
  setLinkHeight: (v: number | null) => void;
  setLinkPlayStatus: (v: "IDLE" | "CHECKING" | "PLAYABLE" | "PLAYABLE_PROXY" | "ERROR") => void;
  setLinkPlayError: (v: string | null) => void;
  setLinkUsedProxy: (v: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = mediaUrl.includes(".m3u8");
    const proxyUrl = `/api/proxy?url=${encodeURIComponent(mediaUrl)}&_v=2`;

    if (isHls) {
      setLinkUsedProxy(true);
      setLinkPlayStatus("CHECKING");
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hls.loadSource(proxyUrl);
        hls.attachMedia(video);
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setLinkPlayStatus("PLAYABLE_PROXY");
          setLinkPlayError(null);
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            setLinkPlayStatus("ERROR");
            setLinkPlayError(`Lỗi phát HLS: ${data.details}`);
          }
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = proxyUrl;
      }
    } else {
      video.src = mediaUrl;
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [mediaUrl, setLinkPlayError, setLinkPlayStatus, setLinkUsedProxy]);

  return (
    <video
      ref={videoRef}
      controls
      playsInline
      className="w-full h-full object-contain"
      style={{ transform: `rotate(${defaultRotate}deg)` }}
      onLoadedMetadata={(e) => {
        const target = e.currentTarget;
        const dur = target.duration;
        const w = target.videoWidth;
        const h = target.videoHeight;
        setLinkDuration(dur && !isNaN(dur) ? dur : null);
        setLinkWidth(w || null);
        setLinkHeight(h || null);
        if (w && h && w > h && !isLandscape) {
          setIsLandscape(true);
        }
      }}
      onCanPlay={() => {
        setLinkPlayStatus(mediaUrl.includes(".m3u8") ? "PLAYABLE_PROXY" : "PLAYABLE");
        setLinkPlayError(null);
      }}
      onError={(e) => {
        const target = e.currentTarget;
        if (!mediaUrl.includes(".m3u8") && !target.src.includes("/api/proxy")) {
          setLinkUsedProxy(true);
          setLinkPlayStatus("CHECKING");
          target.src = `/api/proxy?url=${encodeURIComponent(mediaUrl)}`;
          target.load();
        } else {
          setLinkPlayStatus("ERROR");
          setLinkPlayError("Không thể phát video (Link hỏng hoặc codec không hỗ trợ)");
        }
      }}
    />
  );
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"link" | "web_images" | "upload" | "list" | "users">("link");
  const [user, setUser] = useState<{ userId?: string; email: string; username: string; role?: "ADMIN" | "CLIENT" } | null>(null);

  // States cho Tab 1: Thêm từ Link
  const [inputUrl, setInputUrl] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [parsedData, setParsedData] = useState<any | null>(null);
  const [storageMode, setStorageMode] = useState<"DIRECT_LINK" | "LOCAL_STORAGE">("DIRECT_LINK");
  const [tagsInput, setTagsInput] = useState("");
  const [defaultRotate, setDefaultRotate] = useState(0);
  const [isLandscape, setIsLandscape] = useState(false);
  const [isSubmittingLink, setIsSubmittingLink] = useState(false);
  const [linkMsg, setLinkMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Metadata & Xác thực cho Tab 1
  const [linkDuration, setLinkDuration] = useState<number | null>(null);
  const [linkWidth, setLinkWidth] = useState<number | null>(null);
  const [linkHeight, setLinkHeight] = useState<number | null>(null);
  const [linkPlayStatus, setLinkPlayStatus] = useState<"IDLE" | "CHECKING" | "PLAYABLE" | "PLAYABLE_PROXY" | "ERROR">("IDLE");
  const [linkPlayError, setLinkPlayError] = useState<string | null>(null);
  const [linkUsedProxy, setLinkUsedProxy] = useState(false);

  // States cho Tab Bóc tách Media Web (Nhiều trang, Ảnh & Video)
  const [webScrapeUrl, setWebScrapeUrl] = useState("");
  const [isScrapingWeb, setIsScrapingWeb] = useState(false);
  const [scrapedWebTitle, setScrapedWebTitle] = useState("");
  const [isDeepCrawl, setIsDeepCrawl] = useState(false);
  const [maxDeepPerUrl, setMaxDeepPerUrl] = useState(20);
  const [crawlDelayMs, setCrawlDelayMs] = useState(1000); // Khoảng nghỉ giữa các đợt cào (ms) chống chặn
  const [crawlConcurrency, setCrawlConcurrency] = useState(2); // Số luồng cào đồng thời
  const [minImagePx, setMinImagePx] = useState<number>(400); // Tự động bỏ ảnh có chiều dài hoặc rộng nhỏ hơn ngưỡng này
  const [minVideoPx, setMinVideoPx] = useState<number>(0); // Tự động bỏ video có cạnh ngắn nhỏ hơn ngưỡng này (0 = không lọc)
  const minImagePxRef = useRef<number>(400);
  const minVideoPxRef = useRef<number>(0);

  useEffect(() => {
    try {
      const savedImg = Number(localStorage.getItem("tkc_min_image_px"));
      if (!isNaN(savedImg) && savedImg >= 0 && localStorage.getItem("tkc_min_image_px") !== null) {
        setMinImagePx(savedImg);
        minImagePxRef.current = savedImg;
      }
      const savedVid = Number(localStorage.getItem("tkc_min_video_px"));
      if (!isNaN(savedVid) && savedVid >= 0) {
        setMinVideoPx(savedVid);
        minVideoPxRef.current = savedVid;
      }
    } catch {}
  }, []);

  useEffect(() => {
    minImagePxRef.current = minImagePx;
    try {
      localStorage.setItem("tkc_min_image_px", String(minImagePx));
    } catch {}
  }, [minImagePx]);

  useEffect(() => {
    minVideoPxRef.current = minVideoPx;
    try {
      localStorage.setItem("tkc_min_video_px", String(minVideoPx));
    } catch {}
  }, [minVideoPx]);
  const [scrapeProgress, setScrapeProgress] = useState<{
    stage?: "init" | "discovering" | "scraping" | "completed";
    current: number;
    total: number;
    percent: number;
    currentUrl?: string;
    foundImages: number;
    foundVideos: number;
    message?: string;
  } | null>(null);
  // Metadata & Xác thực cho Tab 2 (Web Scrape)
  const [mediaMetaMap, setMediaMetaMap] = useState<Record<string, { duration?: number; width?: number; height?: number; playable?: boolean; error?: boolean }>>({});

  // States cho công cụ tạo dải link phân trang tự động
  const [showPaginationBuilder, setShowPaginationBuilder] = useState(false);
  const [pageBuilderUrl, setPageBuilderUrl] = useState("");
  const [pageBuilderFrom, setPageBuilderFrom] = useState(1);
  const [pageBuilderTo, setPageBuilderTo] = useState(5);
  const [pageBuilderStep, setPageBuilderStep] = useState(1);
  const [scrapedPages, setScrapedPages] = useState<
    Array<{
      url: string;
      title: string;
      imageCount: number;
      videoCount: number;
      error?: string;
    }>
  >([]);
  const [scrapedMediaItems, setScrapedMediaItems] = useState<
    Array<{
      id: string;
      url: string;
      type: "IMAGE" | "VIDEO";
      sourceUrl: string;
      pageTitle?: string;
      thumbnailUrl?: string;
    }>
  >([]);
  const [selectedMediaUrls, setSelectedMediaUrls] = useState<string[]>([]);
  const [scrapedRenderLimit, setScrapedRenderLimit] = useState(48);
  const pendingMetaRef = useRef<
    Record<string, { duration?: number; width?: number; height?: number; playable?: boolean; error?: boolean; isImage?: boolean }>
  >({});
  const metaFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mediaTypeFilter, setMediaTypeFilter] = useState<"ALL" | "IMAGE" | "VIDEO" | "ERROR_VIDEO" | "SMALL_IMAGE">("ALL");
  const [webStorageMode, setWebStorageMode] = useState<"DIRECT_LINK" | "LOCAL_STORAGE">("DIRECT_LINK");
  const [webGalleryTitle, setWebGalleryTitle] = useState("");
  const [webGalleryTags, setWebGalleryTags] = useState("");
  const [isSubmittingWebMedia, setIsSubmittingWebMedia] = useState(false);
  const [webScrapeMsg, setWebScrapeMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // States cho Tab 2: Upload File
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadTags, setUploadTags] = useState("");
  const [uploadRotate, setUploadRotate] = useState(0);
  const [uploadLandscape, setUploadLandscape] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Metadata & Xác thực cho Tab Upload
  const [uploadDuration, setUploadDuration] = useState<number | null>(null);
  const [uploadWidth, setUploadWidth] = useState<number | null>(null);
  const [uploadHeight, setUploadHeight] = useState<number | null>(null);
  const [uploadPlayStatus, setUploadPlayStatus] = useState<"IDLE" | "PLAYABLE" | "ERROR">("IDLE");
  const [uploadFileSize, setUploadFileSize] = useState<number | null>(null);

  // States cho Tab 3: Danh sách Media
  const [mediaList, setMediaList] = useState<any[]>([]);
  const [mediaTotal, setMediaTotal] = useState(0);
  const [mediaPage, setMediaPage] = useState(1);
  const [mediaLimit, setMediaLimit] = useState(24);
  const [mediaTotalPages, setMediaTotalPages] = useState(1);
  const [loadingList, setLoadingList] = useState(false);
  const [searchTag, setSearchTag] = useState("");
  const [searchTitle, setSearchTitle] = useState("");
  const [showReplaceDomainModal, setShowReplaceDomainModal] = useState(false);
  const [showExtensionModal, setShowExtensionModal] = useState(false);
  const [showManageTagsModal, setShowManageTagsModal] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [listFormatFilter, setListFormatFilter] = useState<"ALL" | "IMAGE" | "GALLERY" | "VIDEO" | "SMALL_IMAGE" | "ERROR_VIDEO">("ALL");
  const [formatCounts, setFormatCounts] = useState<{ all: number; video: number; gallery: number; image: number; smallImage?: number }>({
    all: 0,
    video: 0,
    gallery: 0,
    image: 0,
    smallImage: 0,
  });
  const [unplayableVideoIds, setUnplayableVideoIds] = useState<string[]>([]);
  const [isCleaningSmallImages, setIsCleaningSmallImages] = useState(false);
  const [isCleaningUnplayable, setIsCleaningUnplayable] = useState(false);
  const [isScanningUnplayable, setIsScanningUnplayable] = useState(false);
  const [isCleaningGalleries, setIsCleaningGalleries] = useState(false);
  const [isScanningGalleries, setIsScanningGalleries] = useState(false);
  const [activeMobilePreviewId, setActiveMobilePreviewId] = useState<string | null>(null);

  const handleJumpToVideo = (item: any) => {
    window.open(`/?id=${item.id}`, "_blank");
  };

  useEffect(() => {
    const handleDocClick = () => {
      setActiveMobilePreviewId(null);
    };
    window.addEventListener("click", handleDocClick);
    return () => window.removeEventListener("click", handleDocClick);
  }, []);

  // Chọn & Thao tác hàng loạt (Bulk actions)
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkTagging, setIsBulkTagging] = useState(false);
  const [showBulkTagModal, setShowBulkTagModal] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [bulkTagMode, setBulkTagMode] = useState<"ADD" | "REPLACE" | "REMOVE">("ADD");
  const [bulkActionMsg, setBulkActionMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [editingTagsId, setEditingTagsId] = useState<string | null>(null);
  const [editingTagsInput, setEditingTagsInput] = useState<string>("");
  const [isSavingTags, setIsSavingTags] = useState(false);
  const [availableTags, setAvailableTags] = useState<Array<{ id: string; name: string; slug: string; count: number }>>([]);
  const [tagFilterQuery, setTagFilterQuery] = useState("");

  // Tải danh sách tag có sẵn để chọn nhanh
  const loadExistingTags = useCallback(async () => {
    try {
      const res = await fetch("/api/tags");
      if (res.ok) {
        const data = await res.json();
        setAvailableTags(data.tags || []);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  // Kiểm tra auth & tải tags (chỉ chuyển sang login khi thật sự 401/403, tránh tự logout giả khi mạng/server bận)
  useEffect(() => {
    let cancelled = false;
    const verifySession = async (attempt = 1): Promise<void> => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          window.location.href = "/admin/login";
          return;
        }
        if (!res.ok) {
          if (attempt < 2) {
            setTimeout(() => verifySession(attempt + 1), 1500);
          }
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        if (data?.authenticated === false) {
          window.location.href = "/admin/login";
          return;
        }
        if (data?.user?.role && data.user.role !== "ADMIN") {
          window.location.href = "/";
          return;
        }
        if (data?.user) {
          setUser(data.user);
        }
      } catch {
        if (!cancelled && attempt < 2) {
          setTimeout(() => verifySession(attempt + 1), 1500);
        }
      }
    };

    verifySession();
    loadExistingTags();
    return () => {
      cancelled = true;
    };
  }, [loadExistingTags]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/admin/login");
  };

  // 1. Xử lý Bóc tách link
  const handleParseUrl = async () => {
    if (!inputUrl.trim()) return;
    setIsParsing(true);
    setLinkMsg(null);
    setParsedData(null);

    try {
      const res = await fetch("/api/admin/parse-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: inputUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể bóc tách link");

      setParsedData(json.data);
      setLinkDuration(null);
      setLinkWidth(null);
      setLinkHeight(null);
      setLinkPlayStatus("CHECKING");
      setLinkPlayError(null);
      setLinkUsedProxy(false);
      if (json.data.isLandscape) setIsLandscape(true);
    } catch (err: any) {
      setLinkMsg({ type: "error", text: err.message });
    } finally {
      setIsParsing(false);
    }
  };

  // 1.1 Lưu link vào DB
  const handleSaveParsedMedia = async () => {
    if (!parsedData) return;

    if (linkPlayStatus === "ERROR") {
      const confirmSave = confirm(
        "CẢNH BÁO: Media này hiện không thể phát/tải được trên trình duyệt (link hỏng hoặc codec không hỗ trợ). Bạn có chắc chắn vẫn muốn lưu vào hệ thống không?"
      );
      if (!confirmSave) return;
    }

    setIsSubmittingLink(true);
    setLinkMsg(null);

    try {
      const tags = tagsInput
        .split(/[,;\n]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: parsedData.type,
          sourceType: parsedData.sourceType,
          sourceUrl: inputUrl,
          mediaUrl: parsedData.mediaUrl,
          thumbnailUrl: parsedData.thumbnailUrl,
          title: parsedData.title,
          storageMode,
          tags,
          isLandscape,
          defaultRotate,
          duration: linkDuration,
          width: linkWidth,
          height: linkHeight,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lỗi lưu media");

      setLinkMsg({ type: "success", text: "Đã thêm media thành công vào hệ thống!" });
      setInputUrl("");
      setParsedData(null);
      setLinkDuration(null);
      setLinkWidth(null);
      setLinkHeight(null);
      setLinkPlayStatus("IDLE");
      setLinkPlayError(null);
      setLinkUsedProxy(false);
      setTagsInput("");
      setDefaultRotate(0);
      setIsLandscape(false);
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setLinkMsg({ type: "error", text: err.message });
    } finally {
      setIsSubmittingLink(false);
    }
  };

  // Hàm tạo dải link phân trang thông minh (Hỗ trợ cả page=N và lazy load offset=0, 20, 40...)
  const generatePaginationUrls = (
    urlTemplate: string,
    from: number,
    to: number,
    step: number = 1
  ): string[] => {
    const trimmed = urlTemplate.trim();
    if (!trimmed) return [];

    const validStep = Math.max(1, step || 1);
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    const generated: string[] = [];

    // 1. Kiểm tra placeholder: [page], {page}, [offset], {offset}
    const hasPagePlaceholder = /\[page\]|\{page\}/i.test(trimmed);
    const hasOffsetPlaceholder = /\[offset\]|\{offset\}/i.test(trimmed);

    for (let val = start; val <= end; val += validStep) {
      if (hasPagePlaceholder) {
        generated.push(trimmed.replace(/\[page\]|\{page\}/gi, String(val)));
      } else if (hasOffsetPlaceholder) {
        generated.push(trimmed.replace(/\[offset\]|\{offset\}/gi, String(val)));
      } else if (/[?&](?:offset|skip|start)=\d+/i.test(trimmed)) {
        // Hỗ trợ dạng lazy load: offset=0, offset=20...
        const url = trimmed.replace(
          /([?&](?:offset|skip|start)=)\d+/gi,
          `$1${val}`
        );
        generated.push(url);
      } else if (/from_videos=\d+|from_albums=\d+/i.test(trimmed)) {
        // KVS CMS AJAX pattern (như abc.pink, xnhau...)
        let url = trimmed;
        if (/from_videos=\d+/i.test(url)) {
          url = url.replace(/from_videos=\d+/gi, `from_videos=${val}`);
        }
        if (/from_albums=\d+/i.test(url)) {
          url = url.replace(/from_albums=\d+/gi, `from_albums=${val}`);
        }
        generated.push(url);
      } else if (/[?&](?:page|p|pg|pagination|paged)=\d+/i.test(trimmed)) {
        // Query param phổ biến: page=2, p=2, pg=2
        const url = trimmed.replace(
          /([?&](?:page|p|pg|pagination|paged)=)\d+/gi,
          `$1${val}`
        );
        generated.push(url);
      } else if (/\/page\/\d+/i.test(trimmed)) {
        // Path phổ biến: /page/2/
        const url = trimmed.replace(/\/page\/\d+/gi, `/page/${val}`);
        generated.push(url);
      } else if (/\/p\/\d+/i.test(trimmed)) {
        // Path: /p/2/
        const url = trimmed.replace(/\/p\/\d+/gi, `/p/${val}`);
        generated.push(url);
      } else {
        // Fallback: tự động gắn ?page=N hoặc &page=N
        const separator = trimmed.includes("?") ? "&" : "?";
        generated.push(`${trimmed}${separator}page=${val}`);
      }
    }

    return generated;
  };

  // 1.2 Xử lý Quét & Bóc tách Media (Ảnh & Video) từ Web (Hỗ trợ nhiều trang cùng lúc)
  const handleScrapeWeb = async (overrideUrl?: string | unknown) => {
    const targetUrl = typeof overrideUrl === "string" ? overrideUrl : webScrapeUrl;
    if (!targetUrl.trim()) return;
    setIsScrapingWeb(true);
    setWebScrapeMsg(null);
    setScrapedMediaItems([]);
    setSelectedMediaUrls([]);
    setScrapedPages([]);
    setMediaMetaMap({});
    setScrapedRenderLimit(48);
    setScrapeProgress({
      stage: "init",
      current: 0,
      total: 1,
      percent: 0,
      currentUrl: targetUrl.split(/[\r\n,]+/)[0]?.trim(),
      foundImages: 0,
      foundVideos: 0,
      message: "Đang khởi tạo trình cào dữ liệu...",
    });

    const fetchHtmlViaExtension = (
      urlToFetch: string
    ): Promise<{ html: string | null; responded: boolean; error?: string }> =>
      new Promise((resolve) => {
        const reqId = `tkc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const timer = setTimeout(() => {
          window.removeEventListener("message", onMsg);
          resolve({ html: null, responded: false });
        }, 10000);
        const onMsg = (ev: MessageEvent) => {
          if (ev.source !== window || ev.data?.type !== "TKC_FETCH_HTML_RES" || ev.data?.reqId !== reqId) return;
          clearTimeout(timer);
          window.removeEventListener("message", onMsg);
          resolve({
            html: ev.data.ok && ev.data.html ? String(ev.data.html) : null,
            responded: true,
            error: ev.data.error,
          });
        };
        window.addEventListener("message", onMsg);
        window.postMessage({ type: "TKC_FETCH_HTML_REQ", reqId, url: urlToFetch }, window.location.origin);
      });

    const executeScrape = async (prefetchedHtml?: Record<string, string>) => {
      const res = await fetch("/api/admin/scrape-web-images", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify({
          url: targetUrl,
          deepCrawl: isDeepCrawl,
          maxDeepPerUrl,
          delayMs: crawlDelayMs,
          concurrency: crawlConcurrency,
          minImagePx,
          ...(prefetchedHtml ? { prefetchedHtml } : {}),
        }),
      });

      let json: any = null;

      if (res.headers.get("content-type")?.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() || "";

          for (const block of blocks) {
            if (!block.trim()) continue;
            let eventName = "message";
            let dataStr = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event: ")) {
                eventName = line.slice(7).trim();
              } else if (line.startsWith("data: ")) {
                dataStr = line.slice(6).trim();
              }
            }
            if (dataStr) {
              try {
                const parsed = JSON.parse(dataStr);
                if (eventName === "progress") {
                  setScrapeProgress(parsed);
                } else if (eventName === "complete") {
                  json = parsed;
                } else if (eventName === "error") {
                  throw new Error(parsed.error || "Lỗi khi quét media từ các trang web");
                }
              } catch (e: any) {
                if (eventName === "error") throw e;
              }
            }
          }
        }
      } else {
        json = await res.json();
      }

      if (!res.ok && !json) throw new Error("Không thể bóc tách media từ trang web");
      if (json?.error) throw new Error(json.error);
      if (!json?.data) throw new Error("Không nhận được dữ liệu media từ máy chủ");
      return json;
    };

    try {
      let json: any = null;
      try {
        json = await executeScrape();
      } catch (serverErr: any) {
        // Fallback tự động qua Chrome Extension khi server bị nhà mạng/Cloudflare chặn kết nối
        const rawUrls = targetUrl
          .split(/[\r\n,]+/)
          .map((u) => u.trim())
          .filter((u) => /^https?:\/\//i.test(u));

        if (rawUrls.length > 0 && rawUrls.length <= 5) {
          setScrapeProgress({
            stage: "scraping",
            current: 0,
            total: rawUrls.length,
            percent: 35,
            currentUrl: rawUrls[0],
            foundImages: 0,
            foundVideos: 0,
            message: "Server bị chặn kết nối, đang tự động tải qua trình duyệt Chrome (Extension)...",
          });

          const prefetched: Record<string, string> = {};
          let anyResponded = false;
          let lastExtError = "";
          for (const u of rawUrls) {
            const extRes = await fetchHtmlViaExtension(u);
            if (extRes.responded) anyResponded = true;
            if (extRes.error) lastExtError = extRes.error;
            if (extRes.html) prefetched[u] = extRes.html;
          }

          if (Object.keys(prefetched).length > 0) {
            json = await executeScrape(prefetched);
          } else if (!anyResponded) {
            throw new Error(
              `${serverErr.message} (Server bị chặn mạng và Chrome Extension chưa phản hồi — hãy Reload Extension bản 2.3.0 rồi F5 lại trang Admin)`
            );
          } else {
            throw new Error(
              `${serverErr.message} (Trình duyệt Chrome cũng không tải được HTML: ${lastExtError || "bị chặn"})`
            );
          }
        } else {
          throw serverErr;
        }
      }

      const items = json.data.items || [];
      const pages = json.data.pages || [];
      const totalImages = json.data.totalImages || 0;
      const totalVideos = json.data.totalVideos || 0;

      setScrapedWebTitle(json.data.title || "");
      setWebGalleryTitle(json.data.title || "");
      setScrapedPages(pages);
      setScrapedMediaItems(items);
      // Mặc định chọn tất cả media tìm thấy
      setSelectedMediaUrls(items.map((m: any) => m.url));

      setScrapeProgress({
        stage: "completed",
        current: pages.length || 1,
        total: pages.length || 1,
        percent: 100,
        foundImages: totalImages,
        foundVideos: totalVideos,
        message: `Hoàn tất! Tìm thấy ${totalImages} hình ảnh và ${totalVideos} video.`,
      });

      setWebScrapeMsg({
        type: "success",
        text: `Quét thành công ${pages.length} trang web! Tìm thấy ${totalImages} hình ảnh và ${totalVideos} video. Hãy chọn các media bạn muốn lưu.`,
      });
    } catch (err: any) {
      setWebScrapeMsg({ type: "error", text: err.message });
      setScrapeProgress(null);
    } finally {
      setIsScrapingWeb(false);
    }
  };

  const toggleSelectMedia = (url: string) => {
    setSelectedMediaUrls((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]
    );
  };

  const updateMediaMeta = useCallback(
    (
      url: string,
      meta: { duration?: number; width?: number; height?: number; playable?: boolean; error?: boolean; isImage?: boolean }
    ) => {
      pendingMetaRef.current[url] = { ...pendingMetaRef.current[url], ...meta };
      if (!metaFlushTimerRef.current) {
        metaFlushTimerRef.current = setTimeout(() => {
          const batch = pendingMetaRef.current;
          pendingMetaRef.current = {};
          metaFlushTimerRef.current = null;
          setMediaMetaMap((prev) => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(batch)) {
              next[k] = { ...next[k], ...v };
            }
            return next;
          });

          // Tự động loại bỏ ảnh nhỏ (< minImagePx theo cả dài/rộng) và video độ phân giải thấp (< minVideoPx)
          const imgLimit = minImagePxRef.current;
          const vidLimit = minVideoPxRef.current;
          const dropImageUrls = new Set<string>();
          const dropVideoUrls = new Set<string>();
          for (const [k, v] of Object.entries(batch)) {
            if (
              v.isImage &&
              imgLimit > 0 &&
              ((v.width && v.width < imgLimit) || (v.height && v.height < imgLimit))
            ) {
              dropImageUrls.add(k);
            } else if (
              !v.isImage &&
              vidLimit > 0 &&
              ((v.width && v.width < vidLimit) || (v.height && v.height < vidLimit))
            ) {
              dropVideoUrls.add(k);
            }
          }
          if (dropImageUrls.size > 0 || dropVideoUrls.size > 0) {
            setScrapedMediaItems((prev) =>
              prev.filter(
                (item) =>
                  !(item.type === "IMAGE" && dropImageUrls.has(item.url)) &&
                  !(item.type === "VIDEO" && dropVideoUrls.has(item.url))
              )
            );
            setSelectedMediaUrls((prev) =>
              prev.filter((u) => !dropImageUrls.has(u) && !dropVideoUrls.has(u))
            );
          }
        }, 250);
      }
    },
    []
  );

  const handleDeselectErrorVideos = () => {
    setSelectedMediaUrls((prev) =>
      prev.filter((url) => !mediaMetaMap[url]?.error)
    );
  };

  const handleDeselectSmallImages = () => {
    setSelectedMediaUrls((prev) =>
      prev.filter((url) => {
        const meta = mediaMetaMap[url];
        if (!meta || !meta.width) return true;
        return meta.width >= 400;
      })
    );
  };

  // Xóa bỏ hoàn toàn ảnh nhỏ (<400px) khỏi danh sách cào xem trước
  const handleRemoveSmallImagesFromScrape = () => {
    const toRemove = new Set(
      scrapedMediaItems
        .filter((m) => {
          const w = mediaMetaMap[m.url]?.width;
          return m.type === "IMAGE" && Boolean(w && w < 400);
        })
        .map((m) => m.url)
    );
    if (toRemove.size === 0) {
      alert("Không có hình ảnh nào có kích thước nhỏ hơn 400px trong danh sách cào.");
      return;
    }
    if (!confirm(`Bạn có chắc muốn loại bỏ ${toRemove.size} ảnh nhỏ (<400px) khỏi danh sách xem trước?`)) return;
    setScrapedMediaItems((prev) => prev.filter((m) => !toRemove.has(m.url)));
    setSelectedMediaUrls((prev) => prev.filter((u) => !toRemove.has(u)));
  };

  // Xóa bỏ hoàn toàn video lỗi khỏi danh sách cào xem trước
  const handleRemoveErrorVideosFromScrape = () => {
    const toRemove = new Set(
      scrapedMediaItems
        .filter((m) => m.type === "VIDEO" && mediaMetaMap[m.url]?.error === true)
        .map((m) => m.url)
    );
    if (toRemove.size === 0) {
      alert("Không phát hiện video nào bị lỗi phát trong danh sách cào.");
      return;
    }
    if (!confirm(`Bạn có chắc muốn loại bỏ ${toRemove.size} video bị lỗi phát khỏi danh sách xem trước?`)) return;
    setScrapedMediaItems((prev) => prev.filter((m) => !toRemove.has(m.url)));
    setSelectedMediaUrls((prev) => prev.filter((u) => !toRemove.has(u)));
  };

  // Dọn sạch cả video lỗi và ảnh nhỏ trong 1 chạm
  const handleCleanupAllScrapedJunk = () => {
    const toRemove = new Set(
      scrapedMediaItems
        .filter((m) => {
          if (m.type === "VIDEO" && mediaMetaMap[m.url]?.error === true) return true;
          const w = mediaMetaMap[m.url]?.width;
          if (m.type === "IMAGE" && Boolean(w && w < 400)) return true;
          return false;
        })
        .map((m) => m.url)
    );
    if (toRemove.size === 0) {
      alert("Danh sách cào đang sạch sẽ, không có video lỗi hoặc ảnh nhỏ (<400px).");
      return;
    }
    if (!confirm(`Dọn sạch rác: Loại bỏ ${toRemove.size} mục (gồm video lỗi và ảnh nhỏ) khỏi danh sách xem trước?`)) return;
    setScrapedMediaItems((prev) => prev.filter((m) => !toRemove.has(m.url)));
    setSelectedMediaUrls((prev) => prev.filter((u) => !toRemove.has(u)));
  };

  const handleSelectAllMedia = () => {
    if (mediaTypeFilter === "ALL") {
      setSelectedMediaUrls(scrapedMediaItems.map((m) => m.url));
    } else {
      setSelectedMediaUrls((prev) => {
        const filteredUrls = scrapedMediaItems
          .filter((m) => m.type === mediaTypeFilter)
          .map((m) => m.url);
        return Array.from(new Set([...prev, ...filteredUrls]));
      });
    }
  };

  const handleDeselectAllMedia = () => {
    if (mediaTypeFilter === "ALL") {
      setSelectedMediaUrls([]);
    } else {
      const filteredUrls = new Set(
        scrapedMediaItems
          .filter((m) => m.type === mediaTypeFilter)
          .map((m) => m.url)
      );
      setSelectedMediaUrls((prev) => prev.filter((u) => !filteredUrls.has(u)));
    }
  };

  const handleSelectOnlyImages = () => {
    setSelectedMediaUrls(
      scrapedMediaItems.filter((m) => m.type === "IMAGE").map((m) => m.url)
    );
  };

  const handleSelectOnlyVideos = () => {
    setSelectedMediaUrls(
      scrapedMediaItems.filter((m) => m.type === "VIDEO").map((m) => m.url)
    );
  };

  // Lưu các ảnh đã chọn thành 1 bài viết Gallery Album
  const handleSaveImagesAsGallery = async () => {
    const selectedImages = scrapedMediaItems
      .filter((m) => {
        if (m.type !== "IMAGE" || !selectedMediaUrls.includes(m.url)) return false;
        const meta = mediaMetaMap[m.url];
        if (minImagePx > 0 && meta && ((meta.width && meta.width < minImagePx) || (meta.height && meta.height < minImagePx))) {
          return false;
        }
        return true;
      })
      .map((m) => m.url);

    if (selectedImages.length === 0) {
      setWebScrapeMsg({ type: "error", text: "Vui lòng chọn ít nhất 1 hình ảnh để tạo Gallery" });
      return;
    }

    setIsSubmittingWebMedia(true);
    setWebScrapeMsg(null);

    try {
      const tags = webGalleryTags
        .split(/[,;\n]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const firstPageUrl = webScrapeUrl.split(/[\r\n,]+/)[0]?.trim() || null;
      const firstImageMeta = selectedImages.length > 0 ? mediaMetaMap[selectedImages[0]] : null;
      const isLandscape = firstImageMeta?.width && firstImageMeta?.height ? firstImageMeta.width > firstImageMeta.height : false;

      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "IMAGE",
          sourceType: "WEB_SCRAPE",
          sourceUrl: firstPageUrl,
          mediaUrl: selectedImages[0],
          galleryUrls: selectedImages,
          title: webGalleryTitle.trim() || scrapedWebTitle || null,
          storageMode: webStorageMode,
          tags,
          width: firstImageMeta?.width || null,
          height: firstImageMeta?.height || null,
          isLandscape,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể lưu Gallery");

      setWebScrapeMsg({
        type: "success",
        text: `Tạo Gallery thành công với ${selectedImages.length} ảnh! Đã lưu vào hệ thống.`,
      });
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setWebScrapeMsg({ type: "error", text: err.message });
    } finally {
      setIsSubmittingWebMedia(false);
    }
  };

  // Lưu các video đã chọn thành từng bài viết riêng
  const handleSaveSelectedVideos = async () => {
    const selectedVideos = scrapedMediaItems.filter(
      (m) => m.type === "VIDEO" && selectedMediaUrls.includes(m.url)
    );

    if (selectedVideos.length === 0) {
      setWebScrapeMsg({ type: "error", text: "Vui lòng chọn ít nhất 1 video để lưu" });
      return;
    }

    setIsSubmittingWebMedia(true);
    setWebScrapeMsg(null);

    try {
      const tags = webGalleryTags
        .split(/[,;\n]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const itemsToSave = selectedVideos.map((v) => {
        const meta = mediaMetaMap[v.url];
        const isLandscape = meta?.width && meta?.height ? meta.width > meta.height : false;
        return {
          type: "VIDEO",
          sourceType: "WEB_SCRAPE",
          sourceUrl: v.sourceUrl,
          mediaUrl: v.url,
          thumbnailUrl: v.thumbnailUrl || null,
          title: (selectedVideos.length > 1 ? v.pageTitle : webGalleryTitle.trim()) || v.pageTitle || webGalleryTitle.trim() || scrapedWebTitle || null,
          storageMode: webStorageMode,
          tags,
          duration: meta?.duration || null,
          width: meta?.width || null,
          height: meta?.height || null,
          isLandscape,
        };
      });

      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: itemsToSave }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể lưu danh sách video");

      setWebScrapeMsg({
        type: "success",
        text: `Đã lưu thành công ${selectedVideos.length} video vào hệ thống!`,
      });
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setWebScrapeMsg({ type: "error", text: err.message });
    } finally {
      setIsSubmittingWebMedia(false);
    }
  };

  // Lưu các video đã chọn thành 1 Album Video liên kết (giống Gallery của ảnh)
  const handleSaveVideosAsGallery = async () => {
    const selectedVideos = scrapedMediaItems.filter(
      (m) => m.type === "VIDEO" && selectedMediaUrls.includes(m.url)
    );

    if (selectedVideos.length === 0) {
      setWebScrapeMsg({ type: "error", text: "Vui lòng chọn ít nhất 1 video để tạo Album Video" });
      return;
    }

    setIsSubmittingWebMedia(true);
    setWebScrapeMsg(null);

    try {
      const tags = webGalleryTags
        .split(/[,;\n]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const firstPageUrl = webScrapeUrl.split(/[\r\n,]+/)[0]?.trim() || selectedVideos[0].sourceUrl || null;
      const firstVideoMeta = mediaMetaMap[selectedVideos[0].url];
      const isLandscape =
        firstVideoMeta?.width && firstVideoMeta?.height
          ? firstVideoMeta.width > firstVideoMeta.height
          : false;

      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "VIDEO",
          sourceType: "WEB_SCRAPE",
          sourceUrl: firstPageUrl,
          mediaUrl: selectedVideos[0].url,
          galleryUrls: selectedVideos.map((v) => v.url),
          thumbnailUrl: selectedVideos[0].thumbnailUrl || null,
          title: webGalleryTitle.trim() || scrapedWebTitle || selectedVideos[0].pageTitle || null,
          storageMode: webStorageMode,
          tags,
          duration: firstVideoMeta?.duration || null,
          width: firstVideoMeta?.width || null,
          height: firstVideoMeta?.height || null,
          isLandscape,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể lưu Album Video");

      setWebScrapeMsg({
        type: "success",
        text: `Tạo Album Video liên kết thành công với ${selectedVideos.length} video! Đã lưu vào hệ thống.`,
      });
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setWebScrapeMsg({ type: "error", text: err.message });
    } finally {
      setIsSubmittingWebMedia(false);
    }
  };

  // Lưu tất cả đã chọn: Gom các ảnh thành 1 bài Gallery + Lưu từng video thành bài riêng
  const handleSaveAllSelectedMedia = async () => {
    const selectedImages = scrapedMediaItems
      .filter((m) => {
        if (m.type !== "IMAGE" || !selectedMediaUrls.includes(m.url)) return false;
        const meta = mediaMetaMap[m.url];
        if (minImagePx > 0 && meta && ((meta.width && meta.width < minImagePx) || (meta.height && meta.height < minImagePx))) {
          return false;
        }
        return true;
      })
      .map((m) => m.url);
    const selectedVideos = scrapedMediaItems.filter(
      (m) => m.type === "VIDEO" && selectedMediaUrls.includes(m.url)
    );

    if (selectedImages.length === 0 && selectedVideos.length === 0) {
      setWebScrapeMsg({ type: "error", text: "Vui lòng chọn ít nhất 1 ảnh hoặc video để lưu" });
      return;
    }

    setIsSubmittingWebMedia(true);
    setWebScrapeMsg(null);

    try {
      const tags = webGalleryTags
        .split(/[,;\n]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const itemsToSave: any[] = [];
      const firstPageUrl = webScrapeUrl.split(/[\r\n,]+/)[0]?.trim() || null;

      // 1. Nếu có ảnh: gom thành 1 bài Gallery
      if (selectedImages.length > 0) {
        const firstImageMeta = mediaMetaMap[selectedImages[0]];
        const isLandscape = firstImageMeta?.width && firstImageMeta?.height ? firstImageMeta.width > firstImageMeta.height : false;
        itemsToSave.push({
          type: "IMAGE",
          sourceType: "WEB_SCRAPE",
          sourceUrl: firstPageUrl,
          mediaUrl: selectedImages[0],
          galleryUrls: selectedImages,
          title: webGalleryTitle.trim() || scrapedWebTitle || null,
          storageMode: webStorageMode,
          tags,
          width: firstImageMeta?.width || null,
          height: firstImageMeta?.height || null,
          isLandscape,
        });
      }

      // 2. Nếu có video: lưu từng video thành bài viết riêng
      for (const v of selectedVideos) {
        const meta = mediaMetaMap[v.url];
        const isLandscape = meta?.width && meta?.height ? meta.width > meta.height : false;
        itemsToSave.push({
          type: "VIDEO",
          sourceType: "WEB_SCRAPE",
          sourceUrl: v.sourceUrl,
          mediaUrl: v.url,
          thumbnailUrl: v.thumbnailUrl || null,
          title: webGalleryTitle.trim() || v.pageTitle || scrapedWebTitle || null,
          storageMode: webStorageMode,
          tags,
          duration: meta?.duration || null,
          width: meta?.width || null,
          height: meta?.height || null,
          isLandscape,
        });
      }

      const res = await fetch("/api/admin/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: itemsToSave }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Không thể lưu media");

      setWebScrapeMsg({
        type: "success",
        text: `Đã lưu thành công ${itemsToSave.length} bài viết (${selectedImages.length} ảnh trong 1 Gallery + ${selectedVideos.length} video riêng) vào hệ thống!`,
      });
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setWebScrapeMsg({ type: "error", text: err.message });
    } finally {
      setIsSubmittingWebMedia(false);
    }
  };

  // 2. Xử lý Upload file trực tiếp
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFile(file);
    setUploadFileSize(file.size);
    const previewUrl = URL.createObjectURL(file);
    setUploadPreview(previewUrl);
    setUploadPlayStatus("IDLE");
    setUploadDuration(null);
    setUploadWidth(null);
    setUploadHeight(null);

    if (file.type.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.src = previewUrl;
      v.onloadedmetadata = () => {
        const dur = v.duration;
        const w = v.videoWidth;
        const h = v.videoHeight;
        setUploadDuration(dur && !isNaN(dur) ? dur : null);
        setUploadWidth(w || null);
        setUploadHeight(h || null);
        if (w && h && w > h) setUploadLandscape(true);
        setUploadPlayStatus("PLAYABLE");
      };
      v.onerror = () => {
        setUploadPlayStatus("ERROR");
      };
    } else if (file.type.startsWith("image/")) {
      const img = new Image();
      img.src = previewUrl;
      img.onload = () => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        setUploadWidth(w || null);
        setUploadHeight(h || null);
        if (w && h && w > h) setUploadLandscape(true);
        setUploadPlayStatus("PLAYABLE");
      };
      img.onerror = () => {
        setUploadPlayStatus("ERROR");
      };
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;

    if (uploadPlayStatus === "ERROR") {
      const confirmSave = confirm(
        "CẢNH BÁO: File này hiện không thể đọc hoặc phát được trên trình duyệt. Bạn có chắc chắn vẫn muốn tải lên không?"
      );
      if (!confirmSave) return;
    }

    setIsUploading(true);
    setUploadMsg(null);

    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      formData.append("tags", uploadTags);
      formData.append("isLandscape", String(uploadLandscape));
      formData.append("defaultRotate", String(uploadRotate));
      if (uploadDuration != null) formData.append("duration", String(uploadDuration));
      if (uploadWidth != null) formData.append("width", String(uploadWidth));
      if (uploadHeight != null) formData.append("height", String(uploadHeight));

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lỗi tải file");

      setUploadMsg({ type: "success", text: "Đã tải lên và lưu file thành công!" });
      setUploadFile(null);
      setUploadPreview(null);
      setUploadFileSize(null);
      setUploadDuration(null);
      setUploadWidth(null);
      setUploadHeight(null);
      setUploadPlayStatus("IDLE");
      setUploadTags("");
      setUploadRotate(0);
      setUploadLandscape(false);
      loadMediaList();
      loadExistingTags();
    } catch (err: any) {
      setUploadMsg({ type: "error", text: err.message });
    } finally {
      setIsUploading(false);
    }
  };

  // 3. Tải danh sách media
  const loadMediaList = useCallback(
    async (
      page = 1,
      tag = searchTag,
      format = listFormatFilter,
      limit = mediaLimit,
      title = searchTitle
    ) => {
      setLoadingList(true);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("limit", String(limit));
        if (tag) params.set("tag", tag);
        if (title.trim()) params.set("title", title.trim());
        if (format && format !== "ALL") params.set("format", format);

        const res = await fetch(`/api/admin/media?${params.toString()}`);
        if (!res.ok) throw new Error("Lỗi tải danh sách");
        const json = await res.json();
        setMediaList(json.items || []);
        setMediaTotal(json.pagination?.total || 0);
        setMediaTotalPages(json.pagination?.totalPages || 1);
        setMediaPage(page);
        if (json.counts) {
          setFormatCounts(json.counts);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoadingList(false);
      }
    },
    [searchTag, searchTitle, listFormatFilter, mediaLimit]
  );

  useEffect(() => {
    if (activeTab === "list") {
      const timer = setTimeout(() => {
        loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit, searchTitle);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [activeTab, loadMediaList, mediaPage, searchTag, searchTitle, listFormatFilter, mediaLimit]);

  // Chọn / bỏ chọn 1 media
  const handleToggleSelectMedia = (id: string) => {
    setSelectedMediaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Chọn tất cả các media trên trang hiện tại
  const handleSelectAllOnCurrentPage = () => {
    const currentPageIds = mediaList.map((m) => m.id);
    const allSelected =
      currentPageIds.length > 0 && currentPageIds.every((id) => selectedMediaIds.includes(id));
    if (allSelected) {
      setSelectedMediaIds((prev) => prev.filter((id) => !currentPageIds.includes(id)));
    } else {
      setSelectedMediaIds((prev) => Array.from(new Set([...prev, ...currentPageIds])));
    }
  };

  // Bỏ chọn tất cả danh sách
  const handleDeselectAllListMedia = () => {
    setSelectedMediaIds([]);
  };

  // Xoá media đơn lẻ
  const handleDeleteMedia = async (id: string) => {
    if (!confirm("Bạn có chắc chắn muốn xoá media này?")) return;
    try {
      const res = await fetch(`/api/admin/media/${id}`, { method: "DELETE" });
      if (res.ok) {
        setMediaList((prev) => prev.filter((m) => m.id !== id));
        setSelectedMediaIds((prev) => prev.filter((item) => item !== id));
        setMediaTotal((prev) => Math.max(prev - 1, 0));
        loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Xóa media hàng loạt
  const handleBulkDelete = async () => {
    if (selectedMediaIds.length === 0) return;
    if (
      !confirm(
        `Bạn có chắc chắn muốn xoá vĩnh viễn ${selectedMediaIds.length} media đã chọn khỏi hệ thống?`
      )
    )
      return;

    setIsBulkDeleting(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedMediaIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi khi xóa hàng loạt");

      setBulkActionMsg({
        type: "success",
        text: `Đã xóa thành công ${selectedMediaIds.length} media!`,
      });
      setSelectedMediaIds([]);
      loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit);
      loadExistingTags();
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Xóa hàng loạt thất bại" });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  // Xóa tất cả ảnh nhỏ trong Database
  const handleDeleteAllSmallImages = async () => {
    if ((formatCounts.smallImage || 0) === 0) {
      alert("Không có hình ảnh nào có kích thước nhỏ (< 400px) trong hệ thống.");
      return;
    }
    if (!confirm(`CẢNH BÁO: Bạn có chắc chắn muốn xóa vĩnh viễn tất cả ${formatCounts.smallImage} ảnh có kích thước nhỏ (< 400px) khỏi cơ sở dữ liệu?`)) {
      return;
    }

    setIsCleaningSmallImages(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE_SMALL_IMAGES", threshold: 400 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi khi xóa ảnh nhỏ");

      setBulkActionMsg({
        type: "success",
        text: data.message || `Đã xóa thành công ${data.count} ảnh nhỏ khỏi hệ thống!`,
      });
      loadMediaList(1, searchTag, listFormatFilter === "SMALL_IMAGE" ? "ALL" : listFormatFilter, mediaLimit);
      if (listFormatFilter === "SMALL_IMAGE") setListFormatFilter("ALL");
      loadExistingTags();
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Lỗi xóa ảnh nhỏ" });
    } finally {
      setIsCleaningSmallImages(false);
    }
  };

  // Quét xem trước ảnh nhỏ (<400px) hoặc ảnh hỏng trong Album mà không xóa
  const handleScanGallerySmallImages = async () => {
    setIsScanningGalleries(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SCAN_GALLERY_SMALL_IMAGES", threshold: 400 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi quét ảnh nhỏ Album");

      setBulkActionMsg({
        type: "success",
        text: data.message || `Quét xong: ${data.totalSmallImagesRemoved} ảnh nhỏ trong ${data.affectedGalleries?.length || 0} album.`,
      });
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Lỗi quét ảnh nhỏ Album" });
    } finally {
      setIsScanningGalleries(false);
    }
  };

  // Quét và lọc sạch ảnh nhỏ (<400px) hoặc ảnh lỗi tải bên trong tất cả các bài Album (Gallery) - Chạy song song 25 luồng siêu tốc
  const handleCleanGallerySmallImages = async () => {
    if (
      !confirm(
        "Hệ thống sẽ quét toàn bộ các Album (Gallery) bằng 25 luồng song song, kiểm tra kích thước từng ảnh và tự động loại bỏ các ảnh nhỏ hơn 400px hoặc ảnh hỏng ra khỏi Album (hoặc xóa Album nếu không còn ảnh nào). Tiếp tục?"
      )
    ) {
      return;
    }

    setIsCleaningGalleries(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CLEAN_GALLERY_SMALL_IMAGES", threshold: 400 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi lọc ảnh nhỏ trong Album");

      setBulkActionMsg({
        type: "success",
        text: data.message || `Đã hoàn tất lọc Album! Đã loại bỏ ${data.totalSmallImagesRemoved} ảnh nhỏ.`,
      });
      loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit);
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Lỗi lọc ảnh nhỏ Album" });
    } finally {
      setIsCleaningGalleries(false);
    }
  };

  // Quét kiểm tra trạng thái HTTP của TOÀN BỘ video trên hệ thống (chạy song song 40 luồng Range GET)
  const handleScanUnplayableVideos = async () => {
    setIsScanningUnplayable(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SCAN_UNPLAYABLE_VIDEOS", scanAll: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi quét video");

      const deadIds = (data.unplayableItems || []).map((i: any) => i.id);
      setUnplayableVideoIds(deadIds);

      const sec = data.durationMs ? ` trong ${(data.durationMs / 1000).toFixed(1)}s` : "";
      if (deadIds.length > 0) {
        setBulkActionMsg({
          type: "success",
          text: `Đã quét TOÀN BỘ ${data.scannedCount} video${sec}: Phát hiện ${deadIds.length} video bị lỗi kết nối hoặc link chết trên toàn hệ thống!`,
        });
      } else {
        setBulkActionMsg({
          type: "success",
          text: `Đã quét TOÀN BỘ ${data.scannedCount} video${sec}: Tất cả video đều có thể phát bình thường! Không có video lỗi.`,
        });
      }
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Lỗi khi quét video" });
    } finally {
      setIsScanningUnplayable(false);
    }
  };

  // Xóa tất cả video không thể phát phát hiện được trên toàn hệ thống
  const handleDeleteAllUnplayableVideos = async () => {
    if (unplayableVideoIds.length === 0) {
      alert("Không có video lỗi nào được phát hiện trên hệ thống.");
      return;
    }
    if (!confirm(`Bạn có chắc muốn xóa vĩnh viễn tất cả ${unplayableVideoIds.length} video không thể phát này khỏi toàn bộ cơ sở dữ liệu?`)) {
      return;
    }

    setIsCleaningUnplayable(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: unplayableVideoIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi xóa video lỗi");

      setBulkActionMsg({
        type: "success",
        text: `Đã xóa thành công ${data.count || unplayableVideoIds.length} video bị lỗi phát khỏi toàn bộ cơ sở dữ liệu!`,
      });
      setUnplayableVideoIds([]);
      loadMediaList(mediaPage, searchTag, listFormatFilter === "ERROR_VIDEO" ? "ALL" : listFormatFilter, mediaLimit);
      if (listFormatFilter === "ERROR_VIDEO") setListFormatFilter("ALL");
      loadExistingTags();
    } catch (err: any) {
      setBulkActionMsg({ type: "error", text: err.message || "Lỗi xóa video lỗi" });
    } finally {
      setIsCleaningUnplayable(false);
    }
  };

  // Gán nhãn hàng loạt
  const handleBulkAssignTags = async () => {
    if (selectedMediaIds.length === 0) return;
    const splitTags = bulkTagInput
      .split(/[,;\n]+/)
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);

    if (splitTags.length === 0 && (bulkTagMode === "ADD" || bulkTagMode === "REMOVE")) {
      alert(
        bulkTagMode === "REMOVE"
          ? "Vui lòng chọn hoặc nhập ít nhất 1 nhãn (tag) để gỡ."
          : "Vui lòng nhập ít nhất 1 nhãn (tag) hợp lệ để gán."
      );
      return;
    }

    setIsBulkTagging(true);
    setBulkActionMsg(null);
    try {
      const res = await fetch("/api/admin/media", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: selectedMediaIds,
          tags: splitTags,
          mode: bulkTagMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lỗi khi gán nhãn hàng loạt");

      setBulkActionMsg({
        type: "success",
        text:
          data.message ||
          (bulkTagMode === "REMOVE"
            ? `Đã gỡ nhãn thành công cho ${selectedMediaIds.length} media!`
            : `Đã gán nhãn thành công cho ${selectedMediaIds.length} media!`),
      });
      setShowBulkTagModal(false);
      setBulkTagInput("");
      loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit);
      loadExistingTags();
    } catch (err: any) {
      alert(err.message || "Gán nhãn hàng loạt thất bại");
    } finally {
      setIsBulkTagging(false);
    }
  };

  // Xoay nhanh 90 độ
  const handleToggleRotate = async (id: string, currentRotate: number) => {
    const nextRotate = (currentRotate + 90) % 360;
    try {
      const res = await fetch(`/api/admin/media/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultRotate: nextRotate }),
      });
      if (res.ok) {
        setMediaList((prev) =>
          prev.map((m) => (m.id === id ? { ...m, defaultRotate: nextRotate } : m))
        );
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Bắt đầu sửa tags cho media
  const handleStartEditTags = (item: any) => {
    setEditingTagsId(item.id);
    setEditingTagsInput(item.tags.join(", "));
  };

  // Lưu tags sau khi chỉnh sửa
  const handleSaveTags = async (id: string) => {
    setIsSavingTags(true);
    try {
      const splitTags = editingTagsInput
        .split(/[,;\n]+/)
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);

      const res = await fetch(`/api/admin/media/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tags: splitTags }),
      });

      if (res.ok) {
        setMediaList((prev) =>
          prev.map((m) => (m.id === id ? { ...m, tags: splitTags } : m))
        );
        setEditingTagsId(null);
        loadExistingTags();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsSavingTags(false);
    }
  };

  // Render danh sách tag có sẵn với màu sắc phân biệt cho Top 5 tag phổ biến nhất và ô tìm kiếm/lọc tag
  const renderTagSelector = (
    selectedString: string,
    onChange: (val: string) => void
  ) => {
    if (availableTags.length === 0) return null;

    const currentTags = selectedString
      .split(/[,;\n]+/)
      .map((t) => t.trim().replace(/^#/, "").toLowerCase())
      .filter(Boolean);

    const handleToggle = (tagName: string) => {
      const cleanName = tagName.trim().replace(/^#/, "");
      const lowerName = cleanName.toLowerCase();
      let updated: string[];

      if (currentTags.includes(lowerName)) {
        // Nếu đã có thì bỏ chọn
        updated = selectedString
          .split(/[,;\n]+/)
          .map((t) => t.trim().replace(/^#/, ""))
          .filter((t) => t.toLowerCase() !== lowerName);
      } else {
        // Nếu chưa có thì thêm vào
        const existing = selectedString
          .split(/[,;\n]+/)
          .map((t) => t.trim().replace(/^#/, ""))
          .filter(Boolean);
        updated = [...existing, cleanName];
      }
      onChange(updated.join(", "));
    };

    const query = tagFilterQuery.toLowerCase().trim();
    const filteredTags = query
      ? availableTags.filter(
          (t) =>
            t.name.toLowerCase().includes(query) ||
            t.slug.toLowerCase().includes(query)
        )
      : availableTags;

    const top5Tags = !query ? availableTags.slice(0, 5) : [];
    const alphaGroups = groupTagsAlphabetically(filteredTags);

    return (
      <div className="mt-2.5 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] text-neutral-400 font-medium">
          <div className="flex items-center gap-1.5">
            <span>Chọn nhanh từ tag có sẵn (hỗ trợ có dấu &amp; khoảng trắng, tách bằng dấu phẩy):</span>
            {filteredTags.length > 0 && query && (
              <span className="text-[10px] text-neutral-400 bg-neutral-800 px-1.5 py-0.2 rounded-full">
                {filteredTags.length} kết quả
              </span>
            )}
          </div>
          <span className="text-[10px] text-amber-400 font-semibold flex items-center gap-1">
            <span>🔥</span> Top 5 + A→Z
          </span>
        </div>

        {/* Ô tìm kiếm / lọc tag */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
          <input
            type="text"
            placeholder="Lọc / tìm kiếm nhanh trong danh sách tag..."
            value={tagFilterQuery}
            onChange={(e) => setTagFilterQuery(e.target.value)}
            className="w-full pl-8 pr-7 py-1.5 bg-neutral-900 border border-neutral-700/80 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 transition"
          />
          {tagFilterQuery && (
            <button
              type="button"
              onClick={() => setTagFilterQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-neutral-800 text-neutral-400 hover:text-white transition"
              title="Xoá tìm kiếm tag"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Danh sách Tag Chips: Top 5 ở trên + Nhóm A->Z xuống dòng theo từng chữ cái */}
        <div className="max-h-52 overflow-y-auto no-scrollbar p-2.5 bg-neutral-950/70 rounded-xl border border-neutral-800 space-y-2.5">
          {filteredTags.length === 0 ? (
            <div className="w-full flex items-center justify-between p-2 text-xs text-neutral-400">
              <span>Không tìm thấy tag &quot;{tagFilterQuery}&quot;</span>
              <button
                type="button"
                onClick={() => {
                  handleToggle(tagFilterQuery);
                  setTagFilterQuery("");
                }}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs flex items-center gap-1 transition active:scale-95 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm #{tagFilterQuery}</span>
              </button>
            </div>
          ) : (
            <>
              {top5Tags.length > 0 && (
                <div className="pb-2 border-b border-neutral-800/80 space-y-1.5">
                  <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                    🔥 Top 5 nhiều nhất
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {top5Tags.map((t) => {
                      const isSelected = currentTags.includes(t.name.toLowerCase());
                      return (
                        <button
                          key={`top-${t.id}`}
                          type="button"
                          onClick={() => handleToggle(t.name)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition active:scale-95 ${
                            isSelected
                              ? "bg-amber-500 border-amber-400 text-black font-bold shadow-md shadow-amber-500/20"
                              : "bg-amber-500/10 border-amber-500/40 text-amber-300 hover:bg-amber-500/25"
                          }`}
                        >
                          <span>#{t.name}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              isSelected ? "bg-black/20 text-black" : "bg-amber-500/25 text-amber-200"
                            }`}
                          >
                            {t.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {alphaGroups.map(({ letter, tags: groupTags }) => (
                  <div key={letter} className="flex items-start gap-2">
                    <span className="w-5 h-5 mt-0.5 shrink-0 rounded-md bg-neutral-800 border border-neutral-700 text-[10px] font-bold text-neutral-300 flex items-center justify-center">
                      {letter}
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {groupTags.map((t) => {
                        const isSelected = currentTags.includes(t.name.toLowerCase());
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleToggle(t.name)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition active:scale-95 ${
                              isSelected
                                ? "bg-blue-600 border-blue-500 text-white font-bold"
                                : "bg-neutral-800/80 border-neutral-700 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                            }`}
                          >
                            <span>#{t.name}</span>
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                                isSelected ? "bg-white/20 text-white" : "bg-neutral-700 text-neutral-400"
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
    );
  };

  return (
    <div className="fixed inset-0 w-full h-[100dvh] bg-neutral-950 text-white flex flex-col overflow-hidden select-none">
      {/* Top Header */}
      <header className="shrink-0 border-b border-white/[0.08] bg-neutral-950/95 backdrop-blur-xl z-30 px-3 sm:px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 sm:py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-white/[0.08] text-white border border-white/10 shrink-0">
            <PlaySquare className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-sm sm:text-base leading-tight tracking-tight truncate">
              TikTok Media
              <span className="hidden sm:inline"> Admin</span>
            </h1>
            <p className="text-[11px] sm:text-xs text-neutral-400 truncate">
              {user?.email || "Admin Dashboard"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowManageTagsModal(true)}
            aria-label="Quản lý Tag"
            className="flex items-center justify-center gap-1.5 h-10 w-10 sm:h-auto sm:w-auto sm:px-3.5 sm:py-1.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-xs font-semibold text-amber-300 transition-all active:scale-95 border border-amber-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            title="Sửa tên / gộp / xóa tag"
          >
            <Tag className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">Quản lý Tag</span>
          </button>
          <button
            type="button"
            onClick={() => setShowExtensionModal(true)}
            aria-label="Extension"
            className="flex items-center justify-center gap-1.5 h-10 w-10 sm:h-auto sm:w-auto sm:px-3.5 sm:py-1.5 rounded-full bg-blue-600/20 hover:bg-blue-600/35 text-xs font-semibold text-blue-300 transition-all active:scale-95 border border-blue-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            title="Tải & hướng dẫn cài Extension"
          >
            <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className="hidden sm:inline">Extension</span>
          </button>
          <Link
            href="/"
            target="_blank"
            aria-label="Xem Feed"
            className="flex items-center justify-center gap-1.5 h-10 px-3 sm:h-auto sm:px-3.5 sm:py-1.5 rounded-full bg-white text-black hover:bg-neutral-200 text-xs font-bold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <span>Feed</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <button
            onClick={handleLogout}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="flex items-center justify-center h-10 w-10 sm:h-auto sm:w-auto sm:p-2 rounded-full bg-white/[0.05] sm:bg-transparent hover:bg-white/10 text-neutral-400 hover:text-rose-400 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {showExtensionModal && (
        <ExtensionModal
          availableTags={availableTags}
          onClose={() => setShowExtensionModal(false)}
        />
      )}

      {showManageTagsModal && (
        <ManageTagsModal
          tags={availableTags}
          onClose={() => setShowManageTagsModal(false)}
          onChanged={() => {
            loadExistingTags();
            if (activeTab === "list") {
              loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit, searchTitle);
            }
          }}
        />
      )}

      {/* Desktop Navigation Tabs (Mobile dùng Bottom Navigation Bar bên dưới) */}
      <div className="hidden sm:flex shrink-0 border-b border-white/10 bg-neutral-950 px-4 gap-6 text-sm font-medium overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab("link")}
          className={`py-3.5 flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
            activeTab === "link"
              ? "border-white text-white font-semibold"
              : "border-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <LinkIcon className="w-4 h-4" />
          <span>Thêm từ Link (X, TikTok...)</span>
        </button>

        <button
          onClick={() => setActiveTab("web_images")}
          className={`py-3.5 flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
            activeTab === "web_images"
              ? "border-white text-white font-semibold"
              : "border-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Bóc tách Web (Ảnh & Video đa trang)</span>
        </button>

        <button
          onClick={() => setActiveTab("upload")}
          className={`py-3.5 flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
            activeTab === "upload"
              ? "border-white text-white font-semibold"
              : "border-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <Upload className="w-4 h-4" />
          <span>Tải file trực tiếp</span>
        </button>

        <button
          onClick={() => setActiveTab("list")}
          className={`py-3.5 flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
            activeTab === "list"
              ? "border-white text-white font-semibold"
              : "border-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <List className="w-4 h-4" />
          <span>Danh sách media ({mediaTotal})</span>
        </button>

        <button
          onClick={() => setActiveTab("users")}
          className={`py-3.5 flex items-center gap-2 border-b-2 transition whitespace-nowrap shrink-0 ${
            activeTab === "users"
              ? "border-white text-white font-semibold"
              : "border-transparent text-neutral-400 hover:text-white"
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Phân quyền</span>
        </button>
      </div>

      {/* Main Tab Content - Cuộn dọc mượt mà trên mọi điện thoại */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 py-3.5 sm:p-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-16 overflow-y-auto overscroll-contain select-text">
        {/* TAB PHÂN QUYỀN & TÀI KHOẢN */}
        {activeTab === "users" && <AdminUsersTab currentUserId={user?.userId} />}

        {/* TAB 1: THÊM TỪ LINK */}
        {activeTab === "link" && (
          <div className="space-y-4 sm:space-y-6">
            <div className="bg-neutral-900/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6 shadow-sm">
              <h2 className="text-base sm:text-lg font-bold mb-1 flex items-center gap-2">
                <LinkIcon className="w-5 h-5 text-blue-400 shrink-0" />
                <span>Bóc tách Link đa nền tảng</span>
              </h2>
              <p className="text-xs text-neutral-400 mb-4 leading-relaxed">
                Hỗ trợ link bài đăng X (Twitter), TikTok, Instagram, YouTube Shorts hoặc link trực tiếp ảnh/video.
              </p>

              {linkMsg && (
                <div
                  className={`p-3.5 rounded-xl text-sm mb-4 flex items-center gap-2 ${
                    linkMsg.type === "success"
                      ? "bg-green-500/10 text-green-400 border border-green-500/20"
                      : "bg-red-500/10 text-red-400 border border-red-500/20"
                  }`}
                >
                  {linkMsg.type === "success" ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                  <span>{linkMsg.text}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  placeholder="Dán link hoặc mã script/embed (ví dụ: https://...)"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  className="flex-1 min-h-[44px] px-4 py-3 bg-neutral-800/90 border border-neutral-700 rounded-xl text-white placeholder-neutral-500 text-base sm:text-sm focus:outline-none focus:border-blue-500 transition"
                />
                <button
                  onClick={handleParseUrl}
                  disabled={isParsing || !inputUrl.trim()}
                  className="w-full sm:w-auto min-h-[44px] px-6 py-3 bg-blue-600 hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20"
                >
                  {isParsing ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Bóc tách link</span>}
                </button>
              </div>
            </div>

            {/* PREVIEW KẾT QUẢ BÓC TÁCH */}
            {parsedData && (
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-6 animate-fade-in">
                <h3 className="font-bold text-base text-neutral-200">Xem trước & Thiết lập Media</h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Cột Trái: Khung Preview Media & Card Thông số Kỹ thuật */}
                  <div className="flex flex-col gap-4">
                    <div className="relative aspect-[9/16] max-h-[420px] bg-black rounded-xl overflow-hidden border border-neutral-800 flex items-center justify-center">
                      {parsedData.type === "VIDEO" ? (
                        <ParsedVideoPlayer
                          mediaUrl={parsedData.mediaUrl}
                          defaultRotate={defaultRotate}
                          isLandscape={isLandscape}
                          setIsLandscape={setIsLandscape}
                          setLinkDuration={setLinkDuration}
                          setLinkWidth={setLinkWidth}
                          setLinkHeight={setLinkHeight}
                          setLinkPlayStatus={setLinkPlayStatus}
                          setLinkPlayError={setLinkPlayError}
                          setLinkUsedProxy={setLinkUsedProxy}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={parsedData.mediaUrl}
                          alt="Preview"
                          referrerPolicy="no-referrer"
                          className="max-w-full max-h-full w-auto h-auto object-contain select-none"
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            const w = img.naturalWidth;
                            const h = img.naturalHeight;
                            setLinkWidth(w || null);
                            setLinkHeight(h || null);
                            if (w && h && w > h && !isLandscape) {
                              setIsLandscape(true);
                            }
                            setLinkPlayStatus("PLAYABLE");
                          }}
                          onError={() => {
                            setLinkPlayStatus("ERROR");
                            setLinkPlayError("Không thể tải ảnh (Link hỏng hoặc bị chặn)");
                          }}
                        />
                      )}
                    </div>

                    {/* Card Thông số Kỹ thuật & Xác thực Media */}
                    <div className="p-3.5 bg-neutral-950/90 border border-neutral-800 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-neutral-300">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-amber-400" />
                          <span>Thông số & Xác thực</span>
                        </span>
                        {linkPlayStatus === "PLAYABLE" && (
                          <span className="px-2 py-0.5 rounded-full bg-green-500/15 border border-green-500/30 text-green-400 text-[11px] font-bold flex items-center gap-1">
                            <Check className="w-3 h-3" /> {parsedData.type === "VIDEO" ? "Video phát tốt" : "Ảnh hợp lệ"}
                          </span>
                        )}
                        {linkPlayStatus === "PLAYABLE_PROXY" && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-400 text-[11px] font-bold flex items-center gap-1">
                            <Globe className="w-3 h-3" /> Phát tốt (qua Proxy)
                          </span>
                        )}
                        {linkPlayStatus === "CHECKING" && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[11px] font-bold flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Đang kiểm tra...
                          </span>
                        )}
                        {linkPlayStatus === "ERROR" && (
                          <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-[11px] font-bold flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> {parsedData.type === "VIDEO" ? "Video không thể phát" : "Ảnh bị lỗi"}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {parsedData.type === "VIDEO" && (
                          <div className="p-2 rounded-lg bg-neutral-900 border border-neutral-800 flex items-center gap-2">
                            <Clock className="w-4 h-4 text-purple-400 shrink-0" />
                            <div>
                              <div className="text-[10px] text-neutral-400">Thời lượng</div>
                              <div className="font-bold text-neutral-200">
                                {linkDuration ? `${formatDuration(linkDuration)} (${Math.round(linkDuration)}s)` : "Đang đo..."}
                              </div>
                            </div>
                          </div>
                        )}

                        <div className={`p-2 rounded-lg bg-neutral-900 border border-neutral-800 flex items-center gap-2 ${parsedData.type !== "VIDEO" ? "col-span-2" : ""}`}>
                          <Film className="w-4 h-4 text-blue-400 shrink-0" />
                          <div>
                            <div className="text-[10px] text-neutral-400">Độ phân giải</div>
                            <div className="font-bold text-neutral-200">
                              {linkWidth && linkHeight ? (
                                <>
                                  {linkWidth} × {linkHeight}{" "}
                                  <span className="text-[10px] text-blue-400 font-normal">
                                    ({getQualityTag(linkWidth, linkHeight)})
                                  </span>
                                </>
                              ) : (
                                "Đang đo..."
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {linkPlayStatus === "ERROR" && (
                        <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 text-[11px] text-red-300 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                          <span>
                            {linkPlayError || "Trình duyệt không thể giải mã video này hoặc link nguồn đã hết hạn/bị chặn."}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Form Cấu hình */}
                  <div className="space-y-4 flex flex-col justify-between">
                    <div className="space-y-4">
                      {/* Tiêu đề / Nội dung bài viết từ link */}
                      {parsedData.title && (
                        <div className="p-3 bg-neutral-800/80 border border-neutral-700/80 rounded-xl text-xs text-neutral-300 leading-relaxed whitespace-pre-line">
                          <span className="font-bold text-neutral-400 block mb-1">Nội dung bài viết & Hyperlink:</span>
                          {renderAdminTextWithLinks(parsedData.title)}
                        </div>
                      )}

                      {/* Chọn chế độ lưu trữ */}
                      <div>
                        <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                          Phương án lưu trữ
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => setStorageMode("DIRECT_LINK")}
                            className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition ${
                              storageMode === "DIRECT_LINK"
                                ? "border-blue-500 bg-blue-500/10 text-white"
                                : "border-neutral-800 bg-neutral-800 text-neutral-400"
                            }`}
                          >
                            <span className="flex items-center gap-1.5 font-semibold text-xs text-blue-400">
                              <Globe className="w-3.5 h-3.5" /> Direct Link
                            </span>
                            <span className="text-[11px] leading-tight opacity-70">
                              Lưu link gốc CDN, tiết kiệm dung lượng.
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setStorageMode("LOCAL_STORAGE")}
                            className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition ${
                              storageMode === "LOCAL_STORAGE"
                                ? "border-green-500 bg-green-500/10 text-white"
                                : "border-neutral-800 bg-neutral-800 text-neutral-400"
                            }`}
                          >
                            <span className="flex items-center gap-1.5 font-semibold text-xs text-green-400">
                              <HardDrive className="w-3.5 h-3.5" /> Tải về Máy chủ
                            </span>
                            <span className="text-[11px] leading-tight opacity-70">
                              Lưu trữ nội bộ vĩnh viễn, không sợ bị xoá.
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Video Controls: Rotate */}
                      {parsedData.type === "VIDEO" && (
                        <div>
                          <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                            Xoay ngang video mặc định
                          </label>
                          <div className="flex gap-2">
                            {[0, 90, 180, 270].map((deg) => (
                              <button
                                key={deg}
                                type="button"
                                onClick={() => setDefaultRotate(deg)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                  defaultRotate === deg
                                    ? "bg-blue-600 border-blue-500 text-white"
                                    : "bg-neutral-800 border-neutral-700 text-neutral-300 hover:bg-neutral-700"
                                }`}
                              >
                                {deg}°
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Gắn Tags */}
                      <div>
                        <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                          Gắn Tags (cách nhau bởi dấu phẩy hoặc khoảng trắng)
                        </label>
                        <input
                          type="text"
                          placeholder="gái_xinh, meme, anime, travel..."
                          value={tagsInput}
                          onChange={(e) => setTagsInput(e.target.value)}
                          className="w-full px-4 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-white text-sm focus:outline-none focus:border-blue-500 transition"
                        />
                        {renderTagSelector(tagsInput, setTagsInput)}
                      </div>
                    </div>

                    <button
                      onClick={handleSaveParsedMedia}
                      disabled={isSubmittingLink}
                      className="w-full py-3.5 bg-green-600 hover:bg-green-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-green-600/20"
                    >
                      {isSubmittingLink ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Lưu vào Hệ thống</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB BÓC TÁCH MEDIA WEB (ẢNH & VIDEO ĐA TRANG) */}
        {activeTab === "web_images" && (() => {
          const totalImages = scrapedMediaItems.filter((m) => m.type === "IMAGE").length;
          const totalVideos = scrapedMediaItems.filter((m) => m.type === "VIDEO").length;
          const selectedImagesCount = scrapedMediaItems.filter(
            (m) => m.type === "IMAGE" && selectedMediaUrls.includes(m.url)
          ).length;
          const selectedVideosCount = scrapedMediaItems.filter(
            (m) => m.type === "VIDEO" && selectedMediaUrls.includes(m.url)
          ).length;
          const errorVideosCount = scrapedMediaItems.filter(
            (m) => m.type === "VIDEO" && mediaMetaMap[m.url]?.error === true
          ).length;
          const smallImagesCount = scrapedMediaItems.filter((m) => {
            const w = mediaMetaMap[m.url]?.width;
            return m.type === "IMAGE" && Boolean(w && w < 400);
          }).length;

          const displayedItems = scrapedMediaItems.filter((item) => {
            if (mediaTypeFilter === "ALL") return true;
            if (mediaTypeFilter === "IMAGE") return item.type === "IMAGE";
            if (mediaTypeFilter === "VIDEO") return item.type === "VIDEO";
            if (mediaTypeFilter === "ERROR_VIDEO") return item.type === "VIDEO" && mediaMetaMap[item.url]?.error === true;
            if (mediaTypeFilter === "SMALL_IMAGE") {
              const w = mediaMetaMap[item.url]?.width;
              return item.type === "IMAGE" && Boolean(w && w < 400);
            }
            return true;
          });

          return (
            <div className="space-y-6">
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-sm">
                <h2 className="text-lg font-bold mb-1 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-blue-400" />
                  <span>Bóc tách Media từ Web (Ảnh & Video đa trang)</span>
                </h2>
                <p className="text-xs text-neutral-400 mb-4">
                  Dán 1 hoặc nhiều link trang web (báo, blog, diễn đàn, gallery, bài viết phân trang...), hệ thống sẽ tự động quét song song và bóc tách tất cả hình ảnh lẫn video. Bạn có thể chọn ảnh để tạo Gallery lướt ngang hoặc lưu video thành bài viết riêng biệt.
                </p>

                {webScrapeMsg && (
                  <div
                    className={`p-3.5 rounded-xl text-sm mb-4 flex items-center gap-2 ${
                      webScrapeMsg.type === "success"
                        ? "bg-green-500/10 text-green-400 border border-green-500/20"
                        : "bg-red-500/10 text-red-400 border border-red-500/20"
                    }`}
                  >
                    {webScrapeMsg.type === "success" ? (
                      <Check className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{webScrapeMsg.text}</span>
                  </div>
                )}

                <div className="space-y-3">
                  {/* Tiêu đề & Nút bật công cụ phân trang */}
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                      Đường dẫn các trang web (Mỗi link 1 dòng)
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        if (!showPaginationBuilder && !pageBuilderUrl && webScrapeUrl) {
                          setPageBuilderUrl(webScrapeUrl.split(/[\r\n,]+/)[0].trim());
                        }
                        setShowPaginationBuilder(!showPaginationBuilder);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 hover:text-blue-300 border border-blue-500/30 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                      <span>{showPaginationBuilder ? "Đóng công cụ phân trang" : "⚡ Tự động tạo dải link (Trang 1 -> N)"}</span>
                    </button>
                  </div>

                  {/* Panel Công cụ sinh link phân trang tự động */}
                  {showPaginationBuilder && (
                    <div className="p-4 bg-blue-950/20 border border-blue-500/30 rounded-xl space-y-3 animate-in fade-in zoom-in-98 duration-150">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
                          <Wand2 className="w-4 h-4 text-blue-400" />
                          <span>Công cụ sinh dải link phân trang hàng loạt</span>
                        </span>
                        <span className="text-[11px] text-neutral-400">
                          Hỗ trợ query `from_videos=N`, `page=N`, path `/page/N/` hoặc dùng ký hiệu `[page]`
                        </span>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Dán link mẫu vào đây (ví dụ: https://abc.pink/search/...?from_videos=1 hoặc dùng [page])"
                            value={pageBuilderUrl}
                            onChange={(e) => setPageBuilderUrl(e.target.value)}
                            className="flex-1 px-3 py-2 bg-neutral-900 border border-neutral-700 rounded-lg text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setPageBuilderUrl((prev) => prev ? `${prev}[page]` : "https://example.com/page/[page]");
                            }}
                            title="Thêm biến [page] vào URL"
                            className="px-2.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-blue-400 font-mono font-bold transition shrink-0"
                          >
                            + [page]
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPageBuilderUrl((prev) => prev ? `${prev}[offset]` : "https://example.com/api?offset=[offset]");
                            }}
                            title="Thêm biến [offset] vào URL (cho lazy loading)"
                            className="px-2.5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-purple-400 font-mono font-bold transition shrink-0"
                          >
                            + [offset]
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-neutral-400">Từ:</span>
                            <input
                              type="number"
                              min={0}
                              max={50000}
                              value={pageBuilderFrom}
                              onChange={(e) => setPageBuilderFrom(parseInt(e.target.value) || 0)}
                              className="w-16 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-md text-xs text-center text-white focus:outline-none focus:border-blue-500"
                            />
                            <span className="text-neutral-400">Đến:</span>
                            <input
                              type="number"
                              min={0}
                              max={50000}
                              value={pageBuilderTo}
                              onChange={(e) => setPageBuilderTo(parseInt(e.target.value) || 0)}
                              className="w-16 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-md text-xs text-center text-white focus:outline-none focus:border-blue-500"
                            />
                            <span className="text-neutral-400">Bước nhảy (Step):</span>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={pageBuilderStep}
                              onChange={(e) => setPageBuilderStep(Math.max(1, parseInt(e.target.value) || 1))}
                              className="w-14 px-2 py-1 bg-neutral-900 border border-neutral-700 rounded-md text-xs text-center text-white focus:outline-none focus:border-blue-500"
                            />
                            <span className="text-blue-400 font-medium">
                              (Sẽ sinh {Math.floor(Math.abs(pageBuilderTo - pageBuilderFrom) / Math.max(1, pageBuilderStep)) + 1} link)
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const urls = generatePaginationUrls(pageBuilderUrl, pageBuilderFrom, pageBuilderTo, pageBuilderStep);
                                if (urls.length === 0) {
                                  alert("Vui lòng nhập link mẫu hợp lệ trước khi sinh link.");
                                  return;
                                }
                                setWebScrapeUrl(urls.join("\n"));
                              }}
                              className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-white font-medium transition active:scale-95"
                            >
                              Điền vào ô danh sách
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const urls = generatePaginationUrls(pageBuilderUrl, pageBuilderFrom, pageBuilderTo, pageBuilderStep);
                                if (urls.length === 0) {
                                  alert("Vui lòng nhập link mẫu hợp lệ trước khi sinh link.");
                                  return;
                                }
                                const urlString = urls.join("\n");
                                setWebScrapeUrl(urlString);
                                handleScrapeWeb(urlString);
                              }}
                              disabled={isScrapingWeb}
                              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs text-white font-semibold transition active:scale-95 flex items-center gap-1 shadow-md shadow-blue-600/20"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>Sinh link & Quét luôn</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <textarea
                      rows={3}
                      placeholder="Dán 1 hoặc nhiều link trang web (mỗi link trên 1 dòng hoặc cách nhau bằng dấu phẩy)&#10;https://example.com/gallery/page-1&#10;https://example.com/gallery/page-2"
                      value={webScrapeUrl}
                      onChange={(e) => setWebScrapeUrl(e.target.value)}
                      className="w-full px-3.5 sm:px-4 py-3 bg-neutral-800/90 border border-neutral-700 rounded-xl text-white placeholder-neutral-500 text-base sm:text-sm focus:outline-none focus:border-blue-500 transition resize-y font-mono"
                    />
                  </div>

                  {/* Tuỳ chọn Deep Crawl */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 bg-neutral-850/80 rounded-xl border border-neutral-700/60">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-neutral-300 hover:text-white transition">
                      <input
                        type="checkbox"
                        checked={isDeepCrawl}
                        onChange={(e) => setIsDeepCrawl(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 bg-neutral-900 border-neutral-650 focus:ring-blue-500 cursor-pointer"
                      />
                      <span className="font-semibold text-blue-400">
                        🔍 Cào sâu vào các bài viết con (Deep Crawl)
                      </span>
                      <span className="text-[11px] text-neutral-400 hidden md:inline">
                        — Tự động lấy tất cả video theo đúng thứ tự (bắt đầu từ video đầu tiên của list).
                      </span>
                    </label>
                    {isDeepCrawl && (
                      <div className="flex items-center gap-1.5 text-xs text-neutral-400 pl-6 sm:pl-0">
                        <span>Giới hạn:</span>
                        <select
                          value={maxDeepPerUrl}
                          onChange={(e) => setMaxDeepPerUrl(Number(e.target.value))}
                          className="bg-neutral-800 border border-neutral-700 text-white rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500"
                        >
                          <option value={10}>10 bài / trang</option>
                          <option value={20}>20 bài / trang</option>
                          <option value={40}>40 bài / trang</option>
                          <option value={60}>60 bài / trang</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Tuỳ chọn Kiểm soát tốc độ cào & Giãn cách chống chặn IP */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 bg-neutral-850/80 rounded-xl border border-neutral-700/60">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="text-xs font-semibold text-neutral-200">
                        Kiểm soát tốc độ & Khoảng nghỉ (Chống máy chủ chặn bot / 429):
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 text-xs sm:pl-0">
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <span className="text-neutral-400 shrink-0">Khoảng nghỉ:</span>
                        <select
                          value={crawlDelayMs}
                          onChange={(e) => setCrawlDelayMs(Number(e.target.value))}
                          className="min-h-[38px] sm:min-h-0 bg-neutral-800 border border-neutral-700 text-white rounded-lg px-2.5 py-1.5 sm:py-1 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                        >
                          <option value={2000}>2.0 giây (Siêu an toàn)</option>
                          <option value={1500}>1.5 giây (Rất an toàn)</option>
                          <option value={1000}>1.0 giây (Khuyên dùng)</option>
                          <option value={500}>0.5 giây (Vừa phải)</option>
                          <option value={0}>0 giây (Nhanh tối đa)</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <span className="text-neutral-400 shrink-0">Luồng song song:</span>
                        <select
                          value={crawlConcurrency}
                          onChange={(e) => setCrawlConcurrency(Number(e.target.value))}
                          className="min-h-[38px] sm:min-h-0 bg-neutral-800 border border-neutral-700 text-white rounded-lg px-2.5 py-1.5 sm:py-1 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                        >
                          <option value={1}>1 luồng (Tuần tự)</option>
                          <option value={2}>2 luồng (Cân bằng)</option>
                          <option value={3}>3 luồng</option>
                          <option value={5}>5 luồng</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Cấu hình tự động lọc ảnh nhỏ (dài & rộng) và loại video độ phân giải thấp */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 bg-neutral-850/80 rounded-xl border border-neutral-700/60">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                      <span className="text-xs font-semibold text-neutral-200">
                        Tự động lọc chất lượng (bỏ theo chiều dài &amp; rộng):
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 text-xs">
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <span className="text-neutral-400 shrink-0">Bỏ ảnh nhỏ dưới:</span>
                        <select
                          value={minImagePx}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setMinImagePx(nextVal);
                            if (nextVal > 0 && scrapedMediaItems.length > 0) {
                              const toDrop = new Set(
                                scrapedMediaItems
                                  .filter((m) => {
                                    if (m.type !== "IMAGE") return false;
                                    const meta = mediaMetaMap[m.url];
                                    return Boolean(
                                      meta &&
                                        ((meta.width && meta.width < nextVal) ||
                                          (meta.height && meta.height < nextVal))
                                    );
                                  })
                                  .map((m) => m.url)
                              );
                              if (toDrop.size > 0) {
                                setScrapedMediaItems((prev) => prev.filter((m) => !toDrop.has(m.url)));
                                setSelectedMediaUrls((prev) => prev.filter((u) => !toDrop.has(u)));
                              }
                            }
                          }}
                          className="min-h-[38px] sm:min-h-0 bg-neutral-800 border border-neutral-700 text-white rounded-lg px-2.5 py-1.5 sm:py-1 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                        >
                          <option value={0}>Không lọc</option>
                          <option value={300}>300px</option>
                          <option value={400}>400px (Mặc định)</option>
                          <option value={500}>500px</option>
                          <option value={600}>600px</option>
                          <option value={800}>800px</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <span className="text-neutral-400 shrink-0">Bỏ video dưới:</span>
                        <select
                          value={minVideoPx}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setMinVideoPx(nextVal);
                            if (nextVal > 0 && scrapedMediaItems.length > 0) {
                              const toDrop = new Set(
                                scrapedMediaItems
                                  .filter((m) => {
                                    if (m.type !== "VIDEO") return false;
                                    const meta = mediaMetaMap[m.url];
                                    return Boolean(
                                      meta &&
                                        ((meta.width && meta.width < nextVal) ||
                                          (meta.height && meta.height < nextVal))
                                    );
                                  })
                                  .map((m) => m.url)
                              );
                              if (toDrop.size > 0) {
                                setScrapedMediaItems((prev) => prev.filter((m) => !toDrop.has(m.url)));
                                setSelectedMediaUrls((prev) => prev.filter((u) => !toDrop.has(u)));
                              }
                            }
                          }}
                          className="min-h-[38px] sm:min-h-0 bg-neutral-800 border border-neutral-700 text-white rounded-lg px-2.5 py-1.5 sm:py-1 text-xs focus:outline-none focus:border-blue-500 font-medium cursor-pointer"
                        >
                          <option value={0}>Không lọc (Tất cả)</option>
                          <option value={360}>360px (360p)</option>
                          <option value={480}>480px (480p)</option>
                          <option value={720}>720px (720p HD)</option>
                          <option value={1080}>1080px (1080p Full HD)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-[11px] text-neutral-500">
                      💡 Hỗ trợ quét đồng thời nhiều trang (multi-page). Tự động phân loại ảnh và video, lọc bỏ ảnh rác.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleScrapeWeb()}
                      disabled={isScrapingWeb || !webScrapeUrl.trim()}
                      className="px-6 py-3 bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white font-medium rounded-xl text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 shrink-0"
                    >
                      {isScrapingWeb ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Đang quét các trang...</span>
                        </>
                      ) : (
                        <>
                          <Globe className="w-4 h-4" />
                          <span>Bắt đầu quét Media</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* THANH TIẾN ĐỘ QUÉT DỮ LIỆU (PROGRESS BAR) */}
              {(isScrapingWeb || scrapeProgress) && (
                <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-5 space-y-3.5 shadow-xl animate-fade-in relative overflow-hidden">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {isScrapingWeb ? (
                        <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 shrink-0 shadow-sm shadow-blue-500/10">
                          <Loader2 className="w-5 h-5 animate-spin" />
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0 shadow-sm shadow-emerald-500/10">
                          <Check className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-neutral-200">
                            {scrapeProgress?.message || (isScrapingWeb ? "Đang xử lý dữ liệu..." : "Quét hoàn tất")}
                          </span>
                          {scrapeProgress?.total ? (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-neutral-800 border border-neutral-700 text-neutral-400 font-mono">
                              Trang {scrapeProgress.current}/{scrapeProgress.total}
                            </span>
                          ) : null}
                        </div>
                        {scrapeProgress?.currentUrl && (
                          <div
                            className="text-[11px] text-neutral-400 truncate max-w-sm sm:max-w-lg md:max-w-xl font-mono mt-0.5"
                            title={scrapeProgress.currentUrl}
                          >
                            Đang xử lý: {scrapeProgress.currentUrl}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <span className="text-xl font-black text-blue-400 font-mono tracking-tight">
                          {Math.round(scrapeProgress?.percent || (isScrapingWeb ? 10 : 100))}%
                        </span>
                      </div>
                      {!isScrapingWeb && (
                        <button
                          type="button"
                          onClick={() => setScrapeProgress(null)}
                          className="p-1 rounded-lg hover:bg-neutral-800 text-neutral-500 hover:text-neutral-300 transition"
                          title="Đóng thông báo tiến độ"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Thanh Progress Bar */}
                  <div className="w-full h-3 bg-neutral-800/90 rounded-full overflow-hidden p-0.5 border border-neutral-700/60 shadow-inner relative">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ease-out ${
                        isScrapingWeb
                          ? "bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-400 shadow-md shadow-blue-500/30"
                          : "bg-emerald-500"
                      }`}
                      style={{
                        width: `${Math.max(4, Math.min(100, scrapeProgress?.percent || (isScrapingWeb ? 10 : 100)))}%`,
                      }}
                    />
                  </div>

                  {/* Các chỉ số thống kê & trạng thái thời gian thực */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-neutral-400">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800/70 border border-neutral-700/50 text-neutral-300">
                        <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                        <span>Ảnh tìm thấy: <b className="text-white font-mono">{scrapeProgress?.foundImages || 0}</b></span>
                      </span>
                      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800/70 border border-neutral-700/50 text-neutral-300">
                        <Film className="w-3.5 h-3.5 text-purple-400" />
                        <span>Video tìm thấy: <b className="text-white font-mono">{scrapeProgress?.foundVideos || 0}</b></span>
                      </span>
                    </div>

                    {isScrapingWeb && (
                      <span className="text-[11px] text-neutral-400 italic flex items-center gap-1 font-medium">
                        <Clock className="w-3 h-3 text-neutral-400 animate-spin" />
                        Đang đồng bộ tiến trình...
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* KẾT QUẢ QUÉT VÀ DANH SÁCH MEDIA */}
              {scrapedMediaItems.length > 0 && (
                <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-6 space-y-6 animate-fade-in">
                  {/* Báo cáo phân chia theo từng trang nếu có nhiều trang */}
                  {scrapedPages.length > 1 && (
                    <div className="p-3 bg-neutral-800/60 rounded-xl border border-neutral-700/60 space-y-2">
                      <span className="text-xs font-bold text-neutral-300 block">
                        Tổng hợp kết quả từ {scrapedPages.length} trang web:
                      </span>
                      <div className="flex flex-wrap gap-2 text-xs">
                        {scrapedPages.map((page, idx) => (
                          <div
                            key={idx}
                            className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                              page.error
                                ? "bg-red-500/10 border-red-500/30 text-red-300"
                                : "bg-neutral-700/60 border-neutral-600/60 text-neutral-200"
                            }`}
                            title={page.url}
                          >
                            <span className="font-bold">Trang {idx + 1}:</span>
                            {page.error ? (
                              <span className="text-red-400">Lỗi ({page.error})</span>
                            ) : (
                              <span>
                                {page.imageCount} ảnh, {page.videoCount} video
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Header thanh công cụ & lọc theo loại */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-800">
                    <div>
                      <h3 className="font-bold text-base text-neutral-200 flex items-center gap-2 flex-wrap">
                        <span>Danh sách Media tìm thấy</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-blue-600/30 text-blue-400 border border-blue-500/40 text-xs font-semibold">
                          Đã chọn: {selectedImagesCount} ảnh, {selectedVideosCount} video
                        </span>
                      </h3>
                      <p className="text-xs text-neutral-400 mt-0.5">
                        Nhấn vào từng hình ảnh/video để chọn hoặc bỏ chọn.
                      </p>
                    </div>

                    {/* Bộ lọc loại Media */}
                    <div className="flex flex-wrap items-center gap-1.5 bg-neutral-800 p-1 rounded-xl border border-neutral-700 shrink-0">
                      <button
                        type="button"
                        onClick={() => setMediaTypeFilter("ALL")}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                          mediaTypeFilter === "ALL"
                            ? "bg-blue-600 text-white shadow"
                            : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        Tất cả ({scrapedMediaItems.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMediaTypeFilter("IMAGE")}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                          mediaTypeFilter === "IMAGE"
                            ? "bg-blue-600 text-white shadow"
                            : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Ảnh ({totalImages})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMediaTypeFilter("VIDEO")}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                          mediaTypeFilter === "VIDEO"
                            ? "bg-purple-600 text-white shadow"
                            : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>Video ({totalVideos})</span>
                      </button>
                      {smallImagesCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setMediaTypeFilter("SMALL_IMAGE")}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                            mediaTypeFilter === "SMALL_IMAGE"
                              ? "bg-amber-600 text-white shadow"
                              : "text-amber-400 hover:text-amber-300"
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Ảnh nhỏ ({smallImagesCount})</span>
                        </button>
                      )}
                      {errorVideosCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setMediaTypeFilter("ERROR_VIDEO")}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1 ${
                            mediaTypeFilter === "ERROR_VIDEO"
                              ? "bg-red-600 text-white shadow"
                              : "text-red-400 hover:text-red-300"
                          }`}
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>Video lỗi ({errorVideosCount})</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Nút thao tác chọn nhanh & Xóa rác khỏi danh sách cào */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSelectAllMedia}
                        className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-white font-medium transition active:scale-95"
                      >
                        Chọn tất cả
                      </button>
                      <button
                        type="button"
                        onClick={handleDeselectAllMedia}
                        className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-400 hover:text-white font-medium transition active:scale-95"
                      >
                        Bỏ chọn tất cả
                      </button>
                      {totalImages > 0 && (
                        <button
                          type="button"
                          onClick={handleSelectOnlyImages}
                          className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-blue-300 hover:text-blue-200 font-medium transition active:scale-95"
                        >
                          Chỉ chọn Ảnh ({totalImages})
                        </button>
                      )}
                      {totalVideos > 0 && (
                        <button
                          type="button"
                          onClick={handleSelectOnlyVideos}
                          className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-purple-300 hover:text-purple-200 font-medium transition active:scale-95"
                        >
                          Chỉ chọn Video ({totalVideos})
                        </button>
                      )}
                      {errorVideosCount > 0 && (
                        <button
                          type="button"
                          onClick={handleDeselectErrorVideos}
                          title="Bỏ chọn các video bị lỗi không thể phát"
                          className="px-3 py-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/50 border border-red-500/40 text-xs text-red-300 font-medium transition active:scale-95 flex items-center gap-1.5"
                        >
                          <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                          <span>Bỏ chọn video lỗi</span>
                        </button>
                      )}
                      {smallImagesCount > 0 && (
                        <button
                          type="button"
                          onClick={handleDeselectSmallImages}
                          title="Bỏ chọn các ảnh có kích thước nhỏ hơn 400px (ảnh thumbnail / icon)"
                          className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-amber-300 hover:text-amber-200 font-medium transition active:scale-95 flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                          <span>Bỏ chọn ảnh nhỏ (&lt;400px)</span>
                        </button>
                      )}
                    </div>

                    {/* Nhóm nút xóa dọn dẹp khỏi danh sách cào */}
                    {(smallImagesCount > 0 || errorVideosCount > 0) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {errorVideosCount > 0 && (
                          <button
                            type="button"
                            onClick={handleRemoveErrorVideosFromScrape}
                            title="Xóa vĩnh viễn các video lỗi khỏi danh sách cào này"
                            className="px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/40 border border-red-500/40 text-xs text-red-300 font-semibold transition active:scale-95 flex items-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-400" />
                            <span>Xóa video lỗi ({errorVideosCount})</span>
                          </button>
                        )}
                        {smallImagesCount > 0 && (
                          <button
                            type="button"
                            onClick={handleRemoveSmallImagesFromScrape}
                            title="Xóa vĩnh viễn các ảnh nhỏ (<400px) khỏi danh sách cào này"
                            className="px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/40 border border-amber-500/40 text-xs text-amber-300 font-semibold transition active:scale-95 flex items-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
                            <span>Xóa ảnh nhỏ ({smallImagesCount})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleCleanupAllScrapedJunk}
                          title="Dọn sạch rác: Xóa bỏ cả video lỗi và ảnh nhỏ cùng lúc"
                          className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs text-white font-bold transition active:scale-95 flex items-center gap-1.5 shadow-md shadow-red-600/20"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Dọn sạch rác ({errorVideosCount + smallImagesCount})</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Grid hiển thị các media items (phân mảnh render tối đa scrapedRenderLimit mục để không tràn RAM/crash trên điện thoại) */}
                  {(() => {
                    const selectedIndexMap = new Map<string, number>();
                    selectedMediaUrls.forEach((u, i) => selectedIndexMap.set(u, i));
                    const visibleItems = displayedItems.slice(0, scrapedRenderLimit);
                    const remainingCount = displayedItems.length - visibleItems.length;

                    return (
                      <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5 sm:gap-3 max-h-[520px] overflow-y-auto no-scrollbar p-1">
                    {visibleItems.map((item, idx) => {
                      const selectedIndex = selectedIndexMap.get(item.url) ?? -1;
                      const isSelected = selectedIndex !== -1;

                      return (
                        <div
                          key={`${item.url}-${idx}`}
                          onClick={() => toggleSelectMedia(item.url)}
                          className={`group relative w-full aspect-[3/4] min-w-0 rounded-xl overflow-hidden cursor-pointer border-2 transition-all bg-neutral-950 flex items-center justify-center isolate ${
                            isSelected
                              ? "border-blue-500 ring-2 ring-blue-500/50 shadow-lg shadow-blue-500/20 scale-[0.98]"
                              : "border-neutral-800 hover:border-neutral-600 opacity-60 hover:opacity-100"
                          }`}
                        >
                          {item.type === "VIDEO" ? (
                            <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-black">
                              {item.thumbnailUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={item.thumbnailUrl}
                                  alt="Video Poster"
                                  referrerPolicy="no-referrer"
                                  decoding="async"
                                  className="w-full h-full object-cover select-none pointer-events-none"
                                  loading="lazy"
                                />
                              ) : (
                                <video
                                  src={item.url}
                                  muted
                                  playsInline
                                  preload="none"
                                  className="w-full h-full object-cover select-none pointer-events-none"
                                  onLoadedMetadata={(e) => {
                                    const v = e.currentTarget;
                                    const dur = v.duration;
                                    const w = v.videoWidth;
                                    const h = v.videoHeight;
                                    updateMediaMeta(item.url, {
                                      duration: dur && !isNaN(dur) ? dur : undefined,
                                      width: w || undefined,
                                      height: h || undefined,
                                      playable: true,
                                      error: false,
                                    });
                                  }}
                                  onError={(e) => {
                                    const target = e.currentTarget;
                                    if (!item.url.includes(".m3u8") && !target.src.includes("/api/proxy")) {
                                      target.src = `/api/proxy?url=${encodeURIComponent(item.url)}`;
                                      target.load();
                                    } else if (!item.url.includes(".m3u8")) {
                                      updateMediaMeta(item.url, { playable: false, error: true });
                                    }
                                  }}
                                />
                              )}
                              {/* Overlay Play Icon */}
                              <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/30">
                                <div className="p-2 rounded-full bg-black/60 text-white backdrop-blur-sm border border-white/20">
                                  <Film className="w-5 h-5 text-amber-400" />
                                </div>
                              </div>
                              <div className="absolute bottom-2 left-2 flex gap-1 z-10 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded bg-purple-900/80 border border-purple-500/40 text-[10px] font-bold text-purple-200">
                                  VIDEO
                                </span>
                                {mediaMetaMap[item.url]?.duration ? (
                                  <span className="px-1.5 py-0.5 rounded bg-black/80 border border-white/20 text-[10px] font-bold text-amber-300">
                                    ⏱️ {formatDuration(mediaMetaMap[item.url]?.duration)}
                                  </span>
                                ) : null}
                                {mediaMetaMap[item.url]?.error && (
                                  <span className="px-1.5 py-0.5 rounded bg-red-900/90 border border-red-500/50 text-[10px] font-bold text-red-200">
                                    ⚠️ Lỗi phát
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-black">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={item.url}
                                alt={`Scraped ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                decoding="async"
                                className="w-full h-full object-cover select-none pointer-events-none"
                                loading="lazy"
                                onLoad={(e) => {
                                  const img = e.currentTarget;
                                  const w = img.naturalWidth;
                                  const h = img.naturalHeight;
                                  updateMediaMeta(item.url, {
                                    width: w || undefined,
                                    height: h || undefined,
                                    playable: true,
                                    error: false,
                                    isImage: true,
                                  });
                                }}
                                onError={() => {
                                  updateMediaMeta(item.url, { playable: false, error: true });
                                }}
                              />
                              {mediaMetaMap[item.url]?.width && mediaMetaMap[item.url]?.height ? (
                                <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-white/20 text-[9px] font-semibold text-neutral-300 pointer-events-none">
                                  {mediaMetaMap[item.url].width}×{mediaMetaMap[item.url].height}
                                </div>
                              ) : null}
                            </div>
                          )}

                          {/* Checkbox badge ở góc trên phải */}
                          <div
                            className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shadow-md transition ${
                              isSelected
                                ? "bg-blue-600 text-white scale-100"
                                : "bg-black/50 border border-white/40 text-transparent scale-90 group-hover:border-white"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </div>

                          {/* Thứ tự trong Gallery ở góc trên trái (nếu là ảnh) */}
                          {isSelected && item.type === "IMAGE" && (
                            <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[10px] font-bold text-blue-300 border border-blue-400/30">
                              #{selectedIndex + 1}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {remainingCount > 0 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 px-1 text-xs text-neutral-400">
                      <span>
                        Đang xem trước <strong className="text-white">{visibleItems.length}</strong> /{" "}
                        <strong className="text-white">{displayedItems.length}</strong> mục (tất cả{" "}
                        <strong className="text-blue-400">{selectedMediaUrls.length}</strong> mục đã chọn vẫn được lưu đầy đủ)
                      </span>
                      <button
                        type="button"
                        onClick={() => setScrapedRenderLimit((prev) => prev + 48)}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-4 py-2 sm:py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-white transition active:scale-95"
                      >
                        Xem thêm {Math.min(48, remainingCount)} mục (còn {remainingCount})
                      </button>
                    </div>
                  )}
                      </>
                    );
                  })()}

                  {/* Form Thiết lập & Nút Lưu Media */}
                  <div className="pt-4 border-t border-neutral-800 space-y-4">
                    {/* Tiêu đề bài viết */}
                    <div>
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                        Tiêu đề / Mô tả bài viết
                      </label>
                      <input
                        type="text"
                        placeholder="Nhập tiêu đề hoặc mô tả cho bài viết / gallery này..."
                        value={webGalleryTitle}
                        onChange={(e) => setWebGalleryTitle(e.target.value)}
                        className="w-full px-4 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-white text-sm focus:outline-none focus:border-blue-500 transition"
                      />
                    </div>

                    {/* Phương án lưu trữ */}
                    <div>
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                        Phương án lưu trữ ({selectedImagesCount} ảnh, {selectedVideosCount} video)
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setWebStorageMode("DIRECT_LINK")}
                          className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition ${
                            webStorageMode === "DIRECT_LINK"
                              ? "border-blue-500 bg-blue-500/10 text-white"
                              : "border-neutral-800 bg-neutral-800 text-neutral-400"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 font-semibold text-xs text-blue-400">
                            <Globe className="w-3.5 h-3.5" /> Direct Link (Khuyên dùng)
                          </span>
                          <span className="text-[11px] leading-tight opacity-70">
                            Lưu link trực tiếp từ trang web gốc, không tốn dung lượng máy chủ.
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setWebStorageMode("LOCAL_STORAGE")}
                          className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition ${
                            webStorageMode === "LOCAL_STORAGE"
                              ? "border-green-500 bg-green-500/10 text-white"
                              : "border-neutral-800 bg-neutral-800 text-neutral-400"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 font-semibold text-xs text-green-400">
                            <HardDrive className="w-3.5 h-3.5" /> Tải về Máy chủ
                          </span>
                          <span className="text-[11px] leading-tight opacity-70">
                            Máy chủ tải media về thư mục cục bộ vĩnh viễn, không lo trang gốc xoá file.
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Gắn Tags */}
                    <div>
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                        Gắn Tags (cách nhau bởi dấu phẩy hoặc khoảng trắng)
                      </label>
                      <input
                        type="text"
                        placeholder="gallery, cosplay, travel, video, wallpaper..."
                        value={webGalleryTags}
                        onChange={(e) => setWebGalleryTags(e.target.value)}
                        className="w-full px-4 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-white text-sm focus:outline-none focus:border-blue-500 transition"
                      />
                      {renderTagSelector(webGalleryTags, setWebGalleryTags)}
                    </div>

                    {/* Nút hành động Lưu Media linh hoạt */}
                    <div className="flex flex-col sm:flex-row gap-3 pt-2">
                      {selectedImagesCount > 0 && (
                        <button
                          type="button"
                          onClick={handleSaveImagesAsGallery}
                          disabled={isSubmittingWebMedia}
                          className="flex-1 py-3.5 px-4 bg-blue-600 hover:bg-blue-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-xs sm:text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20"
                        >
                          {isSubmittingWebMedia ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Layers className="w-4 h-4" />
                          )}
                          <span>Tạo 1 Album Gallery ({selectedImagesCount} ảnh)</span>
                        </button>
                      )}

                      {selectedVideosCount > 1 && (
                        <button
                          type="button"
                          onClick={handleSaveVideosAsGallery}
                          disabled={isSubmittingWebMedia}
                          className="flex-1 py-3.5 px-4 bg-fuchsia-600 hover:bg-fuchsia-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-xs sm:text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-fuchsia-600/20"
                        >
                          {isSubmittingWebMedia ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Layers className="w-4 h-4" />
                          )}
                          <span>Tạo 1 Album Video ({selectedVideosCount} video)</span>
                        </button>
                      )}

                      {selectedVideosCount > 0 && (
                        <button
                          type="button"
                          onClick={handleSaveSelectedVideos}
                          disabled={isSubmittingWebMedia}
                          className="flex-1 py-3.5 px-4 bg-purple-600 hover:bg-purple-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-xs sm:text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-purple-600/20"
                        >
                          {isSubmittingWebMedia ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Film className="w-4 h-4" />
                          )}
                          <span>Lưu {selectedVideosCount} Video (bài riêng)</span>
                        </button>
                      )}

                      {selectedImagesCount > 0 && selectedVideosCount > 0 && (
                        <button
                          type="button"
                          onClick={handleSaveAllSelectedMedia}
                          disabled={isSubmittingWebMedia}
                          className="flex-1 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-xs sm:text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
                        >
                          {isSubmittingWebMedia ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>Lưu tất cả ({selectedImagesCount} ảnh + {selectedVideosCount} video)</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 3: TẢI FILE TRỰC TIẾP */}
        {activeTab === "upload" && (
          <div className="bg-neutral-900/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6 shadow-sm">
            <h2 className="text-lg font-bold mb-1 flex items-center gap-2">
              <Upload className="w-5 h-5 text-blue-400" />
              <span>Tải Video hoặc Ảnh lên máy chủ</span>
            </h2>
            <p className="text-xs text-neutral-400 mb-6">
              Hỗ trợ video MP4/WebM hoặc ảnh JPG/PNG/WebP/GIF lưu trữ vĩnh viễn trên server.
            </p>

            {uploadMsg && (
              <div
                className={`p-3.5 rounded-xl text-sm mb-6 flex items-center gap-2 ${
                  uploadMsg.type === "success"
                    ? "bg-green-500/10 text-green-400 border border-green-500/20"
                    : "bg-red-500/10 text-red-400 border border-red-500/20"
                }`}
              >
                {uploadMsg.type === "success" ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                <span>{uploadMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="space-y-6">
              {/* Khu vực Drag & Drop */}
              <div className="border-2 border-dashed border-neutral-700 hover:border-neutral-500 rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition bg-neutral-800/40 relative">
                <input
                  type="file"
                  accept="video/*,image/*"
                  onChange={handleFileChange}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <div className="p-3 rounded-full bg-neutral-700/50 text-neutral-300 mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-neutral-200">
                  {uploadFile ? uploadFile.name : "Kéo thả hoặc nhấn để chọn file"}
                </p>
                <p className="text-xs text-neutral-500 mt-1">Hỗ trợ MP4, WebM, JPG, PNG, WebP</p>
              </div>

              {uploadPreview && (
                <div className="flex flex-col sm:flex-row gap-6 items-start">
                  <div className="flex flex-col gap-3 w-full sm:w-56 shrink-0">
                    <div className="relative aspect-[9/16] w-full bg-black rounded-xl overflow-hidden border border-neutral-800 flex items-center justify-center">
                      {uploadFile?.type.startsWith("video/") ? (
                        <video
                          src={uploadPreview}
                          controls
                          className="w-full h-full object-contain"
                          style={{ transform: `rotate(${uploadRotate}deg)` }}
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={uploadPreview} alt="Preview" className="w-full h-full object-contain" />
                      )}
                    </div>

                    {/* Card Thông số file tải lên */}
                    <div className="p-3 bg-neutral-950/90 border border-neutral-800 rounded-xl space-y-2 text-xs">
                      <div className="flex items-center justify-between text-neutral-300 font-semibold">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                          <span>Thông số</span>
                        </span>
                        {uploadPlayStatus === "PLAYABLE" ? (
                          <span className="px-2 py-0.5 rounded-full bg-green-500/15 border border-green-500/30 text-green-400 text-[10px] font-bold flex items-center gap-1">
                            <Check className="w-3 h-3" /> Hợp lệ
                          </span>
                        ) : uploadPlayStatus === "ERROR" ? (
                          <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-[10px] font-bold flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" /> Lỗi file
                          </span>
                        ) : null}
                      </div>
                      <div className="space-y-1.5 text-neutral-300">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-neutral-500">Dung lượng:</span>
                          <span className="font-semibold text-neutral-200">{formatFileSize(uploadFileSize)}</span>
                        </div>
                        {uploadDuration ? (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-neutral-500">Thời lượng:</span>
                            <span className="font-semibold text-neutral-200">
                              {formatDuration(uploadDuration)} ({Math.round(uploadDuration)}s)
                            </span>
                          </div>
                        ) : null}
                        {uploadWidth && uploadHeight ? (
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-neutral-500">Độ phân giải:</span>
                            <span className="font-semibold text-neutral-200">
                              {uploadWidth}×{uploadHeight} ({getQualityTag(uploadWidth, uploadHeight)})
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 w-full space-y-4">
                    {uploadFile?.type.startsWith("video/") && (
                      <div>
                        <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                          Xoay góc video mặc định
                        </label>
                        <div className="flex gap-2">
                          {[0, 90, 180, 270].map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              onClick={() => setUploadRotate(deg)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                uploadRotate === deg
                                  ? "bg-blue-600 border-blue-500 text-white"
                                  : "bg-neutral-800 border-neutral-700 text-neutral-300 hover:bg-neutral-700"
                              }`}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                        Gắn Tags (cách nhau bởi dấu phẩy)
                      </label>
                      <input
                        type="text"
                        placeholder="viral, funny, dance..."
                        value={uploadTags}
                        onChange={(e) => setUploadTags(e.target.value)}
                        className="w-full px-4 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-white text-sm focus:outline-none focus:border-blue-500 transition"
                      />
                      {renderTagSelector(uploadTags, setUploadTags)}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isUploading || !uploadFile}
                className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 active:scale-98 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20"
              >
                {isUploading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Tải lên và Lưu</span>
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: QUẢN LÝ DANH SÁCH */}
        {activeTab === "list" && (
          <div className="space-y-4">
            {/* Thông báo thao tác hàng loạt */}
            {bulkActionMsg && (
              <div
                className={`p-3.5 rounded-xl border flex items-center justify-between text-xs transition ${
                  bulkActionMsg.type === "success"
                    ? "bg-green-500/10 border-green-500/30 text-green-400"
                    : "bg-red-500/10 border-red-500/30 text-red-400"
                }`}
              >
                <span>{bulkActionMsg.text}</span>
                <button
                  type="button"
                  onClick={() => setBulkActionMsg(null)}
                  className="p-1 hover:bg-neutral-800 rounded transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Thanh lọc định dạng Media (Tất cả, Video, Album/Gallery, Ảnh đơn) */}
            <div className="bg-neutral-900/90 border border-white/[0.08] p-3 sm:p-4 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex items-center gap-1.5 p-1 bg-neutral-950 rounded-2xl border border-white/10 overflow-x-auto no-scrollbar max-w-full w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setListFormatFilter("ALL");
                      setMediaPage(1);
                      loadMediaList(1, searchTag, "ALL", mediaLimit);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition whitespace-nowrap active:scale-95 ${
                      listFormatFilter === "ALL"
                        ? "bg-white text-black font-bold shadow-sm"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    Tất cả ({formatCounts.all || mediaTotal})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListFormatFilter("VIDEO");
                      setMediaPage(1);
                      loadMediaList(1, searchTag, "VIDEO", mediaLimit);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap active:scale-95 ${
                      listFormatFilter === "VIDEO"
                        ? "bg-white text-black font-bold shadow-sm"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>Video ({formatCounts.video})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListFormatFilter("GALLERY");
                      setMediaPage(1);
                      loadMediaList(1, searchTag, "GALLERY", mediaLimit);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap active:scale-95 ${
                      listFormatFilter === "GALLERY"
                        ? "bg-white text-black font-bold shadow-sm"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Album ({formatCounts.gallery})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListFormatFilter("IMAGE");
                      setMediaPage(1);
                      loadMediaList(1, searchTag, "IMAGE", mediaLimit);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap active:scale-95 ${
                      listFormatFilter === "IMAGE"
                        ? "bg-white text-black font-bold shadow-sm"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Ảnh đơn ({formatCounts.image})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListFormatFilter("SMALL_IMAGE");
                      setMediaPage(1);
                      loadMediaList(1, searchTag, "SMALL_IMAGE", mediaLimit);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap active:scale-95 ${
                      listFormatFilter === "SMALL_IMAGE"
                        ? "bg-white text-black font-bold shadow-sm"
                        : "text-neutral-400 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Ảnh nhỏ &lt;400px ({formatCounts.smallImage || 0})</span>
                  </button>
                  {unplayableVideoIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setListFormatFilter("ERROR_VIDEO");
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap active:scale-95 ${
                        listFormatFilter === "ERROR_VIDEO"
                          ? "bg-rose-500 border border-rose-400 text-white font-bold shadow-sm"
                          : "text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Video lỗi phát ({unplayableVideoIds.length})</span>
                    </button>
                  )}
                </div>

                {/* Chọn số lượng hiển thị mỗi trang */}
                <div className="flex items-center gap-1.5 text-xs text-neutral-400 ml-auto">
                  <span>Hiển thị:</span>
                  {[24, 48, 96, 200].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        setMediaLimit(num);
                        setMediaPage(1);
                        loadMediaList(1, searchTag, listFormatFilter, num);
                      }}
                      className={`px-2 py-1 rounded-md text-xs font-medium transition ${
                        mediaLimit === num
                          ? "bg-neutral-800 text-white border border-neutral-600 font-bold"
                          : "text-neutral-500 hover:text-neutral-300"
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>

              {/* Hàng tìm kiếm theo Tiêu đề, Tag & Thống kê */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pt-2 border-t border-neutral-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      placeholder="Lọc theo tiêu đề..."
                      value={searchTitle}
                      onChange={(e) => {
                        setSearchTitle(e.target.value);
                        setMediaPage(1);
                      }}
                      className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-9 py-2 bg-neutral-800/90 border border-neutral-700 rounded-xl sm:rounded-lg text-base sm:text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 transition"
                    />
                    {searchTitle && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTitle("");
                          setMediaPage(1);
                          loadMediaList(1, searchTag, listFormatFilter, mediaLimit, "");
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                      type="text"
                      placeholder="Lọc theo tag (vd: cosplay, TikTok...)"
                      value={searchTag}
                      onChange={(e) => {
                        setSearchTag(e.target.value);
                        setMediaPage(1);
                      }}
                      className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-9 py-2 bg-neutral-800/90 border border-neutral-700 rounded-xl sm:rounded-lg text-base sm:text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 transition"
                    />
                    {searchTag && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTag("");
                          setMediaPage(1);
                          loadMediaList(1, "", listFormatFilter, mediaLimit, searchTitle);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs text-neutral-400 flex items-center gap-3">
                  <span>
                    Tổng cộng: <strong className="text-white">{mediaTotal}</strong> bài
                  </span>
                  {mediaTotalPages > 1 && (
                    <span className="text-neutral-500">
                      (Trang {mediaPage} / {mediaTotalPages})
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Thanh cảnh báo & Dọn dẹp nhanh video lỗi / ảnh nhỏ */}
            {(unplayableVideoIds.length > 0 || (formatCounts.smallImage || 0) > 0) && (
              <div className="p-3 bg-neutral-900/90 border border-amber-500/30 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs animate-fade-in shadow-sm">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-neutral-300">
                    Phát hiện mục cần dọn dẹp:
                    {unplayableVideoIds.length > 0 && (
                      <strong className="text-red-400 ml-1.5">{unplayableVideoIds.length} video lỗi phát</strong>
                    )}
                    {unplayableVideoIds.length > 0 && (formatCounts.smallImage || 0) > 0 && <span> và </span>}
                    {(formatCounts.smallImage || 0) > 0 && (
                      <strong className="text-amber-400 ml-1">{formatCounts.smallImage} ảnh nhỏ (&lt;400px)</strong>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {unplayableVideoIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDeleteAllUnplayableVideos}
                      disabled={isCleaningUnplayable}
                      className="px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 disabled:opacity-50 text-white font-medium transition active:scale-95 flex items-center gap-1.5 shadow-sm"
                    >
                      {isCleaningUnplayable ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      <span>Xóa {unplayableVideoIds.length} video lỗi này</span>
                    </button>
                  )}

                  {(formatCounts.smallImage || 0) > 0 && (
                    <button
                      type="button"
                      onClick={handleDeleteAllSmallImages}
                      disabled={isCleaningSmallImages}
                      className="px-3 py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 disabled:opacity-50 text-white font-medium transition active:scale-95 flex items-center gap-1.5 shadow-sm"
                    >
                      {isCleaningSmallImages ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      <span>Xóa tất cả {formatCounts.smallImage} ảnh nhỏ</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Thanh công cụ Chọn & Thao tác hàng loạt */}
            <div className="bg-neutral-900/90 border border-white/[0.08] p-2.5 sm:p-3 rounded-2xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleSelectAllOnCurrentPage}
                    className="flex-1 sm:flex-none min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-white font-semibold sm:font-medium transition flex items-center justify-center gap-1.5 active:scale-95"
                  >
                    {mediaList.length > 0 &&
                    mediaList.every((item) => selectedMediaIds.includes(item.id)) ? (
                      <>
                        <CheckSquare className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-blue-400" />
                        <span>Bỏ chọn trang</span>
                      </>
                    ) : (
                      <>
                        <Square className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-neutral-400" />
                        <span>Chọn trang này</span>
                      </>
                    )}
                  </button>

                  {/* Nút mở gọn nhóm công cụ dọn dẹp trên Mobile */}
                  <button
                    type="button"
                    onClick={() => setShowMobileTools((prev) => !prev)}
                    className={`sm:hidden flex-1 min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold transition flex items-center justify-center gap-1.5 active:scale-95 ${
                      showMobileTools
                        ? "bg-blue-600/20 border-blue-500/40 text-blue-300"
                        : "bg-neutral-800 border-neutral-700 text-neutral-200"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>{showMobileTools ? "Ẩn công cụ" : "Công cụ lọc"}</span>
                  </button>
                </div>

                {/* Nhóm công cụ bảo trì: luôn hiện trên Desktop, đóng/mở gọn trên Mobile */}
                <div
                  className={`${
                    showMobileTools ? "grid grid-cols-2" : "hidden"
                  } sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto`}
                >
                  <button
                    type="button"
                    onClick={handleScanUnplayableVideos}
                    disabled={isScanningUnplayable}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 font-medium transition flex items-center justify-center sm:justify-start gap-1.5 active:scale-95 disabled:opacity-50"
                    title="Quét kiểm tra trạng thái TOÀN BỘ video trong cơ sở dữ liệu bằng 40 luồng song song"
                  >
                    {isScanningUnplayable ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                    ) : (
                      <Search className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">{isScanningUnplayable ? "Đang quét..." : "Quét video lỗi"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleScanGallerySmallImages}
                    disabled={isScanningGalleries}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 font-medium transition flex items-center justify-center sm:justify-start gap-1.5 active:scale-95 disabled:opacity-50"
                    title="Quét xem trước số lượng ảnh nhỏ (<400px) hoặc ảnh lỗi trong các Album mà không xóa dữ liệu"
                  >
                    {isScanningGalleries ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400 shrink-0" />
                    ) : (
                      <Search className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    )}
                    <span className="truncate">{isScanningGalleries ? "Đang quét..." : "Quét Album"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCleanGallerySmallImages}
                    disabled={isCleaningGalleries}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 font-medium transition flex items-center justify-center sm:justify-start gap-1.5 active:scale-95 disabled:opacity-50"
                    title="Quét và tự động lọc bỏ các ảnh nhỏ (< 400px) hoặc ảnh lỗi bên trong các bài Album (Gallery) bằng 25 luồng song song"
                  >
                    {isCleaningGalleries ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-pink-400 shrink-0" />
                    ) : (
                      <Layers className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                    )}
                    <span className="truncate">{isCleaningGalleries ? "Đang lọc..." : "Lọc ảnh nhỏ"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowReplaceDomainModal(true)}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-200 font-medium transition flex items-center justify-center sm:justify-start gap-1.5 active:scale-95"
                    title="Cập nhật hàng loạt domain cho tất cả bài viết có chung tên miền"
                  >
                    <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Đổi domain</span>
                  </button>

                  {unplayableVideoIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMediaIds((prev) => Array.from(new Set([...prev, ...unplayableVideoIds])));
                      }}
                      className="col-span-2 sm:col-span-1 min-h-[40px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-red-950/60 hover:bg-red-900/60 border border-red-500/40 text-xs text-red-300 font-medium transition active:scale-95 flex items-center justify-center gap-1.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                      <span>Chọn {unplayableVideoIds.length} video lỗi</span>
                    </button>
                  )}

                  {selectedMediaIds.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDeselectAllListMedia}
                      className="hidden sm:inline-flex px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs text-neutral-400 hover:text-white font-medium transition active:scale-95"
                    >
                      Bỏ chọn tất cả ({selectedMediaIds.length})
                    </button>
                  )}
                </div>

                {showReplaceDomainModal && (
                  <ReplaceDomainModal
                    onClose={() => setShowReplaceDomainModal(false)}
                    onSuccess={(msg) => {
                      setBulkActionMsg({ type: "success", text: msg });
                      loadMediaList(mediaPage, searchTag, listFormatFilter, mediaLimit, searchTitle);
                    }}
                  />
                )}

                {/* Thanh hành động hàng loạt: nổi gọn phía trên bottom-bar trên Mobile, inline trên Desktop */}
                {selectedMediaIds.length > 0 && (
                  <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 sm:static sm:ml-auto bg-neutral-900/95 sm:bg-transparent backdrop-blur-xl sm:backdrop-blur-none border border-blue-500/40 sm:border-0 rounded-2xl sm:rounded-none p-2.5 sm:p-0 shadow-2xl sm:shadow-none flex items-center justify-between sm:justify-end gap-2">
                    <div className="flex items-center gap-1.5 pl-1 sm:pl-0">
                      <span className="text-xs text-blue-400 font-bold">
                        {selectedMediaIds.length} mục
                      </span>
                      <button
                        type="button"
                        onClick={handleDeselectAllListMedia}
                        className="sm:hidden p-1.5 rounded-lg text-neutral-400 hover:text-white"
                        aria-label="Bỏ chọn tất cả"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBulkTagInput("");
                          setShowBulkTagModal(true);
                        }}
                        disabled={isBulkTagging}
                        className="min-h-[42px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-blue-600 hover:bg-blue-500 active:scale-95 text-xs text-white font-semibold transition flex items-center gap-1.5 shadow-md shadow-blue-600/20"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>Gán tag</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleBulkDelete}
                        disabled={isBulkDeleting}
                        className="min-h-[42px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-red-600/90 hover:bg-red-500 active:scale-95 text-xs text-white font-semibold transition flex items-center gap-1.5 shadow-md shadow-red-600/20"
                      >
                        {isBulkDeleting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Xoá ({selectedMediaIds.length})</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Danh sách Media Grid */}
            {loadingList ? (
              <div className="py-24 flex flex-col items-center justify-center text-neutral-500 gap-2">
                <Loader2 className="w-7 h-7 animate-spin text-blue-500" />
                <span className="text-xs text-neutral-400">Đang tải danh sách media...</span>
              </div>
            ) : mediaList.length === 0 ? (
              <div className="py-16 text-center text-neutral-500 bg-neutral-900 border border-neutral-800 rounded-xl space-y-2">
                <p className="text-sm">Không tìm thấy media nào phù hợp với bộ lọc.</p>
                {(searchTag || searchTitle) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTag("");
                      setSearchTitle("");
                      setMediaPage(1);
                      loadMediaList(1, "", listFormatFilter, mediaLimit, "");
                    }}
                    className="text-xs text-blue-400 underline hover:text-blue-300"
                  >
                    Xóa từ khóa lọc
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                {mediaList
                  .filter((item) => {
                    if (listFormatFilter === "ERROR_VIDEO") {
                      return unplayableVideoIds.includes(item.id);
                    }
                    return true;
                  })
                  .map((item) => {
                  const isSelected = selectedMediaIds.includes(item.id);
                  const isGallery = item.galleryUrls && item.galleryUrls.length > 1;
                  const isUnplayable = unplayableVideoIds.includes(item.id);
                  const isSmallImage =
                    item.type === "IMAGE" &&
                    ((item.width && item.width < 400) || (item.height && item.height < 400));

                  return (
                    <div
                      key={item.id}
                      className={`bg-neutral-900 border rounded-xl overflow-hidden flex flex-col group transition-all duration-200 ${
                        isUnplayable
                          ? "border-red-500 ring-2 ring-red-500/30"
                          : isSelected
                          ? "border-blue-500 ring-2 ring-blue-500/40 shadow-lg shadow-blue-500/10"
                          : "border-neutral-800 hover:border-neutral-700"
                      }`}
                    >
                      {/* Media Preview Box */}
                      <div className="relative aspect-[3/4] sm:aspect-[9/16] max-h-60 sm:max-h-64 bg-black flex items-center justify-center overflow-hidden">
                        {/* Checkbox chọn mục */}
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleSelectMedia(item.id);
                          }}
                          className="absolute top-2 left-2 z-20 cursor-pointer"
                          title={isSelected ? "Bỏ chọn" : "Chọn media này"}
                        >
                          <div
                            className={`w-6 h-6 rounded-md flex items-center justify-center transition shadow-md ${
                              isSelected
                                ? "bg-blue-600 text-white ring-2 ring-blue-400 scale-105"
                                : "bg-black/60 border border-white/50 text-transparent hover:border-white hover:bg-black/80"
                            }`}
                          >
                            <Check className="w-4 h-4 stroke-[3]" />
                          </div>
                        </div>

                        {item.type === "VIDEO" ? (
                          <AdminVideoPreview
                            item={item}
                            isUnplayable={isUnplayable}
                            activeMobilePreviewId={activeMobilePreviewId}
                            onSetMobilePreview={setActiveMobilePreviewId}
                            onJumpToVideo={handleJumpToVideo}
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.mediaUrl}
                            alt={item.title || "media"}
                            referrerPolicy="no-referrer"
                            className="max-w-full max-h-full w-auto h-auto object-contain select-none cursor-pointer hover:opacity-90 transition-opacity"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleJumpToVideo(item);
                            }}
                            title="Bấm để mở xem trên feed"
                          />
                        )}

                        {/* Cảnh báo video không thể phát (chỉ khi có kết quả quét phát hiện link chết) */}
                        {isUnplayable && (
                          <div className="absolute inset-0 bg-red-950/80 backdrop-blur-xs flex flex-col items-center justify-center p-2 text-center pointer-events-none z-10 border-2 border-red-500/70">
                            <AlertCircle className="w-7 h-7 text-red-400 mb-1 animate-pulse" />
                            <span className="text-xs font-bold text-red-200">Không thể phát</span>
                            <span className="text-[10px] text-red-300 opacity-80 mt-0.5">Link hỏng hoặc máy chủ từ chối</span>
                          </div>
                        )}

                        {/* Badges định dạng (Type, Album, Source) */}
                        <div className="absolute top-2 left-10 flex gap-1.5 z-10 flex-wrap">
                          {isGallery && item.type === "VIDEO" ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-fuchsia-600/90 text-white backdrop-blur-md flex items-center gap-1 shadow">
                              <Layers className="w-3 h-3" />
                              <span>Album Video ({item.galleryUrls.length})</span>
                            </span>
                          ) : isGallery ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-pink-600/90 text-white backdrop-blur-md flex items-center gap-1 shadow">
                              <Layers className="w-3 h-3" />
                              <span>Album ({item.galleryUrls.length})</span>
                            </span>
                          ) : item.type === "VIDEO" ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-600/90 text-white backdrop-blur-md flex items-center gap-1 shadow">
                              <Film className="w-3 h-3" />
                              <span>Video</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600/90 text-white backdrop-blur-md flex items-center gap-1 shadow">
                              <ImageIcon className="w-3 h-3" />
                              <span>Ảnh đơn</span>
                            </span>
                          )}

                          {isSmallImage && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-600/90 text-white backdrop-blur-md flex items-center gap-1 shadow">
                              <Sparkles className="w-3 h-3" />
                              <span>Ảnh nhỏ</span>
                            </span>
                          )}

                          <span className="hidden sm:inline px-2 py-0.5 rounded text-[10px] font-semibold bg-neutral-800/90 text-neutral-300 backdrop-blur-md">
                            {item.sourceType}
                          </span>
                        </div>

                        {/* Storage Badge */}
                        <div className="hidden sm:block absolute top-2 right-2 z-10">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold backdrop-blur-md ${
                              item.storageMode === "LOCAL_STORAGE"
                                ? "bg-green-600/80 text-white"
                                : "bg-neutral-700/80 text-neutral-300"
                            }`}
                          >
                            {item.storageMode === "LOCAL_STORAGE" ? "LOCAL" : "DIRECT"}
                          </span>
                        </div>

                        {/* Badges thời lượng video & độ phân giải */}
                        <div className="absolute bottom-2 left-2 flex gap-1 z-10 flex-wrap pointer-events-none">
                          {item.type === "VIDEO" && item.duration ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-black/80 text-amber-300 backdrop-blur-md border border-white/20 shadow">
                              ⏱️ {formatDuration(item.duration)}
                            </span>
                          ) : null}
                          {item.width && item.height ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-black/80 text-neutral-300 backdrop-blur-md border border-white/20 shadow">
                              {item.width}×{item.height} ({getQualityTag(item.width, item.height)})
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Metadata & Actions */}
                      <div className="p-3 flex-1 flex flex-col justify-between space-y-2">
                        <div className="space-y-1">
                          <div className="text-xs text-neutral-300 line-clamp-2 leading-relaxed">
                            {renderAdminTextWithLinks(item.title) || (
                              <span className="text-neutral-500 italic">Không có tiêu đề</span>
                            )}
                          </div>

                          {editingTagsId === item.id ? (
                            <div className="space-y-1.5 pt-1">
                              <input
                                type="text"
                                value={editingTagsInput}
                                onChange={(e) => setEditingTagsInput(e.target.value)}
                                placeholder="tag1, tag2, tag3..."
                                className="w-full px-2 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-white focus:outline-none focus:border-blue-500"
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveTags(item.id);
                                  if (e.key === "Escape") setEditingTagsId(null);
                                }}
                                autoFocus
                              />
                              {renderTagSelector(editingTagsInput, setEditingTagsInput)}
                              <div className="flex gap-1.5 justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleSaveTags(item.id)}
                                  disabled={isSavingTags}
                                  className="px-2 py-0.5 rounded bg-green-600 hover:bg-green-500 text-white text-[11px] font-medium flex items-center gap-1"
                                >
                                  {isSavingTags ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Check className="w-3 h-3" />
                                  )}
                                  <span>Lưu tag</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTagsId(null)}
                                  className="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-[11px]"
                                >
                                  Hủy
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1">
                              {item.tags.length > 0 ? (
                                item.tags.map((t: string) => (
                                  <span
                                    key={t}
                                    className="px-1.5 py-0.5 rounded text-[10px] bg-neutral-800 text-neutral-400"
                                  >
                                    #{t}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11px] text-neutral-600 italic">Chưa gắn tag</span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleStartEditTags(item)}
                                title="Chỉnh sửa hoặc thêm tag"
                                className="p-1 rounded hover:bg-neutral-800 text-neutral-400 hover:text-blue-400 transition ml-auto flex items-center gap-1 text-[11px]"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Sửa tag</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-neutral-800 flex items-center justify-between">
                          {item.type === "VIDEO" && (
                            <button
                              type="button"
                              onClick={() => handleToggleRotate(item.id, item.defaultRotate)}
                              title="Xoay 90° mặc định"
                              className="p-1.5 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white transition text-xs flex items-center gap-1"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                              <span>{item.defaultRotate}°</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteMedia(item.id)}
                            title="Xoá media"
                            className="p-1.5 rounded-lg hover:bg-red-500/10 text-neutral-400 hover:text-red-400 transition ml-auto"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Thanh điều hướng phân trang (Pagination) */}
            {mediaTotalPages > 1 && (
              <div className="bg-neutral-900 border border-neutral-800 p-3 sm:p-4 rounded-xl flex flex-wrap items-center justify-between gap-3 mt-6">
                <div className="text-xs text-neutral-400">
                  Hiển thị{" "}
                  <strong className="text-white">
                    {(mediaPage - 1) * mediaLimit + 1} -{" "}
                    {Math.min(mediaPage * mediaLimit, mediaTotal)}
                  </strong>{" "}
                  trên tổng số <strong className="text-white">{mediaTotal}</strong> bài
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Trang đầu */}
                  <button
                    type="button"
                    onClick={() => {
                      setMediaPage(1);
                      loadMediaList(1, searchTag, listFormatFilter, mediaLimit);
                    }}
                    disabled={mediaPage <= 1 || loadingList}
                    title="Về trang đầu"
                    className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-300 transition"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>

                  {/* Trang trước */}
                  <button
                    type="button"
                    onClick={() => {
                      const prevPage = Math.max(1, mediaPage - 1);
                      setMediaPage(prevPage);
                      loadMediaList(prevPage, searchTag, listFormatFilter, mediaLimit);
                    }}
                    disabled={mediaPage <= 1 || loadingList}
                    title="Trang trước"
                    className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-300 transition flex items-center gap-1 text-xs"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">Trước</span>
                  </button>

                  {/* Các số trang xung quanh */}
                  <div className="flex items-center gap-1">
                    {Array.from({ length: mediaTotalPages }, (_, i) => i + 1)
                      .filter((p) => {
                        if (mediaTotalPages <= 7) return true;
                        if (p === 1 || p === mediaTotalPages) return true;
                        return Math.abs(p - mediaPage) <= 2;
                      })
                      .map((p, idx, arr) => {
                        const prev = arr[idx - 1];
                        const showEllipsis = prev && p - prev > 1;

                        return (
                          <div key={p} className="flex items-center">
                            {showEllipsis && (
                              <span className="px-1 text-xs text-neutral-600">...</span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setMediaPage(p);
                                loadMediaList(p, searchTag, listFormatFilter, mediaLimit);
                              }}
                              disabled={loadingList}
                              className={`w-8 h-8 rounded-lg text-xs font-semibold transition ${
                                mediaPage === p
                                  ? "bg-blue-600 text-white shadow-md shadow-blue-600/30 font-bold"
                                  : "bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700"
                              }`}
                            >
                              {p}
                            </button>
                          </div>
                        );
                      })}
                  </div>

                  {/* Trang sau */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextPage = Math.min(mediaTotalPages, mediaPage + 1);
                      setMediaPage(nextPage);
                      loadMediaList(nextPage, searchTag, listFormatFilter, mediaLimit);
                    }}
                    disabled={mediaPage >= mediaTotalPages || loadingList}
                    title="Trang sau"
                    className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-300 transition flex items-center gap-1 text-xs"
                  >
                    <span className="hidden sm:inline">Sau</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  {/* Trang cuối */}
                  <button
                    type="button"
                    onClick={() => {
                      setMediaPage(mediaTotalPages);
                      loadMediaList(mediaTotalPages, searchTag, listFormatFilter, mediaLimit);
                    }}
                    disabled={mediaPage >= mediaTotalPages || loadingList}
                    title="Tới trang cuối"
                    className="p-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 disabled:hover:bg-neutral-800 text-neutral-300 transition"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Modal Gán nhãn hàng loạt (Bottom sheet trên Mobile, Dialog trên Desktop) */}
            {showBulkTagModal && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
                <div className="bg-neutral-900 border-t sm:border border-neutral-700 rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[88dvh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30">
                        <Tag className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-base text-white">Gán / Gỡ nhãn hàng loạt</h3>
                        <p className="text-xs text-neutral-400">
                          Áp dụng cho <strong className="text-blue-400">{selectedMediaIds.length}</strong>{" "}
                          media đã chọn
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowBulkTagModal(false)}
                      className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-1.5">
                        Nhập các nhãn (tags), cách nhau bởi dấu phẩy
                      </label>
                      <input
                        type="text"
                        placeholder="anime, cosplay, sexy, 4k..."
                        value={bulkTagInput}
                        onChange={(e) => setBulkTagInput(e.target.value)}
                        className="w-full px-4 py-2.5 bg-neutral-800 border border-neutral-700 rounded-xl text-white text-sm focus:outline-none focus:border-blue-500 transition"
                        autoFocus
                      />
                      {renderTagSelector(bulkTagInput, setBulkTagInput)}
                    </div>

                    {/* Lựa chọn chế độ gán nhãn */}
                    <div className="pt-2">
                      <label className="block text-xs font-semibold text-neutral-400 uppercase tracking-wider mb-2">
                        Phương thức áp dụng
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <label
                          className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition ${
                            bulkTagMode === "ADD"
                              ? "bg-blue-600/10 border-blue-500/50 text-white"
                              : "bg-neutral-800/60 border-neutral-700/60 text-neutral-400 hover:bg-neutral-800"
                          }`}
                        >
                          <input
                            type="radio"
                            name="bulkTagMode"
                            checked={bulkTagMode === "ADD"}
                            onChange={() => setBulkTagMode("ADD")}
                            className="mt-0.5 text-blue-600"
                          />
                          <div>
                            <span className="block text-xs font-bold text-white">
                              Bổ sung thêm
                            </span>
                            <span className="text-[11px] leading-tight text-neutral-400">
                              Giữ tag cũ và thêm các tag đã chọn.
                            </span>
                          </div>
                        </label>

                        <label
                          className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition ${
                            bulkTagMode === "REMOVE"
                              ? "bg-rose-600/10 border-rose-500/50 text-white"
                              : "bg-neutral-800/60 border-neutral-700/60 text-neutral-400 hover:bg-neutral-800"
                          }`}
                        >
                          <input
                            type="radio"
                            name="bulkTagMode"
                            checked={bulkTagMode === "REMOVE"}
                            onChange={() => setBulkTagMode("REMOVE")}
                            className="mt-0.5 text-rose-500"
                          />
                          <div>
                            <span className="block text-xs font-bold text-rose-300">
                              Gỡ các nhãn chọn
                            </span>
                            <span className="text-[11px] leading-tight text-neutral-400">
                              Chỉ gỡ 1–N tag đã chọn, giữ nguyên tag khác.
                            </span>
                          </div>
                        </label>

                        <label
                          className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition ${
                            bulkTagMode === "REPLACE"
                              ? "bg-amber-600/10 border-amber-500/50 text-white"
                              : "bg-neutral-800/60 border-neutral-700/60 text-neutral-400 hover:bg-neutral-800"
                          }`}
                        >
                          <input
                            type="radio"
                            name="bulkTagMode"
                            checked={bulkTagMode === "REPLACE"}
                            onChange={() => setBulkTagMode("REPLACE")}
                            className="mt-0.5 text-amber-500"
                          />
                          <div>
                            <span className="block text-xs font-bold text-amber-300">
                              Thay thế toàn bộ
                            </span>
                            <span className="text-[11px] leading-tight text-neutral-400">
                              Xóa hết tag cũ và chỉ lưu các tag mới.
                            </span>
                          </div>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Footer buttons */}
                  <div className="pt-3 border-t border-neutral-800 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowBulkTagModal(false)}
                      disabled={isBulkTagging}
                      className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-300 font-medium transition"
                    >
                      Hủy bỏ
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkAssignTags}
                      disabled={isBulkTagging}
                      className={`px-4 py-2 rounded-xl disabled:opacity-50 text-xs text-white font-semibold transition flex items-center gap-1.5 shadow-lg ${
                        bulkTagMode === "REMOVE"
                          ? "bg-rose-600 hover:bg-rose-500 shadow-rose-600/20"
                          : "bg-blue-600 hover:bg-blue-500 shadow-blue-600/20"
                      }`}
                    >
                      {isBulkTagging ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : bulkTagMode === "REMOVE" ? (
                        <Trash2 className="w-4 h-4" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>{bulkTagMode === "REMOVE" ? "Xác nhận gỡ nhãn" : "Xác nhận gán nhãn"}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Chuẩn thao tác ngón cái >= 48px) */}
      <nav
        aria-label="Điều hướng quản trị"
        className="sm:hidden shrink-0 border-t border-white/10 bg-neutral-950/95 backdrop-blur-xl px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 z-30"
      >
        {[
          { id: "link" as const, label: "Link", icon: LinkIcon },
          { id: "web_images" as const, label: "Cào Web", icon: Layers },
          { id: "upload" as const, label: "Tải lên", icon: Upload },
          { id: "list" as const, label: "Thư viện", icon: List, badge: mediaTotal },
          { id: "users" as const, label: "Quyền", icon: Users },
        ].map(({ id, label, icon: Icon, badge }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`relative min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isActive
                  ? "bg-white/[0.1] text-white font-semibold"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${isActive ? "text-blue-400" : ""}`} />
                {typeof badge === "number" && badge > 0 && (
                  <span className="absolute -top-1.5 -right-3 px-1 min-w-[16px] h-[16px] rounded-full bg-blue-600 text-[9px] font-bold text-white flex items-center justify-center leading-none">
                    {badge > 999 ? "999+" : badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] leading-tight tracking-tight">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
