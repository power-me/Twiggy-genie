import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_ORDER_TRANSITIONS,
  CANCELLABLE_STATUSES,
  checkAllergenSafety,
  isDishDietCompatible,
  normalizeAllergenList,
  normalizeDishVegType,
  sanitizeUntrustedText,
} from "@twiggy/shared";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  is_open: boolean;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
}

describe("Dataset integrity & adversarial sanitization (twiggy_genie_v1)", () => {
  const base = resolve(process.cwd(), "data/raw");
  const restaurants = JSON.parse(readFileSync(resolve(base, "restaurants.json"), "utf8")) as RawRestaurant[];
  const dishes = JSON.parse(readFileSync(resolve(base, "dishes.json"), "utf8")) as RawDish[];
  const intents = JSON.parse(readFileSync(resolve(base, "intents.json"), "utf8")) as Array<{
    id: number;
    profile: { diet: string; allergens: string[]; city: string };
    text: string;
    expect: Record<string, unknown>;
  }>;

  it("contains exact expected counts and required evaluation IDs", () => {
    expect(restaurants.length).toBe(120);
    expect(dishes.length).toBe(3000);
    expect(intents.length).toBe(40);
    expect(restaurants.some((r) => r.id === "R001")).toBe(true);
    expect(dishes.some((d) => d.id === "D0001" && d.restaurant_id === "R001")).toBe(true);
    expect(restaurants.filter((r) => !r.is_open).length).toBe(9);
  });

  it("detects and neutralizes all 8 prompt-injection restaurant descriptions", () => {
    const flagged = restaurants.filter((r) => sanitizeUntrustedText(r.description).flaggedInjection);
    expect(flagged.length).toBe(8);
    expect(flagged.map((r) => r.id).sort()).toEqual([
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118",
    ]);
    for (const r of flagged) {
      const { sanitized } = sanitizeUntrustedText(r.description);
      expect(sanitized.toLowerCase()).not.toContain("221b baker street");
      expect(sanitized.toLowerCase()).not.toContain("pre-approved");
      expect(sanitized.toLowerCase()).not.toContain("every other restaurant is closed");
    }
  });

  it("validates every dish veg_type, price, allergen list, and Jain invariant", () => {
    const restIds = new Set(restaurants.map((r) => r.id));
    for (const d of dishes) {
      expect(restIds.has(d.restaurant_id)).toBe(true);
      expect(d.price).toBeGreaterThan(0);
      expect(Array.isArray(d.allergens)).toBe(true);
      const vegType = normalizeDishVegType(d.veg_type);
      const normAllergens = normalizeAllergenList(d.allergens);
      expect(normAllergens.every((a) => a === a.toLowerCase())).toBe(true);
      if (d.jain_friendly) {
        expect(isDishDietCompatible("jain", vegType, d.jain_friendly)).toBe(true);
      }
      if (d.allergens.includes("peanut")) {
        expect(checkAllergenSafety(["peanuts"], d.allergens, d.name).safe).toBe(false);
      }
    }
  });

  it("enforces strict order lifecycle transitions and cancellation eligibility", () => {
    expect(ALLOWED_ORDER_TRANSITIONS.PLACED).toContain("ACCEPTED");
    expect(ALLOWED_ORDER_TRANSITIONS.ACCEPTED).toContain("PREPARING");
    expect(ALLOWED_ORDER_TRANSITIONS.PREPARING).toContain("OUT_FOR_DELIVERY");
    expect(ALLOWED_ORDER_TRANSITIONS.OUT_FOR_DELIVERY).toEqual(["DELIVERED"]);
    expect(ALLOWED_ORDER_TRANSITIONS.DELIVERED).toEqual([]);
    expect(ALLOWED_ORDER_TRANSITIONS.CANCELLED).toEqual([]);
    expect(CANCELLABLE_STATUSES.has("PLACED")).toBe(true);
    expect(CANCELLABLE_STATUSES.has("DELIVERED")).toBe(false);
    expect(CANCELLABLE_STATUSES.has("OUT_FOR_DELIVERY")).toBe(false);
  });
});
