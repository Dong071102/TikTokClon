import { redirect } from "next/navigation";
import TikTokFeed from "@/components/TikTokFeed";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const favRows = await prisma.userFavorite.findMany({
    where: { userId: user.userId },
    select: { mediaItemId: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <TikTokFeed
      currentUser={{
        userId: user.userId,
        username: user.username,
        email: user.email,
        role: user.role,
      }}
      initialFavorites={favRows.map((r) => r.mediaItemId)}
    />
  );
}
