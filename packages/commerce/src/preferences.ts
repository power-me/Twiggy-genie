import { prisma } from "@twiggy/database";

export async function getUserPreferences(userId: string, limit = 10) {
  return prisma.preferenceMemory.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

export async function getUserUsualOrderSuggestion(userId: string) {
  const recentOrders = await prisma.order.findMany({
    where: { userId, status: { not: "CANCELLED" } },
    include: {
      restaurant: { select: { id: true, name: true, isOpen: true } },
      items: { select: { dishId: true, dishName: true, quantity: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  if (recentOrders.length === 0) return null;

  const counts = new Map<
    string,
    { count: number; restaurantId: string; restaurantName: string; isOpen: boolean; items: typeof recentOrders[0]["items"] }
  >();
  for (const order of recentOrders) {
    const key = order.restaurantId;
    const prev = counts.get(key);
    counts.set(key, {
      count: (prev?.count ?? 0) + 1,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurant.name,
      isOpen: order.restaurant.isOpen,
      items: order.items,
    });
  }

  return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}
