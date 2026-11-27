import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "./prisma";

const JWT_SECRET = process.env.JWT_SECRET || "tiktok_clone_jwt_fallback_secret_key";
const TOKEN_COOKIE_NAME = "tiktok_admin_token";

export type UserRole = "ADMIN" | "CLIENT";

export interface TokenPayload {
  userId: string;
  email: string;
  username: string;
  role: UserRole;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as Partial<TokenPayload>;
    if (!decoded || !decoded.userId || !decoded.email || !decoded.username) return null;
    return {
      userId: decoded.userId,
      email: decoded.email,
      username: decoded.username,
      role: decoded.role === "CLIENT" ? "CLIENT" : "ADMIN",
    };
  } catch {
    return null;
  }
}

async function resolveActiveUser(payload: TokenPayload | null): Promise<TokenPayload | null> {
  if (!payload) return null;
  try {
    const dbUser = await prisma.adminUser.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, username: true, role: true, isActive: true },
    });
    if (!dbUser || !dbUser.isActive) return null;
    return {
      userId: dbUser.id,
      email: dbUser.email,
      username: dbUser.username,
      role: dbUser.role as UserRole,
    };
  } catch {
    return null;
  }
}

export async function getCurrentUser(request?: Request): Promise<TokenPayload | null> {
  // 1. Hỗ trợ Authorization Bearer hoặc x-admin-token từ Bookmarklet hoặc API client
  if (request) {
    const authHeader = request.headers.get("authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const user = await resolveActiveUser(verifyToken(authHeader.substring(7).trim()));
      if (user) return user;
    }
    const customToken = request.headers.get("x-admin-token");
    if (customToken) {
      const user = await resolveActiveUser(verifyToken(customToken.trim()));
      if (user) return user;
    }
  }

  // 2. Kiểm tra Cookie đăng nhập từ trình duyệt
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(TOKEN_COOKIE_NAME)?.value;
    if (token) {
      return await resolveActiveUser(verifyToken(token));
    }
  } catch {}

  return null;
}

export async function getCurrentAdmin(request?: Request): Promise<TokenPayload | null> {
  const user = await getCurrentUser(request);
  if (user) {
    return user.role === "ADMIN" ? user : null;
  }

  // 3. Hỗ trợ cho Bookmarklet chạy từ trình duyệt người dùng gọi về máy chủ local
  if (request) {
    const host = request.headers.get("host") || "";
    if (host.includes("localhost:6789") || host.includes("127.0.0.1:6789")) {
      try {
        const defaultAdmin = await prisma.adminUser.findFirst({
          where: { role: "ADMIN", isActive: true },
        });
        if (defaultAdmin) {
          return {
            userId: defaultAdmin.id,
            email: defaultAdmin.email,
            username: defaultAdmin.username,
            role: "ADMIN",
          };
        }
      } catch {}
    }
  }

  return null;
}

export async function ensureDefaultAdmin() {
  const adminEmail = process.env.ADMIN_EMAIL || "vubadong071102@gmail.com";
  const adminUsername = process.env.ADMIN_USERNAME || "admin";
  const defaultPassword = process.env.ADMIN_PASSWORD || "0711Vubadong02@";

  try {
    const existing = await prisma.adminUser.findFirst({
      where: {
        OR: [{ email: adminEmail }, { username: adminUsername }],
      },
    });

    if (!existing) {
      const hashedPassword = await bcrypt.hash(defaultPassword, 10);
      await prisma.adminUser.create({
        data: {
          email: adminEmail,
          username: adminUsername,
          password: hashedPassword,
          role: "ADMIN",
          isActive: true,
        },
      });
      console.log(`[AUTH] Initialized default admin: ${adminEmail}`);
    }
  } catch (err) {
    console.error("[AUTH] Error ensuring default admin:", err);
  }
}
