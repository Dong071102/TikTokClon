import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/auth";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = await request.json();
    const newName = String(body.name || "")
      .trim()
      .replace(/^#/, "")
      .replace(/\s+/g, " ");

    if (!newName) {
      return NextResponse.json({ error: "Tên tag không được để trống" }, { status: 400 });
    }

    const newSlug = newName.toLowerCase().replace(/\s+/g, "-");

    const currentTag = await prisma.tag.findUnique({ where: { id } });
    if (!currentTag) {
      return NextResponse.json({ error: "Không tìm thấy tag" }, { status: 404 });
    }

    // Kiểm tra xem đã có tag khác trùng tên hoặc trùng slug chưa -> nếu có thì gộp (merge) tự động
    const conflict = await prisma.tag.findFirst({
      where: {
        id: { not: id },
        OR: [{ slug: newSlug }, { name: newName }],
      },
    });

    if (conflict) {
      await prisma.$transaction(async (tx) => {
        const links = await tx.mediaItemTag.findMany({
          where: { tagId: id },
          select: { mediaItemId: true },
        });
        if (links.length > 0) {
          await tx.mediaItemTag.createMany({
            data: links.map((l) => ({
              mediaItemId: l.mediaItemId,
              tagId: conflict.id,
            })),
            skipDuplicates: true,
          });
        }
        await tx.tag.delete({ where: { id } });
      });

      return NextResponse.json({
        success: true,
        merged: true,
        tag: conflict,
        message: `Đã gộp tag "#${currentTag.name}" vào "#${conflict.name}".`,
      });
    }

    const updated = await prisma.tag.update({
      where: { id },
      data: { name: newName, slug: newSlug },
    });

    return NextResponse.json({
      success: true,
      merged: false,
      tag: updated,
      message: `Đã đổi tên tag "#${currentTag.name}" → "#${updated.name}".`,
    });
  } catch (err: any) {
    console.error("[ADMIN_TAG_PATCH_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi sửa tên tag" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const deleted = await prisma.tag.delete({ where: { id } });
    return NextResponse.json({
      success: true,
      message: `Đã xóa tag "#${deleted.name}".`,
    });
  } catch (err: any) {
    console.error("[ADMIN_TAG_DELETE_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi xóa tag" }, { status: 500 });
  }
}
