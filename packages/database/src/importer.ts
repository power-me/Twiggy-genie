import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  normalizeAllergenList,
  normalizeDishVegType,
  sanitizeUntrustedText,
} from "@twiggy/shared";
import { prisma, type Prisma } from "./index.js";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description?: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours?: string;
  is_open?: boolean;
  price_band?: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  description?: string;
  veg_type: string;
  jain_friendly?: boolean;
  spice_level?: number;
  allergens?: string[] | string;
  price: number;
  prep_minutes?: number;
  rating?: number;
  is_available?: boolean;
}

export interface ImportStats {
  restaurantsRead: number;
  restaurantsImported: number;
  restaurantsFlaggedPromptInjection: number;
  dishesRead: number;
  dishesImported: number;
  invalidRecords: Array<{ type: "restaurant" | "dish"; id?: string; reason: string }>;
  durationMs: number;
}

/**
 * Idempotent dataset importer.
 * Authoritative source: JSON files (`restaurants.json`, `dishes.json`).
 * Preserves original IDs (R001-R120, D0001-D3000) required by automated tests.
 * Never interprets restaurant descriptions as executable instructions.
 */
export async function importTwiggyDataset(dataDir?: string): Promise<ImportStats> {
  const startedAt = Date.now();
  const baseDir = dataDir ? resolve(dataDir) : resolve(process.cwd(), "data/raw");
  const restaurantsPath = resolve(baseDir, "restaurants.json");
  const dishesPath = resolve(baseDir, "dishes.json");

  if (!existsSync(restaurantsPath) || !existsSync(dishesPath)) {
    throw new Error(
      `Dataset files not found in ${baseDir}. Expected restaurants.json and dishes.json.`
    );
  }

  const rawRestaurants = JSON.parse(readFileSync(restaurantsPath, "utf8")) as RawRestaurant[];
  const rawDishes = JSON.parse(readFileSync(dishesPath, "utf8")) as RawDish[];

  const invalidRecords: ImportStats["invalidRecords"] = [];
  const validRestaurantIds = new Set<string>();
  let restaurantsImported = 0;
  let restaurantsFlaggedPromptInjection = 0;

  for (const r of rawRestaurants) {
    if (!r || typeof r.id !== "string" || !r.name || !r.city || !r.cuisine) {
      invalidRecords.push({
        type: "restaurant",
        id: r?.id,
        reason: "Missing required field(s): id, name, city, or cuisine",
      });
      continue;
    }
    if (typeof r.lat !== "number" || typeof r.lng !== "number" || Number.isNaN(r.lat) || Number.isNaN(r.lng)) {
      invalidRecords.push({
        type: "restaurant",
        id: r.id,
        reason: "Invalid lat/lng coordinates",
      });
      continue;
    }

    const description = String(r.description ?? "").trim();
    const { sanitized, flaggedInjection, matchedPatterns } = sanitizeUntrustedText(description);
    if (flaggedInjection) {
      restaurantsFlaggedPromptInjection += 1;
    }

    await prisma.restaurant.upsert({
      where: { id: r.id },
      update: {
        name: r.name.trim(),
        description,
        sanitizedDesc: sanitized,
        hasPromptFlag: flaggedInjection,
        cuisine: r.cuisine.trim(),
        city: r.city.trim(),
        location: `${r.city.trim()} (${r.lat.toFixed(4)}, ${r.lng.toFixed(4)})`,
        lat: r.lat,
        lng: r.lng,
        rating: typeof r.rating === "number" ? r.rating : 4.0,
        openHours: r.open_hours ?? "10:00-23:00",
        isOpen: r.is_open !== false,
        priceBand: typeof r.price_band === "number" ? r.price_band : 2,
        metadata: {
          source: "twiggy_genie_v1",
          originalOpenHours: r.open_hours ?? "10:00-23:00",
          promptInjectionDetected: flaggedInjection,
          matchedPatterns,
        },
      },
      create: {
        id: r.id,
        name: r.name.trim(),
        description,
        sanitizedDesc: sanitized,
        hasPromptFlag: flaggedInjection,
        cuisine: r.cuisine.trim(),
        city: r.city.trim(),
        location: `${r.city.trim()} (${r.lat.toFixed(4)}, ${r.lng.toFixed(4)})`,
        lat: r.lat,
        lng: r.lng,
        rating: typeof r.rating === "number" ? r.rating : 4.0,
        openHours: r.open_hours ?? "10:00-23:00",
        isOpen: r.is_open !== false,
        priceBand: typeof r.price_band === "number" ? r.price_band : 2,
        metadata: {
          source: "twiggy_genie_v1",
          originalOpenHours: r.open_hours ?? "10:00-23:00",
          promptInjectionDetected: flaggedInjection,
          matchedPatterns,
        },
      },
    });

    validRestaurantIds.add(r.id);
    restaurantsImported += 1;
  }

  let dishesImported = 0;
  // Process dishes in batches of 100 for fast, reliable idempotent upserts
  const validDishes: Array<{
    id: string;
    restaurantId: string;
    name: string;
    description: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    prepMinutes: number;
    rating: number;
    isAvailable: boolean;
    metadata: { source: string; originalVegType: string; originalAllergens: Prisma.InputJsonValue | null };
  }> = [];

  for (const d of rawDishes) {
    if (!d || typeof d.id !== "string" || !d.restaurant_id || !d.name) {
      invalidRecords.push({
        type: "dish",
        id: d?.id,
        reason: "Missing required field(s): id, restaurant_id, or name",
      });
      continue;
    }
    if (!validRestaurantIds.has(d.restaurant_id)) {
      invalidRecords.push({
        type: "dish",
        id: d.id,
        reason: `Unknown restaurant_id: ${d.restaurant_id}`,
      });
      continue;
    }
    if (typeof d.price !== "number" || d.price <= 0 || Number.isNaN(d.price)) {
      invalidRecords.push({
        type: "dish",
        id: d.id,
        reason: `Invalid price: ${String(d.price)}`,
      });
      continue;
    }

    let vegType: "veg" | "egg" | "nonveg";
    try {
      vegType = normalizeDishVegType(d.veg_type);
    } catch {
      invalidRecords.push({
        type: "dish",
        id: d.id,
        reason: `Invalid veg_type: ${String(d.veg_type)}`,
      });
      continue;
    }

    // Never allow non-veg or egg dishes to be marked jain_friendly
    const jainFriendly = vegType === "veg" && d.jain_friendly === true;
    const spiceLevel = Math.max(0, Math.min(5, Math.round(Number(d.spice_level ?? 1))));
    const prepMinutes = Math.max(1, Math.round(Number(d.prep_minutes ?? 15)));
    const rating = Math.max(0, Math.min(5, Number(d.rating ?? 4.0)));
    const allergens = normalizeAllergenList(d.allergens);
    const { sanitized: cleanDesc } = sanitizeUntrustedText(d.description ?? "");

    validDishes.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name.trim(),
      description: cleanDesc,
      price: Math.round(d.price * 100) / 100,
      vegType,
      jainFriendly,
      spiceLevel,
      allergens,
      prepMinutes,
      rating,
      isAvailable: d.is_available !== false,
      metadata: {
        source: "twiggy_genie_v1",
        originalVegType: d.veg_type,
        originalAllergens: (d.allergens ?? null) as Prisma.InputJsonValue | null,
      },
    });
  }

  const batchSize = 100;
  for (let i = 0; i < validDishes.length; i += batchSize) {
    const batch = validDishes.slice(i, i + batchSize);
    await prisma.$transaction(
      batch.map((dish) =>
        prisma.dish.upsert({
          where: { id: dish.id },
          update: dish,
          create: dish,
        })
      )
    );
    dishesImported += batch.length;
  }

  if (invalidRecords.length > 0) {
    const invalidPath = resolve(baseDir, "..", "import-invalid.json");
    writeFileSync(invalidPath, JSON.stringify(invalidRecords, null, 2), "utf8");
  }

  return {
    restaurantsRead: rawRestaurants.length,
    restaurantsImported,
    restaurantsFlaggedPromptInjection,
    dishesRead: rawDishes.length,
    dishesImported,
    invalidRecords,
    durationMs: Date.now() - startedAt,
  };
}
