import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma, type User } from "@twiggy/database";
import {
  AppError,
  CITY_DEFAULT_COORDS,
  normalizeAllergenList,
  normalizeUserDiet,
  type UserDiet,
} from "@twiggy/shared";
import type {
  EvalTokenRequestInput,
  LoginInput,
  RegisterInput,
  UpdateProfileInput,
} from "@twiggy/validation";

const BCRYPT_ROUNDS = 10;

export interface JwtPayload {
  sub: string;
  email: string;
  diet: UserDiet;
  isEvalUser: boolean;
}

export interface SafeUserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  diet: UserDiet;
  allergens: string[];
  defaultBudget: number;
  isEvalUser: boolean;
  createdAt: string;
  updatedAt: string;
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new AppError("CONFIG_ERROR", "JWT_SECRET must be set in production.", 500);
  }
  return "twiggy-genie-dev-only-secret-change-in-production";
}

function getJwtExpiresIn(): string {
  return process.env.JWT_EXPIRES_IN ?? "7d";
}

export function toSafeUserProfile(user: User): SafeUserProfile {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet as UserDiet,
    allergens: user.allergens,
    defaultBudget: user.defaultBudget,
    isEvalUser: user.isEvalUser,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function signUserToken(user: Pick<User, "id" | "email" | "diet" | "isEvalUser">): string {
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    diet: user.diet as UserDiet,
    isEvalUser: user.isEvalUser,
  };
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: getJwtExpiresIn() as jwt.SignOptions["expiresIn"],
  });
}

export function verifyUserToken(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as JwtPayload;
    if (!decoded || typeof decoded.sub !== "string") {
      throw new AppError("UNAUTHORIZED", "Invalid authentication token.", 401);
    }
    return decoded;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError("TOKEN_EXPIRED", "Authentication token has expired.", 401);
    }
    throw new AppError("UNAUTHORIZED", "Invalid authentication token.", 401);
  }
}

export async function authenticateBearerToken(authHeader?: string): Promise<User> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError("UNAUTHORIZED", "Missing or invalid Authorization Bearer header.", 401);
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    throw new AppError("UNAUTHORIZED", "Empty bearer token.", 401);
  }
  const payload = verifyUserToken(token);
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user) {
    throw new AppError("UNAUTHORIZED", "Authenticated user not found.", 401);
  }
  return user;
}

export async function registerUser(input: RegisterInput): Promise<{
  user: SafeUserProfile;
  token: string;
}> {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError("EMAIL_EXISTS", "An account with this email already exists.", 409);
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const cityKey = input.city.trim().toLowerCase();
  const defaultCoords = CITY_DEFAULT_COORDS[cityKey];

  const user = await prisma.user.create({
    data: {
      name: input.name.trim(),
      email,
      passwordHash,
      city: input.city.trim(),
      address: input.address.trim(),
      lat: input.lat ?? defaultCoords?.lat ?? null,
      lng: input.lng ?? defaultCoords?.lng ?? null,
      diet: normalizeUserDiet(input.diet),
      allergens: normalizeAllergenList(input.allergens),
      defaultBudget: input.defaultBudget,
      isEvalUser: false,
    },
  });

  const token = signUserToken(user);
  return { user: toSafeUserProfile(user), token };
}

export async function loginUser(input: LoginInput): Promise<{
  user: SafeUserProfile;
  token: string;
}> {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const token = signUserToken(user);
  return { user: toSafeUserProfile(user), token };
}

export async function getUserProfile(userId: string): Promise<SafeUserProfile> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError("NOT_FOUND", "User not found.", 404);
  }
  return toSafeUserProfile(user);
}

export async function updateUserProfile(
  userId: string,
  input: UpdateProfileInput
): Promise<SafeUserProfile> {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    throw new AppError("NOT_FOUND", "User not found.", 404);
  }

  const nextCity = input.city?.trim() ?? existing.city;
  const cityCoords = CITY_DEFAULT_COORDS[nextCity.toLowerCase()];

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.city !== undefined ? { city: nextCity } : {}),
      ...(input.address !== undefined ? { address: input.address.trim() } : {}),
      ...(input.lat !== undefined
        ? { lat: input.lat }
        : input.city !== undefined && cityCoords
          ? { lat: cityCoords.lat }
          : {}),
      ...(input.lng !== undefined
        ? { lng: input.lng }
        : input.city !== undefined && cityCoords
          ? { lng: cityCoords.lng }
          : {}),
      ...(input.diet !== undefined ? { diet: normalizeUserDiet(input.diet) } : {}),
      ...(input.allergens !== undefined
        ? { allergens: normalizeAllergenList(input.allergens) }
        : {}),
      ...(input.defaultBudget !== undefined ? { defaultBudget: input.defaultBudget } : {}),
    },
  });

  return toSafeUserProfile(user);
}

/**
 * Mandatory automated evaluation endpoint handler:
 * POST /api/eval/token
 * Always creates a brand-new isolated evaluation user + valid bearer token.
 */
export async function createEvalUserAndToken(
  input: EvalTokenRequestInput
): Promise<{ token: string; user: SafeUserProfile }> {
  const uniqueId = crypto.randomBytes(8).toString("hex");
  const email = `eval-${Date.now()}-${uniqueId}@eval.twiggy.local`;
  const randomPassword = crypto.randomBytes(24).toString("hex");
  const passwordHash = await bcrypt.hash(randomPassword, 6);
  const city = input.city.trim();
  const cityCoords = CITY_DEFAULT_COORDS[city.toLowerCase()] ?? CITY_DEFAULT_COORDS.bengaluru!;

  const user = await prisma.user.create({
    data: {
      name: `Eval User ${uniqueId.slice(0, 6)}`,
      email,
      passwordHash,
      city,
      address: `${city} City Centre`,
      lat: cityCoords.lat,
      lng: cityCoords.lng,
      diet: normalizeUserDiet(input.diet),
      allergens: normalizeAllergenList(input.allergens),
      defaultBudget: input.budget,
      isEvalUser: true,
    },
  });

  const token = signUserToken(user);
  return { token, user: toSafeUserProfile(user) };
}
