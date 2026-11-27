import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
  }

  try {
    const rows = await prisma.userFavorite.findMany({
      where: { userId: user.userId },
      select: { mediaItemId: true },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({
      success: true,
      favoriteIds: rows.map((r) => r.mediaItemId),
    });
  } catch (err: any) {
    console.error("[FAVORITES_GET_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi tải danh sách yêu thích" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: "Vui lòng đăng nhập" }, { status: 401 });
  }

  try {
    const body = await request.json();

    // Hỗ trợ đồng bộ 1 lần từ localStorage cũ lên DB
    if (Array.isArray(body.syncIds)) {
      const cleanIds = Array.from(
        new Set(body.syncIds.map((id: unknown) => String(id).trim()).filter(Boolean))
      ) as string[];

      if (cleanIds.length > 0) {
        const validItems = await prisma.mediaItem.findMany({
          where: { id: { in: cleanIds } },
          select: { id: true },
        });
        if (validItems.length > 0) {
          await prisma.userFavorite.createMany({
            data: validItems.map((item) => ({
              userId: user.userId,
              mediaItemId: item.id,
            })),
            skipDuplicates: true,
          });
        }
      }

      const rows = await prisma.userFavorite.findMany({
        where: { userId: user.userId },
        select: { mediaItemId: true },
      });
      return NextResponse.json({
        success: true,
        favoriteIds: rows.map((r) => r.mediaItemId),
      });
    }

    const mediaItemId = String(body.mediaItemId || "").trim();
    if (!mediaItemId) {
      return NextResponse.json({ error: "Thiếu mediaItemId" }, { status: 400 });
    }

    const existing = await prisma.userFavorite.findUnique({
      where: {
        userId_mediaItemId: {
          userId: user.userId,
          mediaItemId,
        },
      },
    });

    if (existing) {
      await prisma.userFavorite.delete({
        where: {
          userId_mediaItemId: {
            userId: user.userId,
            mediaItemId,
          },
        },
      });
      return NextResponse.json({ success: true, mediaItemId, isFavorite: false });
    }

    await prisma.userFavorite.create({
      data: {
        userId: user.userId,
        mediaItemId,
      },
    });
    return NextResponse.json({ success: true, mediaItemId, isFavorite: true });
  } catch (err: any) {
    console.error("[FAVORITES_POST_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi cập nhật yêu thích" }, { status: 500 });
  }
}
