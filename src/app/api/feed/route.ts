import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

// Fisher-Yates shuffle chuẩn (không thiên lệch như Array.sort(() => Math.random() - 0.5))
function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface PoolCandidate {
  id: string;
  type: "VIDEO" | "IMAGE";
  primaryTagId: string;
}

// Chọn ngẫu nhiên phân tầng theo tag (tránh 1 tag lớn lấn át toàn bộ feed và hạn chế 2 bài cùng tag đứng cạnh nhau)
function pickStratifiedByTag(candidates: PoolCandidate[], count: number): PoolCandidate[] {
  if (count <= 0 || candidates.length === 0) return [];
  if (candidates.length <= count) return shuffleArray(candidates);

  const buckets = new Map<string, PoolCandidate[]>();
  for (const c of candidates) {
    const list = buckets.get(c.primaryTagId) || [];
    list.push(c);
    buckets.set(c.primaryTagId, list);
  }

  // Xáo trộn từng nhóm tag và xáo trộn thứ tự các nhóm tag
  const entries = shuffleArray(
    Array.from(buckets.entries()).map(([tagId, list]) => ({
      tagId,
      items: shuffleArray(list),
    }))
  );

  // Vòng xoay chọn mỗi tag 1 bài/lượt để đa dạng tối đa giữa các tag
  const picked: PoolCandidate[] = [];
  let active = entries;
  while (picked.length < count && active.length > 0) {
    const nextActive: typeof active = [];
    for (const bucket of active) {
      if (picked.length >= count) break;
      const item = bucket.items.pop();
      if (item) picked.push(item);
      if (bucket.items.length > 0) nextActive.push(bucket);
    }
    active = shuffleArray(nextActive);
  }

  return picked;
}

// Xen kẽ hài hoà giữa Video và Ảnh/Album (tránh dồn cục nhiều ảnh hoặc nhiều video liên tiếp)
function interleaveBalanced(videos: PoolCandidate[], images: PoolCandidate[]): PoolCandidate[] {
  if (videos.length === 0) return images;
  if (images.length === 0) return videos;

  const major = videos.length >= images.length ? videos : images;
  const minor = videos.length >= images.length ? images : videos;

  const result: PoolCandidate[] = [];
  const step = major.length / minor.length;
  // Dịch pha ngẫu nhiên để không luôn bắt đầu bằng cùng 1 kiểu
  const offset = Math.random() * step;
  let minorIdx = 0;

  for (let i = 0; i < major.length; i++) {
    if (minorIdx < minor.length && i >= Math.floor(minorIdx * step + offset)) {
      result.push(minor[minorIdx++]);
    }
    result.push(major[i]);
  }
  while (minorIdx < minor.length) {
    result.push(minor[minorIdx++]);
  }

  // Giảm tối đa trường hợp 2 bài liên tiếp có cùng primaryTagId
  for (let i = 1; i < result.length - 1; i++) {
    if (
      result[i].primaryTagId !== "__untagged__" &&
      result[i].primaryTagId === result[i - 1].primaryTagId
    ) {
      const swapIdx = result.findIndex(
        (cand, idx) =>
          idx > i &&
          cand.type === result[i].type &&
          cand.primaryTagId !== result[i - 1].primaryTagId
      );
      if (swapIdx !== -1) {
        [result[i], result[swapIdx]] = [result[swapIdx], result[i]];
      }
    }
  }

  return result;
}

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: "Vui lòng đăng nhập để sử dụng" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const cursor = searchParams.get("cursor");
  const limit = parseInt(searchParams.get("limit") || "12", 10);
  const tagParam = searchParams.get("tags") || searchParams.get("tag");
  const tagMode = (searchParams.get("tagMode") || "OR").toUpperCase() === "AND" ? "AND" : "OR";
  const title = searchParams.get("title")?.trim() || searchParams.get("q")?.trim();
  const idsParam = searchParams.get("ids");
  const targetId = searchParams.get("id") || searchParams.get("mediaId");
  const sort = searchParams.get("sort") || "newest"; // "newest" | "oldest" | "random"
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");
  const formatsParam = searchParams.get("formats") || searchParams.get("format") || searchParams.get("type");
  const mixGalleryParam = searchParams.get("mixGallery") === "true";

  const where: any = {};

  // Lọc theo mục Yêu thích của user đang đăng nhập (hoặc danh sách ID)
  if (searchParams.get("favoritesOnly") === "true") {
    where.favorites = {
      some: {
        userId: user.userId,
      },
    };
  } else if (idsParam) {
    const ids = idsParam.split(",").map((s) => s.trim()).filter(Boolean);
    where.id = { in: ids };
  }

  // Lọc theo định dạng nội dung (VIDEO / GALLERY / IMAGE hoặc gộp nhiều định dạng)
  if (formatsParam) {
    const rawFormats = formatsParam
      .split(",")
      .map((f) => f.trim().toUpperCase())
      .filter((f) => ["VIDEO", "GALLERY", "IMAGE"].includes(f));

    // Nếu chọn cả 3 hoặc không có giá trị hợp lệ thì không áp dụng điều kiện type
    if (rawFormats.length > 0 && rawFormats.length < 3) {
      if (rawFormats.length === 1) {
        const fmt = rawFormats[0];
        if (fmt === "VIDEO") {
          where.type = "VIDEO";
        } else if (fmt === "GALLERY") {
          where.type = "IMAGE";
          where.galleryUrls = { isEmpty: false };
        } else if (fmt === "IMAGE") {
          where.type = "IMAGE";
          // Nếu bật trộn từ Gallery thì lấy tất cả ảnh (cả ảnh đơn và album để bung thành ảnh đơn)
          if (!mixGalleryParam) {
            where.galleryUrls = { isEmpty: true };
          }
        }
      } else if (rawFormats.length === 2) {
        const hasVideo = rawFormats.includes("VIDEO");
        const hasGallery = rawFormats.includes("GALLERY");
        const hasImage = rawFormats.includes("IMAGE");

        if (hasGallery && hasImage) {
          // Lấy tất cả ảnh (cả album và ảnh đơn), loại bỏ video
          where.type = "IMAGE";
        } else if (hasVideo && hasGallery) {
          // Gộp: Video và Album
          where.OR = [
            { type: "VIDEO" },
            { type: "IMAGE", galleryUrls: { isEmpty: false } },
          ];
        } else if (hasVideo && hasImage) {
          // Gộp: Video và Ảnh đơn (nếu bật mixGallery thì cho phép cả ảnh từ Album)
          if (mixGalleryParam) {
            where.OR = [
              { type: "VIDEO" },
              { type: "IMAGE" },
            ];
          } else {
            where.OR = [
              { type: "VIDEO" },
              { type: "IMAGE", galleryUrls: { isEmpty: true } },
            ];
          }
        }
      }
    }
  }

  // Lọc theo 1 hoặc nhiều Tag (gộp OR hoặc khớp tất cả AND)
  if (tagParam) {
    const tagSlugs = Array.from(
      new Set(
        tagParam
          .split(",")
          .map((t) => t.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-"))
          .filter(Boolean)
      )
    );
    if (tagSlugs.length === 1) {
      where.tags = {
        some: {
          tag: {
            slug: tagSlugs[0],
          },
        },
      };
    } else if (tagSlugs.length > 1) {
      if (tagMode === "AND") {
        where.AND = [
          ...(where.AND || []),
          ...tagSlugs.map((slug) => ({
            tags: {
              some: {
                tag: { slug },
              },
            },
          })),
        ];
      } else {
        where.tags = {
          some: {
            tag: {
              slug: { in: tagSlugs },
            },
          },
        };
      }
    }
  }

  // Lọc theo Tiêu đề (Title)
  if (title) {
    where.title = {
      contains: title,
      mode: "insensitive",
    };
  }

  // Lọc theo ngày cụ thể hoặc khoảng ngày
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      where.createdAt.gte = start;
    }
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      where.createdAt.lte = end;
    }
  }

  try {
    const formatItem = (item: any) => ({
      id: item.id,
      type: item.type,
      mediaUrl: item.mediaUrl,
      sourceUrl: item.sourceUrl || null,
      galleryUrls: item.galleryUrls || [],
      thumbnailUrl: item.thumbnailUrl,
      title: item.title,
      isLandscape: item.isLandscape,
      defaultRotate: item.defaultRotate,
      duration: item.duration,
      width: item.width,
      height: item.height,
      createdAt: item.createdAt,
      tags: (item.tags || []).map((t: any) => t.tag?.name || t.name || t),
    });

    // Nếu người dùng yêu cầu mở đích danh 1 video (vd: từ link admin), ưu tiên đưa video đó lên đầu
    let initialItem: any = null;
    if (targetId && !cursor) {
      initialItem = await prisma.mediaItem.findUnique({
        where: { id: targetId },
        include: { tags: { include: { tag: true } } },
      });
    }

    // Chế độ Ngẫu nhiên thông minh (Phân tầng theo Tag + Cân bằng Video/Ảnh + Tránh lặp bài vừa xem)
    if (sort === "random") {
      const excludeParam = searchParams.get("excludeIds") || "";
      const excludeIds = new Set(
        excludeParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 200)
      );
      if (initialItem?.id) excludeIds.add(initialItem.id);

      // Lấy danh sách ứng viên siêu nhẹ (chỉ id, type và tagIds) để random đều trên toàn bộ tập dữ liệu
      const rawPool = await prisma.mediaItem.findMany({
        where,
        select: {
          id: true,
          type: true,
          tags: { select: { tagId: true } },
        },
      });

      const totalCount = rawPool.length;
      if (totalCount === 0) {
        if (initialItem) {
          return NextResponse.json({
            success: true,
            items: [formatItem(initialItem)],
            nextCursor: null,
            totalCount: 1,
          });
        }
        return NextResponse.json({ success: true, items: [], nextCursor: null });
      }

      // Ưu tiên chọn các bài chưa xem gần đây; nếu đã xem gần hết thì tự mở lại toàn bộ kho
      const unseenPool = rawPool.filter((item) => !excludeIds.has(item.id));
      const workingPool = unseenPool.length >= Math.min(limit, totalCount) ? unseenPool : rawPool;

      // Đếm tần suất từng tag trong pool để gán primaryTag = tag ít phổ biến nhất của bài đó
      // (giúp tag nhỏ không bị tag khổng lồ như xamvn/tiktok che khuất)
      const tagFreq = new Map<string, number>();
      for (const item of workingPool) {
        for (const t of item.tags) {
          tagFreq.set(t.tagId, (tagFreq.get(t.tagId) || 0) + 1);
        }
      }

      const videos: PoolCandidate[] = [];
      const images: PoolCandidate[] = [];

      for (const item of workingPool) {
        let primaryTagId = "__untagged__";
        if (item.tags.length > 0) {
          let bestId = item.tags[0].tagId;
          let bestFreq = tagFreq.get(bestId) ?? Infinity;
          for (let i = 1; i < item.tags.length; i++) {
            const tid = item.tags[i].tagId;
            const freq = tagFreq.get(tid) ?? Infinity;
            if (freq < bestFreq) {
              bestFreq = freq;
              bestId = tid;
            }
          }
          primaryTagId = bestId;
        }

        const candidate: PoolCandidate = {
          id: item.id,
          type: item.type,
          primaryTagId,
        };
        if (item.type === "VIDEO") videos.push(candidate);
        else images.push(candidate);
      }

      // Cân bằng tỷ lệ Video / Ảnh-Album khi cả 2 loại đều có mặt:
      // - Khi bật mixGallery (bung ảnh từ Album), chỉ lấy ~20% item ảnh (~2/12) để tránh bung ra quá nhiều ảnh lấn át video
      // - Khi tắt mixGallery, giữ tỷ lệ ~75% Video / ~25% Ảnh-Album (~3/12)
      let videoQuota = 0;
      let imageQuota = 0;
      if (videos.length > 0 && images.length > 0) {
        const imageRatio = mixGalleryParam ? 0.18 : 0.25;
        imageQuota = Math.min(images.length, Math.max(1, Math.round(limit * imageRatio)));
        videoQuota = Math.min(videos.length, limit - imageQuota);
        // Nếu video ít hơn quota, bù thêm từ ảnh
        if (videoQuota + imageQuota < limit) {
          imageQuota = Math.min(images.length, limit - videoQuota);
        }
      } else if (videos.length > 0) {
        videoQuota = Math.min(videos.length, limit);
      } else {
        imageQuota = Math.min(images.length, limit);
      }

      const pickedVideos = pickStratifiedByTag(videos, videoQuota);
      const pickedImages = pickStratifiedByTag(images, imageQuota);
      const orderedCandidates = interleaveBalanced(pickedVideos, pickedImages);
      const pickedIds = orderedCandidates.map((c) => c.id);

      // Nạp đầy đủ thông tin chỉ cho các bài đã chọn và giữ đúng thứ tự xen kẽ
      const hydrated = await prisma.mediaItem.findMany({
        where: { id: { in: pickedIds } },
        include: {
          tags: {
            include: { tag: true },
          },
        },
      });
      const byId = new Map(hydrated.map((h) => [h.id, h]));
      const orderedItems = pickedIds.map((id) => byId.get(id)).filter(Boolean);

      const listToReturn = initialItem
        ? [initialItem, ...orderedItems.filter((i: any) => i.id !== initialItem.id)]
        : orderedItems;

      return NextResponse.json({
        success: true,
        items: listToReturn.map(formatItem),
        // nextCursor luôn có giá trị để cuộn vô tận không bao giờ hết
        nextCursor: "random-infinite",
        totalCount,
      });
    }

    // Chế độ Mới nhất (Newest) hoặc Cũ nhất (Oldest)
    const orderBy = sort === "oldest" ? { createdAt: "asc" as const } : { createdAt: "desc" as const };

    const items = await prisma.mediaItem.findMany({
      where,
      take: limit + 1,
      skip: cursor && cursor !== "random-infinite" ? 1 : 0,
      cursor: cursor && cursor !== "random-infinite" ? { id: cursor } : undefined,
      orderBy,
      include: {
        tags: {
          include: { tag: true },
        },
      },
    });

    let nextCursor: string | null = null;
    if (items.length > limit) {
      const nextItem = items.pop();
      nextCursor = nextItem ? nextItem.id : null;
    }

    const listToReturn = initialItem
      ? [initialItem, ...items.filter((i) => i.id !== initialItem.id)]
      : items;

    return NextResponse.json({
      success: true,
      items: listToReturn.map(formatItem),
      nextCursor,
    });
  } catch (err: any) {
    console.error("[FEED_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi tải dữ liệu feed" }, { status: 500 });
  }
}
