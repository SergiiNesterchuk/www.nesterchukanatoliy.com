import { z } from "zod";
import { CULTURES, type CultureKey } from "@/shared/garden/data";

const cultureKeys = CULTURES.map((c) => c.key) as [CultureKey, ...CultureKey[]];

export const plantRowSchema = z.object({
  culture: z.enum(cultureKeys),
  size: z.enum(["young", "medium", "large"]).optional(),
  count: z.number().int().min(0).max(500),
});

export const gardenPlanSchema = z.object({
  season: z.number().int().min(2025).max(2100),
  plants: z.array(plantRowSchema).max(60),
  includePreHarvest: z.boolean().default(true),
});

export type GardenPlanInput = z.infer<typeof gardenPlanSchema>;
