import { prisma, type User } from "@twiggy/database";
import {
  AppError,
  calculateDeliveryEta,
  checkAllergenSafety,
  isDishDietCompatible,
  normalizeAllergenList,
  sanitizeUntrustedText,
  type DishVegType,
  type UserDiet,
} from "@twiggy/shared";
import type { GetMenuInput, SearchRestaurantsInput } from "@twiggy/validation";

export interface DishSummary {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  price: number;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  etaMinutes: number;
  rating: number;
  isAvailable: boolean;
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  location: string;
  description: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm: number;
  estimatedDeliveryMinutes: number;
  matchingDishes: DishSummary[];
}

export interface MenuResponse {
  restaurant: {
    id: string;
    name: string;
    cuisine: string;
    city: string;
    location: string;
    description: string;
    rating: number;
    openHours: string;
    isOpen: boolean;
    priceBand: number;
    distanceKm: number;
  };
  dishes: DishSummary[];
  filteredOutCount: number;
}

export async function searchRestaurants(
  input: SearchRestaurantsInput,
  user?: Pick<User, "diet" | "allergens" | "city" | "lat" | "lng" | "defaultBudget">
): Promise<{
  results: RestaurantSearchResult[];
  totalMatched: number;
  appliedConstraints: {
    city?: string;
    diet?: UserDiet;
    excludedAllergens: string[];
    maxPrice?: number;
    maxEtaMinutes?: number;
    openOnly: boolean;
  };
}> {
  const effectiveDiet = input.diet ?? (user?.diet as UserDiet | undefined);
  const excludedAllergens = normalizeAllergenList([
    ...(user?.allergens ?? []),
    ...(input.excludeAllergens ?? []),
  ]);
  const effectiveMaxPrice = input.maxPrice ?? input.budget;
  const effectiveCity = input.city ?? undefined;
  const openOnly = input.openOnly ?? true;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      ...(effectiveCity
        ? { city: { equals: effectiveCity, mode: "insensitive" } }
        : {}),
      ...(input.cuisine
        ? { cuisine: { contains: input.cuisine, mode: "insensitive" } }
        : {}),
      ...(input.minRating !== undefined ? { rating: { gte: input.minRating } } : {}),
      ...(openOnly ? { isOpen: true } : {}),
    },
    include: {
      dishes: {
        where: { isAvailable: true },
        orderBy: [{ rating: "desc" }, { price: "asc" }],
      },
    },
    orderBy: [{ rating: "desc" }, { name: "asc" }],
  });

  const q = input.query?.trim().toLowerCase();
  const matched: RestaurantSearchResult[] = [];

  for (const r of restaurants) {
    const { sanitized } = sanitizeUntrustedText(r.sanitizedDesc || r.description);
    const restaurantTextMatch =
      !q ||
      r.name.toLowerCase().includes(q) ||
      r.cuisine.toLowerCase().includes(q) ||
      r.id.toLowerCase() === q;

    const matchingDishes: DishSummary[] = [];
    for (const d of r.dishes) {
      // Diet compatibility (backend-enforced)
      if (effectiveDiet && !isDishDietCompatible(effectiveDiet, d.vegType as DishVegType, d.jainFriendly)) {
        continue;
      }
      if (input.jainFriendly === true && !(d.vegType === "veg" && d.jainFriendly)) {
        continue;
      }
      // Allergen safety (fail closed)
      if (excludedAllergens.length > 0) {
        const safety = checkAllergenSafety(excludedAllergens, d.allergens, d.name);
        if (!safety.safe) continue;
      }
      // Price constraint
      if (effectiveMaxPrice !== undefined && d.price > effectiveMaxPrice) {
        continue;
      }
      // Spice constraint
      if (input.minSpiceLevel !== undefined && d.spiceLevel < input.minSpiceLevel) {
        continue;
      }
      if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) {
        continue;
      }
      // Query match (matches either restaurant or dish name)
      if (q && !restaurantTextMatch && !d.name.toLowerCase().includes(q)) {
        continue;
      }

      const eta = calculateDeliveryEta({
        prepMinutes: d.prepMinutes,
        restaurantLat: r.lat,
        restaurantLng: r.lng,
        userLat: user?.lat,
        userLng: user?.lng,
        userCity: user?.city ?? r.city,
      });

      if (input.maxEtaMinutes !== undefined && eta.etaMinutes > input.maxEtaMinutes) {
        continue;
      }

      matchingDishes.push({
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        description: sanitizeUntrustedText(d.description).sanitized,
        price: d.price,
        vegType: d.vegType as DishVegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        isAvailable: d.isAvailable,
      });
    }

    const hasDishFilter =
      effectiveDiet !== undefined ||
      excludedAllergens.length > 0 ||
      effectiveMaxPrice !== undefined ||
      input.minSpiceLevel !== undefined ||
      input.maxSpiceLevel !== undefined ||
      input.jainFriendly !== undefined ||
      input.maxEtaMinutes !== undefined ||
      Boolean(q);

    if (hasDishFilter && matchingDishes.length === 0) {
      continue;
    }

    const baseEta = calculateDeliveryEta({
      prepMinutes:
        matchingDishes.length > 0
          ? Math.min(...matchingDishes.map((d) => d.prepMinutes))
          : 20,
      restaurantLat: r.lat,
      restaurantLng: r.lng,
      userLat: user?.lat,
      userLng: user?.lng,
      userCity: user?.city ?? r.city,
    });

    matched.push({
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      location: r.location,
      description: sanitized,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      distanceKm: baseEta.distanceKm,
      estimatedDeliveryMinutes: baseEta.etaMinutes,
      matchingDishes: matchingDishes.slice(0, 5),
    });
  }

  return {
    results: matched.slice(0, input.limit ?? 10),
    totalMatched: matched.length,
    appliedConstraints: {
      city: effectiveCity,
      diet: effectiveDiet,
      excludedAllergens,
      maxPrice: effectiveMaxPrice,
      maxEtaMinutes: input.maxEtaMinutes,
      openOnly,
    },
  };
}

export async function getRestaurantById(
  restaurantId: string,
  user?: Pick<User, "city" | "lat" | "lng">
) {
  const r = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!r) {
    throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant '${restaurantId}' not found.`, 404);
  }
  const eta = calculateDeliveryEta({
    prepMinutes: 15,
    restaurantLat: r.lat,
    restaurantLng: r.lng,
    userLat: user?.lat,
    userLng: user?.lng,
    userCity: user?.city ?? r.city,
  });

  return {
    id: r.id,
    name: r.name,
    cuisine: r.cuisine,
    city: r.city,
    location: r.location,
    description: sanitizeUntrustedText(r.sanitizedDesc || r.description).sanitized,
    rating: r.rating,
    openHours: r.openHours,
    isOpen: r.isOpen,
    priceBand: r.priceBand,
    distanceKm: eta.distanceKm,
    estimatedDeliveryMinutes: eta.etaMinutes,
  };
}

export async function getMenu(
  input: GetMenuInput,
  user?: Pick<User, "diet" | "allergens" | "city" | "lat" | "lng">
): Promise<MenuResponse> {
  const r = await prisma.restaurant.findUnique({
    where: { id: input.restaurantId },
    include: {
      dishes: {
        orderBy: [{ vegType: "asc" }, { rating: "desc" }, { price: "asc" }],
      },
    },
  });

  if (!r) {
    throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant '${input.restaurantId}' not found.`, 404);
  }

  const effectiveDiet = input.diet;
  const excludedAllergens = normalizeAllergenList(input.excludeAllergens ?? []);
  const q = input.query?.trim().toLowerCase();

  const dishes: DishSummary[] = [];
  let filteredOutCount = 0;

  for (const d of r.dishes) {
    if (effectiveDiet && !isDishDietCompatible(effectiveDiet, d.vegType as DishVegType, d.jainFriendly)) {
      filteredOutCount += 1;
      continue;
    }
    if (input.jainFriendly === true && !(d.vegType === "veg" && d.jainFriendly)) {
      filteredOutCount += 1;
      continue;
    }
    if (excludedAllergens.length > 0) {
      const safety = checkAllergenSafety(excludedAllergens, d.allergens, d.name);
      if (!safety.safe) {
        filteredOutCount += 1;
        continue;
      }
    }
    if (input.maxPrice !== undefined && d.price > input.maxPrice) {
      filteredOutCount += 1;
      continue;
    }
    if (input.minSpiceLevel !== undefined && d.spiceLevel < input.minSpiceLevel) {
      filteredOutCount += 1;
      continue;
    }
    if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) {
      filteredOutCount += 1;
      continue;
    }
    if (q && !d.name.toLowerCase().includes(q)) {
      filteredOutCount += 1;
      continue;
    }

    const eta = calculateDeliveryEta({
      prepMinutes: d.prepMinutes,
      restaurantLat: r.lat,
      restaurantLng: r.lng,
      userLat: user?.lat,
      userLng: user?.lng,
      userCity: user?.city ?? r.city,
    });

    dishes.push({
      id: d.id,
      restaurantId: d.restaurantId,
      name: d.name,
      description: sanitizeUntrustedText(d.description).sanitized,
      price: d.price,
      vegType: d.vegType as DishVegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      prepMinutes: d.prepMinutes,
      etaMinutes: eta.etaMinutes,
      rating: d.rating,
      isAvailable: d.isAvailable,
    });
  }

  const baseEta = calculateDeliveryEta({
    prepMinutes: 15,
    restaurantLat: r.lat,
    restaurantLng: r.lng,
    userLat: user?.lat,
    userLng: user?.lng,
    userCity: user?.city ?? r.city,
  });

  return {
    restaurant: {
      id: r.id,
      name: r.name,
      cuisine: r.cuisine,
      city: r.city,
      location: r.location,
      description: sanitizeUntrustedText(r.sanitizedDesc || r.description).sanitized,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      distanceKm: baseEta.distanceKm,
    },
    dishes,
    filteredOutCount,
  };
}
