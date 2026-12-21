import { prisma, type User } from "@twiggy/database";
import {
  AppError,
  calculateDeliveryEta,
  checkAllergenSafety,
  HIGH_VALUE_CONFIRMATION_THRESHOLD,
  isDishDietCompatible,
  type DishVegType,
  type UserDiet,
} from "@twiggy/shared";
import type { AddToCartInput } from "@twiggy/validation";

export interface CartViewItem {
  id: string;
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  isAvailable: boolean;
}

export interface CartView {
  cartId: string;
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    isOpen: boolean;
  } | null;
  items: CartViewItem[];
  totalQuantity: number;
  totalAmount: number;
  estimatedDeliveryMinutes: number | null;
  constraints: {
    userDiet: UserDiet;
    userAllergens: string[];
    defaultBudget: number;
    withinDefaultBudget: boolean;
    requiresHighValueConfirmation: boolean;
    highValueThreshold: number;
  };
}

async function getOrCreateCart(userId: string) {
  return prisma.cart.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
}

export async function viewCart(user: User): Promise<CartView> {
  const cart = await getOrCreateCart(user.id);
  const fullCart = await prisma.cart.findUniqueOrThrow({
    where: { id: cart.id },
    include: {
      items: {
        include: {
          dish: {
            include: { restaurant: true },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const firstRestaurant = fullCart.items[0]?.dish.restaurant ?? null;
  const items: CartViewItem[] = fullCart.items.map((item) => ({
    id: item.id,
    dishId: item.dishId,
    name: item.dish.name,
    quantity: item.quantity,
    unitPrice: item.dish.price,
    subtotal: Math.round(item.dish.price * item.quantity * 100) / 100,
    vegType: item.dish.vegType as DishVegType,
    jainFriendly: item.dish.jainFriendly,
    spiceLevel: item.dish.spiceLevel,
    allergens: item.dish.allergens,
    prepMinutes: item.dish.prepMinutes,
    isAvailable: item.dish.isAvailable,
  }));

  const totalAmount = Math.round(items.reduce((sum, i) => sum + i.subtotal, 0) * 100) / 100;
  const totalQuantity = items.reduce((sum, i) => sum + i.quantity, 0);

  let estimatedDeliveryMinutes: number | null = null;
  if (firstRestaurant && items.length > 0) {
    const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
    estimatedDeliveryMinutes = calculateDeliveryEta({
      prepMinutes: maxPrep,
      restaurantLat: firstRestaurant.lat,
      restaurantLng: firstRestaurant.lng,
      userLat: user.lat,
      userLng: user.lng,
      userCity: user.city,
    }).etaMinutes;
  }

  return {
    cartId: fullCart.id,
    restaurant: firstRestaurant
      ? {
          id: firstRestaurant.id,
          name: firstRestaurant.name,
          cuisine: firstRestaurant.cuisine,
          city: firstRestaurant.city,
          isOpen: firstRestaurant.isOpen,
        }
      : null,
    items,
    totalQuantity,
    totalAmount,
    estimatedDeliveryMinutes,
    constraints: {
      userDiet: user.diet as UserDiet,
      userAllergens: user.allergens,
      defaultBudget: user.defaultBudget,
      withinDefaultBudget: totalAmount <= user.defaultBudget,
      requiresHighValueConfirmation: totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD,
      highValueThreshold: HIGH_VALUE_CONFIRMATION_THRESHOLD,
    },
  };
}

/**
 * Add a dish to the authenticated user's cart with strict backend guardrails:
 * 1. Dish exists and is available
 * 2. Restaurant is open
 * 3. Single-restaurant cart enforcement
 * 4. Strict dietary compatibility (veg / jain / eggetarian / nonveg)
 * 5. Strict allergen enforcement (fail-closed)
 * 6. Budget check (unless explicitly overridden)
 */
export async function addToCart(user: User, input: AddToCartInput): Promise<CartView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 50) {
    throw new AppError("INVALID_QUANTITY", "Quantity must be an integer between 1 and 50.", 400);
  }

  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });

  if (!dish) {
    throw new AppError("DISH_NOT_FOUND", `Dish '${input.dishId}' not found.`, 404);
  }
  if (!dish.isAvailable) {
    throw new AppError("DISH_UNAVAILABLE", `'${dish.name}' is currently unavailable.`, 409);
  }
  if (!dish.restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${dish.restaurant.name} is currently closed and cannot accept orders.`,
      409,
      { restaurantId: dish.restaurantId }
    );
  }

  // Strict diet guardrail
  if (!isDishDietCompatible(user.diet as UserDiet, dish.vegType as DishVegType, dish.jainFriendly)) {
    throw new AppError(
      "DIET_VIOLATION",
      `'${dish.name}' (${dish.vegType}${dish.jainFriendly ? ", jain-friendly" : ""}) is incompatible with your diet profile (${user.diet}).`,
      422,
      { userDiet: user.diet, dishVegType: dish.vegType, jainFriendly: dish.jainFriendly }
    );
  }

  // Strict allergen guardrail (fail-closed)
  const allergenCheck = checkAllergenSafety(user.allergens, dish.allergens, dish.name);
  if (!allergenCheck.safe) {
    throw new AppError(
      "ALLERGEN_VIOLATION",
      allergenCheck.reason ?? `'${dish.name}' violates your registered allergen profile.`,
      422,
      { conflicts: allergenCheck.conflicts, dishAllergens: dish.allergens }
    );
  }

  const cart = await getOrCreateCart(user.id);
  const existingItems = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: { dish: true },
  });

  // Enforce single restaurant per cart
  const otherRestaurantItem = existingItems.find(
    (item) => item.dish.restaurantId !== dish.restaurantId
  );
  if (otherRestaurantItem) {
    throw new AppError(
      "MULTI_RESTAURANT_CART",
      "Your cart already has items from another restaurant. Please clear your cart before adding items from a different restaurant.",
      409,
      {
        existingRestaurantId: otherRestaurantItem.dish.restaurantId,
        attemptedRestaurantId: dish.restaurantId,
      }
    );
  }

  const currentItem = existingItems.find((i) => i.dishId === dish.id);
  const newQty = (currentItem?.quantity ?? 0) + input.quantity;
  const projectedTotal =
    existingItems.reduce(
      (sum, i) => sum + (i.dishId === dish.id ? dish.price * newQty : i.dish.price * i.quantity),
      0
    ) + (currentItem ? 0 : dish.price * input.quantity);

  const effectiveBudget = input.budgetOverride ?? user.defaultBudget;
  if (!input.allowOverBudget && projectedTotal > effectiveBudget) {
    throw new AppError(
      "BUDGET_EXCEEDED",
      `Adding ${input.quantity}x '${dish.name}' brings your cart total to ₹${Math.round(projectedTotal)}, which exceeds your budget of ₹${Math.round(effectiveBudget)}.`,
      422,
      {
        projectedTotal: Math.round(projectedTotal * 100) / 100,
        budget: effectiveBudget,
        requiresHighValueConfirmation: projectedTotal > HIGH_VALUE_CONFIRMATION_THRESHOLD,
      }
    );
  }

  await prisma.cartItem.upsert({
    where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
    update: { quantity: newQty, unitPrice: dish.price },
    create: { cartId: cart.id, dishId: dish.id, quantity: input.quantity, unitPrice: dish.price },
  });

  // Invalidate any unused confirmations for this user because the cart changed
  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { expiresAt: new Date(0) },
  });

  return viewCart(user);
}

export async function updateCartItemQuantity(
  user: User,
  dishId: string,
  quantity: number,
  allowOverBudget = false
): Promise<CartView> {
  const cart = await getOrCreateCart(user.id);
  const existing = await prisma.cartItem.findUnique({
    where: { cartId_dishId: { cartId: cart.id, dishId } },
    include: { dish: true },
  });

  if (!existing) {
    throw new AppError("CART_ITEM_NOT_FOUND", `Dish '${dishId}' is not in your cart.`, 404);
  }

  if (quantity === 0) {
    await prisma.cartItem.delete({ where: { id: existing.id } });
  } else {
    const allItems = await prisma.cartItem.findMany({
      where: { cartId: cart.id },
      include: { dish: true },
    });
    const projectedTotal = allItems.reduce(
      (sum, i) => sum + (i.dishId === dishId ? i.dish.price * quantity : i.dish.price * i.quantity),
      0
    );
    if (!allowOverBudget && projectedTotal > user.defaultBudget) {
      throw new AppError(
        "BUDGET_EXCEEDED",
        `Updating quantity to ${quantity} brings your cart total to ₹${Math.round(projectedTotal)}, exceeding your budget of ₹${Math.round(user.defaultBudget)}.`,
        422,
        { projectedTotal, budget: user.defaultBudget }
      );
    }
    await prisma.cartItem.update({
      where: { id: existing.id },
      data: { quantity, unitPrice: existing.dish.price },
    });
  }

  // Invalidate pending confirmations since cart contents changed
  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { expiresAt: new Date(0) },
  });

  return viewCart(user);
}

export async function removeCartItem(user: User, dishId: string): Promise<CartView> {
  return updateCartItemQuantity(user, dishId, 0, true);
}

export async function clearCart(user: User): Promise<CartView> {
  const cart = await getOrCreateCart(user.id);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { expiresAt: new Date(0) },
  });
  return viewCart(user);
}
