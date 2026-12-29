import crypto from "crypto";
import sharp from "sharp";
import { extractTubeMediaFromText } from "./tubeExtractor";
import { extractTwitterMedia, extractTikTokMedia } from "./extractor";

const scrapedImgSizeCache = new Map<string, { width: number; height: number } | null>();

// Kiểm tra nhanh kích thước ảnh qua 48KB đầu tiên (Range GET) để tự động loại ảnh nhỏ (<400px) ngay khi cào
async function probeScrapedImageSize(url: string): Promise<{ width: number; height: number } | null> {
  if (scrapedImgSizeCache.has(url)) return scrapedImgSizeCache.get(url) ?? null;
  if (!/^https?:\/\//i.test(url)) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    let origin = "";
    try {
      origin = new URL(url).origin;
    } catch {}
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Range: "bytes=0-49151",
        ...(origin ? { Referer: origin + "/" } : {}),
      },
    });
    if (!res.ok && res.status !== 206) {
      clearTimeout(timer);
      return null;
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    if (reader) {
      while (totalBytes < 65536) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          totalBytes += value.length;
        }
      }
      reader.cancel().catch(() => {});
    }
    clearTimeout(timer);
    ctrl.abort();

    const meta = await sharp(Buffer.concat(chunks)).metadata();
    if (meta.width && meta.height) {
      const dims = { width: meta.width, height: meta.height };
      scrapedImgSizeCache.set(url, dims);
      return dims;
    }
  } catch {
    clearTimeout(timer);
  }
  return null;
}

export interface ScrapedMediaItem {
  id: string;
  url: string;
  type: "IMAGE" | "VIDEO";
  sourceUrl: string;
  pageTitle?: string;
  thumbnailUrl?: string;
}

export interface ScrapedPageSummary {
  url: string;
  title: string;
  imageCount: number;
  videoCount: number;
  error?: string;
}

export interface ScrapedWebResult {
  pages: ScrapedPageSummary[];
  items: ScrapedMediaItem[];
  images: string[]; // Danh sách URL ảnh (tương thích ngược)
  videos: string[]; // Danh sách URL video
  title: string;
  totalImages: number;
  totalVideos: number;
  totalFound: number;
}

export interface ScrapeProgressInfo {
  stage: "init" | "discovering" | "scraping" | "completed";
  current: number;
  total: number;
  percent: number;
  currentUrl?: string;
  foundImages: number;
  foundVideos: number;
  message?: string;
}

export interface ScrapeMultipleOptions {
  deepCrawl?: boolean;
  maxDeepPerUrl?: number;
  delayMs?: number;
  concurrency?: number;
  minImagePx?: number;
  prefetchedHtml?: Record<string, string>;
  onProgress?: (progress: ScrapeProgressInfo) => void;
}

// Hàm chuẩn hoá URL và unescape ký tự JSON (ví dụ \/ -> /)
function unescapeString(str: string): string {
  return str
    .replace(/\\\//g, "/")
    .replace(/\\u002F/gi, "/")
    .replace(/&amp;/g, "&");
}

// Cache Token cho LeakGallery để tối ưu tốc độ và không spam request
let cachedLeakGalleryToken: { token: string; expiresAt: number } | null = null;

async function getLeakGalleryAppToken(baseUrl: string): Promise<string | null> {
  const now = Date.now();
  if (cachedLeakGalleryToken && cachedLeakGalleryToken.expiresAt > now) {
    return cachedLeakGalleryToken.token;
  }

  try {
    const res = await fetch(baseUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) return null;
    const html = await res.text();
    const m = html.match(/<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/i);
    if (!m) return null;

    const data = JSON.parse(m[1]);
    const token = data["APP_TOKEN"];
    if (token && typeof token === "string") {
      cachedLeakGalleryToken = { token, expiresAt: now + 8 * 60 * 1000 };
      return token;
    }
  } catch {}
  return null;
}

// Bóc tách chuyên biệt cho LeakGallery (SPA Angular với private API và token)
async function scrapeLeakGallery(
  parsedUrl: URL,
  sourceUrl: string
): Promise<{ title: string; items: ScrapedMediaItem[]; error?: string } | null> {
  try {
    const parts = parsedUrl.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return null;

    const username = parts[0];
    const tab = parts[1] || "Photos";

    // Hỗ trợ cả ?page=, ?offset=, hoặc số trang trong path
    let pageNum = 1;
    if (parsedUrl.searchParams.has("page")) {
      pageNum = parseInt(parsedUrl.searchParams.get("page")!, 10) || 1;
    } else if (parsedUrl.searchParams.has("offset")) {
      const offset = parseInt(parsedUrl.searchParams.get("offset")!, 10) || 0;
      pageNum = Math.floor(offset / 40) + 1;
    } else if (parts[2] && !isNaN(Number(parts[2]))) {
      pageNum = parseInt(parts[2], 10);
    }

    const basePageUrl = `https://leakgallery.com/${username}/${tab}`;
    let medias: any[] = [];
    let pageTitle = `${username} - ${tab} (Trang ${pageNum})`;

    // Nếu là page 1, thử lấy trước từ state HTML ban đầu
    if (pageNum === 1) {
      try {
        const res = await fetch(basePageUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          },
          signal: AbortSignal.timeout(10000),
        });

        if (res.ok) {
          const html = await res.text();
          const m = html.match(/<script id="ng-state" type="application\/json">([\s\S]*?)<\/script>/i);
          if (m) {
            const ngState = JSON.parse(m[1]);
            if (ngState["APP_TOKEN"]) {
              cachedLeakGalleryToken = { token: ngState["APP_TOKEN"], expiresAt: Date.now() + 8 * 60 * 1000 };
            }
            const stateKey = Object.keys(ngState).find(
              (k) => k.startsWith(`httpGet:profile/${username}`) || k.includes(`profile/${username}`)
            );
            if (stateKey && ngState[stateKey] && Array.isArray(ngState[stateKey].medias)) {
              medias = ngState[stateKey].medias;
              if (ngState[stateKey].profile?.seo_name) {
                pageTitle = `${ngState[stateKey].profile.seo_name} (${username}) - ${tab} (Trang 1)`;
              }
            }
          }
        }
      } catch {}
    }

    // Nếu pageNum > 1 hoặc state chưa có, gọi trực tiếp API kèm X-App-Token
    if (pageNum > 1 || medias.length === 0) {
      const appToken = await getLeakGalleryAppToken(basePageUrl);
      if (!appToken) {
        return {
          title: pageTitle,
          items: [],
          error: "Không thể lấy APP_TOKEN bảo mật từ LeakGallery",
        };
      }

      const apiUrl = `https://api.leakgallery.com/profile/${username}/${pageNum}?type=${tab}&sort=MostRecent&fake=true&tag=0`;
      const apiRes = await fetch(apiUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Origin: "https://leakgallery.com",
          Referer: basePageUrl,
          "X-App-Token": appToken,
          Accept: "application/json, text/plain, */*",
        },
        signal: AbortSignal.timeout(12000),
      });

      if (apiRes.ok) {
        const data = await apiRes.json();
        if (Array.isArray(data.medias)) {
          medias = data.medias;
        }
      } else {
        return {
          title: pageTitle,
          items: [],
          error: `API LeakGallery trả về HTTP ${apiRes.status}`,
        };
      }
    }

    const items: ScrapedMediaItem[] = medias.map((m, idx) => {
      const isVideo = Boolean(m.is_video);
      const cdnUrl = `https://cdn.leakgallery.com/${m.file_path}`;
      const thumbUrl = m.thumbnail_path ? `https://cdn.leakgallery.com/${m.thumbnail_path}` : undefined;
      return {
        id: `${isVideo ? "video" : "img"}-${pageNum}-${idx}-${m.id}`,
        url: cdnUrl,
        type: isVideo ? "VIDEO" : "IMAGE",
        sourceUrl,
        pageTitle: m.caption_title || pageTitle,
        thumbnailUrl: thumbUrl,
      };
    });

    return {
      title: pageTitle,
      items,
    };
  } catch (err: any) {
    return {
      title: "LeakGallery",
      items: [],
      error: err.message || "Lỗi tải dữ liệu LeakGallery",
    };
  }
}

// Giải mã luồng HLS từ embed player dạng x.haiten.org/watch?v=<uuid> (AES-256-CTR qua x.mimix.cc)
async function extractHaitenEmbedVideo(
  embedUrl: string,
  fallbackTitle?: string,
  fallbackPoster?: string
): Promise<{ videoUrl: string; title?: string; thumbnailUrl?: string } | null> {
  try {
    const parsedEmbed = new URL(embedUrl);
    const videoId = parsedEmbed.searchParams.get("v")?.trim();
    if (!videoId) return null;

    const streamRes = await fetch(`https://x.mimix.cc/watch/${encodeURIComponent(videoId)}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Origin: parsedEmbed.origin,
        Referer: `${parsedEmbed.origin}/`,
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!streamRes.ok) return null;

    const encrypted = (await streamRes.text()).trim();
    const colonIdx = encrypted.indexOf(":");
    if (colonIdx <= 0) return null;

    const ivHex = encrypted.slice(0, colonIdx);
    const cipherHex = encrypted.slice(colonIdx + 1);
    const key = crypto.createHash("sha256").update(videoId).digest();
    const decipher = crypto.createDecipheriv("aes-256-ctr", key, Buffer.from(ivHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, "hex")),
      decipher.final(),
    ]).toString("utf8");

    const streamData = JSON.parse(decrypted);
    const segmentBase = (streamData.segmentDomains?.[0] || streamData.domain || "").replace(/\/$/, "");
    if (!segmentBase) return null;

    const videoUrl = `${segmentBase}/${videoId}/master.m3u8`;
    return {
      videoUrl,
      title: streamData.title || fallbackTitle,
      thumbnailUrl: streamData.posterUrl || fallbackPoster,
    };
  } catch (err) {
    console.warn("[WEBSCRAPER] Failed to extract haiten embed video:", err);
    return null;
  }
}

// Bóc tách video từ các trang SvelteKit có episode + hasEmbed (vd: hentaiz.taxi/watch/...)
async function extractHentaizEpisodeVideo(
  parsedUrl: URL,
  rawHtml: string,
  fallbackTitle?: string,
  fallbackPoster?: string
): Promise<{ videoUrl: string; title?: string; thumbnailUrl?: string } | null> {
  try {
    const epMatch = rawHtml.match(/episode:\s*\{\s*id:\s*"([^"]+)"/);
    if (!epMatch || !rawHtml.includes("hasEmbed:true")) return null;

    const episodeId = epMatch[1];
    const backdropMatch = rawHtml.match(/backdropImage:\s*\{\s*filePath:\s*"([^"]+)"/);
    const poster =
      fallbackPoster ||
      (backdropMatch?.[1] ? new URL(backdropMatch[1], parsedUrl.origin).href : undefined);

    const payload = Buffer.from(JSON.stringify([{ episodeId: 1 }, episodeId]), "utf8").toString(
      "base64url"
    );
    const remoteUrl = `${parsedUrl.origin}/_app/remote/1edhnia/getEpisodeEmbedUrl?payload=${payload}`;

    const res = await fetch(remoteUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "application/json",
        Referer: parsedUrl.href,
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;

    const rawText = await res.text();
    const unescaped = unescapeString(rawText);
    const embedMatch = unescaped.match(/https?:\/\/[^\s"'\\]+\/watch\?v=[a-zA-Z0-9-]+/);
    if (!embedMatch) return null;

    return await extractHaitenEmbedVideo(embedMatch[0], fallbackTitle, poster);
  } catch (err) {
    console.warn("[WEBSCRAPER] Failed to extract hentaiz episode video:", err);
    return null;
  }
}

// Trích xuất danh sách tập /watch/... từ JSON-LD ItemList trên trang danh mục/thể loại của hentaiz
function extractHentaizListingEntries(
  rawHtml: string,
  origin: string
): Array<{ url: string; name?: string; image?: string }> {
  const entries: Array<{ url: string; name?: string; image?: string }> = [];
  const seen = new Set<string>();
  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = ldRegex.exec(rawHtml)) !== null) {
    try {
      const data = JSON.parse(m[1]);
      const list = Array.isArray(data?.itemListElement) ? data.itemListElement : [];
      for (const el of list) {
        const item = el?.item || el;
        const rawUrl = typeof item?.url === "string" ? item.url : "";
        if (!rawUrl || !rawUrl.includes("/watch/")) continue;
        const fullUrl = new URL(rawUrl, origin).href;
        if (!seen.has(fullUrl)) {
          seen.add(fullUrl);
          entries.push({
            url: fullUrl,
            name: typeof item?.name === "string" ? item.name : undefined,
            image: typeof item?.image === "string" ? item.image : undefined,
          });
        }
      }
    } catch {}
  }
  return entries;
}

// Bóc tách hàng loạt video từ trang thể loại / danh sách của hentaiz (vd: /genres/big-boobs, /studios/...)
async function scrapeHentaizListingPage(
  parsedUrl: URL,
  rawHtml: string,
  pageTitle: string
): Promise<{ title: string; items: ScrapedMediaItem[] } | null> {
  if (!parsedUrl.hostname.includes("hentaiz.")) return null;
  if (rawHtml.includes("hasEmbed:true")) return null;

  const entries = extractHentaizListingEntries(rawHtml, parsedUrl.origin);
  if (entries.length === 0) return null;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  const targets = entries.slice(0, 24);
  const items: ScrapedMediaItem[] = [];
  const batchSize = 4;

  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (entry) => {
        const res = await fetch(entry.url, {
          headers: { "User-Agent": ua },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) return null;
        const dHtml = await res.text();
        const extracted = await extractHentaizEpisodeVideo(
          new URL(entry.url),
          dHtml,
          entry.name,
          entry.image
        );
        if (!extracted) return null;
        return { entry, extracted };
      })
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        const { entry, extracted } = r.value;
        items.push({
          id: `video-hz-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
          url: extracted.videoUrl,
          type: "VIDEO",
          sourceUrl: entry.url,
          pageTitle: extracted.title || entry.name || pageTitle,
          thumbnailUrl: extracted.thumbnailUrl || entry.image,
        });
      }
    }
  }

  return { title: pageTitle || "HentaiZ", items };
}

// Cache session CSRF + Cookie cho các site dùng /api/security/context + /api/playback/start (vd: play.zpic.org)
const zpicSessionCache = new Map<
  string,
  { csrf: string; modeVersion: number; cookie: string; expiresAt: number }
>();

async function getZpicSession(origin: string) {
  const now = Date.now();
  const cached = zpicSessionCache.get(origin);
  if (cached && cached.expiresAt > now) return cached;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  const ctxRes = await fetch(`${origin}/api/security/context`, {
    headers: { "User-Agent": ua, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!ctxRes.ok) return null;

  const setCookies = ctxRes.headers.getSetCookie
    ? ctxRes.headers.getSetCookie()
    : [ctxRes.headers.get("set-cookie")].filter(Boolean) as string[];
  let cookie = setCookies.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  const ctxJson = await ctxRes.json();
  if (ctxJson?.status !== "success" || !ctxJson?.data?.csrf_token) return null;

  let csrf = String(ctxJson.data.csrf_token);
  let modeVersion = Number(ctxJson.data.mode_version ?? 1);

  // Tự động bật NSFW mode để cào được cả video bị khóa NSFW (nếu có)
  if (!ctxJson.data.nsfw_enabled) {
    try {
      const nsfwRes = await fetch(`${origin}/api/nsfw/toggle`, {
        method: "POST",
        headers: {
          "User-Agent": ua,
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
          Cookie: cookie,
          Origin: origin,
          Referer: `${origin}/`,
        },
        body: JSON.stringify({
          enabled: true,
          confirmed: true,
          expected_mode_version: modeVersion,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (nsfwRes.ok) {
        const nsfwCookies = nsfwRes.headers.getSetCookie
          ? nsfwRes.headers.getSetCookie()
          : [nsfwRes.headers.get("set-cookie")].filter(Boolean) as string[];
        if (nsfwCookies.length > 0) {
          const map = new Map<string, string>();
          for (const part of [...cookie.split(";"), ...nsfwCookies.map((c) => c.split(";")[0])]) {
            const [k, v] = part.trim().split("=");
            if (k) map.set(k.trim(), v ? v.trim() : "");
          }
          cookie = Array.from(map.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join("; ");
        }
        const nsfwJson = await nsfwRes.json();
        if (typeof nsfwJson?.data?.mode_version === "number") {
          modeVersion = nsfwJson.data.mode_version;
        }
        if (nsfwJson?.data?.csrf_token) {
          csrf = String(nsfwJson.data.csrf_token);
        }
      }
    } catch {}
  }

  const session = { csrf, modeVersion, cookie, expiresAt: now + 5 * 60 * 1000 };
  zpicSessionCache.set(origin, session);
  return session;
}

async function extractZpicVideoFromPage(
  parsedUrl: URL,
  rawHtml: string,
  fallbackTitle?: string,
  fallbackPoster?: string
): Promise<{ videoUrl: string; title?: string; thumbnailUrl?: string } | null> {
  const vidMatch = rawHtml.match(/data-video-id="([^"]+)"/i);
  if (!vidMatch) return null;

  const videoId = vidMatch[1];
  const session = await getZpicSession(parsedUrl.origin);
  if (!session) return null;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  const playRes = await fetch(`${parsedUrl.origin}/api/playback/start`, {
    method: "POST",
    headers: {
      "User-Agent": ua,
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-CSRF-Token": session.csrf,
      Cookie: session.cookie,
      Origin: parsedUrl.origin,
      Referer: parsedUrl.href,
    },
    body: JSON.stringify({
      video_id: videoId,
      request_id: crypto.randomUUID(),
      expected_mode_version: session.modeVersion,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!playRes.ok) {
    // Xóa cache session nếu token hết hạn
    zpicSessionCache.delete(parsedUrl.origin);
    return null;
  }

  const playJson = await playRes.json();
  const sources = playJson?.data?.sources;
  if (!Array.isArray(sources) || sources.length === 0 || !sources[0]?.url) return null;

  const h1Match = rawHtml.match(/<h1[^>]*class="[^"]*video-title[^"]*"[^>]*>([^<]+)<\/h1>/i);
  return {
    videoUrl: String(sources[0].url),
    title: h1Match?.[1]?.trim() || fallbackTitle,
    thumbnailUrl: playJson?.data?.poster_url || fallbackPoster,
  };
}

// Bóc tách danh sách video từ trang listing của zpic.org (vd: https://play.zpic.org/?page=2)
async function scrapeZpicListingPage(
  parsedUrl: URL,
  rawHtml: string,
  pageTitle: string
): Promise<{ title: string; items: ScrapedMediaItem[] } | null> {
  if (!parsedUrl.hostname.includes("zpic.org")) return null;
  if (rawHtml.includes("data-video-id=")) return null;

  const linkRegex = /href="(\/[a-zA-Z0-9_-]{3,16})"/g;
  const slugs = new Set<string>();
  let m;
  while ((m = linkRegex.exec(rawHtml)) !== null) {
    const slug = m[1];
    // Video slug của zpic chứa ít nhất 1 chữ hoa hoặc chữ số (loại trừ /random, /login, /about...)
    if (/[A-Z0-9]/.test(slug)) {
      slugs.add(slug);
    }
  }

  if (slugs.size === 0) return null;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
  const detailUrls = Array.from(slugs)
    .slice(0, 24)
    .map((s) => `${parsedUrl.origin}${s}`);

  // Khởi tạo session 1 lần trước khi quét song song các video
  await getZpicSession(parsedUrl.origin);

  const items: ScrapedMediaItem[] = [];
  const batchSize = 4;
  for (let i = 0; i < detailUrls.length; i += batchSize) {
    const batch = detailUrls.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (dUrl) => {
        const res = await fetch(dUrl, {
          headers: { "User-Agent": ua },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) return null;
        const dHtml = await res.text();
        const extracted = await extractZpicVideoFromPage(new URL(dUrl), dHtml);
        if (!extracted) return null;
        return { dUrl, extracted };
      })
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        const { dUrl, extracted } = r.value;
        items.push({
          id: `video-zpic-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
          url: extracted.videoUrl,
          type: "VIDEO",
          sourceUrl: dUrl,
          pageTitle: extracted.title || pageTitle,
          thumbnailUrl: extracted.thumbnailUrl,
        });
      }
    }
  }

  return { title: pageTitle || "zpic.org", items };
}

// Bóc tách toàn bộ video chất lượng cao của 1 trang model / pornstar / channel / user trên Pornhub
async function scrapePornhubProfileVideos(
  parsedUrl: URL,
  rawHtml: string,
  pageTitle: string
): Promise<{ title: string; items: ScrapedMediaItem[] } | null> {
  if (!parsedUrl.hostname.includes("pornhub.com")) return null;
  if (!/^\/(?:model|pornstar|channels|users)\/[^/]+/i.test(parsedUrl.pathname)) return null;

  // Ưu tiên lấy đúng khối danh sách video của model (tránh lẫn video đề xuất/sidebar)
  const ulMatch = rawHtml.match(
    /<ul[^>]*id="(?:mostRecentVideosSection|moreData|claimedVideosSection|uploadedVideosSection|pornstarsVideoSection|showAllChanelVideos)"[^>]*>([\s\S]*?)<\/ul>/i
  );
  const scope = ulMatch ? ulMatch[1] : rawHtml;

  const keyMatches = scope.match(/view_video\.php\?viewkey=[a-zA-Z0-9]+/g) || [];
  const uniquePaths = Array.from(new Set(keyMatches));
  if (uniquePaths.length === 0) return null;

  const videoPageUrls = uniquePaths.map((p) => `${parsedUrl.origin}/${p}`);
  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  const items: ScrapedMediaItem[] = [];
  const batchSize = 5;

  for (let i = 0; i < videoPageUrls.length; i += batchSize) {
    const batch = videoPageUrls.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (vPageUrl) => {
        const res = await fetch(vPageUrl, {
          headers: {
            "User-Agent": ua,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            Cookie: "accessAgeDisclaimerPH=1",
          },
          redirect: "follow",
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) return null;
        const vHtml = await res.text();
        const tube = extractTubeMediaFromText(vHtml);
        if (!tube) return null;
        return { vPageUrl, tube };
      })
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        const { vPageUrl, tube } = r.value;
        items.push({
          id: `video-ph-model-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
          url: tube.videoUrl,
          type: "VIDEO",
          sourceUrl: vPageUrl,
          pageTitle: tube.title || pageTitle,
          thumbnailUrl: tube.thumbnailUrl,
        });
      }
    }
  }

  return { title: pageTitle || "Pornhub Model", items };
}

// Giải mã luồng HLS trực tiếp từ embed player dạng emb.cd-vs.com/embed/<uuid>
async function resolveCdVsEmbed(embedUrl: string): Promise<string | null> {
  try {
    const parsedEmbed = new URL(embedUrl);
    const idMatch = parsedEmbed.pathname.match(/\/embed\/([a-zA-Z0-9_-]+)/i);
    if (!idMatch) return null;

    const videoId = idMatch[1];
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
    const triedIds: string[] = [];

    for (let counter = 0; counter < 5; counter++) {
      const apiUrl = `${parsedEmbed.origin}/api/get-video?id=${encodeURIComponent(videoId)}&counter=${counter}&tried_ids=${encodeURIComponent(triedIds.join(","))}`;
      const res = await fetch(apiUrl, {
        headers: {
          "User-Agent": ua,
          Referer: embedUrl,
          Accept: "application/json, */*",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) break;

      const data = await res.json();
      if (data?.server !== undefined && data?.server !== null) {
        triedIds.push(String(data.server));
      }

      // type === 1 là player trực tiếp (HLS .m3u8 / MP4)
      if (data?.type === 1) {
        const candidates: string[] = [];
        if (Array.isArray(data.urls)) candidates.push(...data.urls);
        if (typeof data.url === "string") candidates.push(data.url);
        const direct = candidates.find(
          (u) => typeof u === "string" && u.startsWith("http") && (u.includes(".m3u8") || u.includes(".mp4"))
        );
        if (direct) return direct;
      }

      const total = Number(data?.total) || 1;
      if (counter + 1 >= total) break;
    }
  } catch (err) {
    console.warn("[WEBSCRAPER] Failed to resolve cd-vs embed:", err);
  }
  return null;
}

// Bóc tách video từ trang viet69 (player movieLoader -> POST /get.video.php -> emb.cd-vs.com -> .m3u8)
export async function extractViet69Video(
  parsedUrl: URL,
  rawHtml: string,
  fallbackTitle?: string,
  fallbackPoster?: string
): Promise<{ videoUrl: string; title?: string; thumbnailUrl?: string } | null> {
  if (!rawHtml.includes("movieLoader") || !rawHtml.includes("data-movie=")) return null;

  // Thu thập danh sách server (movieLoader chính + các nút .video2-btn dự phòng)
  const servers: Array<{ movieId: string; type: string }> = [];
  const seen = new Set<string>();
  const addServer = (movieId: string, type: string) => {
    const key = `${movieId}:${type}`;
    if (movieId && !seen.has(key)) {
      seen.add(key);
      servers.push({ movieId, type: type || "25" });
    }
  };

  const loaderMatch = rawHtml.match(
    /class=["'][^"']*movieLoader[^"']*["'][^>]*data-movie=["']([^"']+)["'](?:[^>]*data-type=["']([^"']+)["'])?/i
  );
  if (loaderMatch?.[1]) {
    addServer(loaderMatch[1], loaderMatch[2] || "25");
  }

  const btnRegex =
    /<button[^>]*class=["'][^"']*video2-btn[^"']*["'][^>]*>/gi;
  let btnTag;
  while ((btnTag = btnRegex.exec(rawHtml)) !== null) {
    const tag = btnTag[0];
    const vid = tag.match(/data-video=["']([^"']+)["']/i)?.[1];
    const tp = tag.match(/data-type=["']([^"']+)["']/i)?.[1] || "25";
    if (vid) addServer(vid, tp);
  }

  if (servers.length === 0) return null;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

  for (const srv of servers) {
    try {
      const endpoint = srv.type === "10" ? "/get.xvideo.php" : "/get.video.php";
      const res = await fetch(`${parsedUrl.origin}${endpoint}`, {
        method: "POST",
        headers: {
          "User-Agent": ua,
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Referer: parsedUrl.href,
          Origin: parsedUrl.origin,
          "X-Requested-With": "XMLHttpRequest",
        },
        body: `movie_id=${encodeURIComponent(srv.movieId)}&type=${encodeURIComponent(srv.type)}&index=1`,
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;

      const html = await res.text();
      // Kiểm tra trực tiếp link .m3u8 / .mp4 nếu server trả về luôn
      const directMatch = html.match(/https?:\/\/[^\s"'<>\\]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?/i);
      if (directMatch?.[0]) {
        return {
          videoUrl: unescapeString(directMatch[0]),
          title: fallbackTitle,
          thumbnailUrl: fallbackPoster,
        };
      }

      const iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
      if (iframeMatch?.[1]) {
        const iframeUrl = new URL(iframeMatch[1], parsedUrl.origin).href;
        const resolved = await resolveCdVsEmbed(iframeUrl);
        if (resolved) {
          return {
            videoUrl: resolved,
            title: fallbackTitle,
            thumbnailUrl: fallbackPoster,
          };
        }
      }
    } catch {
      // Thử server tiếp theo
    }
  }

  return null;
}

// Bóc tách hàng loạt video từ trang danh sách / chuyên mục / phân trang của viet69
async function scrapeViet69ListingPage(
  parsedUrl: URL,
  rawHtml: string,
  pageTitle: string
): Promise<{ title: string; items: ScrapedMediaItem[] } | null> {
  if (!parsedUrl.hostname.includes("viet69")) return null;
  if (rawHtml.includes("movieLoader") && rawHtml.includes("data-movie=")) return null;

  const linkRegex =
    /<h2[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>\s*<a[^>]*href=["']([^"']+)["']/gi;
  const detailUrls: string[] = [];
  const seen = new Set<string>();
  let m;
  while ((m = linkRegex.exec(rawHtml)) !== null) {
    try {
      const fullUrl = new URL(m[1], parsedUrl.origin).href;
      if (fullUrl !== parsedUrl.href && !seen.has(fullUrl)) {
        seen.add(fullUrl);
        detailUrls.push(fullUrl);
      }
    } catch {}
  }

  if (detailUrls.length === 0) return null;

  const ua =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  const targets = detailUrls.slice(0, 30);
  const items: ScrapedMediaItem[] = [];
  const batchSize = 4;

  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (dUrl) => {
        const res = await fetch(dUrl, {
          headers: { "User-Agent": ua },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) return null;
        const dHtml = await res.text();
        const tMatch = dHtml.match(/<title[^>]*>([^<]+)<\/title>/i);
        const dTitle = tMatch?.[1]?.trim() || pageTitle;
        const ogImg =
          dHtml.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          dHtml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
        const extracted = await extractViet69Video(new URL(dUrl), dHtml, dTitle, ogImg);
        if (!extracted) return null;
        return { dUrl, extracted };
      })
    );

    for (const r of settled) {
      if (r.status === "fulfilled" && r.value) {
        const { dUrl, extracted } = r.value;
        items.push({
          id: `video-v69-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
          url: extracted.videoUrl,
          type: "VIDEO",
          sourceUrl: dUrl,
          pageTitle: extracted.title || pageTitle,
          thumbnailUrl: extracted.thumbnailUrl,
        });
      }
    }
  }

  return { title: pageTitle || "Viet69", items };
}

// Bóc tách media từ 1 URL trang web đơn lẻ
export async function scrapeSingleWebUrl(
  targetUrl: string,
  prefetchedHtml?: Record<string, string>
): Promise<{
  title: string;
  items: ScrapedMediaItem[];
  error?: string;
}> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl.trim());
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error("Chỉ hỗ trợ giao thức HTTP hoặc HTTPS");
    }
  } catch {
    return {
      title: "",
      items: [],
      error: "Đường dẫn URL không hợp lệ",
    };
  }

  // 0. Xử lý chuyên biệt cho các trang SPA bảo mật như leakgallery.com
  if (parsedUrl.hostname.includes("leakgallery.com")) {
    const leakResult = await scrapeLeakGallery(parsedUrl, targetUrl);
    if (leakResult) return leakResult;
  }

  // 0.1 Xử lý chuyên biệt cho X / Twitter (SPA chặn fetch HTML trực tiếp)
  if (/(?:^|\.)(?:twitter|x)\.com$/i.test(parsedUrl.hostname)) {
    const extracted = await extractTwitterMedia(parsedUrl.href);
    const mediaList = extracted?.allMedia?.length
      ? extracted.allMedia
      : extracted
      ? [{ type: extracted.type, mediaUrl: extracted.mediaUrl, thumbnailUrl: extracted.thumbnailUrl }]
      : [];

    if (mediaList.length > 0) {
      const pageTitle = extracted?.title || "X / Twitter";
      return {
        title: pageTitle,
        items: mediaList.map((m, idx) => ({
          id: `${m.type === "VIDEO" ? "video" : "img"}-x-${idx}-${Math.random().toString(36).substring(2, 7)}`,
          url: m.mediaUrl,
          type: m.type,
          sourceUrl: parsedUrl.href,
          pageTitle,
          thumbnailUrl: m.thumbnailUrl,
        })),
      };
    }

    return {
      title: "X / Twitter",
      items: [],
      error: "Không tìm thấy ảnh/video từ bài đăng X/Twitter này (link cần có dạng /username/status/ID và ở chế độ công khai).",
    };
  }

  // 0.2 Xử lý chuyên biệt cho TikTok
  if (/(?:^|\.)tiktok\.com$/i.test(parsedUrl.hostname)) {
    const extracted = await extractTikTokMedia(parsedUrl.href);
    if (extracted) {
      const pageTitle = extracted.title || "TikTok";
      return {
        title: pageTitle,
        items: [
          {
            id: `video-tt-0-${Math.random().toString(36).substring(2, 7)}`,
            url: extracted.mediaUrl,
            type: extracted.type,
            sourceUrl: parsedUrl.href,
            pageTitle,
            thumbnailUrl: extracted.thumbnailUrl,
          },
        ],
      };
    }

    return {
      title: "TikTok",
      items: [],
      error: "Không thể trích xuất video từ đường dẫn TikTok này.",
    };
  }

  // 0.3 Xử lý trực tiếp link embed player x.haiten.org/watch?v=...
  if (parsedUrl.hostname.includes("haiten.org") && parsedUrl.searchParams.has("v")) {
    const haitenVideo = await extractHaitenEmbedVideo(parsedUrl.href);
    if (haitenVideo) {
      const pageTitle = haitenVideo.title || "Video Stream";
      return {
        title: pageTitle,
        items: [
          {
            id: `video-ht-0-${Math.random().toString(36).substring(2, 7)}`,
            url: haitenVideo.videoUrl,
            type: "VIDEO",
            sourceUrl: parsedUrl.href,
            pageTitle,
            thumbnailUrl: haitenVideo.thumbnailUrl,
          },
        ],
      };
    }
  }

  try {
    const cachedHtml = prefetchedHtml?.[parsedUrl.href] || prefetchedHtml?.[targetUrl.trim()];
    let rawHtml = "";

    if (typeof cachedHtml === "string" && cachedHtml.length > 0) {
      rawHtml = cachedHtml;
    } else {
      const fetchHeaders: Record<string, string> = {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,video/*,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
      };
      if (parsedUrl.hostname.includes("pornhub.com")) {
        fetchHeaders["Cookie"] = "accessAgeDisclaimerPH=1";
      }

      const response = await fetch(parsedUrl.href, {
        headers: fetchHeaders,
        redirect: "follow",
        signal: AbortSignal.timeout(15000), // Timeout 15 giây mỗi trang
      });

      if (!response.ok) {
        return {
          title: "",
          items: [],
          error: `HTTP ${response.status}: ${response.statusText}`,
        };
      }

      rawHtml = await response.text();
    }
    const html = unescapeString(rawHtml);

    // 1. Trích xuất Tiêu đề trang web
    let title = "";
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      title = titleMatch[1].trim();
    } else {
      const ogTitleMatch = html.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
      );
      if (ogTitleMatch && ogTitleMatch[1]) {
        title = ogTitleMatch[1].trim();
      }
    }

    // 1.1 Tìm thumbnail chính của trang (og:image) làm poster dự phòng cho video
    let defaultPoster: string | undefined = undefined;
    const ogImgMatch = html.match(
      /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["'][^>]+content=["']([^"']+)["']/i
    ) || html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["']/i
    );
    if (ogImgMatch && ogImgMatch[1]) {
      defaultPoster = ogImgMatch[1].trim();
    }

    const imageCandidates = new Set<string>();
    const videoCandidates = new Map<string, string | undefined>(); // videoUrl -> poster/thumbnailUrl

    // 1.2 Trích xuất VIDEO chuyên sâu từ flashvars / mediaDefinitions (Pornhub, YouPorn, RedTube, v.v.)
    // Trả về duy nhất luồng chất lượng cao nhất của video chính, không quét nhầm hàng trăm clip preview .webm của video đề xuất
    const tubeMedia = extractTubeMediaFromText(rawHtml) || extractTubeMediaFromText(html);
    if (tubeMedia) {
      const finalTitle = tubeMedia.title || title || parsedUrl.href;
      const finalPoster = tubeMedia.thumbnailUrl || defaultPoster;
      return {
        title: finalTitle,
        items: [
          {
            id: `video-tube-0-${Math.random().toString(36).substring(2, 7)}`,
            url: tubeMedia.videoUrl,
            type: "VIDEO",
            sourceUrl: parsedUrl.href,
            pageTitle: finalTitle,
            thumbnailUrl: finalPoster,
          },
        ],
      };
    }

    // 1.2.1 Nếu là trang danh sách video của Model / Pornstar / Channel trên Pornhub -> lấy toàn bộ video chất lượng cao của model đó
    if (
      parsedUrl.hostname.includes("pornhub.com") &&
      /^\/(?:model|pornstar|channels|users)\/[^/]+/i.test(parsedUrl.pathname)
    ) {
      const modelResult = await scrapePornhubProfileVideos(parsedUrl, rawHtml, title);
      if (modelResult && modelResult.items.length > 0) {
        return modelResult;
      }
    }

    // 1.3 Trích xuất VIDEO từ SvelteKit remote embed (vd: hentaiz.taxi/watch/...)
    if (rawHtml.includes("hasEmbed:true")) {
      const hentaizVideo = await extractHentaizEpisodeVideo(
        parsedUrl,
        rawHtml,
        title,
        defaultPoster
      );
      if (hentaizVideo) {
        const finalTitle = hentaizVideo.title || title || parsedUrl.href;
        const finalPoster = hentaizVideo.thumbnailUrl || defaultPoster;
        return {
          title: finalTitle,
          items: [
            {
              id: `video-hz-0-${Math.random().toString(36).substring(2, 7)}`,
              url: hentaizVideo.videoUrl,
              type: "VIDEO",
              sourceUrl: parsedUrl.href,
              pageTitle: finalTitle,
              thumbnailUrl: finalPoster,
            },
          ],
        };
      }
    } else if (parsedUrl.hostname.includes("hentaiz.")) {
      const hzListing = await scrapeHentaizListingPage(parsedUrl, rawHtml, title);
      if (hzListing && hzListing.items.length > 0) {
        return hzListing;
      }
    }

    // 1.4 Trích xuất VIDEO từ trang zpic.org (cả trang danh sách ?page=2 lẫn trang video đơn lẻ)
    if (rawHtml.includes("data-video-id=")) {
      const zpicVideo = await extractZpicVideoFromPage(parsedUrl, rawHtml, title, defaultPoster);
      if (zpicVideo) {
        const finalTitle = zpicVideo.title || title || parsedUrl.href;
        const finalPoster = zpicVideo.thumbnailUrl || defaultPoster;
        return {
          title: finalTitle,
          items: [
            {
              id: `video-zpic-0-${Math.random().toString(36).substring(2, 7)}`,
              url: zpicVideo.videoUrl,
              type: "VIDEO",
              sourceUrl: parsedUrl.href,
              pageTitle: finalTitle,
              thumbnailUrl: finalPoster,
            },
          ],
        };
      }
    } else if (parsedUrl.hostname.includes("zpic.org")) {
      const zpicListing = await scrapeZpicListingPage(parsedUrl, rawHtml, title);
      if (zpicListing && zpicListing.items.length > 0) {
        return zpicListing;
      }
    }

    // 1.5 Trích xuất VIDEO từ trang viet69 (cả bài video đơn lẻ lẫn trang danh sách/chuyên mục)
    if (rawHtml.includes("movieLoader") && rawHtml.includes("data-movie=")) {
      const v69Video = await extractViet69Video(parsedUrl, rawHtml, title, defaultPoster);
      if (v69Video) {
        const finalTitle = v69Video.title || title || parsedUrl.href;
        const finalPoster = v69Video.thumbnailUrl || defaultPoster;
        return {
          title: finalTitle,
          items: [
            {
              id: `video-v69-0-${Math.random().toString(36).substring(2, 7)}`,
              url: v69Video.videoUrl,
              type: "VIDEO",
              sourceUrl: parsedUrl.href,
              pageTitle: finalTitle,
              thumbnailUrl: finalPoster,
            },
          ],
        };
      }
    } else if (parsedUrl.hostname.includes("viet69")) {
      const v69Listing = await scrapeViet69ListingPage(parsedUrl, rawHtml, title);
      if (v69Listing && v69Listing.items.length > 0) {
        return v69Listing;
      }
    }

    // 2. Trích xuất VIDEO: OpenGraph & Twitter Card video
    const ogVideoRegex =
      /<meta[^>]+(?:property|name)=["'](?:og:video|og:video:url|og:video:secure_url|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi;
    let vMatch;
    while ((vMatch = ogVideoRegex.exec(html)) !== null) {
      if (vMatch[1]) videoCandidates.set(vMatch[1].trim(), undefined);
    }
    const ogVideoRevRegex =
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:video|og:video:url|og:video:secure_url|twitter:player:stream)["']/gi;
    let vRevMatch;
    while ((vRevMatch = ogVideoRevRegex.exec(html)) !== null) {
      if (vRevMatch[1]) videoCandidates.set(vRevMatch[1].trim(), undefined);
    }

    // 3. Trích xuất VIDEO: Thẻ <video> và <source>
    const videoTagRegex = /<video\s+[^>]*>([\s\S]*?)<\/video>|<video\s+[^>]*\/?>/gi;
    let videoBlockMatch;
    while ((videoBlockMatch = videoTagRegex.exec(html)) !== null) {
      const videoTag = videoBlockMatch[0];
      // Tìm poster nếu có
      const posterMatch = videoTag.match(/poster=["']([^"']+)["']/i);
      const poster = posterMatch ? posterMatch[1].trim() : undefined;

      // Tìm src trong thẻ video
      const srcMatch = videoTag.match(
        /(?:src|data-src|data-url|data-original)=["']([^"']+)["']/i
      );
      if (srcMatch && srcMatch[1]) {
        videoCandidates.set(srcMatch[1].trim(), poster);
      }

      // Tìm <source src="..."> bên trong <video>
      const sourceRegex = /<source\s+[^>]*src=["']([^"']+)["'][^>]*>/gi;
      let sMatch;
      while ((sMatch = sourceRegex.exec(videoTag)) !== null) {
        if (sMatch[1]) {
          videoCandidates.set(sMatch[1].trim(), poster);
        }
      }
    }

    // 4. Trích xuất VIDEO: Thẻ <a href="..."> liên kết trực tiếp tới file video
    const aVideoRegex =
      /<a\s+[^>]*href=["']([^"']+\.(?:mp4|webm|mov|m4v|m3u8)(?:\?[^"']*)?)["']/gi;
    let aVMatch;
    while ((aVMatch = aVideoRegex.exec(html)) !== null) {
      if (aVMatch[1]) videoCandidates.set(aVMatch[1].trim(), undefined);
    }

    // 5. Trích xuất VIDEO: Quét regex các URL video nhúng trong script/JSON
    const embeddedVideoRegex =
      /https?:\/\/[^\s"'<>\\]+?\.(?:mp4|webm|m4v|m3u8)(?:\?[^\s"'<>\\]*)?/gi;
    let embVMatch;
    while ((embVMatch = embeddedVideoRegex.exec(html)) !== null) {
      if (embVMatch[0]) videoCandidates.set(embVMatch[0].trim(), undefined);
    }

    // 5.5. Trích xuất VIDEO từ IFRAME Embed Player (Rất phổ biến ở các trang video nhúng bảo mật)
    const iframeUrls = new Set<string>();

    // 5.5.1 Thẻ <meta itemprop="embedURL" content="...">
    const embedUrlMetaRegex =
      /<meta[^>]+(?:itemprop|property|name)=["'](?:embedURL|embedUrl|twitter:player)["'][^>]+content=["']([^"']+)["']/gi;
    let euMatch;
    while ((euMatch = embedUrlMetaRegex.exec(html)) !== null) {
      if (euMatch[1]) iframeUrls.add(euMatch[1].trim());
    }

    // 5.5.2 Thẻ <iframe src="..." data-src="..."> (Hỗ trợ lazy-loading iframe)
    const iframeTagRegex = /<iframe\s+[^>]*>/gi;
    const iframeTags = html.match(iframeTagRegex) || [];
    for (const tag of iframeTags) {
      // Quét tất cả các thuộc tính chứa URL trong iframe (không bỏ sót lazy-load)
      const attrRegex = /(?:src|data-src|data-lazy-src|data-original|data-url)=["']([^"']+)["']/gi;
      let aMatch;
      while ((aMatch = attrRegex.exec(tag)) !== null) {
        const u = aMatch[1].trim();
        if (
          u &&
          !u.startsWith("about:") &&
          !u.startsWith("javascript:") &&
          (u.startsWith("http://") || u.startsWith("https://") || u.startsWith("//") || u.startsWith("/"))
        ) {
          iframeUrls.add(u);
        }
      }
    }

    // Đào sâu vào từng iframe embed player nếu chưa tìm thấy video chính từ flashvars
    if (!tubeMedia) {
      for (const rawIframeUrl of Array.from(iframeUrls)) {
        try {
          let fullIframeUrl = rawIframeUrl;
          if (fullIframeUrl.startsWith("//")) {
            fullIframeUrl = `${parsedUrl.protocol}${fullIframeUrl}`;
          } else if (fullIframeUrl.startsWith("/")) {
            fullIframeUrl = `${parsedUrl.origin}${fullIframeUrl}`;
          }

          const iframeRes = await fetch(fullIframeUrl, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
              Referer: parsedUrl.href,
            },
            signal: AbortSignal.timeout(8000),
          });

          if (iframeRes.ok) {
            const iframeHtml = await iframeRes.text();

            // 1. Tìm video file trong JWPlayer setup: file: "https://...m3u8"
            const jwFileRegex = /(?:file|source|src)\s*:\s*["']([^"']+\.(?:mp4|webm|m3u8)(?:\?[^"']*)?)["']/gi;
            let jwMatch;
            while ((jwMatch = jwFileRegex.exec(iframeHtml)) !== null) {
              if (jwMatch[1]) videoCandidates.set(jwMatch[1].trim(), defaultPoster);
            }

            // 2. Quét regex các link .m3u8 hoặc .mp4 nhúng trong mã script của iframe
            const vidRegex =
              /https?:\/\/[^\s"'<>\\]+?\.(?:mp4|webm|m4v|m3u8)(?:\?[^\s"'<>\\]*)?/gi;
            let mMatch;
            while ((mMatch = vidRegex.exec(iframeHtml)) !== null) {
              if (mMatch[0]) videoCandidates.set(mMatch[0].trim(), defaultPoster);
            }
          }
        } catch (iframeErr) {
          // Bỏ qua nếu iframe không truy cập được
        }
      }
    }

    // 6. Trích xuất ẢNH: OpenGraph & Twitter Card images
    const metaRegex =
      /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image|twitter:image:src)["'][^>]+content=["']([^"']+)["']/gi;
    let metaMatch;
    while ((metaMatch = metaRegex.exec(html)) !== null) {
      if (metaMatch[1]) imageCandidates.add(metaMatch[1].trim());
    }
    const metaReverseRegex =
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["']/gi;
    let metaRevMatch;
    while ((metaRevMatch = metaReverseRegex.exec(html)) !== null) {
      if (metaRevMatch[1]) imageCandidates.add(metaRevMatch[1].trim());
    }

    // 7. Trích xuất ẢNH: Thẻ <img>
    const imgTagRegex = /<img\s+[^>]*>/gi;
    const imgTags = html.match(imgTagRegex) || [];

    for (const tag of imgTags) {
      const attrRegex =
        /(?:data-original|data-highres|data-zoom-image|data-lazy-src|data-src|data-url|src)=["']([^"']+)["']/gi;
      let attrMatch;
      while ((attrMatch = attrRegex.exec(tag)) !== null) {
        if (attrMatch[1]) {
          imageCandidates.add(attrMatch[1].trim());
        }
      }

      // Thu thập từ srcset (lấy phân giải cao nhất ở cuối)
      const srcsetMatch = tag.match(/srcset=["']([^"']+)["']/i);
      if (srcsetMatch && srcsetMatch[1]) {
        const parts = srcsetMatch[1].split(",");
        const lastPart = parts[parts.length - 1]?.trim().split(/\s+/)[0];
        if (lastPart) imageCandidates.add(lastPart.trim());
      }
    }

    // 8. Trích xuất ẢNH: Thẻ <a href="..."> liên kết file ảnh gốc
    const aImgRegex =
      /<a\s+[^>]*href=["']([^"']+\.(?:jpe?g|png|webp|gif)(?:\?[^"']*)?)["']/gi;
    let aMatch;
    while ((aMatch = aImgRegex.exec(html)) !== null) {
      if (aMatch[1]) imageCandidates.add(aMatch[1].trim());
    }

    const items: ScrapedMediaItem[] = [];
    const seenUrls = new Set<string>();

    // 9. Xử lý & Chuẩn hoá URL Video
    for (const [rawVideoUrl, poster] of videoCandidates.entries()) {
      const trimmed = rawVideoUrl.trim();
      if (!trimmed || trimmed.length < 5) continue;

      let absoluteVideoUrl = "";
      try {
        absoluteVideoUrl = new URL(trimmed, parsedUrl.href).href;
      } catch {
        continue;
      }

      const lower = absoluteVideoUrl.toLowerCase();
      // Bỏ qua tracking, pixel, preview ngắn không hợp lệ
      if (
        lower.includes("analytics") ||
        lower.includes("track.") ||
        lower.includes("beacon")
      ) {
        continue;
      }

      if (!seenUrls.has(absoluteVideoUrl)) {
        seenUrls.add(absoluteVideoUrl);

        let absolutePoster: string | undefined = undefined;
        if (poster) {
          try {
            absolutePoster = new URL(poster, parsedUrl.href).href;
          } catch {}
        }

        items.push({
          id: `video-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
          url: absoluteVideoUrl,
          type: "VIDEO",
          sourceUrl: parsedUrl.href,
          pageTitle: title,
          thumbnailUrl: absolutePoster,
        });
      }
    }

    // 10. Xử lý & Chuẩn hoá URL Ảnh
    for (const raw of imageCandidates) {
      const rawUrl = raw.trim();
      if (!rawUrl || rawUrl.length < 5) continue;

      // Bỏ qua tracking pixel base64 1x1 hoặc svg inline rác
      if (
        rawUrl.startsWith("data:image/svg") ||
        rawUrl.startsWith("data:image/gif;base64,R0lGODlhAQAB")
      ) {
        continue;
      }

      let absoluteUrl = "";
      try {
        absoluteUrl = new URL(rawUrl, parsedUrl.href).href;
      } catch {
        continue;
      }

      const lower = absoluteUrl.toLowerCase();
      if (
        lower.includes("favicon") ||
        lower.includes("/pixel") ||
        lower.includes("analytics") ||
        lower.includes("spacer.gif") ||
        lower.includes("1x1.") ||
        lower.endsWith(".svg") ||
        lower.includes("avatar_default") ||
        lower.includes("track.") ||
        seenUrls.has(absoluteUrl)
      ) {
        continue;
      }

      seenUrls.add(absoluteUrl);
      items.push({
        id: `img-${items.length}-${Math.random().toString(36).substring(2, 7)}`,
        url: absoluteUrl,
        type: "IMAGE",
        sourceUrl: parsedUrl.href,
        pageTitle: title,
      });
    }

    return {
      title,
      items,
    };
  } catch (err: any) {
    return {
      title: "",
      items: [],
      error: err.message || "Lỗi tải trang web",
    };
  }
}

// Trích xuất các liên kết bài viết chi tiết từ trang danh mục / danh sách (Loại bỏ 100% link quảng cáo & menu điều hướng)
export function extractInternalDetailLinks(html: string, baseUrl: string): string[] {
  let parsedBase: URL;
  try {
    parsedBase = new URL(baseUrl);
  } catch {
    return [];
  }

  // Loại bỏ các khối thanh điều hướng header/nav để không quét nhầm link danh mục trên cùng của trang
  const contentOnlyHtml = html
    .replace(/<header\b[\s\S]*?<\/header>/gi, "")
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, "")
    .replace(/<div\s+[^>]*(?:navbar|header-nav|menu-top|navigation)[^>]*>[\s\S]*?<\/div>/gi, "");

  // Quét cả thẻ <a>, <div>, <article>, <li> có chứa href, data-href, data-url theo đúng thứ tự DOM
  const aRegex = /<(?:a|div|article|li)\s+[^>]*(?:href|data-href|data-url)=["']([^"']+)["'][^>]*>/gi;
  const detailUrls = new Set<string>();
  let match;

  while ((match = aRegex.exec(contentOnlyHtml)) !== null) {
    const raw = match[1].trim();
    if (
      !raw ||
      raw.startsWith("#") ||
      raw.startsWith("javascript:") ||
      raw.startsWith("mailto:") ||
      raw.startsWith("tel:")
    ) {
      continue;
    }

    try {
      const u = new URL(raw, parsedBase.href);
      // Chỉ lấy link cùng domain (loại bỏ 100% link quảng cáo, redirect ngoài)
      if (u.hostname !== parsedBase.hostname) continue;

      const path = u.pathname.toLowerCase();

      // Bỏ qua file tĩnh
      if (path.match(/\.(css|js|json|xml|ico|svg|png|jpe?g|webp|gif|woff2?|ttf|map)$/i)) {
        continue;
      }

      // Bỏ qua trang hệ thống tĩnh, đăng nhập, điều khoản
      if (
        path === "/" ||
        path === "/login" ||
        path === "/register" ||
        path.startsWith("/wp-admin") ||
        path.startsWith("/wp-login") ||
        path.startsWith("/category/") ||
        path.startsWith("/chuyen-muc/") ||
        path.startsWith("/the-loai/") ||
        path.startsWith("/tag/") ||
        path.startsWith("/tags/") ||
        path.startsWith("/author/") ||
        path.startsWith("/search/") ||
        path.includes("/cart") ||
        path.includes("/checkout") ||
        path.includes("/privacy-policy") ||
        path.includes("/terms") ||
        path.includes("/contact") ||
        path.includes("/about-us")
      ) {
        continue;
      }

      // Bỏ qua link phân trang thuần túy của chính danh mục đang xem (ví dụ /page/2/ hoặc ?page=2)
      const isPurePagination =
        /^\/page\/\d+\/?$/.test(path) ||
        (path === parsedBase.pathname && u.searchParams.has("page"));

      if (isPurePagination) {
        continue;
      }

      // Nhận diện link bài viết chi tiết / video item:
      // 1. Kết thúc bằng số ID bài viết: /\d{2,}\/?$/ (như /.../53440/)
      // 2. Chứa từ khóa bài viết/video theo cấu trúc subpath: /video/, /clip/, /watch/, /album/, /post/, /detail/
      // 3. Có đuôi file bài viết: .html, .htm, .php với tên bài
      // 4. Có query bài viết/video: ?v=, ?id=, ?viewkey=
      // 5. Đường dẫn có từ 2 cấp trở lên chứa số ID
      const hasId = /\/\d{2,}\/?$/.test(path);
      const hasVideoSubpath = /\/(?:video|clip|watch|post|detail|film|album)\/[^\/]+/i.test(path);
      const hasPostExt = /\/[a-z0-9_-]+\.(?:html?|php)$/i.test(path);
      const hasVideoQuery =
        u.searchParams.has("v") || u.searchParams.has("id") || u.searchParams.has("viewkey");

      const slugParts = path.split("/").filter(Boolean);
      const isMultiSegmentPost = slugParts.length >= 2 && /\d+/.test(path);
      // Hỗ trợ bài viết WordPress gắn rel="bookmark" (tránh bắt nhầm link chuyên mục dạng /may-bay-ba-gia/)
      const isWordPressPost = /\brel=["']bookmark["']/i.test(match[0]);

      const isPost =
        hasId || hasVideoSubpath || hasPostExt || hasVideoQuery || isMultiSegmentPost || isWordPressPost;

      if (isPost && u.href !== parsedBase.href) {
        detailUrls.add(u.href);
      }
    } catch {
      // bỏ qua URL lỗi
    }
  }

  // Bổ sung link bài viết/tập phim từ JSON-LD ItemList (vd: các trang SvelteKit như hentaiz.taxi/genres/...)
  for (const entry of extractHentaizListingEntries(html, parsedBase.origin)) {
    if (entry.url !== parsedBase.href) {
      detailUrls.add(entry.url);
    }
  }

  return Array.from(detailUrls);
}

// Hàm sleep giúp tạo độ trễ giữa các request cào (chống quá tải & tránh bị máy chủ đích chặn bot)
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Bóc tách media từ nhiều URL cùng lúc (Multi-page Web Scraper có kiểm soát tốc độ & chống chặn)
export async function scrapeMultipleWebUrls(
  targetUrls: string[],
  options?: ScrapeMultipleOptions
): Promise<ScrapedWebResult> {
  // Lọc danh sách URL hợp lệ và loại bỏ trùng lặp URL đầu vào
  const cleanUrls = Array.from(
    new Set(
      targetUrls
        .map((u) => u.trim())
        .filter((u) => u.length > 5 && (u.startsWith("http://") || u.startsWith("https://")))
    )
  );

  if (cleanUrls.length === 0) {
    throw new Error("Không tìm thấy đường dẫn URL hợp lệ nào để quét");
  }

  const deepCrawl = Boolean(options?.deepCrawl);
  const maxDeepPerUrl = options?.maxDeepPerUrl || 20;
  // Cấu hình kiểm soát tốc độ cào (Rate-limiting / Throttle)
  const delayMs = typeof options?.delayMs === "number" ? options.delayMs : 1000;
  const concurrency = Math.max(1, typeof options?.concurrency === "number" ? options.concurrency : 2);

  // Danh sách các URL thực tế sẽ quét (bảo đảm thứ tự hiển thị chuẩn của trang web)
  let finalUrlsToScrape: string[] = [];
  let detectedPageTitle = "";

  if (deepCrawl) {
    for (let cIdx = 0; cIdx < cleanUrls.length; cIdx++) {
      const url = cleanUrls[cIdx];

      options?.onProgress?.({
        stage: "discovering",
        current: cIdx + 1,
        total: cleanUrls.length,
        percent: Math.min(20, Math.round(((cIdx + 1) / cleanUrls.length) * 20)),
        currentUrl: url,
        foundImages: 0,
        foundVideos: 0,
        message: `Đang tìm liên kết bài viết từ danh mục (${cIdx + 1}/${cleanUrls.length})...`,
      });

      // Nếu có nhiều trang danh mục, nghỉ nhẹ giữa các trang để tránh bị phát hiện spam
      if (cIdx > 0 && delayMs > 0) {
        await sleep(Math.min(delayMs, 800));
      }

      try {
        let parsedU: URL;
        try {
          parsedU = new URL(url);
        } catch {
          finalUrlsToScrape.push(url);
          continue;
        }

        // Bỏ qua bước dò link HTML cho X/Twitter, TikTok, zpic.org và trang model/profile Pornhub (đã xử lý trực tiếp)
        if (
          /(?:^|\.)(?:twitter|x|tiktok|zpic)\.(?:com|org)$/i.test(parsedU.hostname) ||
          (parsedU.hostname.includes("pornhub.com") &&
            /^\/(?:model|pornstar|channels|users)\/[^/]+/i.test(parsedU.pathname))
        ) {
          if (!finalUrlsToScrape.includes(url)) {
            finalUrlsToScrape.push(url);
          }
          continue;
        }

        // Hỗ trợ đặc biệt cho LeakGallery: tự động sinh các trang API ngầm (?page=1, ?page=2...)
        if (parsedU.hostname.includes("leakgallery.com")) {
          const totalPages = Math.max(1, Math.min(8, Math.ceil(maxDeepPerUrl / 20)));
          for (let p = 1; p <= totalPages; p++) {
            const sep = url.includes("?") ? "&" : "?";
            const pUrl = url.includes("page=") || url.includes("offset=") ? url : `${url}${sep}page=${p}`;
            if (!finalUrlsToScrape.includes(pUrl)) {
              finalUrlsToScrape.push(pUrl);
            }
            if (url.includes("page=") || url.includes("offset=")) break;
          }
          continue;
        }

        const res = await fetch(url, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(10000),
        });

        if (res.ok) {
          const html = await res.text();

          // Lấy tiêu đề trang danh mục làm fallback
          const tMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
          if (tMatch && tMatch[1] && !detectedPageTitle) {
            detectedPageTitle = tMatch[1].trim();
          }

          const detailLinks = extractInternalDetailLinks(html, url);

          // Kiểm tra xem chính URL này có phải là 1 bài viết chi tiết chứa video player hay không
          // (Ví dụ user dán trực tiếp link bài viết vào và bật cào sâu)
          const hasDirectMedia =
            /<(?:video\b)/i.test(html) ||
            /<meta[^>]+(?:property|name)=["'](?:og:video|twitter:player:stream)["']/i.test(html) ||
            /itemprop=["'](?:embedURL|embedUrl)["']/i.test(html) ||
            (html.includes("movieLoader") && html.includes("data-movie=")) ||
            /\/\d{3,}\/?$/.test(new URL(url).pathname);

          // Nếu chính trang này có video, luôn đưa chính nó vào vị trí đầu tiên
          if (hasDirectMedia) {
            if (!finalUrlsToScrape.includes(url)) {
              finalUrlsToScrape.push(url);
            }
          }

          if (detailLinks.length > 0) {
            // Lấy các bài viết chi tiết con theo đúng thứ tự DOM (bài đầu tiên trên web sẽ đứng đầu)
            const sliced = detailLinks.slice(0, maxDeepPerUrl);
            for (const dUrl of sliced) {
              if (!finalUrlsToScrape.includes(dUrl)) {
                finalUrlsToScrape.push(dUrl);
              }
            }
          } else if (!finalUrlsToScrape.includes(url)) {
            finalUrlsToScrape.push(url);
          }
        } else {
          if (!finalUrlsToScrape.includes(url)) {
            finalUrlsToScrape.push(url);
          }
        }
      } catch {
        if (!finalUrlsToScrape.includes(url)) {
          finalUrlsToScrape.push(url);
        }
      }
    }
  } else {
    finalUrlsToScrape = cleanUrls;
  }

  options?.onProgress?.({
    stage: "scraping",
    current: 0,
    total: finalUrlsToScrape.length,
    percent: deepCrawl ? 20 : 5,
    currentUrl: finalUrlsToScrape[0] || "",
    foundImages: 0,
    foundVideos: 0,
    message: `Đã chuẩn bị ${finalUrlsToScrape.length} trang cần cào. Bắt đầu xử lý...`,
  });

  // Quét theo từng đợt (chunks) có kiểm soát số luồng đồng thời và khoảng nghỉ (delay) chống chặn
  const results: PromiseSettledResult<{
    title: string;
    items: ScrapedMediaItem[];
    error?: string;
  }>[] = [];

  let processedCount = 0;
  let cumulativeImages = 0;
  let cumulativeVideos = 0;

  for (let i = 0; i < finalUrlsToScrape.length; i += concurrency) {
    const chunk = finalUrlsToScrape.slice(i, i + concurrency);
    const chunkResults = await Promise.allSettled(
      chunk.map((url) => scrapeSingleWebUrl(url, options?.prefetchedHtml))
    );
    results.push(...chunkResults);

    for (const res of chunkResults) {
      if (res.status === "fulfilled" && res.value?.items) {
        for (const item of res.value.items) {
          if (item.type === "IMAGE") cumulativeImages++;
          if (item.type === "VIDEO") cumulativeVideos++;
        }
      }
    }
    processedCount = Math.min(finalUrlsToScrape.length, processedCount + chunk.length);

    const basePercent = deepCrawl ? 20 : 5;
    const remainingPercent = 100 - basePercent - 5;
    const currentPercent = Math.min(
      95,
      Math.round(basePercent + (processedCount / finalUrlsToScrape.length) * remainingPercent)
    );

    options?.onProgress?.({
      stage: "scraping",
      current: processedCount,
      total: finalUrlsToScrape.length,
      percent: currentPercent,
      currentUrl: chunk[chunk.length - 1],
      foundImages: cumulativeImages,
      foundVideos: cumulativeVideos,
      message: `Đang quét trang ${processedCount}/${finalUrlsToScrape.length}... (${cumulativeImages} ảnh, ${cumulativeVideos} video)`,
    });

    // Nếu còn các link tiếp theo và có đặt độ trễ thì tạm nghỉ để server không chặn
    if (i + concurrency < finalUrlsToScrape.length && delayMs > 0) {
      const jitter = Math.floor(Math.random() * 200); // Thêm độ ngẫu nhiên tự nhiên
      await sleep(delayMs + jitter);
    }
  }

  const pages: ScrapedPageSummary[] = [];
  const allItems: ScrapedMediaItem[] = [];
  const seenMediaUrls = new Set<string>();

  let mainTitle = detectedPageTitle;

  // LƯỢT QUÉT QUA TOÀN BỘ finalUrlsToScrape (KHÔNG BỎ SÓT BẤT KỲ BÀI VIẾT NÀO)
  finalUrlsToScrape.forEach((url, idx) => {
    const res = results[idx];
    if (res.status === "fulfilled") {
      const pageData = res.value;
      if (!mainTitle && pageData.title) {
        mainTitle = pageData.title;
      }

      let pageImageCount = 0;
      let pageVideoCount = 0;

      for (const item of pageData.items) {
        if (!seenMediaUrls.has(item.url)) {
          seenMediaUrls.add(item.url);
          allItems.push(item);
          if (item.type === "IMAGE") pageImageCount++;
          if (item.type === "VIDEO") pageVideoCount++;
        }
      }

      pages.push({
        url,
        title: pageData.title || url,
        imageCount: pageImageCount,
        videoCount: pageVideoCount,
        error: pageData.error,
      });
    } else {
      pages.push({
        url,
        title: url,
        imageCount: 0,
        videoCount: 0,
        error: res.reason?.message || "Lỗi kết nối",
      });
    }
  });

  // Tự động lọc bỏ các hình ảnh nhỏ (chiều rộng HOẶC chiều cao < minImagePx) ngay trên server
  const minImagePx = typeof options?.minImagePx === "number" ? Math.max(0, options.minImagePx) : 400;
  const imageItemsToCheck = minImagePx > 0 ? allItems.filter((m) => m.type === "IMAGE") : [];
  const smallImageUrls = new Set<string>();
  if (imageItemsToCheck.length > 0) {
    options?.onProgress?.({
      stage: "scraping",
      current: finalUrlsToScrape.length,
      total: finalUrlsToScrape.length,
      percent: 96,
      foundImages: imageItemsToCheck.length,
      foundVideos: allItems.length - imageItemsToCheck.length,
      message: `Đang tự động lọc bỏ ảnh nhỏ (<${minImagePx}px) trong ${imageItemsToCheck.length} ảnh...`,
    });

    const probeConcurrency = 24;
    let cursorIdx = 0;
    const workers = Array.from(
      { length: Math.min(probeConcurrency, imageItemsToCheck.length) },
      async () => {
        while (cursorIdx < imageItemsToCheck.length) {
          const item = imageItemsToCheck[cursorIdx++];
          const dims = await probeScrapedImageSize(item.url);
          if (dims && (dims.width < minImagePx || dims.height < minImagePx)) {
            smallImageUrls.add(item.url);
          }
        }
      }
    );
    await Promise.all(workers);
  }

  const filteredItems =
    smallImageUrls.size > 0
      ? allItems.filter((m) => !(m.type === "IMAGE" && smallImageUrls.has(m.url)))
      : allItems;

  const images = filteredItems.filter((m) => m.type === "IMAGE").map((m) => m.url);
  const videos = filteredItems.filter((m) => m.type === "VIDEO").map((m) => m.url);

  options?.onProgress?.({
    stage: "completed",
    current: finalUrlsToScrape.length,
    total: finalUrlsToScrape.length,
    percent: 100,
    currentUrl: finalUrlsToScrape[finalUrlsToScrape.length - 1],
    foundImages: images.length,
    foundVideos: videos.length,
    message:
      smallImageUrls.size > 0
        ? `Hoàn tất! Tìm thấy ${images.length} ảnh lớn và ${videos.length} video (đã tự động bỏ ${smallImageUrls.size} ảnh nhỏ <${minImagePx}px).`
        : `Hoàn tất! Tìm thấy ${images.length} hình ảnh và ${videos.length} video.`,
  });

  return {
    pages,
    items: filteredItems,
    images,
    videos,
    title: mainTitle,
    totalImages: images.length,
    totalVideos: videos.length,
    totalFound: filteredItems.length,
  };
}

// Hàm tương thích ngược với API cũ
export async function scrapeImagesFromWebUrl(targetUrl: string) {
  const result = await scrapeMultipleWebUrls([targetUrl]);
  return {
    title: result.title,
    images: result.images,
    videos: result.videos,
    items: result.items,
    pages: result.pages,
    totalFound: result.totalFound,
  };
}
