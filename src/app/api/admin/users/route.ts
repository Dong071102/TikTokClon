import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/auth";

export async function GET(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Không có quyền truy cập" }, { status: 403 });
  }

  try {
    const users = await prisma.adminUser.findMany({
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ success: true, users });
  } catch (err: any) {
    console.error("[ADMIN_USERS_GET_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi tải danh sách tài khoản" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Không có quyền truy cập" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const username = String(body.username || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = body.role === "ADMIN" ? "ADMIN" : "CLIENT";

    if (!username || !email || !password) {
      return NextResponse.json({ error: "Vui lòng nhập đầy đủ username, email và mật khẩu" }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "Mật khẩu phải có ít nhất 6 ký tự" }, { status: 400 });
    }

    const existing = await prisma.adminUser.findFirst({
      where: {
        OR: [{ email }, { username }],
      },
    });
    if (existing) {
      return NextResponse.json({ error: "Username hoặc Email đã tồn tại" }, { status: 409 });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const created = await prisma.adminUser.create({
      data: {
        username,
        email,
        password: hashedPassword,
        role,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        username: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ success: true, user: created }, { status: 201 });
  } catch (err: any) {
    console.error("[ADMIN_USERS_POST_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi tạo tài khoản" }, { status: 500 });
  }
}
