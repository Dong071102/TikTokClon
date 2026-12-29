import { NextResponse } from "next/server";
import { getCurrentAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { downloadMediaLocally } from "@/lib/downloader";
import { extractMediaFromUrl } from "@/lib/extractor";
import fs from "fs";

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-token",
    },
  });
}

export async function GET(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const rawLimit = searchParams.get("limit");
  const limit = rawLimit === "all" ? 1000 : Math.max(1, parseInt(rawLimit || "24", 10));
  const tag = searchParams.get("tags") || searchParams.get("tag");
  const tagMode = (searchParams.get("tagMode") || "OR").toUpperCase() === "AND" ? "AND" : "OR";
  const title = searchParams.get("title")?.trim() || searchParams.get("q")?.trim();
  const format = searchParams.get("format") || searchParams.get("type"); // "ALL" | "IMAGE" | "GALLERY" | "VIDEO" | "SMALL_IMAGE"

  const skip = (page - 1) * limit;

  const baseWhere: any = {};
  if (tag) {
    const tagSlugs = Array.from(
      new Set(
        tag
          .split(",")
          .map((t) => t.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-"))
          .filter(Boolean)
      )
    );
    if (tagSlugs.length === 1) {
      baseWhere.tags = {
        some: {
          tag: {
            slug: tagSlugs[0],
          },
        },
      };
    } else if (tagSlugs.length > 1) {
      if (tagMode === "AND") {
        baseWhere.AND = tagSlugs.map((slug) => ({
          tags: {
            some: {
              tag: { slug },
            },
          },
        }));
      } else {
        baseWhere.tags = {
          some: {
            tag: {
              slug: { in: tagSlugs },
            },
          },
        };
      }
    }
  }
  if (title) {
    baseWhere.title = {
      contains: title,
      mode: "insensitive",
    };
  }

  const where: any = { ...baseWhere };
  if (format === "VIDEO") {
    where.type = "VIDEO";
  } else if (format === "GALLERY") {
    where.type = "IMAGE";
    where.galleryUrls = { isEmpty: false };
  } else if (format === "IMAGE") {
    where.type = "IMAGE";
    where.galleryUrls = { isEmpty: true };
  } else if (format === "SMALL_IMAGE") {
    where.type = "IMAGE";
    where.OR = [
      { width: { lt: 400, not: null } },
      { height: { lt: 400, not: null } },
    ];
  }

  try {
    const [total, items, allCount, videoCount, galleryCount, imageCount, smallImageCount] = await Promise.all([
      prisma.mediaItem.count({ where }),
      prisma.mediaItem.findMany({
        where,
        include: {
          tags: {
            include: { tag: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.mediaItem.count({ where: baseWhere }),
      prisma.mediaItem.count({ where: { ...baseWhere, type: "VIDEO" } }),
      prisma.mediaItem.count({ where: { ...baseWhere, type: "IMAGE", galleryUrls: { isEmpty: false } } }),
      prisma.mediaItem.count({ where: { ...baseWhere, type: "IMAGE", galleryUrls: { isEmpty: true } } }),
      prisma.mediaItem.count({
        where: {
          ...baseWhere,
          type: "IMAGE",
          OR: [
            { width: { lt: 400, not: null } },
            { height: { lt: 400, not: null } },
          ],
        },
      }),
    ]);

    return NextResponse.json({
      success: true,
      items: items.map((item) => ({
        ...item,
        tags: item.tags.map((t) => t.tag.name),
      })),
      counts: {
        all: allCount,
        video: videoCount,
        gallery: galleryCount,
        image: imageCount,
        smallImage: smallImageCount,
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (err: any) {
    console.error("[GET_MEDIA_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi lấy danh sách media" }, { status: 500 });
  }
}

// Xóa media hàng loạt (Bulk Delete)
export async function DELETE(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { ids } = body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "Vui lòng chọn ít nhất một mục để xóa" }, { status: 400 });
    }

    // Xóa file local nếu có
    const items = await prisma.mediaItem.findMany({
      where: { id: { in: ids } },
      select: { id: true, localPath: true },
    });

    for (const item of items) {
      if (item.localPath && fs.existsSync(item.localPath)) {
        try {
          await fs.promises.unlink(item.localPath);
        } catch (e) {
          console.warn("[BULK_DELETE_FILE_WARN]", e);
        }
      }
    }

    const deleteResult = await prisma.mediaItem.deleteMany({
      where: { id: { in: ids } },
    });

    return NextResponse.json({
      success: true,
      message: `Đã xóa thành công ${deleteResult.count} mục`,
      count: deleteResult.count,
    });
  } catch (err: any) {
    console.error("[BULK_DELETE_MEDIA_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi xóa media hàng loạt" }, { status: 500 });
  }
}

// Gán nhãn hàng loạt (Bulk Tag Assignment)
export async function PATCH(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { ids, tags = [], mode = "ADD" } = body; // mode: "ADD" | "REPLACE" | "REMOVE"

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "Vui lòng chọn ít nhất một mục để thao tác nhãn" }, { status: 400 });
    }

    const tagNames: string[] = Array.isArray(tags)
      ? tags.map((t: string) => t.trim().replace(/^#/, "")).filter(Boolean)
      : [];

    if (tagNames.length === 0 && (mode === "ADD" || mode === "REMOVE")) {
      return NextResponse.json(
        { error: mode === "REMOVE" ? "Vui lòng chọn ít nhất 1 nhãn (tag) để gỡ" : "Vui lòng nhập ít nhất 1 nhãn (tag) hợp lệ" },
        { status: 400 }
      );
    }

    if (mode === "REMOVE") {
      const slugs = Array.from(new Set(tagNames.map((n) => n.toLowerCase().replace(/\s+/g, "-"))));
      const matchedTags = await prisma.tag.findMany({
        where: {
          OR: [
            { slug: { in: slugs } },
            { name: { in: tagNames, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      });

      const matchedTagIds = matchedTags.map((t) => t.id);
      let removedLinks = 0;
      if (matchedTagIds.length > 0) {
        const delRes = await prisma.mediaItemTag.deleteMany({
          where: {
            mediaItemId: { in: ids },
            tagId: { in: matchedTagIds },
          },
        });
        removedLinks = delRes.count;
      }

      return NextResponse.json({
        success: true,
        message: `Đã gỡ ${tagNames.length} nhãn khỏi ${ids.length} media (${removedLinks} liên kết đã xóa)`,
        count: ids.length,
        removedLinks,
      });
    }

    await prisma.$transaction(async (tx) => {
      // 1. Tạo hoặc lấy tag IDs
      const tagRecords = [];
      for (const tagName of tagNames) {
        const slug = tagName.toLowerCase().replace(/\s+/g, "-");
        const tag = await tx.tag.upsert({
          where: { slug },
          update: {},
          create: { name: tagName, slug },
        });
        tagRecords.push(tag);
      }

      // 2. Nếu chế độ REPLACE: xóa toàn bộ tag cũ của các media này
      if (mode === "REPLACE") {
        await tx.mediaItemTag.deleteMany({
          where: { mediaItemId: { in: ids } },
        });
      }

      // 3. Gán tag mới
      for (const mediaItemId of ids) {
        for (const tag of tagRecords) {
          await tx.mediaItemTag.upsert({
            where: {
              mediaItemId_tagId: {
                mediaItemId,
                tagId: tag.id,
              },
            },
            update: {},
            create: {
              mediaItemId,
              tagId: tag.id,
            },
          });
        }
      }
    });

    return NextResponse.json({
      success: true,
      message: `Đã gán nhãn thành công cho ${ids.length} media`,
      count: ids.length,
    });
  } catch (err: any) {
    console.error("[BULK_TAG_MEDIA_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi gán nhãn hàng loạt" }, { status: 500 });
  }
}

// Gỡ lớp bọc [video]https%3A//... nếu có (thường gặp khi cào từ các diễn đàn như xamvn)
function unwrapMediaUrl(rawUrl: string): string {
  const s = rawUrl.trim();
  const m = s.match(/\[video\](https?(?:%3A|:)\/\/.+)$/i);
  if (m) {
    try {
      return decodeURIComponent(m[1]).trim();
    } catch {
      return m[1].replace(/%3A/gi, ":").trim();
    }
  }
  return s;
}

// Tạo các chuỗi hậu tố đường dẫn dùng để khớp trùng media khác domain/TLD (vd: xamvn.vn/path <-> xamvn.help/path, cdn.anh.moe/s9/X <-> s9.amvideo.cfd/X)
function getCrossDomainMatchSuffixes(rawUrl: string): string[] {
  const suffixes: string[] = [];
  const clean = unwrapMediaUrl(rawUrl);

  const anhMatch = clean.match(/^https?:\/\/cdn\.(?:anh|save)\.moe\/(s\d+)\/([^/?#]+)$/i);
  if (anhMatch) {
    suffixes.push(`/${anhMatch[1]}/${anhMatch[2]}`, `/${anhMatch[2]}`);
    return Array.from(new Set(suffixes));
  }
  const amvMatch = clean.match(/^https?:\/\/(s\d+)\.amvideo\.[^/]+\/([^/?#]+)$/i);
  if (amvMatch) {
    suffixes.push(`/${amvMatch[1]}/${amvMatch[2]}`, `/${amvMatch[2]}`);
    return Array.from(new Set(suffixes));
  }

  try {
    const u = new URL(clean);
    const path = u.pathname.replace(/\/+$/, "");
    if (path.length >= 6) {
      suffixes.push(`${path}${u.search}`);
    }
  } catch {}

  return suffixes;
}

// Kiểm tra nhanh URL media còn sống/phát được hay không (HTTP 2xx/3xx)
async function isMediaUrlAlive(url: string): Promise<boolean> {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Range: "bytes=0-0",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(4000),
    });
    res.body?.cancel?.().catch(() => {});
    return res.status >= 200 && res.status < 400;
  } catch {
    return false;
  }
}

// Kiểm tra URL nguồn có phải trang chi tiết 1 video đơn lẻ (thường có link CDN hết hạn theo token)
function isSingleVideoSourceUrl(url: string): boolean {
  return (
    /tiktok\.com\/.*\/(?:video|photo)\/\d+/i.test(url) ||
    /pornhub\.com\/view_video\.php\?viewkey=/i.test(url) ||
    /redtube\.com\/\d+/i.test(url) ||
    /youporn\.com\/watch\/\d+/i.test(url) ||
    /hentaiz\.[^/]+\/watch\/[^/?#]+/i.test(url) ||
    /viet69\.[^/]+\/[^/?#]+\/?$/i.test(url) ||
    /zpic\.org\/[a-zA-Z0-9_-]{3,20}\/?$/i.test(url)
  );
}

// Hàm phụ trợ tạo 1 Media Item vào cơ sở dữ liệu (nếu trùng URL media thì tự động gộp tag)
async function createMediaRecord(data: any): Promise<{ item: any; merged: boolean }> {
  const {
    type, // "IMAGE" | "VIDEO"
    sourceType, // "X_TWITTER" | "TIKTOK" | "INSTAGRAM" | "DIRECT_LINK" | "UPLOAD" | "WEB_SCRAPE"
    sourceUrl,
    mediaUrl,
    galleryUrls = [], // string[] cho Album / Gallery
    thumbnailUrl,
    title,
    storageMode = "DIRECT_LINK", // "DIRECT_LINK" | "LOCAL_STORAGE"
    tags = [], // string[]
    isLandscape = false,
    defaultRotate = 0,
    duration = null,
    width = null,
    height = null,
    _skipSourceUrlMatch = false,
  } = data;

  let finalMediaUrl =
    mediaUrl || (Array.isArray(galleryUrls) && galleryUrls.length > 0 ? galleryUrls[0] : null);
  let finalGalleryUrls: string[] = Array.isArray(galleryUrls) ? [...galleryUrls] : [];
  let finalType = type;
  let finalThumbnailUrl = thumbnailUrl;
  let finalTitle = title;
  let finalIsLandscape = isLandscape;
  const cleanSourceUrl = typeof sourceUrl === "string" ? sourceUrl.trim() || null : null;

  // Tự động phân tích bóc tách nếu mediaUrl rỗng hoặc là blob URL (phổ biến khi Twitter phát video)
  if ((!finalMediaUrl || finalMediaUrl.startsWith("blob:")) && cleanSourceUrl) {
    try {
      const extracted = await extractMediaFromUrl(cleanSourceUrl);
      if (extracted) {
        finalMediaUrl = extracted.mediaUrl;
        finalType = finalType || extracted.type;
        finalThumbnailUrl = finalThumbnailUrl || extracted.thumbnailUrl;
        finalTitle = finalTitle || extracted.title;
        finalIsLandscape = finalIsLandscape || extracted.isLandscape;
        if (finalType === "IMAGE" && extracted.allMedia && extracted.allMedia.length > 1) {
          finalGalleryUrls = extracted.allMedia
            .filter((m) => m.type === "IMAGE")
            .map((m) => m.mediaUrl);
        }
      }
    } catch (err) {
      console.warn("[AUTO_EXTRACT_WARN]", err);
    }
  }

  if (typeof finalMediaUrl === "string") {
    finalMediaUrl = unwrapMediaUrl(finalMediaUrl);
  }

  if (!finalType || !finalMediaUrl) {
    throw new Error("Thiếu thông tin mediaUrl hoặc galleryUrls hoặc type");
  }

  // Xử lý & khử trùng lặp Tags theo slug
  const uniqueTagsBySlug = new Map<string, string>();
  if (Array.isArray(tags)) {
    for (const rawTag of tags) {
      const cleanName = String(rawTag || "").trim().replace(/^#/, "");
      if (!cleanName) continue;
      const slug = cleanName.toLowerCase().replace(/\s+/g, "-");
      if (!uniqueTagsBySlug.has(slug)) {
        uniqueTagsBySlug.set(slug, cleanName);
      }
    }
  }

  // Kiểm tra media trùng URL:
  // 1) Khớp chính xác mediaUrl
  let existingItem = await prisma.mediaItem.findFirst({
    where: { mediaUrl: finalMediaUrl },
  });

  // 2) Khớp cùng đường dẫn file khác domain/TLD (vd: xamvn.vn/path <-> xamvn.help/path, cdn-77 <-> cdn-78, anh.moe <-> amvideo)
  if (!existingItem) {
    const suffixes = getCrossDomainMatchSuffixes(finalMediaUrl);
    if (suffixes.length > 0) {
      const candidates = await prisma.mediaItem.findMany({
        where: {
          type: finalType,
          OR: suffixes.map((s) => ({ mediaUrl: { endsWith: s, mode: "insensitive" as const } })),
        },
        take: 10,
      });
      existingItem =
        candidates.find((c) => {
          const cSuffixes = getCrossDomainMatchSuffixes(c.mediaUrl);
          return cSuffixes.some((cs) => suffixes.some((fs) => cs.toLowerCase() === fs.toLowerCase()));
        }) || null;
    }
  }

  // 3) Dự phòng khớp sourceUrl cho trang 1 video có token đổi theo phiên
  if (!existingItem && !_skipSourceUrlMatch && finalType === "VIDEO" && cleanSourceUrl && isSingleVideoSourceUrl(cleanSourceUrl)) {
    existingItem = await prisma.mediaItem.findFirst({
      where: { sourceUrl: cleanSourceUrl, type: "VIDEO" },
    });
  }

  if (existingItem) {
    // Nếu 2 URL khác domain/token trên bản DIRECT_LINK, kiểm tra link nào còn sống để giữ link chạy được
    let chosenMediaUrl = existingItem.mediaUrl;
    if (existingItem.storageMode === "DIRECT_LINK" && existingItem.mediaUrl !== finalMediaUrl) {
      const [oldAlive, newAlive] = await Promise.all([
        isMediaUrlAlive(existingItem.mediaUrl),
        isMediaUrlAlive(finalMediaUrl),
      ]);
      if (newAlive && !oldAlive) {
        chosenMediaUrl = finalMediaUrl;
      } else if (newAlive && oldAlive) {
        // Cả 2 đều sống: ưu tiên link mới nhất
        chosenMediaUrl = finalMediaUrl;
      }
    }

    const mergedItem = await prisma.$transaction(async (tx) => {
      for (const [slug, tagName] of uniqueTagsBySlug.entries()) {
        const tag = await tx.tag.upsert({
          where: { slug },
          update: {},
          create: { name: tagName, slug },
        });
        await tx.mediaItemTag.upsert({
          where: {
            mediaItemId_tagId: {
              mediaItemId: existingItem.id,
              tagId: tag.id,
            },
          },
          update: {},
          create: {
            mediaItemId: existingItem.id,
            tagId: tag.id,
          },
        });
      }

      if (chosenMediaUrl !== existingItem.mediaUrl) {
        return await tx.mediaItem.update({
          where: { id: existingItem.id },
          data: { mediaUrl: chosenMediaUrl },
        });
      }
      return existingItem;
    });

    return { item: mergedItem, merged: true };
  }

  let localPath: string | null = null;

  // Nếu chọn phương án Tải về máy chủ cục bộ (LOCAL_STORAGE)
  if (storageMode === "LOCAL_STORAGE") {
    // 1. Tải ảnh/video đại diện chính
    if (!finalMediaUrl.startsWith("/uploads/")) {
      try {
        const downloaded = await downloadMediaLocally(finalMediaUrl, type);
        finalMediaUrl = downloaded.localUrl;
        localPath = downloaded.localPath;
      } catch (dlErr: any) {
        console.error("[DOWNLOAD_FAILED_FALLBACK_TO_DIRECT]", dlErr);
      }
    }

    // 2. Tải toàn bộ các file trong gallery (ảnh hoặc video album nếu có)
    if (finalGalleryUrls.length > 0) {
      finalGalleryUrls = await Promise.all(
        finalGalleryUrls.map(async (itemUrl: string) => {
          if (itemUrl.startsWith("/uploads/")) return itemUrl;
          try {
            const dl = await downloadMediaLocally(itemUrl, finalType);
            return dl.localUrl;
          } catch (err) {
            console.error("[DOWNLOAD_GALLERY_MEDIA_FAILED]", itemUrl, err);
            return itemUrl;
          }
        })
      );
    }
  }

  const createdItem = await prisma.$transaction(async (tx) => {
    const item = await tx.mediaItem.create({
      data: {
        type: finalType,
        sourceType: sourceType || "DIRECT_LINK",
        sourceUrl: cleanSourceUrl,
        storageMode: storageMode === "LOCAL_STORAGE" ? "LOCAL_STORAGE" : "DIRECT_LINK",
        mediaUrl: finalMediaUrl,
        galleryUrls: finalGalleryUrls,
        localPath,
        thumbnailUrl: finalThumbnailUrl || null,
        title: finalTitle || null,
        isLandscape: Boolean(finalIsLandscape),
        defaultRotate: Number(defaultRotate) || 0,
        duration: duration != null && !isNaN(Number(duration)) ? Number(duration) : null,
        width: width != null && !isNaN(Number(width)) ? Math.round(Number(width)) : null,
        height: height != null && !isNaN(Number(height)) ? Math.round(Number(height)) : null,
      },
    });

    // Liên kết Tags
    for (const [slug, tagName] of uniqueTagsBySlug.entries()) {
      const tag = await tx.tag.upsert({
        where: { slug },
        update: {},
        create: { name: tagName, slug },
      });

      await tx.mediaItemTag.upsert({
        where: {
          mediaItemId_tagId: {
            mediaItemId: item.id,
            tagId: tag.id,
          },
        },
        update: {},
        create: {
          mediaItemId: item.id,
          tagId: tag.id,
        },
      });
    }

    return item;
  });

  return { item: createdItem, merged: false };
}

export async function POST(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Chưa đăng nhập quyền Admin" },
      {
        status: 401,
        headers: { "Access-Control-Allow-Origin": "*" },
      }
    );
  }

  try {
    const body = await request.json();

    // Hỗ trợ lưu hàng loạt (Batch insert) khi truyền mảng items
    if (Array.isArray(body.items) && body.items.length > 0) {
      const createdItems = [];
      let mergedCount = 0;
      for (const itemData of body.items) {
        const res = await createMediaRecord(itemData);
        createdItems.push(res.item);
        if (res.merged) mergedCount++;
      }
      return NextResponse.json(
        {
          success: true,
          count: createdItems.length,
          mergedCount,
          items: createdItems,
        },
        { headers: { "Access-Control-Allow-Origin": "*" } }
      );
    }

    // Nếu lưu từ sourceUrl (như Extension gửi link X / Pornhub) mà bài có nhiều video (hoặc cả video + ảnh):
    // tự động tách mỗi video thành 1 MediaItem riêng biệt để xem được đầy đủ tất cả các video
    const rawMediaUrl = body.mediaUrl || "";
    if ((!rawMediaUrl || rawMediaUrl.startsWith("blob:")) && body.sourceUrl) {
      try {
        const extracted = await extractMediaFromUrl(body.sourceUrl);
        if (extracted?.allMedia && extracted.allMedia.length > 1) {
          const videos = extracted.allMedia.filter((m) => m.type === "VIDEO");
          const images = extracted.allMedia.filter((m) => m.type === "IMAGE");

          if (videos.length > 1 || (videos.length > 0 && images.length > 0)) {
            const baseTitle = body.title || extracted.title || "";
            const createdItems = [];

            for (let i = 0; i < videos.length; i++) {
              const v = videos[i];
              const vTitle =
                videos.length > 1
                  ? baseTitle
                    ? `${baseTitle} (${i + 1}/${videos.length})`
                    : `Video ${i + 1}/${videos.length}`
                  : baseTitle;
              const res = await createMediaRecord({
                ...body,
                type: "VIDEO",
                sourceType: body.sourceType || extracted.sourceType,
                mediaUrl: v.mediaUrl,
                galleryUrls: [],
                thumbnailUrl: v.thumbnailUrl || extracted.thumbnailUrl || body.thumbnailUrl,
                title: vTitle,
                isLandscape: body.isLandscape ?? extracted.isLandscape,
                _skipSourceUrlMatch: true,
              });
              createdItems.push(res.item);
            }

            if (images.length > 0) {
              const imgRes = await createMediaRecord({
                ...body,
                type: "IMAGE",
                sourceType: body.sourceType || extracted.sourceType,
                mediaUrl: images[0].mediaUrl,
                galleryUrls: images.length > 1 ? images.map((im) => im.mediaUrl) : [],
                thumbnailUrl: images[0].thumbnailUrl || images[0].mediaUrl,
                title: baseTitle,
                _skipSourceUrlMatch: true,
              });
              createdItems.push(imgRes.item);
            }

            return NextResponse.json(
              {
                success: true,
                count: createdItems.length,
                item: createdItems[0],
                items: createdItems,
              },
              { headers: { "Access-Control-Allow-Origin": "*" } }
            );
          }
        }
      } catch (multiErr) {
        console.warn("[MULTI_MEDIA_EXTRACT_WARN]", multiErr);
      }
    }

    // Lưu 1 item đơn lẻ
    const { item: createdItem, merged } = await createMediaRecord(body);
    return NextResponse.json(
      { success: true, count: 1, merged, item: createdItem },
      { headers: { "Access-Control-Allow-Origin": "*" } }
    );
  } catch (err: any) {
    console.error("[CREATE_MEDIA_ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Lỗi lưu media vào cơ sở dữ liệu" },
      { status: 500, headers: { "Access-Control-Allow-Origin": "*" } }
    );
  }
}
