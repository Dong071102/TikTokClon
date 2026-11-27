import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/auth";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-admin-token",
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Chưa đăng nhập quyền Admin" },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const user = await prisma.adminUser.findUnique({
      where: { id: admin.userId },
      select: { quickExtensionTags: true },
    });
    return NextResponse.json(
      { success: true, quickTags: user?.quickExtensionTags || [] },
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error("[EXT_CONFIG_GET_ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Lỗi tải cấu hình tag extension" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json(
      { error: "Chưa đăng nhập quyền Admin" },
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const body = await request.json();
    const rawTags = Array.isArray(body.quickTags) ? body.quickTags : [];
    const quickTags: string[] = Array.from(
      new Set(
        rawTags
          .map((t: unknown) => String(t).trim().replace(/^#/, ""))
          .filter(Boolean)
      )
    ).slice(0, 12) as string[];

    const updated = await prisma.adminUser.update({
      where: { id: admin.userId },
      data: { quickExtensionTags: quickTags },
      select: { quickExtensionTags: true },
    });

    return NextResponse.json(
      { success: true, quickTags: updated.quickExtensionTags },
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error("[EXT_CONFIG_PUT_ERROR]", err);
    return NextResponse.json(
      { error: err.message || "Lỗi lưu cấu hình tag extension" },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
