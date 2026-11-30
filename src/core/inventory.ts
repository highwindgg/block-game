import { InventorySlot } from './types';
import { ITEMS, ITEM_IDS } from './registry';

export const HOTBAR_SIZE = 9;
export const MAIN_INVENTORY_SIZE = 27;
export const TOTAL_INVENTORY_SLOTS = HOTBAR_SIZE + MAIN_INVENTORY_SIZE; // 36

export class Inventory {
  public readonly slots: InventorySlot[];
  public readonly armor: {
    helmet: InventorySlot;
    chestplate: InventorySlot;
    leggings: InventorySlot;
  };
  public selectedHotbarIndex = 0;

  constructor() {
    this.slots = Array.from({ length: TOTAL_INVENTORY_SLOTS }, () => ({ itemId: 0, count: 0 }));
    this.armor = {
      helmet: { itemId: 0, count: 0 },
      chestplate: { itemId: 0, count: 0 },
      leggings: { itemId: 0, count: 0 },
    };
  }

  public getSelectedSlot(): InventorySlot {
    return this.slots[this.selectedHotbarIndex];
  }

  public countItem(itemId: number): number {
    if (itemId <= 0) return 0;
    let total = 0;
    for (const s of this.slots) {
      if (s.itemId === itemId) total += s.count;
    }
    return total;
  }

  /** Checks if the entire quantity of (itemId, count) can fit into existing stacks or empty slots */
  public canAddItem(itemId: number, count: number): boolean {
    if (itemId <= 0 || count <= 0) return true;
    const def = ITEMS[itemId];
    if (!def) return false;

    let remaining = count;
    if (def.maxStack > 1) {
      for (const s of this.slots) {
        if (s.itemId === itemId && s.count < def.maxStack) {
          remaining -= def.maxStack - s.count;
          if (remaining <= 0) return true;
        }
      }
    }
    for (const s of this.slots) {
      if (s.itemId === 0 || s.count === 0) {
        remaining -= def.maxStack;
        if (remaining <= 0) return true;
      }
    }
    return remaining <= 0;
  }

  /**
   * Adds items to inventory. Prioritizes existing partial stacks, then empty slots.
   * Returns leftover count that could not fit (0 if all added).
   */
  public addItem(itemId: number, count: number, durability?: number): number {
    if (itemId <= 0 || count <= 0) return 0;
    const def = ITEMS[itemId];
    if (!def) return count;

    let remaining = count;

    // 1. Merge into existing partial stacks if stackable
    if (def.maxStack > 1) {
      for (const s of this.slots) {
        if (s.itemId === itemId && s.count < def.maxStack) {
          const space = def.maxStack - s.count;
          const toAdd = Math.min(space, remaining);
          s.count += toAdd;
          remaining -= toAdd;
          if (remaining === 0) return 0;
        }
      }
    }

    // 2. Fill empty slots
    for (const s of this.slots) {
      if (s.itemId === 0 || s.count === 0) {
        const toAdd = Math.min(def.maxStack, remaining);
        s.itemId = itemId;
        s.count = toAdd;
        if (def.maxDurability !== undefined) {
          s.durability = durability ?? def.maxDurability;
        } else {
          delete s.durability;
        }
        remaining -= toAdd;
        if (remaining === 0) return 0;
      }
    }

    return remaining;
  }

  /**
   * Atomically removes `count` of `itemId`. If insufficient, removes nothing and returns false.
   */
  public removeItem(itemId: number, count: number): boolean {
    if (count <= 0) return true;
    if (this.countItem(itemId) < count) return false;

    let remaining = count;
    // Consume from later slots or matching slots
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.itemId === itemId) {
        const take = Math.min(s.count, remaining);
        s.count -= take;
        remaining -= take;
        if (s.count <= 0) {
          Inventory.clearSlot(s);
        }
        if (remaining === 0) return true;
      }
    }
    return true;
  }

  /** Consumes 1 durability from the specified slot index. Destroys item if durability reaches 0. */
  public damageToolInSlot(slotIndex: number, amount = 1): boolean {
    const s = this.slots[slotIndex];
    if (!s || s.itemId === 0) return false;
    const def = ITEMS[s.itemId];
    if (!def || def.maxDurability === undefined) return false;

    s.durability = (s.durability ?? def.maxDurability) - amount;
    if (s.durability <= 0) {
      Inventory.clearSlot(s);
      return true; // Tool broke
    }
    return false;
  }

  public getTotalArmorReduction(): number {
    let reduction = 0;
    for (const key of ['helmet', 'chestplate', 'leggings'] as const) {
      const slot = this.armor[key];
      if (slot.itemId > 0) {
        const def = ITEMS[slot.itemId];
        if (def?.armorReduction) {
          reduction += def.armorReduction;
        }
      }
    }
    return Math.min(0.8, reduction);
  }

  public damageArmor(amount = 1): void {
    for (const key of ['helmet', 'chestplate', 'leggings'] as const) {
      const slot = this.armor[key];
      if (slot.itemId > 0) {
        const def = ITEMS[slot.itemId];
        if (def?.maxDurability !== undefined) {
          slot.durability = (slot.durability ?? def.maxDurability) - amount;
          if (slot.durability <= 0) {
            Inventory.clearSlot(slot);
          }
        }
      }
    }
  }

  /** Left-click swap or merge between two InventorySlot objects */
  public static swapOrMergeSlots(from: InventorySlot, to: InventorySlot): void {
    if (from.itemId === 0) return;
    if (to.itemId === 0) {
      to.itemId = from.itemId;
      to.count = from.count;
      to.durability = from.durability;
      Inventory.clearSlot(from);
      return;
    }

    const def = ITEMS[to.itemId];
    if (from.itemId === to.itemId && def && def.maxStack > 1 && to.count < def.maxStack) {
      const space = def.maxStack - to.count;
      const move = Math.min(space, from.count);
      to.count += move;
      from.count -= move;
      if (from.count <= 0) {
        Inventory.clearSlot(from);
      }
      return;
    }

    // Swap different items
    const tmpId = to.itemId;
    const tmpCount = to.count;
    const tmpDur = to.durability;
    to.itemId = from.itemId;
    to.count = from.count;
    to.durability = from.durability;
    from.itemId = tmpId;
    from.count = tmpCount;
    from.durability = tmpDur;
  }

  /** Right-click split half into an empty cursor/target slot, or place 1 item */
  public static splitSlot(source: InventorySlot, target: InventorySlot): void {
    if (source.itemId === 0 || source.count <= 0) return;
    const def = ITEMS[source.itemId];
    if (!def) return;

    if (target.itemId === 0) {
      const take = Math.ceil(source.count / 2);
      target.itemId = source.itemId;
      target.count = take;
      target.durability = source.durability;
      source.count -= take;
      if (source.count <= 0) {
        Inventory.clearSlot(source);
      }
    } else if (target.itemId === source.itemId && def.maxStack > 1 && target.count < def.maxStack) {
      target.count += 1;
      source.count -= 1;
      if (source.count <= 0) {
        Inventory.clearSlot(source);
      }
    }
  }

  public static clearSlot(slot: InventorySlot): void {
    slot.itemId = ITEM_IDS.NONE;
    slot.count = 0;
    delete slot.durability;
  }

  public cloneSlots(): InventorySlot[] {
    return this.slots.map((s) => ({ ...s }));
  }
}
