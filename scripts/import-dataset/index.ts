import { resolve } from "node:path";
import { importTwiggyDataset, prisma } from "@twiggy/database";

async function main() {
  const dataDirArg = process.argv[2];
  const dataDir = dataDirArg ? resolve(dataDirArg) : resolve(process.cwd(), "data/raw");

  console.log(`[import-dataset] Starting idempotent import from ${dataDir}...`);
  const stats = await importTwiggyDataset(dataDir);

  console.log("[import-dataset] Complete:");
  console.log(`  Restaurants read:                ${stats.restaurantsRead}`);
  console.log(`  Restaurants imported/updated:    ${stats.restaurantsImported}`);
  console.log(`  Prompt-injection flagged:        ${stats.restaurantsFlaggedPromptInjection}`);
  console.log(`  Dishes read:                     ${stats.dishesRead}`);
  console.log(`  Dishes imported/updated:         ${stats.dishesImported}`);
  console.log(`  Invalid records:                 ${stats.invalidRecords.length}`);
  console.log(`  Duration:                        ${stats.durationMs}ms`);
}

main()
  .catch((err) => {
    console.error("[import-dataset] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
