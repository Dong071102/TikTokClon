import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-token",
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "Vui lòng đăng nhập để sử dụng" },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const prioritizeVideo = searchParams.get("prioritizeVideo") === "true";

    const tags = await prisma.tag.findMany({
      include: {
        _count: {
          select: { mediaItems: true },
        },
        ...(prioritizeVideo
          ? {
              mediaItems: {
                where: { mediaItem: { type: "VIDEO" } },
                select: { mediaItemId: true },
              },
            }
          : {}),
      },
      orderBy: {
        mediaItems: {
          _count: "desc",
        },
      },
    });

    const mapped = tags.map((t: any) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      count: t._count.mediaItems,
      videoCount: Array.isArray(t.mediaItems) ? t.mediaItems.length : undefined,
    }));

    if (prioritizeVideo) {
      mapped.sort((a, b) => (b.videoCount || 0) - (a.videoCount || 0) || b.count - a.count);
    }

    return NextResponse.json({ success: true, tags: mapped }, { headers: CORS_HEADERS });
  } catch (err: any) {
    console.error("[TAGS_ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Lỗi lấy danh sách tags" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
