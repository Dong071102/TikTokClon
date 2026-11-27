import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/auth";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Không có quyền truy cập" }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = await request.json();

    const updateData: {
      role?: "ADMIN" | "CLIENT";
      isActive?: boolean;
      password?: string;
    } = {};

    if (body.role === "ADMIN" || body.role === "CLIENT") {
      if (id === admin.userId && body.role !== "ADMIN") {
        return NextResponse.json({ error: "Không thể tự hạ quyền tài khoản đang đăng nhập" }, { status: 400 });
      }
      updateData.role = body.role;
    }

    if (typeof body.isActive === "boolean") {
      if (id === admin.userId && !body.isActive) {
        return NextResponse.json({ error: "Không thể tự khóa tài khoản đang đăng nhập" }, { status: 400 });
      }
      updateData.isActive = body.isActive;
    }

    if (typeof body.password === "string" && body.password.trim()) {
      if (body.password.length < 6) {
        return NextResponse.json({ error: "Mật khẩu mới phải có ít nhất 6 ký tự" }, { status: 400 });
      }
      updateData.password = await bcrypt.hash(body.password, 10);
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "Không có thông tin cần cập nhật" }, { status: 400 });
    }

    const updated = await prisma.adminUser.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (err: any) {
    console.error("[ADMIN_USERS_PATCH_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi cập nhật tài khoản" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Không có quyền truy cập" }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    if (id === admin.userId) {
      return NextResponse.json({ error: "Không thể tự xóa tài khoản đang đăng nhập" }, { status: 400 });
    }

    await prisma.adminUser.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[ADMIN_USERS_DELETE_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi xóa tài khoản" }, { status: 500 });
  }
}
