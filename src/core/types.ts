export type ToolType = 'none' | 'pickaxe' | 'axe' | 'shovel' | 'sword' | 'bow';

export type ArmorSlotType = 'helmet' | 'chestplate' | 'leggings';

export interface BlockDef {
  id: number;
  name: string;
  solid: boolean;
  platform?: boolean;       // One-way platform
  door?: boolean;           // Toggleable door
  hardness: number;         // Base seconds to break by hand (Infinity for unbreakable)
  preferredTool: ToolType;
  minToolTier: number;      // 0: hand, 1: wood, 2: stone, 3: iron, 4: gold, 5: diamond
  dropItemId: number;       // 0 for nothing
  dropCount: number;
  lightEmission: number;    // 0 ~ 15
  lightAttenuation: number; // 1 for air/glass, 2 for leaves, 4 for solid
  gravity?: boolean;        // Falls if air below (e.g. Sand)
  attached?: boolean;       // Needs support block or background wall (e.g. Torch)
  contactDamage?: number;   // Damage per second when standing on/touching (e.g. Magma/Cactus)
  furniture?: 'workbench' | 'furnace' | 'chest' | 'bed' | 'door';
  color: string;
  accentColor?: string;
}

export interface WallDef {
  id: number;
  name: string;
  dropItemId: number;
  color: string;
  accentColor?: string;
}

export interface ItemDef {
  id: number;
  name: string;
  maxStack: number;
  placeBlockId?: number;
  placeWallId?: number;
  toolType?: ToolType;
  toolTier?: number;        // 1: wood, 2: stone, 3: iron, 4: gold, 5: diamond
  miningSpeed?: number;     // Speed multiplier
  maxDurability?: number;
  damage?: number;          // Weapon damage
  armorSlot?: ArmorSlotType;
  armorReduction?: number;  // Percentage e.g. 0.10
  foodHunger?: number;      // Hunger restored
  foodHeal?: number;        // Direct HP restored
  fuelSeconds?: number;     // Furnace burn duration
  color: string;
  accentColor?: string;
}

export interface InventorySlot {
  itemId: number;
  count: number;
  durability?: number;
}

export interface FurnaceData {
  type: 'furnace';
  input: InventorySlot;
  fuel: InventorySlot;
  output: InventorySlot;
  burnTimeRemaining: number;
  maxBurnTime: number;
  smeltProgress: number;
}

export interface ChestData {
  type: 'chest';
  slots: InventorySlot[]; // 18 slots
}

export type TileEntityData = FurnaceData | ChestData;

export interface CraftingRecipe {
  id: string;
  resultItemId: number;
  resultCount: number;
  ingredients: { itemId: number; count: number }[];
  station: 'none' | 'workbench';
}

export interface SmeltingRecipe {
  inputItemId: number;
  outputItemId: number;
  smeltTime: number; // seconds
}
