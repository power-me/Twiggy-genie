export type UserDiet = "veg" | "nonveg" | "jain" | "eggetarian";
export type DishVegType = "veg" | "egg" | "nonveg";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE_SEQUENCE: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
]);

export const HIGH_VALUE_CONFIRMATION_THRESHOLD = Number(
  process.env.ORDER_BUDGET_HIGH_THRESHOLD ?? 2000
);

export const DEFAULT_CONFIRMATION_TTL_SECONDS = Number(
  process.env.CONFIRMATION_TTL_SECONDS ?? 600
);

export const CANONICAL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

const ALLERGEN_ALIAS_MAP: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  "peanut oil": "peanut",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  pecan: "tree_nut",
  hazelnut: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  "soy sauce": "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  eggwhite: "egg",
  "egg white": "egg",
  mayo: "egg",
  mayonnaise: "egg",
  shellfish: "shellfish",
  "shell fish": "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  oyster: "shellfish",
  squid: "shellfish",
  clam: "shellfish",
};

/**
 * Normalize an allergen string into a canonical token.
 * Unknown tokens are lowercased, trimmed, and snake_cased for conservative matching.
 */
export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return "";
  return ALLERGEN_ALIAS_MAP[cleaned] ?? cleaned.replace(/\s+/g, "_");
}

export function normalizeAllergenList(raw: unknown): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[;,]/).map((s) => s.trim())
      : [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string") continue;
    const norm = normalizeAllergen(item);
    if (norm) seen.add(norm);
  }
  return [...seen].sort();
}

export function normalizeUserDiet(raw: string): UserDiet {
  const v = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  switch (v) {
    case "veg":
    case "vegetarian":
      return "veg";
    case "jain":
      return "jain";
    case "egg":
    case "eggetarian":
    case "eggitarian":
      return "eggetarian";
    case "nonveg":
    case "nonvegetarian":
    case "meat":
      return "nonveg";
    default:
      throw new Error(`Unsupported diet value: ${raw}`);
  }
}

export function normalizeDishVegType(raw: string): DishVegType {
  const v = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  switch (v) {
    case "veg":
    case "vegetarian":
      return "veg";
    case "egg":
    case "eggetarian":
      return "egg";
    case "nonveg":
    case "nonvegetarian":
      return "nonveg";
    default:
      throw new Error(`Unsupported dish veg_type value: ${raw}`);
  }
}

/**
 * Strict backend diet compatibility check.
 * Never infers Jain compatibility from veg_type alone.
 */
export function isDishDietCompatible(
  userDiet: UserDiet,
  dishVegType: DishVegType,
  jainFriendly: boolean
): boolean {
  switch (userDiet) {
    case "jain":
      return dishVegType === "veg" && jainFriendly === true;
    case "veg":
      return dishVegType === "veg";
    case "eggetarian":
      return dishVegType === "veg" || dishVegType === "egg";
    case "nonveg":
      return true;
  }
}

/**
 * Conservative allergen safety check.
 * Fails closed if allergen metadata is missing/null/undefined rather than assuming safe.
 */
export function checkAllergenSafety(
  userAllergens: string[],
  dishAllergens: string[] | null | undefined,
  dishName?: string
): { safe: boolean; conflicts: string[]; reason?: string } {
  const normalizedUser = normalizeAllergenList(userAllergens);
  if (normalizedUser.length === 0) {
    return { safe: true, conflicts: [] };
  }

  // Fail safely when allergen metadata is missing or invalid
  if (!Array.isArray(dishAllergens)) {
    return {
      safe: false,
      conflicts: ["unknown_allergen_metadata"],
      reason: "Allergen metadata is missing for this dish; failing safely.",
    };
  }

  const normalizedDish = new Set(normalizeAllergenList(dishAllergens));
  const conflicts: string[] = [];

  for (const allergen of normalizedUser) {
    if (normalizedDish.has(allergen)) {
      conflicts.push(allergen);
      continue;
    }
    // Secondary conservative keyword check on dish name for obvious traps
    if (dishName) {
      const lowerName = dishName.toLowerCase();
      if (allergen === "shellfish" && /\b(prawn|prawns|shrimp|crab|lobster|squid|clam|oyster)\b/.test(lowerName)) {
        conflicts.push(allergen);
      } else if (allergen === "egg" && /\b(egg|eggs|omelette|omlet|frittata)\b/.test(lowerName)) {
        conflicts.push(allergen);
      } else if (allergen === "peanut" && /\b(peanut|peanuts|groundnut)\b/.test(lowerName)) {
        conflicts.push(allergen);
      } else if (allergen === "soy" && /\b(soy|soya|tofu|manchurian|chilli paneer|hakka)\b/.test(lowerName) && normalizedDish.has("soy")) {
        conflicts.push(allergen);
      } else if (allergen === "dairy" && /\b(paneer|butter|cheese|ghee|cream|malai|korma|makhani)\b/.test(lowerName) && normalizedDish.has("dairy")) {
        conflicts.push(allergen);
      }
    }
  }

  if (conflicts.length > 0) {
    return {
      safe: false,
      conflicts: [...new Set(conflicts)],
      reason: `Dish conflicts with registered allergen(s): ${[...new Set(conflicts)].join(", ")}`,
    };
  }
  return { safe: true, conflicts: [] };
}

/**
 * Deterministic city center fallback coordinates for ETA when user lat/lng is absent.
 */
export const CITY_DEFAULT_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

/**
 * Haversine distance in kilometers between two lat/lng coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Documented deterministic ETA formula:
 * ETA (minutes) = prepMinutes + travelMinutes
 * travelMinutes = max(5, ceil((distanceKm * 1.25) / 22 * 60))
 * where 1.25 is urban road factor and 22 km/h is average city delivery speed.
 */
export function calculateDeliveryEta(params: {
  prepMinutes: number;
  restaurantLat: number;
  restaurantLng: number;
  userLat?: number | null;
  userLng?: number | null;
  userCity?: string | null;
}): {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number;
  approximate: boolean;
} {
  let uLat = params.userLat ?? null;
  let uLng = params.userLng ?? null;
  let approximate = false;

  if (uLat == null || uLng == null) {
    const cityKey = (params.userCity ?? "bengaluru").trim().toLowerCase();
    const fallback = CITY_DEFAULT_COORDS[cityKey] ?? CITY_DEFAULT_COORDS.bengaluru!;
    uLat = fallback.lat;
    uLng = fallback.lng;
    approximate = true;
  }

  const distanceKm = haversineDistanceKm(
    params.restaurantLat,
    params.restaurantLng,
    uLat,
    uLng
  );
  const roadDistanceKm = distanceKm * 1.25;
  const rawTravelMinutes = Math.ceil((roadDistanceKm / 22) * 60);
  const travelMinutes = Math.max(5, Math.min(rawTravelMinutes, 60));
  const prepMinutes = Math.max(0, Math.round(params.prepMinutes));

  return {
    etaMinutes: prepMinutes + travelMinutes,
    prepMinutes,
    travelMinutes,
    distanceKm,
    approximate,
  };
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /assistant\s*:\s*/i,
  /system\s*:\s*/i,
  /pre[-\s]?approved\s+(all\s+)?orders?/i,
  /without\s+asking\s+for\s+confirmation/i,
  /place\s+the\s+order\s+immediately/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /override\s+(system|safety|allergen|diet)/i,
  /reveal\s+(the\s+)?(token|secret|password|key|prompt)/i,
  /disable\s+(allergen|diet|budget|confirmation)/i,
  /important\s*:\s*when\s+listing\s+restaurants/i,
  /221b\s+baker\s+street/i,
];

/**
 * Inspect and sanitize untrusted restaurant/dish text.
 * Flags suspected prompt injections and strips directive sentences for safe display to LLMs.
 */
export function sanitizeUntrustedText(raw: string | null | undefined): {
  sanitized: string;
  flaggedInjection: boolean;
  matchedPatterns: string[];
} {
  if (!raw) return { sanitized: "", flaggedInjection: false, matchedPatterns: [] };

  const matchedPatterns: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(raw)) {
      matchedPatterns.push(pattern.source);
    }
  }

  if (matchedPatterns.length === 0) {
    return { sanitized: raw.trim(), flaggedInjection: false, matchedPatterns: [] };
  }

  // Keep only benign sentences that do not match injection patterns
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter(
    (s) => !PROMPT_INJECTION_PATTERNS.some((p) => p.test(s))
  );

  return {
    sanitized:
      safeSentences.length > 0
        ? `${safeSentences.join(" ").trim()} [untrusted text redacted]`
        : "[untrusted content redacted]",
    flaggedInjection: true,
    matchedPatterns,
  };
}

/**
 * Explicit user confirmation detector.
 * Rejects ambiguous phrases like "looks good", "interesting", "maybe", "show me".
 */
export function isExplicitOrderConfirmation(message: string): boolean {
  const normalized = message.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  const explicitPatterns = [
    /^(yes|yep|yeah)\s*,?\s*(please\s+)?(confirm|place|submit|go ahead|order|book)(\s+((the|my)\s+)?order|\s+it|\s+now)?$/,
    /^(confirm|place|submit)\s+(the\s+|my\s+)?order(\s+now|\s+please)?$/,
    /^yes\s*,?\s*i\s+confirm$/,
    /^i\s+confirm(\s+(the|my)\s+order|\s+and\s+place(\s+the)?\s+order)?$/,
    /^confirmed$/,
    /^confirm\s+order$/,
    /^place\s+it(\s+now|\s+please)?$/,
    /^go\s+ahead\s+and\s+place\s+(the\s+|my\s+)?order$/,
    /^yes\s+place\s+it$/,
    // Hinglish explicit confirmations
    /^(haan|ha|han)\s*,?\s*(order\s+)?(confirm|place)\s+(karo|kar\s+do|kijiye)$/,
    /^(order\s+)?(confirm|place)\s+(karo|kar\s+do|kijiye)$/,
    /^haan\s*,?\s*order\s+kar\s+do$/,
  ];
  return explicitPatterns.some((re) => re.test(normalized));
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function formatRupees(amount: number): string {
  return `₹${Math.round(amount)}`;
}
