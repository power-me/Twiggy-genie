import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPrisma: PrismaClient | undefined;
}

export const prisma =
  globalThis.__twiggyPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalThis.__twiggyPrisma = prisma;
}

export { importTwiggyDataset } from "./importer.js";
export type { ImportStats } from "./importer.js";
export { PrismaClient, Prisma } from "@prisma/client";
export type {
  User,
  Restaurant,
  Dish,
  Cart,
  CartItem,
  Order,
  OrderItem,
  OrderStatusHistory,
  OrderConfirmation,
  PreferenceMemory,
} from "@prisma/client";
