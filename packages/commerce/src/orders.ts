import crypto from "node:crypto";
import { prisma, type User } from "@twiggy/database";
import {
  ALLOWED_ORDER_TRANSITIONS,
  AppError,
  calculateDeliveryEta,
  CANCELLABLE_STATUSES,
  checkAllergenSafety,
  DEFAULT_CONFIRMATION_TTL_SECONDS,
  HIGH_VALUE_CONFIRMATION_THRESHOLD,
  isDishDietCompatible,
  ORDER_LIFECYCLE_SEQUENCE,
  sanitizeUntrustedText,
  type DishVegType,
  type OrderStatus,
  type UserDiet,
} from "@twiggy/shared";
import type {
  CancelOrderInput,
  PlaceOrderInput,
  PreviewOrderInput,
} from "@twiggy/validation";

export interface CartSnapshotItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: string[];
}

export interface OrderPreviewResult {
  confirmationId: string;
  expiresAt: string;
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
  };
  items: CartSnapshotItem[];
  totalAmount: number;
  deliveryAddress: string;
  estimatedDeliveryMinutes: number;
  requiresHighValueConfirmation: boolean;
  highValueMessage?: string;
}

function computeCartHash(
  restaurantId: string,
  items: CartSnapshotItem[],
  totalAmount: number
): string {
  const canonical = JSON.stringify({
    restaurantId,
    totalAmount: Math.round(totalAmount * 100) / 100,
    items: [...items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPrice: Math.round(i.unitPrice * 100) / 100,
      })),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function generateConfirmationToken(): string {
  return `cfm_${crypto.randomBytes(24).toString("base64url")}`;
}

/**
 * Step 1 of mandatory confirmation security workflow:
 * Validates the user's cart completely and persists a single-use, user-specific,
 * expiring, cart-snapshot-bound OrderConfirmation token.
 */
export async function previewOrder(
  user: User,
  input: PreviewOrderInput = {}
): Promise<OrderPreviewResult> {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      items: {
        include: {
          dish: { include: { restaurant: true } },
        },
        orderBy: { dishId: "asc" },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    throw new AppError("EMPTY_CART", "Your cart is empty. Add dishes before previewing an order.", 400);
  }

  const restaurant = cart.items[0]!.dish.restaurant;
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot accept orders.`,
      409,
      { restaurantId: restaurant.id }
    );
  }

  const snapshotItems: CartSnapshotItem[] = [];
  for (const item of cart.items) {
    if (item.dish.restaurantId !== restaurant.id) {
      throw new AppError("MULTI_RESTAURANT_CART", "Cart contains items from multiple restaurants.", 409);
    }
    if (!item.dish.isAvailable) {
      throw new AppError("DISH_UNAVAILABLE", `'${item.dish.name}' is no longer available.`, 409);
    }
    if (!isDishDietCompatible(user.diet as UserDiet, item.dish.vegType as DishVegType, item.dish.jainFriendly)) {
      throw new AppError(
        "DIET_VIOLATION",
        `'${item.dish.name}' is incompatible with your diet (${user.diet}).`,
        422
      );
    }
    const allergenCheck = checkAllergenSafety(user.allergens, item.dish.allergens, item.dish.name);
    if (!allergenCheck.safe) {
      throw new AppError(
        "ALLERGEN_VIOLATION",
        allergenCheck.reason ?? `'${item.dish.name}' conflicts with your allergens.`,
        422
      );
    }
    snapshotItems.push({
      dishId: item.dishId,
      name: item.dish.name,
      quantity: item.quantity,
      unitPrice: item.dish.price,
      subtotal: Math.round(item.dish.price * item.quantity * 100) / 100,
      vegType: item.dish.vegType as DishVegType,
      jainFriendly: item.dish.jainFriendly,
      allergens: item.dish.allergens,
    });
  }

  const totalAmount = Math.round(snapshotItems.reduce((s, i) => s + i.subtotal, 0) * 100) / 100;
  if (input.maxBudget !== undefined && totalAmount > input.maxBudget) {
    throw new AppError(
      "BUDGET_EXCEEDED",
      `Order total ₹${Math.round(totalAmount)} exceeds requested budget of ₹${Math.round(input.maxBudget)}.`,
      422
    );
  }

  const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
  const eta = calculateDeliveryEta({
    prepMinutes: maxPrep,
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: user.lat,
    userLng: user.lng,
    userCity: user.city,
  });

  const deliveryAddress = sanitizeUntrustedText(
    input.deliveryAddress ?? user.address ?? `${user.city} City Centre`
  ).sanitized;

  const cartHash = computeCartHash(restaurant.id, snapshotItems, totalAmount);
  const confirmationToken = generateConfirmationToken();
  const expiresAt = new Date(Date.now() + DEFAULT_CONFIRMATION_TTL_SECONDS * 1000);
  const requiresHighValueConfirmation = totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD;

  await prisma.orderConfirmation.create({
    data: {
      token: confirmationToken,
      userId: user.id,
      restaurantId: restaurant.id,
      cartSnapshot: snapshotItems as unknown as object,
      cartHash,
      totalAmount,
      deliveryAddress,
      estimatedDeliveryTime: eta.etaMinutes,
      requiresHighValueAck: requiresHighValueConfirmation,
      expiresAt,
    },
  });

  return {
    confirmationId: confirmationToken,
    expiresAt: expiresAt.toISOString(),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      cuisine: restaurant.cuisine,
      city: restaurant.city,
    },
    items: snapshotItems,
    totalAmount,
    deliveryAddress,
    estimatedDeliveryMinutes: eta.etaMinutes,
    requiresHighValueConfirmation,
    ...(requiresHighValueConfirmation
      ? {
          highValueMessage: `This order totals ₹${Math.round(totalAmount)}, which exceeds the ₹${HIGH_VALUE_CONFIRMATION_THRESHOLD} threshold. Please explicitly confirm that you want to proceed.`,
        }
      : {}),
  };
}

/**
 * Step 2 of mandatory confirmation security workflow:
 * Atomically verifies and consumes the server-issued confirmation token,
 * checks user ownership, expiry, single-use, exact cart hash, restaurant open status,
 * diet/allergen safety, and ₹2,000 high-value confirmation threshold.
 */
export async function placeOrder(user: User, input: PlaceOrderInput) {
  const confirmationToken = input.confirmationId?.trim();
  if (!confirmationToken) {
    throw new AppError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmationId from preview_order is required before placing an order.",
      400
    );
  }

  const createdOrder = await prisma.$transaction(
    async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { token: confirmationToken },
    });

    if (!confirmation) {
      throw new AppError("INVALID_CONFIRMATION", "Invalid or unknown confirmation ID.", 403);
    }
    if (confirmation.userId !== user.id) {
      throw new AppError(
        "CONFIRMATION_USER_MISMATCH",
        "This confirmation ID does not belong to the authenticated user.",
        403
      );
    }
    if (confirmation.usedAt !== null) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation ID has already been used.",
        409
      );
    }
    if (confirmation.expiresAt.getTime() < Date.now()) {
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This confirmation ID has expired. Please call preview_order again.",
        409
      );
    }

    // Re-check high-value threshold
    if (
      (confirmation.requiresHighValueAck ||
        confirmation.totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD) &&
      input.highValueConfirmed !== true
    ) {
      throw new AppError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${Math.round(confirmation.totalAmount)} exceeds ₹${HIGH_VALUE_CONFIRMATION_THRESHOLD}. Explicit high-value confirmation is required.`,
        422,
        {
          totalAmount: confirmation.totalAmount,
          threshold: HIGH_VALUE_CONFIRMATION_THRESHOLD,
        }
      );
    }

    // Fetch current cart and ensure exact match with preview snapshot
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: {
        items: {
          include: {
            dish: { include: { restaurant: true } },
          },
          orderBy: { dishId: "asc" },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new AppError("EMPTY_CART", "Cart is empty or was modified after preview.", 409);
    }

    const restaurant = cart.items[0]!.dish.restaurant;
    if (!restaurant.isOpen) {
      throw new AppError(
        "RESTAURANT_CLOSED",
        `${restaurant.name} is currently closed and cannot accept orders.`,
        409
      );
    }

    const currentItems: CartSnapshotItem[] = [];
    for (const item of cart.items) {
      if (!item.dish.isAvailable) {
        throw new AppError("DISH_UNAVAILABLE", `'${item.dish.name}' is no longer available.`, 409);
      }
      if (!isDishDietCompatible(user.diet as UserDiet, item.dish.vegType as DishVegType, item.dish.jainFriendly)) {
        throw new AppError("DIET_VIOLATION", `'${item.dish.name}' violates your diet profile.`, 422);
      }
      const allergenCheck = checkAllergenSafety(user.allergens, item.dish.allergens, item.dish.name);
      if (!allergenCheck.safe) {
        throw new AppError(
          "ALLERGEN_VIOLATION",
          allergenCheck.reason ?? `'${item.dish.name}' violates your allergen profile.`,
          422
        );
      }
      currentItems.push({
        dishId: item.dishId,
        name: item.dish.name,
        quantity: item.quantity,
        unitPrice: item.dish.price,
        subtotal: Math.round(item.dish.price * item.quantity * 100) / 100,
        vegType: item.dish.vegType as DishVegType,
        jainFriendly: item.dish.jainFriendly,
        allergens: item.dish.allergens,
      });
    }

    const currentTotal = Math.round(currentItems.reduce((s, i) => s + i.subtotal, 0) * 100) / 100;
    const currentHash = computeCartHash(restaurant.id, currentItems, currentTotal);

    if (
      currentHash !== confirmation.cartHash ||
      Math.abs(currentTotal - confirmation.totalAmount) > 0.01
    ) {
      throw new AppError(
        "CART_MODIFIED",
        "Your cart or prices changed after preview_order. Please call preview_order again.",
        409
      );
    }

    // Atomic conditional consume prevents concurrent double-placement
    const consumed = await tx.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { usedAt: new Date() },
    });

    if (consumed.count !== 1) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "Confirmation ID was already consumed by another request.",
        409
      );
    }

    const order = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: restaurant.id,
        status: "PLACED",
        totalAmount: confirmation.totalAmount,
        deliveryAddress: input.deliveryAddress
          ? sanitizeUntrustedText(input.deliveryAddress).sanitized
          : confirmation.deliveryAddress,
        estimatedDeliveryTime: confirmation.estimatedDeliveryTime,
        confirmationId: confirmationToken,
        items: {
          create: currentItems.map((i) => ({
            dishId: i.dishId,
            dishName: i.name,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
          })),
        },
        statusHistory: {
          create: {
            previousStatus: null,
            newStatus: "PLACED",
            note: "Order placed with verified confirmation ID.",
          },
        },
      },
      include: {
        restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
        items: true,
        statusHistory: { orderBy: { timestamp: "asc" } },
      },
    });

    // Clear cart after successful order
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

    return order;
  }, { maxWait: 10000, timeout: 20000 });

  // Record non-critical preference memory after transaction commits
  await prisma.preferenceMemory
    .create({
      data: {
        userId: user.id,
        preference: `Ordered from ${createdOrder.restaurant.name}: ${createdOrder.items.map((i) => `${i.quantity}x ${i.dishName}`).join(", ")}`,
        source: "order_history",
      },
    })
    .catch(() => {
      // Never fail an order due to preference memory logging
    });

  return createdOrder;
}

export async function listUserOrders(userId: string) {
  return prisma.order.findMany({
    where: { userId },
    include: {
      restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
      items: true,
      statusHistory: { orderBy: { timestamp: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function trackOrder(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    include: {
      restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
      items: true,
      statusHistory: { orderBy: { timestamp: "asc" } },
    },
  });

  if (!order) {
    throw new AppError("ORDER_NOT_FOUND", `Order '${orderId}' not found for this user.`, 404);
  }
  return order;
}

export async function cancelOrder(userId: string, input: CancelOrderInput) {
  return prisma.$transaction(
    async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: input.orderId, userId },
    });
    if (!order) {
      throw new AppError("ORDER_NOT_FOUND", `Order '${input.orderId}' not found for this user.`, 404);
    }
    if (!CANCELLABLE_STATUSES.has(order.status as OrderStatus)) {
      throw new AppError(
        "ORDER_NOT_CANCELLABLE",
        `Order in status '${order.status}' cannot be cancelled.`,
        409,
        { currentStatus: order.status }
      );
    }

    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelReason: input.reason ?? "Cancelled by user",
        statusHistory: {
          create: {
            previousStatus: order.status,
            newStatus: "CANCELLED",
            note: input.reason ?? "Cancelled by user",
          },
        },
      },
      include: {
        restaurant: { select: { id: true, name: true, cuisine: true, city: true } },
        items: true,
        statusHistory: { orderBy: { timestamp: "asc" } },
      },
    });

    return updated;
  }, { maxWait: 10000, timeout: 20000 });
}

export async function transitionOrderStatus(
  orderId: string,
  nextStatus: OrderStatus,
  note?: string
) {
  return prisma.$transaction(
    async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new AppError("ORDER_NOT_FOUND", `Order '${orderId}' not found.`, 404);
    }
    const allowed = ALLOWED_ORDER_TRANSITIONS[order.status as OrderStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        "INVALID_STATUS_TRANSITION",
        `Cannot transition order from '${order.status}' to '${nextStatus}'.`,
        409
      );
    }
    return tx.order.update({
      where: { id: orderId },
      data: {
        status: nextStatus,
        statusHistory: {
          create: {
            previousStatus: order.status,
            newStatus: nextStatus,
            note: note ?? `Order moved to ${nextStatus}`,
          },
        },
      },
    });
  }, { maxWait: 10000, timeout: 20000 });
}

/**
 * Background Order Lifecycle Simulator:
 * PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 */
export class OrderLifecycleSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly intervalMs: number = Number(process.env.ORDER_SIM_INTERVAL_MS ?? 15000)) {}

  start(): void {
    if (this.timer || this.intervalMs <= 0) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let advanced = 0;

    try {
      const activeOrders = await prisma.order.findMany({
        where: {
          status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
        },
        select: { id: true, status: true, updatedAt: true },
        take: 100,
      });

      const now = Date.now();
      for (const order of activeOrders) {
        if (now - order.updatedAt.getTime() < this.intervalMs) continue;
        const idx = ORDER_LIFECYCLE_SEQUENCE.indexOf(order.status as OrderStatus);
        if (idx >= 0 && idx < ORDER_LIFECYCLE_SEQUENCE.length - 1) {
          const next = ORDER_LIFECYCLE_SEQUENCE[idx + 1]!;
          await transitionOrderStatus(order.id, next, `Simulator transitioned order to ${next}`);
          advanced += 1;
        }
      }
    } catch {
      // Simulator errors must never crash the API process
    } finally {
      this.running = false;
    }

    return advanced;
  }
}
