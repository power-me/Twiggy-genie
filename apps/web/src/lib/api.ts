export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const TOKEN_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      (data as { error?: { message?: string } })?.error?.message ??
      `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  defaultBudget: number;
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
  items: Array<{
    id: string;
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
  }>;
  totalQuantity: number;
  totalAmount: number;
  estimatedDeliveryMinutes: number | null;
  constraints: {
    userDiet: string;
    userAllergens: string[];
    defaultBudget: number;
    withinDefaultBudget: boolean;
    requiresHighValueConfirmation: boolean;
    highValueThreshold: number;
  };
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  restaurant: { id: string; name: string; cuisine: string; city: string };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }>;
  totalAmount: number;
  deliveryAddress: string;
  estimatedDeliveryMinutes: number;
  requiresHighValueConfirmation: boolean;
  highValueMessage?: string;
}

export interface OrderRecord {
  id: string;
  status: string;
  totalAmount: number;
  deliveryAddress: string;
  estimatedDeliveryTime: number;
  confirmationId: string;
  cancelReason?: string | null;
  createdAt: string;
  restaurant: { id: string; name: string; cuisine: string; city: string };
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
  }>;
  statusHistory: Array<{
    id: string;
    previousStatus: string | null;
    newStatus: string;
    note?: string | null;
    timestamp: string;
  }>;
}
