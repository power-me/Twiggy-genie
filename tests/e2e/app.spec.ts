import { test, expect } from "@playwright/test";

test.describe("Twiggy Genie Web E2E", () => {
  test("landing page loads with Genie branding and auth CTAs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Twiggy")).toBeVisible();
    await expect(page.getByRole("link", { name: /Start Ordering/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Sign In/i })).toBeVisible();
  });

  test("auth page renders register and login flows", async ({ page }) => {
    await page.goto("/auth?mode=register");
    await expect(page.getByText("Create account")).toBeVisible();
    await expect(page.getByText("Registered Allergens")).toBeVisible();
  });
});
