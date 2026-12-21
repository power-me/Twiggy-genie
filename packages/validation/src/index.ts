import { z } from "zod";

export const userDietSchema = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export const dishVegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export const orderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().email("Valid email is required").max(255),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  city: z.string().trim().min(1).max(80).default("Bengaluru"),
  address: z.string().trim().min(1).max(300).default("MG Road, Bengaluru"),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: userDietSchema.default("veg"),
  allergens: z.array(z.string().trim().min(1).max(50)).default([]),
  defaultBudget: z.number().positive().max(100000).default(500),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().min(1).max(300).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  diet: userDietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(50)).optional(),
  defaultBudget: z.number().positive().max(100000).optional(),
});

/**
 * Mandatory automated evaluation token endpoint contract:
 * POST /api/eval/token
 */
export const evalTokenRequestSchema = z.object({
  diet: userDietSchema,
  allergens: z.array(z.string().trim().min(1).max(50)).default([]),
  city: z.string().trim().min(1).max(80).default("Bengaluru"),
  budget: z.number().positive().max(100000).default(500),
});

export const searchRestaurantsInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  diet: userDietSchema.optional(),
  maxPrice: z.number().positive().max(100000).optional(),
  budget: z.number().positive().max(100000).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  excludeAllergens: z.array(z.string().trim().min(1).max(50)).optional(),
  jainFriendly: z.boolean().optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().max(180).optional(),
  openOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).default(10),
});

export const getMenuInputSchema = z.object({
  restaurantId: z.string().trim().min(1).max(40),
  diet: userDietSchema.optional(),
  maxPrice: z.number().positive().max(100000).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  excludeAllergens: z.array(z.string().trim().min(1).max(50)).optional(),
  jainFriendly: z.boolean().optional(),
  query: z.string().trim().max(120).optional(),
});

export const addToCartInputSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(50).default(1),
  budgetOverride: z.number().positive().max(100000).optional(),
  allowOverBudget: z.boolean().optional(),
});

export const updateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
  allowOverBudget: z.boolean().optional(),
});

export const viewCartInputSchema = z.object({});

export const previewOrderInputSchema = z.object({
  deliveryAddress: z.string().trim().min(1).max(300).optional(),
  maxBudget: z.number().positive().max(100000).optional(),
});

export const placeOrderInputSchema = z.object({
  confirmationId: z.string().trim().min(1, "confirmationId is required").max(128),
  deliveryAddress: z.string().trim().min(1).max(300).optional(),
  highValueConfirmed: z.boolean().optional(),
});

export const trackOrderInputSchema = z.object({
  orderId: z.string().trim().min(1).max(80),
});

export const cancelOrderInputSchema = z.object({
  orderId: z.string().trim().min(1).max(80),
  reason: z.string().trim().max(250).optional(),
});

export const agentChatRequestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().trim().max(100).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .max(40)
    .optional(),
  confirmationId: z.string().trim().max(128).optional(),
  highValueConfirmed: z.boolean().optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type EvalTokenRequestInput = z.infer<typeof evalTokenRequestSchema>;
export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema>;
export type GetMenuInput = z.infer<typeof getMenuInputSchema>;
export type AddToCartInput = z.infer<typeof addToCartInputSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type PreviewOrderInput = z.infer<typeof previewOrderInputSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;
export type TrackOrderInput = z.infer<typeof trackOrderInputSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderInputSchema>;
export type AgentChatRequest = z.infer<typeof agentChatRequestSchema>;
