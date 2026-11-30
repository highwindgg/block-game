import { BLOCK_IDS, CRAFTING_RECIPES, ITEMS, SMELTING_RECIPES } from './registry';
import { CraftingRecipe, FurnaceData } from './types';
import { Inventory } from './inventory';
import { WorldGrid } from './world';

export const STATION_RANGE = 4.0;

export class CraftingService {
  /** Checks whether a workbench is within STATION_RANGE of player center (px, py) */
  public static isNearWorkbench(world: WorldGrid, px: number, py: number): boolean {
    const r = Math.ceil(STATION_RANGE);
    const cx = Math.floor(px);
    const cy = Math.floor(py);

    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (!world.inBounds(tx, ty)) continue;
        if (world.getBlock(tx, ty) === BLOCK_IDS.WORKBENCH) {
          const dist = Math.hypot(tx + 0.5 - px, ty + 0.5 - py);
          if (dist <= STATION_RANGE) return true;
        }
      }
    }
    return false;
  }

  public static getAvailableRecipes(world: WorldGrid, px: number, py: number): CraftingRecipe[] {
    const nearWorkbench = CraftingService.isNearWorkbench(world, px, py);
    return CRAFTING_RECIPES.filter((r) => r.station === 'none' || (r.station === 'workbench' && nearWorkbench));
  }

  public static canCraft(
    recipe: CraftingRecipe,
    inventory: Inventory,
    nearWorkbench: boolean
  ): boolean {
    if (recipe.station === 'workbench' && !nearWorkbench) return false;

    for (const ing of recipe.ingredients) {
      if (inventory.countItem(ing.itemId) < ing.count) {
        return false;
      }
    }

    // Simulate removal on a clone to verify output space atomically
    const simInv = new Inventory();
    for (let i = 0; i < inventory.slots.length; i++) {
      simInv.slots[i] = { ...inventory.slots[i] };
    }
    for (const ing of recipe.ingredients) {
      if (!simInv.removeItem(ing.itemId, ing.count)) return false;
    }
    return simInv.canAddItem(recipe.resultItemId, recipe.resultCount);
  }

  /** Atomically consumes ingredients and adds crafted result. Returns true on success. */
  public static craft(
    recipeId: string,
    inventory: Inventory,
    world: WorldGrid,
    px: number,
    py: number
  ): boolean {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return false;

    const nearWorkbench = CraftingService.isNearWorkbench(world, px, py);
    if (!CraftingService.canCraft(recipe, inventory, nearWorkbench)) {
      return false;
    }

    for (const ing of recipe.ingredients) {
      inventory.removeItem(ing.itemId, ing.count);
    }
    inventory.addItem(recipe.resultItemId, recipe.resultCount);
    return true;
  }
}

export class FurnaceService {
  public static createFurnaceEntity(): FurnaceData {
    return {
      type: 'furnace',
      input: { itemId: 0, count: 0 },
      fuel: { itemId: 0, count: 0 },
      output: { itemId: 0, count: 0 },
      burnTimeRemaining: 0,
      maxBurnTime: 0,
      smeltProgress: 0,
    };
  }

  /** Steps a furnace tile entity by `dt` seconds. Returns true if the furnace is actively burning. */
  public static tickFurnace(furnace: FurnaceData, dt: number): boolean {
    const recipe = SMELTING_RECIPES.find((r) => r.inputItemId === furnace.input.itemId && furnace.input.count > 0);
    const outDef = recipe ? ITEMS[recipe.outputItemId] : undefined;

    const canOutput =
      !!recipe &&
      !!outDef &&
      (furnace.output.itemId === 0 ||
        (furnace.output.itemId === recipe.outputItemId && furnace.output.count < outDef.maxStack));

    let timeLeftToSimulate = dt;

    while (timeLeftToSimulate > 1e-6) {
      const currentRecipe = SMELTING_RECIPES.find(
        (r) => r.inputItemId === furnace.input.itemId && furnace.input.count > 0
      );
      const currentOutDef = currentRecipe ? ITEMS[currentRecipe.outputItemId] : undefined;
      const stillCanOutput =
        !!currentRecipe &&
        !!currentOutDef &&
        (furnace.output.itemId === 0 ||
          (furnace.output.itemId === currentRecipe.outputItemId &&
            furnace.output.count < currentOutDef.maxStack));

      // If no burn time remaining, try to consume 1 fuel if we have a valid smelting task
      if (furnace.burnTimeRemaining <= 0 && stillCanOutput && furnace.fuel.itemId > 0 && furnace.fuel.count > 0) {
        const fuelDef = ITEMS[furnace.fuel.itemId];
        if (fuelDef?.fuelSeconds && fuelDef.fuelSeconds > 0) {
          furnace.burnTimeRemaining += fuelDef.fuelSeconds;
          furnace.maxBurnTime = fuelDef.fuelSeconds;
          furnace.fuel.count -= 1;
          if (furnace.fuel.count <= 0) {
            Inventory.clearSlot(furnace.fuel);
          }
        }
      }

      if (furnace.burnTimeRemaining <= 0) {
        furnace.burnTimeRemaining = 0;
        furnace.smeltProgress = Math.max(0, furnace.smeltProgress - timeLeftToSimulate * 0.5);
        break;
      }

      if (!stillCanOutput || !currentRecipe) {
        // Fuel still burns down even if input ran out
        const burnStep = Math.min(timeLeftToSimulate, furnace.burnTimeRemaining);
        furnace.burnTimeRemaining -= burnStep;
        furnace.smeltProgress = 0;
        timeLeftToSimulate -= burnStep;
        break;
      }

      const timeNeededForSmelt = Math.max(0.001, currentRecipe.smeltTime - furnace.smeltProgress);
      const step = Math.min(timeLeftToSimulate, furnace.burnTimeRemaining, timeNeededForSmelt);

      furnace.burnTimeRemaining -= step;
      furnace.smeltProgress += step;
      timeLeftToSimulate -= step;

      if (furnace.smeltProgress + 1e-6 >= currentRecipe.smeltTime) {
        furnace.smeltProgress = 0;
        furnace.input.count -= 1;
        if (furnace.input.count <= 0) {
          Inventory.clearSlot(furnace.input);
        }
        if (furnace.output.itemId === 0) {
          furnace.output.itemId = currentRecipe.outputItemId;
          furnace.output.count = 1;
        } else {
          furnace.output.count += 1;
        }
      }
    }

    return furnace.burnTimeRemaining > 0 && canOutput;
  }
}
