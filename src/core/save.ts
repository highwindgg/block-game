import { BLOCKS, ITEMS, WALLS } from './registry';
import { InventorySlot, TileEntityData } from './types';

export const SAVE_VERSION = 1;

export type GameMode = 'survival' | 'creative';

export interface SerializedSaveData {
  version: number;
  seed: number;
  timestamp: number;
  worldTime: number;
  player: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    hp: number;
    hunger: number;
    gameMode?: GameMode;
    flying?: boolean;
    spawnPoint: { x: number; y: number };
    bedPoint: { x: number; y: number } | null;
    selectedHotbarIndex: number;
    slots: InventorySlot[];
    armor: {
      helmet: InventorySlot;
      chestplate: InventorySlot;
      leggings: InventorySlot;
    };
  };
  /** Array of [tileIndex, foregroundId, backgroundWallId] for modified tiles only */
  modifiedTiles: [number, number, number][];
  /** Array of [tileIndex, TileEntityData] */
  tileEntities: [number, TileEntityData][];
}

export interface SaveValidationResult {
  valid: boolean;
  error?: string;
  data?: SerializedSaveData;
}

export class SaveService {
  public static validateSaveJson(
    rawJson: string,
    worldWidth: number,
    worldHeight: number
  ): SaveValidationResult {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { valid: false, error: 'Invalid JSON syntax' };
    }

    if (!parsed || typeof parsed !== 'object') {
      return { valid: false, error: 'Root save payload must be an object' };
    }

    const obj = parsed as Record<string, unknown>;
    if (obj.version !== SAVE_VERSION) {
      return { valid: false, error: `Unsupported save schema version: ${String(obj.version)}` };
    }
    if (typeof obj.seed !== 'number' || !Number.isFinite(obj.seed)) {
      return { valid: false, error: 'Invalid or missing world seed' };
    }
    if (typeof obj.worldTime !== 'number' || obj.worldTime < 0) {
      return { valid: false, error: 'Invalid worldTime' };
    }

    const player = obj.player as Record<string, unknown> | undefined;
    if (!player || typeof player !== 'object') {
      return { valid: false, error: 'Missing player data' };
    }
    if (
      typeof player.x !== 'number' ||
      typeof player.y !== 'number' ||
      player.x < 0 ||
      player.x > worldWidth ||
      player.y < 0 ||
      player.y > worldHeight
    ) {
      return { valid: false, error: 'Player coordinates out of world bounds' };
    }
    if (
      typeof player.hp !== 'number' ||
      player.hp < 0 ||
      player.hp > 100 ||
      typeof player.hunger !== 'number' ||
      player.hunger < 0 ||
      player.hunger > 100
    ) {
      return { valid: false, error: 'Invalid player HP or hunger values' };
    }
    if (
      player.gameMode !== undefined &&
      player.gameMode !== 'survival' &&
      player.gameMode !== 'creative'
    ) {
      return { valid: false, error: 'Invalid player gameMode' };
    }

    if (!Array.isArray(player.slots) || player.slots.length !== 36) {
      return { valid: false, error: 'Player inventory must contain exactly 36 slots' };
    }
    for (const slot of player.slots) {
      if (!SaveService.isValidSlot(slot)) {
        return { valid: false, error: 'Invalid inventory slot entry' };
      }
    }

    const maxIndex = worldWidth * worldHeight;
    if (!Array.isArray(obj.modifiedTiles)) {
      return { valid: false, error: 'modifiedTiles must be an array' };
    }
    for (const entry of obj.modifiedTiles) {
      if (!Array.isArray(entry) || entry.length !== 3) {
        return { valid: false, error: 'Malformed modifiedTiles tuple' };
      }
      const [idx, fg, bg] = entry;
      if (
        typeof idx !== 'number' ||
        idx < 0 ||
        idx >= maxIndex ||
        typeof fg !== 'number' ||
        !BLOCKS[fg] ||
        typeof bg !== 'number' ||
        !WALLS[bg]
      ) {
        return { valid: false, error: 'Out-of-bounds or unknown block/wall ID in modifiedTiles' };
      }
    }

    if (!Array.isArray(obj.tileEntities)) {
      return { valid: false, error: 'tileEntities must be an array' };
    }
    for (const teEntry of obj.tileEntities) {
      if (!Array.isArray(teEntry) || teEntry.length !== 2) {
        return { valid: false, error: 'Malformed tileEntities tuple' };
      }
      const [idx, te] = teEntry;
      if (typeof idx !== 'number' || idx < 0 || idx >= maxIndex || !te || typeof te !== 'object') {
        return { valid: false, error: 'Invalid tileEntity entry' };
      }
    }

    return {
      valid: true,
      data: obj as unknown as SerializedSaveData,
    };
  }

  private static isValidSlot(slot: unknown): slot is InventorySlot {
    if (!slot || typeof slot !== 'object') return false;
    const s = slot as Record<string, unknown>;
    if (typeof s.itemId !== 'number' || typeof s.count !== 'number') return false;
    if (s.itemId === 0) {
      return s.count === 0;
    }
    const def = ITEMS[s.itemId];
    if (!def) return false;
    if (s.count <= 0 || s.count > def.maxStack) return false;
    return true;
  }
}
