import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getCurrentAdmin } from "@/lib/auth";

export async function GET(request: Request) {
  const admin = await getCurrentAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: "Chưa đăng nhập quyền Admin" }, { status: 401 });
  }

  try {
    const filePath = path.join(process.cwd(), "extension", "tiktokmedia-crawler.user.js");
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: "Không tìm thấy file userscript" }, { status: 404 });
    }

    const content = fs.readFileSync(filePath, "utf8");
    return new Response(content, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Content-Disposition": 'attachment; filename="tiktokmedia-crawler.user.js"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err: any) {
    console.error("[USERSCRIPT_DOWNLOAD_ERROR]", err);
    return NextResponse.json({ error: err.message || "Lỗi tải userscript" }, { status: 500 });
  }
}
