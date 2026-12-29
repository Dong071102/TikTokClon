import { NextRequest } from "next/server";
import { execFile } from "child_process";
import { prisma } from "@/lib/prisma";
import { extractTubeMediaFromText } from "@/lib/tubeExtractor";
import { extractViet69Video } from "@/lib/webScraper";
import { extractTikTokMedia } from "@/lib/extractor";

const CURL_BIN = process.platform === "win32" ? "curl.exe" : "curl";

function fetchViaCurl(
  targetUrl: string,
  headers: Record<string, string>
): Promise<{ status: number; contentType: string; contentRange?: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    if (!/^https?:\/\//i.test(targetUrl)) {
      return reject(new Error("Invalid URL protocol"));
    }
    const args = ["-sS", "-L", "-D", "-", "--max-time", "20"];
    for (const [k, v] of Object.entries(headers)) {
      if (v) args.push("-H", `${k}: ${v}`);
    }
    args.push(targetUrl);

    execFile(
      CURL_BIN,
      args,
      { encoding: "buffer", maxBuffer: 50 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return reject(err);
        const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
        // Tách phần header cuối cùng (trường hợp có redirect 301/302) và body
        const sep = Buffer.from("\r\n\r\n");
        let headerEnd = -1;
        let searchFrom = 0;
        while (true) {
          const idx = buf.indexOf(sep, searchFrom);
          if (idx === -1) break;
          const nextStartsHttp = buf.slice(idx + 4, idx + 9).toString("ascii") === "HTTP/";
          headerEnd = idx;
          if (!nextStartsHttp) break;
          searchFrom = idx + 4;
        }
        if (headerEnd === -1) {
          return resolve({ status: 200, contentType: "application/octet-stream", body: buf });
        }

        const headerText = buf.slice(0, headerEnd).toString("utf8");
        const headerBlocks = headerText.split(/\r\n\r\n/);
        const lastBlock = headerBlocks[headerBlocks.length - 1] || "";
        const headerLines = lastBlock.split(/\r\n/);
        const statusMatch = headerLines[0]?.match(/HTTP\/\S+\s+(\d{3})/);
        const status = statusMatch ? parseInt(statusMatch[1], 10) : 200;

        let contentType = "application/octet-stream";
        let contentRange: string | undefined;
        for (const line of headerLines.slice(1)) {
          const colon = line.indexOf(":");
          if (colon === -1) continue;
          const name = line.slice(0, colon).trim().toLowerCase();
          const val = line.slice(colon + 1).trim();
          if (name === "content-type") contentType = val;
          if (name === "content-range") contentRange = val;
        }

        resolve({
          status,
          contentType,
          contentRange,
          body: buf.slice(headerEnd + 4),
        });
      }
    );
  });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
    },
  });
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get("url");
  if (!url) {
    return new Response("Missing url parameter", { status: 400 });
  }

  try {
    const range = request.headers.get("range");
    const reqHeaders: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    };
    if (range) {
      reqHeaders["Range"] = range;
    }

    const refParam = request.nextUrl.searchParams.get("ref");
    try {
      const parsedUrl = new URL(url);
      if (refParam) {
        reqHeaders["Referer"] = refParam;
        try {
          reqHeaders["Origin"] = new URL(refParam).origin;
        } catch {}
      } else if (parsedUrl.hostname.includes("twimg.com") || parsedUrl.hostname.includes("twitter.com")) {
        reqHeaders["Referer"] = "https://x.com/";
        reqHeaders["Origin"] = "https://x.com";
      } else if (parsedUrl.hostname.includes("phncdn.com") || parsedUrl.hostname.includes("pornhub.com")) {
        reqHeaders["Referer"] = "https://www.pornhub.com/";
        reqHeaders["Origin"] = "https://www.pornhub.com";
      } else if (parsedUrl.hostname.includes("rdtcdn.com") || parsedUrl.hostname.includes("redtube.com")) {
        reqHeaders["Referer"] = "https://www.redtube.com/";
        reqHeaders["Origin"] = "https://www.redtube.com";
      } else if (parsedUrl.hostname.includes("ypncdn.com") || parsedUrl.hostname.includes("youporn.com")) {
        reqHeaders["Referer"] = "https://www.youporn.com/";
        reqHeaders["Origin"] = "https://www.youporn.com";
      } else if (parsedUrl.hostname.includes("cd-vs.com")) {
        reqHeaders["Referer"] = "https://emb.cd-vs.com/";
        reqHeaders["Origin"] = "https://emb.cd-vs.com";
      } else if (parsedUrl.hostname.includes("knit.bid")) {
        reqHeaders["Referer"] = "https://xx.knit.bid/";
        reqHeaders["Origin"] = "https://xx.knit.bid";
      } else {
        reqHeaders["Referer"] = parsedUrl.origin + "/";
      }
    } catch {
      // Ignore URL parsing errors
    }

    let activeUrl = url;
    const isTubeCdn =
      activeUrl.includes("phncdn.com") ||
      activeUrl.includes("pornhub.com") ||
      activeUrl.includes("rdtcdn.com") ||
      activeUrl.includes("ypncdn.com");
    const isCdVsCdn = activeUrl.includes("cd-vs.com");
    const isTikTokCdn = activeUrl.includes("tiktokcdn");
    const isMirrorSaveCdn = /^https?:\/\/(?:cdn\.anh\.moe|zpi\.cx)\//i.test(activeUrl);

    const upstream: {
      status: number;
      contentType: string;
      contentRange: string | null;
      acceptRanges: string;
      contentLength: string | null;
      bodyBuffer: Buffer | null;
      responseStream: ReadableStream<Uint8Array> | null;
    } = {
      status: 200,
      contentType: "video/mp4",
      contentRange: null,
      acceptRanges: "bytes",
      contentLength: null,
      bodyBuffer: null,
      responseStream: null,
    };

    const loadUpstream = async (target: string) => {
      if (isTubeCdn || isCdVsCdn) {
        try {
          const cRes = await fetchViaCurl(target, reqHeaders);
          upstream.status = cRes.status;
          upstream.contentType = cRes.contentType || "video/mp4";
          upstream.contentRange = cRes.contentRange || null;
          upstream.contentLength = String(cRes.body.length);
          upstream.bodyBuffer = cRes.body;
          upstream.responseStream = null;
          return;
        } catch (curlErr) {
          console.warn("[PROXY_CURL_FALLBACK_TO_FETCH]", curlErr);
        }
      }

      const response = await fetch(target, {
        headers: reqHeaders,
        redirect: "follow",
      });
      upstream.status = response.status;
      upstream.contentType = response.headers.get("content-type") || "video/mp4";
      upstream.contentRange = response.headers.get("content-range");
      upstream.acceptRanges = response.headers.get("accept-ranges") || "bytes";
      upstream.contentLength = response.headers.get("content-length");
      upstream.bodyBuffer = null;
      upstream.responseStream = response.body;
    };

    await loadUpstream(activeUrl);

    // Tự động làm mới link khi CDN cũ trả về 403/410 (Pornhub/RedTube/YouPorn, cd-vs.com/viet69, TikTok CDN, và mirror cdn.anh.moe/zpi.cx -> cdn.save.moe)
    if ((upstream.status === 410 || upstream.status === 403) && (isTubeCdn || isCdVsCdn || isTikTokCdn || isMirrorSaveCdn)) {
      try {
        if (isMirrorSaveCdn) {
          const mirrorUrl = activeUrl.replace(
            /^https?:\/\/(?:cdn\.anh\.moe|zpi\.cx)\//i,
            "https://cdn.save.moe/"
          );
          activeUrl = mirrorUrl;
          await loadUpstream(activeUrl);
        } else {
          const mediaRecord = await prisma.mediaItem.findFirst({
            where: { mediaUrl: activeUrl },
            select: { id: true, sourceUrl: true },
          });
          if (mediaRecord?.sourceUrl) {
            let refreshedUrl: string | null = null;
            if (isTikTokCdn) {
              const tt = await extractTikTokMedia(mediaRecord.sourceUrl);
              refreshedUrl = tt?.mediaUrl || null;
            } else {
              const pageRes = await fetch(mediaRecord.sourceUrl, {
                headers: {
                  "User-Agent": reqHeaders["User-Agent"],
                  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                  Cookie: "accessAgeDisclaimerPH=1",
                },
                redirect: "follow",
                signal: AbortSignal.timeout(12000),
              });
              if (pageRes.ok) {
                const pageHtml = await pageRes.text();
                const refreshed = isCdVsCdn
                  ? await extractViet69Video(new URL(mediaRecord.sourceUrl), pageHtml)
                  : extractTubeMediaFromText(pageHtml);
                refreshedUrl = refreshed?.videoUrl || null;
              }
            }
            if (refreshedUrl) {
              activeUrl = refreshedUrl;
              prisma.mediaItem
                .update({
                  where: { id: mediaRecord.id },
                  data: { mediaUrl: activeUrl },
                })
                .catch(() => {});
              await loadUpstream(activeUrl);
            }
          }
        }
      } catch (refreshErr) {
        console.warn("[PROXY_TUBE_REFRESH_WARN]", refreshErr);
      }
    }

    let contentType = upstream.contentType;

    // Xử lý đặc biệt cho file playlist HLS (.m3u8):
    // Viết lại toàn bộ URI phân đoạn (kể cả tương đối và tuyệt đối) để chạy qua proxy,
    // giải quyết triệt để lỗi 404 cho phân đoạn tương đối và vượt qua rào cản CORS của CDN
    const isM3u8 =
      activeUrl.includes(".m3u8") ||
      contentType.includes("mpegurl") ||
      contentType.includes("application/x-mpegurl");

    if (isM3u8) {
      const text = upstream.bodyBuffer
        ? upstream.bodyBuffer.toString("utf8")
        : upstream.responseStream
        ? await new Response(upstream.responseStream).text()
        : "";
      const lines = text.split("\n");
      const refQuery = refParam ? `&ref=${encodeURIComponent(refParam)}` : "";
      const rewritten = lines
        .map((line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return line;

          // Dòng comment hoặc thẻ HLS
          if (trimmed.startsWith("#")) {
            // Viết lại URI trong EXT-X-KEY hoặc EXT-X-MAP
            if (trimmed.includes('URI="')) {
              return trimmed.replace(/URI="([^"]+)"/g, (_: string, uri: string) => {
                try {
                  const absolute = new URL(uri, activeUrl).toString();
                  return `URI="/api/proxy?url=${encodeURIComponent(absolute)}${refQuery}&_v=2"`;
                } catch {
                  return `URI="${uri}"`;
                }
              });
            }
            return line;
          }

          // Dòng chứa URL phân đoạn (.ts / .png / .m4s) hoặc playlist con
          try {
            const absolute = new URL(trimmed, activeUrl).toString();
            return `/api/proxy?url=${encodeURIComponent(absolute)}${refQuery}&_v=2`;
          } catch {
            return line;
          }
        })
        .join("\n");

      return new Response(rewritten, {
        status: upstream.status,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "Range, Content-Range, Content-Type",
          "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Accept-Ranges": "bytes",
        },
      });
    }

    // Nếu là phân đoạn video TS bị ngụy trang thành .png, .jpg (chuẩn các web phim sex/streaming)
    if (
      activeUrl.includes(".ts") ||
      /\b(?:IMG_.*_|file-|seg-|chunk-)\d+\.(?:png|jpg|bin)\b/i.test(activeUrl) ||
      (Boolean(range) && activeUrl.includes(".png")) ||
      (contentType.startsWith("image/") &&
        activeUrl.includes(".png") &&
        (activeUrl.includes("cdn-") || activeUrl.includes("_vid.") || activeUrl.includes("cd-vs.com")))
    ) {
      contentType = "video/mp2t";
    }

    const outHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
      "Cache-Control": "public, max-age=604800, stale-while-revalidate=86400",
      "Accept-Ranges": upstream.acceptRanges,
    };

    if (upstream.contentRange) {
      outHeaders["Content-Range"] = upstream.contentRange;
    }
    if (upstream.contentLength) {
      outHeaders["Content-Length"] = upstream.contentLength;
    }

    return new Response(upstream.bodyBuffer ? new Uint8Array(upstream.bodyBuffer) : upstream.responseStream, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err: any) {
    console.error("[PROXY_ERROR]", err);
    return new Response("Error proxying media", { status: 500 });
  }
}
