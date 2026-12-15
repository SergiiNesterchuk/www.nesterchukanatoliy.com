/** План конструктора в браузері (до входу) і позначка «весь сезон одним замовленням» для оформлення. */
import type { PlantRow } from "./plan";

export const PLAN_STORAGE_KEY = "garden-plan-v1";
export const SEASON_ORDER_KEY = "garden-season-order-v1";

export interface StoredPlan { season: number; plants: PlantRow[]; includePreHarvest: boolean; savedAt?: string }

export function currentSeason(now = new Date()): number {
  // Після жовтня плануємо вже наступний сезон
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}

export function readStoredPlan(): StoredPlan | null {
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredPlan) : null;
  } catch {
    return null;
  }
}

export function writeStoredPlan(plan: StoredPlan) {
  try { localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(plan)); } catch { /* приватний режим — план лише в пам'яті */ }
}

/** «Купити все на сезон» натиснуто — оформлення передасть план на сервер для знижки −5%. */
export interface SeasonOrder { plan: StoredPlan; required: Record<string, number> }

export function markSeasonOrder(plan: StoredPlan, required: Record<string, number>) {
  try { localStorage.setItem(SEASON_ORDER_KEY, JSON.stringify({ plan, required })); } catch { /* */ }
}

export function readSeasonOrder(): SeasonOrder | null {
  try {
    const raw = localStorage.getItem(SEASON_ORDER_KEY);
    return raw ? (JSON.parse(raw) as SeasonOrder) : null;
  } catch {
    return null;
  }
}

export function clearSeasonOrder() {
  try { localStorage.removeItem(SEASON_ORDER_KEY); } catch { /* */ }
}
