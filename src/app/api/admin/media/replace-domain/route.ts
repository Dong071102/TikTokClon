import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/auth";

type ReplaceField = "sourceUrl" | "mediaUrl" | "thumbnailUrl" | "galleryUrls";
const ALL_FIELDS: ReplaceField[] = ["sourceUrl", "mediaUrl", "thumbnailUrl", "galleryUrls"];

function normalizeDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return trimmed.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].trim();
  }
}

function replaceUrlDomain(rawUrl: string | null | undefined, oldDomain: string, newDomain: string): string | null {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase() !== oldDomain) return null;
    parsed.hostname = newDomain;
    return parsed.href;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const oldDomain = normalizeDomain(String(body.oldDomain || ""));
    const newDomain = normalizeDomain(String(body.newDomain || ""));
    const dryRun = Boolean(body.dryRun);

    if (!oldDomain || !newDomain) {
      return NextResponse.json(
        { error: "Vui lòng nhập đầy đủ domain cũ và domain mới" },
        { status: 400 }
      );
    }

    if (oldDomain === newDomain) {
      return NextResponse.json(
        { error: "Domain mới phải khác domain cũ" },
        { status: 400 }
      );
    }

    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(newDomain)) {
      return NextResponse.json(
        { error: `Domain mới "${newDomain}" không hợp lệ` },
        { status: 400 }
      );
    }

    const requestedFields: ReplaceField[] = Array.isArray(body.fields)
      ? body.fields.filter((f: unknown): f is ReplaceField =>
          ALL_FIELDS.includes(f as ReplaceField)
        )
      : ALL_FIELDS;

    if (requestedFields.length === 0) {
      return NextResponse.json(
        { error: "Vui lòng chọn ít nhất 1 trường dữ liệu cần cập nhật" },
        { status: 400 }
      );
    }

    const orConditions: any[] = [];
    if (requestedFields.includes("sourceUrl")) {
      orConditions.push({ sourceUrl: { contains: oldDomain, mode: "insensitive" } });
    }
    if (requestedFields.includes("mediaUrl")) {
      orConditions.push({ mediaUrl: { contains: oldDomain, mode: "insensitive" } });
    }
    if (requestedFields.includes("thumbnailUrl")) {
      orConditions.push({ thumbnailUrl: { contains: oldDomain, mode: "insensitive" } });
    }
    if (requestedFields.includes("galleryUrls")) {
      orConditions.push({ galleryUrls: { isEmpty: false } });
    }

    const candidates = await prisma.mediaItem.findMany({
      where: { OR: orConditions },
      select: {
        id: true,
        sourceUrl: true,
        mediaUrl: true,
        thumbnailUrl: true,
        galleryUrls: true,
      },
    });

    const updates: Array<{
      id: string;
      data: {
        sourceUrl?: string;
        mediaUrl?: string;
        thumbnailUrl?: string;
        galleryUrls?: string[];
      };
    }> = [];

    const fieldCounts: Record<ReplaceField, number> = {
      sourceUrl: 0,
      mediaUrl: 0,
      thumbnailUrl: 0,
      galleryUrls: 0,
    };

    for (const item of candidates) {
      const data: {
        sourceUrl?: string;
        mediaUrl?: string;
        thumbnailUrl?: string;
        galleryUrls?: string[];
      } = {};

      if (requestedFields.includes("sourceUrl")) {
        const next = replaceUrlDomain(item.sourceUrl, oldDomain, newDomain);
        if (next) {
          data.sourceUrl = next;
          fieldCounts.sourceUrl++;
        }
      }

      if (requestedFields.includes("mediaUrl")) {
        const next = replaceUrlDomain(item.mediaUrl, oldDomain, newDomain);
        if (next) {
          data.mediaUrl = next;
          fieldCounts.mediaUrl++;
        }
      }

      if (requestedFields.includes("thumbnailUrl")) {
        const next = replaceUrlDomain(item.thumbnailUrl, oldDomain, newDomain);
        if (next) {
          data.thumbnailUrl = next;
          fieldCounts.thumbnailUrl++;
        }
      }

      if (requestedFields.includes("galleryUrls") && item.galleryUrls.length > 0) {
        let changedGallery = false;
        const nextGallery = item.galleryUrls.map((u) => {
          const replaced = replaceUrlDomain(u, oldDomain, newDomain);
          if (replaced) {
            changedGallery = true;
            return replaced;
          }
          return u;
        });
        if (changedGallery) {
          data.galleryUrls = nextGallery;
          fieldCounts.galleryUrls++;
        }
      }

      if (Object.keys(data).length > 0) {
        updates.push({ id: item.id, data });
      }
    }

    if (dryRun) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        oldDomain,
        newDomain,
        matchedCount: updates.length,
        fieldCounts,
      });
    }

    if (updates.length > 0) {
      await prisma.$transaction(
        updates.map((u) =>
          prisma.mediaItem.update({
            where: { id: u.id },
            data: u.data,
          })
        )
      );
    }

    return NextResponse.json({
      success: true,
      oldDomain,
      newDomain,
      updatedCount: updates.length,
      fieldCounts,
      message:
        updates.length > 0
          ? `Đã cập nhật domain ${oldDomain} → ${newDomain} cho ${updates.length} bài viết.`
          : `Không tìm thấy bài viết nào dùng domain "${oldDomain}".`,
    });
  } catch (err: any) {
    console.error("[REPLACE_DOMAIN_ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Lỗi cập nhật domain hàng loạt" },
      { status: 500 }
    );
  }
}
