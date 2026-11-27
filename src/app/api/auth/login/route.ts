import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signToken, ensureDefaultAdmin } from "@/lib/auth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request) {
  try {
    const { identifier, password, requireAdmin } = await request.json();

    if (!identifier || !password) {
      return NextResponse.json({ error: "Vui lòng nhập tài khoản và mật khẩu" }, { status: 400 });
    }

    // Đảm bảo admin mặc định đã tồn tại
    await ensureDefaultAdmin();

    const user = await prisma.adminUser.findFirst({
      where: {
        OR: [{ email: identifier.trim() }, { username: identifier.trim() }],
      },
    });

    if (!user) {
      return NextResponse.json({ error: "Tài khoản hoặc mật khẩu không chính xác" }, { status: 401 });
    }

    if (!user.isActive) {
      return NextResponse.json({ error: "Tài khoản của bạn đã bị khóa bởi quản trị viên" }, { status: 403 });
    }

    const isValid = await bcrypt.compare(password, user.password);
    if (!isValid) {
      return NextResponse.json({ error: "Tài khoản hoặc mật khẩu không chính xác" }, { status: 401 });
    }

    if (requireAdmin && user.role !== "ADMIN") {
      return NextResponse.json({ error: "Tài khoản này không có quyền truy cập trang Quản trị" }, { status: 403 });
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      username: user.username,
      role: user.role as "ADMIN" | "CLIENT",
    });

    const response = NextResponse.json(
      {
        success: true,
        token,
        user: { id: user.id, email: user.email, username: user.username, role: user.role },
      },
      { headers: CORS_HEADERS }
    );

    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https://");

    // Set Cookie: Chỉ bật Secure khi thực sự chạy trên HTTPS
    // Giúp điện thoại truy cập qua mạng LAN/IP (HTTP) lưu được cookie mà không bị trình duyệt mobile từ chối
    response.cookies.set("tiktok_admin_token", token, {
      httpOnly: true,
      secure: isHttps,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60, // 7 days
      path: "/",
    });

    return response;
  } catch (err: any) {
    console.error("[AUTH_LOGIN_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi máy chủ nội bộ" }, { status: 500 });
  }
}
