import crypto from "node:crypto";
import { prisma, type User } from "@twiggy/database";
import { AppError, sanitizeUntrustedText } from "@twiggy/shared";

export async function createGroupOrder(
  hostUser: User,
  input: { restaurantId: string; title?: string }
) {
  const restaurant = await prisma.restaurant.findUnique({ where: { id: input.restaurantId } });
  if (!restaurant) {
    throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant '${input.restaurantId}' not found.`, 404);
  }
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot start a group order.`,
      409
    );
  }

  const shareCode = `grp_${crypto.randomBytes(6).toString("base64url")}`;
  const group = await prisma.groupOrder.create({
    data: {
      shareCode,
      hostUserId: hostUser.id,
      restaurantId: restaurant.id,
      title: sanitizeUntrustedText(input.title ?? `${hostUser.name}'s Group Order`).sanitized,
      status: "OPEN",
    },
    include: { items: true },
  });

  return {
    ...group,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      cuisine: restaurant.cuisine,
      city: restaurant.city,
      isOpen: restaurant.isOpen,
    },
    totalAmount: 0,
  };
}

export async function getGroupOrderByCode(shareCode: string) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { items: { orderBy: { createdAt: "asc" } } },
  });
  if (!group) {
    throw new AppError("GROUP_ORDER_NOT_FOUND", `Group order '${shareCode}' not found.`, 404);
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: group.restaurantId },
    include: {
      dishes: {
        where: { isAvailable: true },
        orderBy: [{ rating: "desc" }, { price: "asc" }],
        take: 25,
      },
    },
  });

  const totalAmount =
    Math.round(group.items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0) * 100) / 100;

  return {
    id: group.id,
    shareCode: group.shareCode,
    title: group.title,
    status: group.status,
    restaurantId: group.restaurantId,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          cuisine: restaurant.cuisine,
          city: restaurant.city,
          isOpen: restaurant.isOpen,
          dishes: restaurant.dishes.map((d) => ({
            id: d.id,
            name: d.name,
            price: d.price,
            vegType: d.vegType,
            jainFriendly: d.jainFriendly,
            spiceLevel: d.spiceLevel,
            allergens: d.allergens,
          })),
        }
      : null,
    items: group.items.map((i) => ({
      ...i,
      subtotal: Math.round(i.unitPrice * i.quantity * 100) / 100,
    })),
    totalAmount,
  };
}

export async function addGroupOrderItem(
  shareCode: string,
  input: { contributorName: string; dishId: string; quantity?: number }
) {
  const contributorName = sanitizeUntrustedText(input.contributorName.trim()).sanitized;
  if (!contributorName) {
    throw new AppError("INVALID_CONTRIBUTOR", "Contributor name is required.", 400);
  }
  const quantity = Math.max(1, Math.min(20, Math.round(Number(input.quantity ?? 1))));

  const group = await prisma.groupOrder.findUnique({ where: { shareCode } });
  if (!group) {
    throw new AppError("GROUP_ORDER_NOT_FOUND", `Group order '${shareCode}' not found.`, 404);
  }
  if (group.status !== "OPEN") {
    throw new AppError("GROUP_ORDER_CLOSED", "This group order is no longer accepting items.", 409);
  }

  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new AppError("DISH_NOT_FOUND", `Dish '${input.dishId}' not found.`, 404);
  }
  if (!dish.restaurant.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", `${dish.restaurant.name} is closed.`, 409);
  }
  if (dish.restaurantId !== group.restaurantId) {
    throw new AppError(
      "MULTI_RESTAURANT_GROUP",
      "Friends can only add dishes from this group order's restaurant.",
      409
    );
  }
  if (!dish.isAvailable) {
    throw new AppError("DISH_UNAVAILABLE", `'${dish.name}' is currently unavailable.`, 409);
  }

  await prisma.groupOrderItem.create({
    data: {
      groupOrderId: group.id,
      contributorName,
      dishId: dish.id,
      dishName: dish.name,
      quantity,
      unitPrice: dish.price,
    },
  });

  return getGroupOrderByCode(shareCode);
}

export async function removeGroupOrderItem(hostUser: User, shareCode: string, itemId: string) {
  const group = await prisma.groupOrder.findUnique({ where: { shareCode } });
  if (!group) {
    throw new AppError("GROUP_ORDER_NOT_FOUND", `Group order '${shareCode}' not found.`, 404);
  }
  if (group.hostUserId !== hostUser.id) {
    throw new AppError("FORBIDDEN", "Only the group order host can remove items.", 403);
  }
  await prisma.groupOrderItem.deleteMany({
    where: { id: itemId, groupOrderId: group.id },
  });
  return getGroupOrderByCode(shareCode);
}
