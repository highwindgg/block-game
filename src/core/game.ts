import {
  CombatSystem,
  ItemDropEntity,
  MonsterEntity,
  PLAYER_IFRAME_DURATION,
  ProjectileEntity,
} from './combat';
import { CraftingService, FurnaceService } from './crafting';
import { GeneratedWorldInfo, WorldGenerator } from './generator';
import { Inventory } from './inventory';
import { LightingEngine } from './lighting';
import { PhysicsBody, PhysicsEngine, PhysicsInput } from './physics';
import { BLOCKS, BLOCK_IDS, ITEMS, ITEM_IDS, WALLS, WALL_IDS } from './registry';
import { PRNG } from './rng';
import { GameMode, SAVE_VERSION, SaveService, SerializedSaveData } from './save';
import { ChestData, FurnaceData } from './types';
import { DEFAULT_WORLD_HEIGHT, DEFAULT_WORLD_WIDTH, WorldGrid } from './world';

export const MAX_INTERACT_RANGE = 5.0;
export const CREATIVE_INTERACT_RANGE = 14.0;
export const PICKUP_MAGNET_RANGE = 2.2;
export const PICKUP_COLLECT_RANGE = 0.65;

export interface MiningState {
  targetX: number;
  targetY: number;
  isWall: boolean;
  progress: number;
  requiredTime: number;
  insufficientTier: boolean;
}

export class GameSimulation {
  public readonly world: WorldGrid;
  public readonly rng: PRNG;
  public info: GeneratedWorldInfo;
  public worldTime = 0; // Starts at 08:00 AM

  // Baseline snapshot for delta save calculation
  private readonly initialForeground: Uint16Array;
  private readonly initialBackground: Uint16Array;
  public readonly modifiedIndices: Set<number> = new Set();

  public player: {
    body: PhysicsBody;
    gameMode: GameMode;
    flying: boolean;
    hp: number;
    maxHp: number;
    hunger: number;
    maxHunger: number;
    facing: 1 | -1;
    iframeTimer: number;
    timeSinceLastHurt: number;
    attackCooldown: number;
    swingTimer: number;
    inventory: Inventory;
    spawnPoint: { x: number; y: number };
    bedPoint: { x: number; y: number } | null;
    dead: boolean;
    respawnTimer: number;
    statusMessage: string;
    statusTimer: number;
  };

  public mining: MiningState | null = null;
  public openContainer: { x: number; y: number; type: 'furnace' | 'chest' } | null = null;

  public monsters: MonsterEntity[] = [];
  public drops: ItemDropEntity[] = [];
  public projectiles: ProjectileEntity[] = [];

  private nextEntityId = 1;
  private spawnCheckTimer = 2.5;
  private gravityCheckTimer = 0.08;
  private hungerDrainTimer = 0;
  private healTickTimer = 0;
  private starveTickTimer = 0;
  private lastSkyLight = -1;
  private lastLightCenterX = -9999;
  private lastLightCenterY = -9999;

  constructor(
    seed: number | string = 20261201,
    width = DEFAULT_WORLD_WIDTH,
    height = DEFAULT_WORLD_HEIGHT
  ) {
    this.world = new WorldGrid(width, height);
    this.rng = new PRNG(seed);
    this.info = WorldGenerator.generate(this.world, seed);

    this.initialForeground = new Uint16Array(this.world.foreground);
    this.initialBackground = new Uint16Array(this.world.background);

    const inv = new Inventory();
    // Starter survival kit: Wood Pickaxe, Wood Axe, Wood Sword, 8 Torches, 3 Apples
    inv.addItem(ITEM_IDS.WOOD_PICKAXE, 1);
    inv.addItem(ITEM_IDS.WOOD_AXE, 1);
    inv.addItem(ITEM_IDS.WOOD_SWORD, 1);
    inv.addItem(ITEM_IDS.TORCH, 8);
    inv.addItem(ITEM_IDS.APPLE, 3);

    this.player = {
      body: PhysicsEngine.createPlayerBody(this.info.spawnX, this.info.spawnY),
      gameMode: 'survival',
      flying: false,
      hp: 100,
      maxHp: 100,
      hunger: 100,
      maxHunger: 100,
      facing: 1,
      iframeTimer: 0,
      timeSinceLastHurt: 10,
      attackCooldown: 0,
      swingTimer: 0,
      inventory: inv,
      spawnPoint: { x: this.info.spawnX, y: this.info.spawnY },
      bedPoint: null,
      dead: false,
      respawnTimer: 0,
      statusMessage: '歡迎來到方塊世界！按 C 可切換創造模式，E 開啟背包與物品庫。',
      statusTimer: 6.0,
    };

    this.updateLocalLighting(this.info.spawnX, this.info.spawnY, 40);
  }

  public setStatus(msg: string, duration = 3.0): void {
    this.player.statusMessage = msg;
    this.player.statusTimer = duration;
  }

  public updateLocalLighting(cx: number, cy: number, radius = 36): void {
    const skyLight = LightingEngine.getGlobalSkyLight(this.worldTime);
    this.lastSkyLight = skyLight;
    this.lastLightCenterX = Math.floor(cx);
    this.lastLightCenterY = Math.floor(cy);
    LightingEngine.updateRegion(
      this.world,
      cx - radius,
      cy - radius,
      cx + radius,
      cy + radius,
      skyLight
    );
  }

  public isCreative(): boolean {
    return this.player.gameMode === 'creative';
  }

  public setGameMode(mode: GameMode): void {
    this.player.gameMode = mode;
    this.player.body.peakY = this.player.body.y;
    this.mining = null;

    if (mode === 'creative') {
      this.player.dead = false;
      this.player.hp = this.player.maxHp;
      this.player.hunger = this.player.maxHunger;
      this.player.flying = true;
      this.player.body.vy = 0;
      this.setStatus(
        '✨ 已開啟【創造模式】：自由飛行(F切換)、無敵、超遠秒挖、無限方塊，按 E 開啟全物品百寶箱！',
        4.5
      );
    } else {
      this.player.flying = false;
      this.setStatus('🛠️ 已切換回【生存模式】：恢復重力、體力消耗與正常挖掘規則。', 3.5);
    }
  }

  public toggleGameMode(): GameMode {
    const next: GameMode = this.isCreative() ? 'survival' : 'creative';
    this.setGameMode(next);
    return next;
  }

  public toggleFlying(): boolean {
    if (!this.isCreative()) {
      this.player.flying = false;
      return false;
    }
    this.player.flying = !this.player.flying;
    this.player.body.peakY = this.player.body.y;
    this.player.body.vy = 0;
    this.setStatus(
      this.player.flying ? '🕊️ 創造飛行：已開啟（W/S 上下飛行）' : '🚶 創造飛行：已關閉（恢復步行重力）',
      2.2
    );
    return this.player.flying;
  }

  public giveCreativeItem(itemId: number, count?: number): boolean {
    const def = ITEMS[itemId];
    if (!def) return false;
    const qty = count !== undefined ? Math.max(1, Math.min(def.maxStack, count)) : def.maxStack;
    const leftover = this.player.inventory.addItem(itemId, qty, def.maxDurability);
    if (leftover > 0) {
      // If all 36 slots are full, place directly into currently selected hotbar slot
      const target = this.player.inventory.getSelectedSlot();
      target.itemId = itemId;
      target.count = qty;
      if (def.maxDurability !== undefined) {
        target.durability = def.maxDurability;
      } else {
        delete target.durability;
      }
    }
    this.setStatus(`已取得 ${def.name} ×${qty}`, 1.8);
    return true;
  }

  public isWithinInteractRange(tx: number, ty: number): boolean {
    const px = this.player.body.x;
    const py = this.player.body.y - this.player.body.height * 0.5;
    const dist = Math.hypot(tx + 0.5 - px, ty + 0.5 - py);
    const maxRange = this.isCreative() ? CREATIVE_INTERACT_RANGE : MAX_INTERACT_RANGE;
    return dist <= maxRange;
  }

  private markTileModified(tx: number, ty: number): void {
    const xi = Math.floor(tx);
    const yi = Math.floor(ty);
    if (!this.world.inBounds(xi, yi)) return;
    const idx = this.world.getIndex(xi, yi);
    if (
      this.world.foreground[idx] !== this.initialForeground[idx] ||
      this.world.background[idx] !== this.initialBackground[idx]
    ) {
      this.modifiedIndices.add(idx);
    } else {
      this.modifiedIndices.delete(idx);
    }
  }

  /** Step the simulation by dt seconds (standard 1/60s) */
  public tick(dt: number, input: PhysicsInput): void {
    this.worldTime += dt;
    if (this.player.statusTimer > 0) {
      this.player.statusTimer = Math.max(0, this.player.statusTimer - dt);
    }

    // Handle player death & respawn countdown
    if (this.player.dead) {
      this.player.respawnTimer -= dt;
      if (this.player.respawnTimer <= 0) {
        this.respawnPlayer();
      }
      return;
    }

    // 1. Update player facing & timers
    if (input.moveLeft && !input.moveRight) this.player.facing = -1;
    else if (input.moveRight && !input.moveLeft) this.player.facing = 1;

    this.player.iframeTimer = Math.max(0, this.player.iframeTimer - dt);
    this.player.timeSinceLastHurt += dt;
    this.player.attackCooldown = Math.max(0, this.player.attackCooldown - dt);
    this.player.swingTimer = Math.max(0, this.player.swingTimer - dt);

    // 2. Step Player Physics
    const effectiveInput: PhysicsInput = {
      ...input,
      flying: this.isCreative() && this.player.flying,
    };
    const stepRes = PhysicsEngine.stepBody(this.world, this.player.body, effectiveInput, dt);

    if (this.isCreative()) {
      this.player.hp = this.player.maxHp;
      this.player.hunger = this.player.maxHunger;
    } else {
      if (stepRes.fallDamage > 0) {
        this.damagePlayer(stepRes.fallDamage, 0, '高處墜落');
      }

      // Contact damage check (Magma below feet or Cactus overlap)
      this.checkEnvironmentHazards(dt);

      // 3. Hunger, Natural Regeneration & Starvation
      this.tickSurvivalStats(dt, input.moveLeft || input.moveRight);
    }

    // 4. Tick all active Furnaces
    for (const [idx, te] of this.world.tileEntities.entries()) {
      if (te.type === 'furnace') {
        const wasBurning = te.burnTimeRemaining > 0;
        FurnaceService.tickFurnace(te, dt);
        const nowBurning = te.burnTimeRemaining > 0;
        if (wasBurning !== nowBurning) {
          const fx = idx % this.world.width;
          const fy = Math.floor(idx / this.world.width);
          this.updateLocalLighting(fx, fy, 16);
        }
      }
    }

    // 5. Sand Gravity & Unsupported Attachment checks
    this.gravityCheckTimer -= dt;
    if (this.gravityCheckTimer <= 0) {
      this.gravityCheckTimer = 0.08;
      this.stepGravityBlocksAroundPlayer();
    }

    // 6. Refresh Lighting if skylight changed or player moved >= 6 tiles from last lighting center
    const currentSky = LightingEngine.getGlobalSkyLight(this.worldTime);
    const curPx = Math.floor(this.player.body.x);
    const curPy = Math.floor(this.player.body.y);
    if (
      currentSky !== this.lastSkyLight ||
      Math.abs(curPx - this.lastLightCenterX) >= 6 ||
      Math.abs(curPy - this.lastLightCenterY) >= 6
    ) {
      this.updateLocalLighting(curPx, curPy, 42);
    }

    // 7. Item Drops physics, merging & magnet pickup
    this.tickItemDrops(dt);

    // 8. Projectiles (Player arrows & Skeleton bone arrows)
    this.tickProjectiles(dt);

    // 9. Monster Spawning & AI
    this.spawnCheckTimer -= dt;
    if (this.spawnCheckTimer <= 0) {
      this.spawnCheckTimer = 2.5;
      const spawned = CombatSystem.trySpawnMonster(
        this.world,
        this.rng,
        this.monsters,
        this.nextEntityId++,
        this.player.body.x,
        this.player.body.y,
        this.worldTime,
        this.info.surfaceHeights
      );
      if (spawned) {
        this.monsters.push(spawned);
      }
    }

    this.tickMonsters(dt);

    // Auto-close container UI if player walks too far away
    if (this.openContainer) {
      if (!this.isWithinInteractRange(this.openContainer.x, this.openContainer.y)) {
        this.openContainer = null;
      }
    }
  }

  /**
   * Hold left-click on tile (tx, ty) for `dt` seconds.
   * If `breakWall` is true, targets the background wall instead of foreground block.
   * Returns true if the block/wall broke on this tick.
   */
  public mineTile(tx: number, ty: number, dt: number, breakWall = false): boolean {
    if (this.player.dead) return false;
    const xi = Math.floor(tx);
    const yi = Math.floor(ty);
    if (!this.world.inBounds(xi, yi) || !this.isWithinInteractRange(xi, yi)) {
      this.mining = null;
      return false;
    }

    if (breakWall) {
      const wallId = this.world.getWall(xi, yi);
      if (wallId === WALL_IDS.NONE) {
        this.mining = null;
        return false;
      }
      const wallReqTime = this.isCreative() ? 0.04 : 0.35;
      if (
        !this.mining ||
        this.mining.targetX !== xi ||
        this.mining.targetY !== yi ||
        !this.mining.isWall
      ) {
        this.mining = {
          targetX: xi,
          targetY: yi,
          isWall: true,
          progress: 0,
          requiredTime: wallReqTime,
          insufficientTier: false,
        };
      }
      this.mining.progress += dt;
      if (this.mining.progress >= this.mining.requiredTime) {
        const wallDef = WALLS[wallId];
        this.world.setWall(xi, yi, WALL_IDS.NONE);
        this.markTileModified(xi, yi);
        if (!this.isCreative() && wallDef && wallDef.dropItemId > 0) {
          this.spawnItemDrop(xi + 0.5, yi + 0.5, wallDef.dropItemId, 1);
        }
        this.checkUnsupportedAttachments(xi, yi);
        this.updateLocalLighting(xi, yi, 18);
        this.mining = null;
        return true;
      }
      return false;
    }

    const blockId = this.world.getBlock(xi, yi);
    const blockDef = BLOCKS[blockId];
    if (!blockDef || blockId === BLOCK_IDS.AIR || !Number.isFinite(blockDef.hardness)) {
      this.mining = null;
      return false;
    }

    if (this.isCreative()) {
      const creativeReqTime = 0.04;
      if (
        !this.mining ||
        this.mining.targetX !== xi ||
        this.mining.targetY !== yi ||
        this.mining.isWall
      ) {
        this.mining = {
          targetX: xi,
          targetY: yi,
          isWall: false,
          progress: 0,
          requiredTime: creativeReqTime,
          insufficientTier: false,
        };
      }
      this.mining.progress += dt;
      if (this.mining.progress >= this.mining.requiredTime) {
        this.breakBlockAt(xi, yi, false);
        this.mining = null;
        return true;
      }
      return false;
    }

    const heldSlot = this.player.inventory.getSelectedSlot();
    const heldItem = ITEMS[heldSlot.itemId];
    const toolType = heldItem?.toolType ?? 'none';
    const toolTier = heldItem?.toolTier ?? 0;

    const insufficientTier =
      blockDef.minToolTier > 0 &&
      (toolType !== blockDef.preferredTool || toolTier < blockDef.minToolTier);

    let speedMultiplier = 1.0;
    if (insufficientTier) {
      speedMultiplier = 0.15;
      this.setStatus(`需要更高階的${blockDef.preferredTool === 'pickaxe' ? '鎬子' : '工具'}才能採集 ${blockDef.name}！`, 1.5);
    } else if (toolType === blockDef.preferredTool && heldItem?.miningSpeed) {
      speedMultiplier = heldItem.miningSpeed;
    }

    const requiredTime = Math.max(0.05, blockDef.hardness / speedMultiplier);

    if (
      !this.mining ||
      this.mining.targetX !== xi ||
      this.mining.targetY !== yi ||
      this.mining.isWall
    ) {
      this.mining = {
        targetX: xi,
        targetY: yi,
        isWall: false,
        progress: 0,
        requiredTime,
        insufficientTier,
      };
    } else {
      this.mining.requiredTime = requiredTime;
      this.mining.insufficientTier = insufficientTier;
    }

    this.mining.progress += dt;
    if (this.mining.progress >= this.mining.requiredTime) {
      this.breakBlockAt(xi, yi, !insufficientTier);
      if (heldItem?.maxDurability !== undefined) {
        this.player.inventory.damageToolInSlot(this.player.inventory.selectedHotbarIndex, 1);
      }
      this.mining = null;
      return true;
    }
    return false;
  }

  public breakBlockAt(xi: number, yi: number, dropLoot = true): void {
    const blockId = this.world.getBlock(xi, yi);
    const blockDef = BLOCKS[blockId];
    if (!blockDef || blockId === BLOCK_IDS.AIR || !Number.isFinite(blockDef.hardness)) return;

    // Eject container contents before removing tile entity
    const te = this.world.getTileEntity(xi, yi);
    if (te) {
      if (te.type === 'furnace') {
        if (te.input.itemId > 0 && te.input.count > 0) {
          this.spawnItemDrop(xi + 0.5, yi + 0.5, te.input.itemId, te.input.count, te.input.durability);
        }
        if (te.fuel.itemId > 0 && te.fuel.count > 0) {
          this.spawnItemDrop(xi + 0.5, yi + 0.5, te.fuel.itemId, te.fuel.count, te.fuel.durability);
        }
        if (te.output.itemId > 0 && te.output.count > 0) {
          this.spawnItemDrop(xi + 0.5, yi + 0.5, te.output.itemId, te.output.count, te.output.durability);
        }
      } else if (te.type === 'chest') {
        for (const s of te.slots) {
          if (s.itemId > 0 && s.count > 0) {
            this.spawnItemDrop(xi + 0.5, yi + 0.5, s.itemId, s.count, s.durability);
          }
        }
      }
      if (this.openContainer && this.openContainer.x === xi && this.openContainer.y === yi) {
        this.openContainer = null;
      }
    }

    // Clear bed spawn point if bed was broken
    if (
      blockId === BLOCK_IDS.BED &&
      this.player.bedPoint &&
      this.player.bedPoint.x === xi &&
      this.player.bedPoint.y === yi
    ) {
      this.player.bedPoint = null;
      this.setStatus('綁定的床鋪已被移除，重生點恢復為初始位置。');
    }

    this.world.setBlock(xi, yi, BLOCK_IDS.AIR);
    this.markTileModified(xi, yi);

    if (dropLoot && blockDef.dropItemId > 0 && blockDef.dropCount > 0) {
      this.spawnItemDrop(xi + 0.5, yi + 0.5, blockDef.dropItemId, blockDef.dropCount);
    }

    this.checkUnsupportedAttachments(xi, yi);
    this.stepGravityColumn(xi, yi - 1);
    this.updateLocalLighting(xi, yi, 18);
  }

  /**
   * Right-click interaction or block/wall placement at (tx, ty).
   * Returns true if an action or placement succeeded.
   */
  public interactOrPlace(tx: number, ty: number, forcePlace = false, allowFurnitureInteract = true): boolean {
    if (this.player.dead) return false;
    const xi = Math.floor(tx);
    const yi = Math.floor(ty);
    if (!this.world.inBounds(xi, yi)) return false;

    const heldSlot = this.player.inventory.getSelectedSlot();
    const heldDef = ITEMS[heldSlot.itemId];

    // 1. Eating food item in hand works regardless of cursor distance
    if (allowFurnitureInteract && !this.isCreative() && heldDef?.foodHunger && !forcePlace) {
      if (this.player.hunger < this.player.maxHunger || this.player.hp < this.player.maxHp) {
        this.player.hunger = Math.min(
          this.player.maxHunger,
          this.player.hunger + heldDef.foodHunger
        );
        if (heldDef.foodHeal) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + heldDef.foodHeal);
        }
        this.player.inventory.removeItem(heldSlot.itemId, 1);
        this.setStatus(`食用了 ${heldDef.name}，恢復飽食度與體力！`, 2.0);
        return true;
      }
    }

    if (!this.isWithinInteractRange(xi, yi)) return false;

    const targetBlockId = this.world.getBlock(xi, yi);

    // 2. Furniture interaction if clicking an existing furniture tile
    if (allowFurnitureInteract && !forcePlace && targetBlockId !== BLOCK_IDS.AIR) {
      if (targetBlockId === BLOCK_IDS.WOOD_DOOR_CLOSED) {
        this.world.setBlock(xi, yi, BLOCK_IDS.WOOD_DOOR_OPEN);
        this.markTileModified(xi, yi);
        this.updateLocalLighting(xi, yi, 14);
        return true;
      }
      if (targetBlockId === BLOCK_IDS.WOOD_DOOR_OPEN) {
        // Ensure closing door doesn't trap player or monster inside
        if (!this.doesTileOverlapAnyEntity(xi, yi)) {
          this.world.setBlock(xi, yi, BLOCK_IDS.WOOD_DOOR_CLOSED);
          this.markTileModified(xi, yi);
          this.updateLocalLighting(xi, yi, 14);
          return true;
        }
        return false;
      }
      if (targetBlockId === BLOCK_IDS.BED) {
        this.player.bedPoint = { x: xi, y: yi };
        if (!LightingEngine.isDaytime(this.worldTime)) {
          // Skip night to 06:00 AM next morning
          const currentHour = LightingEngine.getHourOfDay(this.worldTime);
          const hoursToMorning = currentHour >= 6 ? 24 - currentHour + 6 : 6 - currentHour;
          this.worldTime += (hoursToMorning / 24) * 1200;
          this.updateLocalLighting(xi, yi, 36);
          this.setStatus('已綁定床鋪重生點，並睡了一覺直到黎明！', 3.5);
        } else {
          this.setStatus(`已將重生點綁定至床鋪 (${xi}, ${yi})！`, 3.0);
        }
        return true;
      }
      if (targetBlockId === BLOCK_IDS.FURNACE) {
        this.openContainer = { x: xi, y: yi, type: 'furnace' };
        return true;
      }
      if (targetBlockId === BLOCK_IDS.CHEST) {
        this.openContainer = { x: xi, y: yi, type: 'chest' };
        return true;
      }
    }

    if (!heldDef || heldSlot.count <= 0) return false;

    // 3. Background Wall placement
    if (heldDef.placeWallId !== undefined) {
      if (this.world.getWall(xi, yi) !== WALL_IDS.NONE) return false;
      this.world.setWall(xi, yi, heldDef.placeWallId);
      this.markTileModified(xi, yi);
      if (!this.isCreative()) {
        this.player.inventory.removeItem(heldSlot.itemId, 1);
      }
      this.updateLocalLighting(xi, yi, 14);
      return true;
    }

    // 4. Foreground Block placement
    if (heldDef.placeBlockId !== undefined) {
      if (targetBlockId !== BLOCK_IDS.AIR) return false;

      const placeDef = BLOCKS[heldDef.placeBlockId];
      if (!placeDef) return false;

      // Structural anchor check (Creative mode allows mid-air placement for non-attached blocks)
      if (placeDef.attached) {
        if (!this.world.hasSupportForAttachment(xi, yi)) return false;
      } else if (!this.isCreative()) {
        if (!this.world.hasPlacementAnchor(xi, yi)) return false;
      }

      // Solid anti-stuck check: must not overlap player or any monster
      if (placeDef.solid && this.doesTileOverlapAnyEntity(xi, yi)) {
        return false;
      }

      this.world.setBlock(xi, yi, heldDef.placeBlockId);
      this.markTileModified(xi, yi);

      if (heldDef.placeBlockId === BLOCK_IDS.FURNACE) {
        this.world.setTileEntity(xi, yi, FurnaceService.createFurnaceEntity());
      } else if (heldDef.placeBlockId === BLOCK_IDS.CHEST) {
        const chest: ChestData = {
          type: 'chest',
          slots: Array.from({ length: 18 }, () => ({ itemId: 0, count: 0 })),
        };
        this.world.setTileEntity(xi, yi, chest);
      }

      if (!this.isCreative()) {
        this.player.inventory.removeItem(heldSlot.itemId, 1);
      }

      // If placing a gravity block like sand above air, immediately let it settle
      if (placeDef.gravity) {
        this.stepGravityColumn(xi, yi);
      }

      this.updateLocalLighting(xi, yi, 18);
      return true;
    }

    return false;
  }

  /**
   * Executes a melee swing or fires an arrow toward world coordinates (aimX, aimY).
   * Returns number of monsters hit (for melee) or 1 if arrow fired.
   */
  public performAttack(aimX: number, aimY: number): number {
    if (this.player.dead || this.player.attackCooldown > 0) return 0;

    const px = this.player.body.x;
    const py = this.player.body.y - this.player.body.height * 0.5;
    this.player.facing = aimX >= px ? 1 : -1;

    const heldSlot = this.player.inventory.getSelectedSlot();
    const heldDef = ITEMS[heldSlot.itemId];

    // Ranged Bow Attack
    if (heldDef?.toolType === 'bow') {
      if (!this.isCreative() && !this.player.inventory.removeItem(ITEM_IDS.ARROW, 1)) {
        this.setStatus('沒有箭矢了！可在工作台用木棒與鵝卵石合成箭矢。', 2.0);
        return 0;
      }
      const dx = aimX - px;
      const dy = aimY - py;
      const norm = Math.hypot(dx, dy) || 1;
      const speed = 18.0;
      this.projectiles.push({
        id: this.nextEntityId++,
        fromPlayer: true,
        x: px,
        y: py,
        vx: (dx / norm) * speed,
        vy: (dy / norm) * speed,
        damage: this.isCreative() ? Math.max(40, heldDef.damage ?? 16) : heldDef.damage ?? 16,
        ttl: 3.5,
      });
      if (!this.isCreative()) {
        this.player.inventory.damageToolInSlot(this.player.inventory.selectedHotbarIndex, 1);
      }
      this.player.attackCooldown = this.isCreative() ? 0.2 : 0.45;
      this.player.swingTimer = 0.25;
      return 1;
    }

    // Melee Swing (Sword / Tool / Fist)
    const damage = this.isCreative() ? Math.max(60, heldDef?.damage ?? 60) : heldDef?.damage ?? 3;
    this.player.attackCooldown = this.isCreative() ? 0.2 : 0.35;
    this.player.swingTimer = 0.3;

    const reachX = this.isCreative() ? 3.2 : 2.2;
    const reachY = 1.6;
    const attackBox = {
      x: px + this.player.facing * (reachX * 0.5),
      y: this.player.body.y + 0.2,
      width: reachX,
      height: reachY * 1.4,
    };

    let hits = 0;
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (PhysicsEngine.boxesOverlap(attackBox, m.body)) {
        hits++;
        this.damageMonster(m, damage, this.player.facing);
      }
    }

    if (hits > 0 && !this.isCreative() && heldDef?.maxDurability !== undefined) {
      this.player.inventory.damageToolInSlot(this.player.inventory.selectedHotbarIndex, 1);
    }

    return hits;
  }

  public damageMonster(monster: MonsterEntity, damage: number, knockbackDir: 1 | -1): void {
    monster.hp -= Math.max(1, damage);
    monster.hurtTimer = 0.28;
    monster.body.vx = knockbackDir * 7.0;
    monster.body.vy = -4.5;
    monster.body.onGround = false;

    if (monster.hp <= 0) {
      const idx = this.monsters.indexOf(monster);
      if (idx !== -1) {
        this.monsters.splice(idx, 1);
      }
      const loot = CombatSystem.getMonsterLoot(monster.type, this.rng);
      for (const drop of loot) {
        this.spawnItemDrop(monster.body.x, monster.body.y - 0.3, drop.itemId, drop.count);
      }
    }
  }

  public damagePlayer(rawDamage: number, knockbackDir: -1 | 0 | 1, reason = '怪物攻擊'): boolean {
    if (this.isCreative() || this.player.dead || this.player.iframeTimer > 0 || rawDamage <= 0) {
      return false;
    }

    const armorReduction = this.player.inventory.getTotalArmorReduction();
    const finalDamage = Math.max(1, Math.round(rawDamage * (1 - armorReduction)));

    this.player.hp = Math.max(0, this.player.hp - finalDamage);
    this.player.iframeTimer = PLAYER_IFRAME_DURATION;
    this.player.timeSinceLastHurt = 0;
    this.player.inventory.damageArmor(1);

    if (knockbackDir !== 0) {
      this.player.body.vx = knockbackDir * 6.5;
      this.player.body.vy = -5.0;
      this.player.body.onGround = false;
    }

    if (this.player.hp <= 0) {
      this.player.dead = true;
      this.player.respawnTimer = 2.5;
      this.setStatus(`你因 ${reason} 力竭倒下了！將在重生點復活...`, 3.5);
    }
    return true;
  }

  public respawnPlayer(): void {
    this.player.dead = false;
    this.player.hp = this.player.maxHp;
    this.player.hunger = Math.max(80, this.player.hunger);
    this.player.iframeTimer = 1.2;

    let rx = this.player.spawnPoint.x;
    let ry = this.player.spawnPoint.y;

    if (this.player.bedPoint) {
      const bx = this.player.bedPoint.x;
      const by = this.player.bedPoint.y;
      if (this.world.getBlock(bx, by) === BLOCK_IDS.BED) {
        rx = bx;
        ry = by;
      } else {
        this.player.bedPoint = null;
      }
    }

    this.player.body.x = rx + 0.5;
    this.player.body.y = ry + 1.0;
    this.player.body.vx = 0;
    this.player.body.vy = 0;
    this.player.body.peakY = ry + 1.0;
    this.updateLocalLighting(rx, ry, 32);
  }

  public spawnItemDrop(
    x: number,
    y: number,
    itemId: number,
    count: number,
    durability?: number
  ): void {
    if (itemId <= 0 || count <= 0) return;

    // Try merging with a nearby identical stackable drop first
    const def = ITEMS[itemId];
    if (def && def.maxStack > 1) {
      for (const d of this.drops) {
        if (
          d.itemId === itemId &&
          d.count + count <= def.maxStack &&
          Math.hypot(d.body.x - x, d.body.y - y) < 0.75
        ) {
          d.count += count;
          return;
        }
      }
    }

    this.drops.push({
      id: this.nextEntityId++,
      itemId,
      count,
      durability,
      body: {
        x,
        y,
        width: 0.4,
        height: 0.4,
        vx: (this.rng.next() - 0.5) * 2.2,
        vy: -2.8,
        onGround: false,
        coyoteTimer: 0,
        jumpBufferTimer: 0,
        peakY: y,
        dropThroughTimer: 0,
      },
      age: 0,
    });
  }

  private doesTileOverlapAnyEntity(tx: number, ty: number): boolean {
    if (PhysicsEngine.overlapsTile(this.player.body, tx, ty)) return true;
    for (const m of this.monsters) {
      if (PhysicsEngine.overlapsTile(m.body, tx, ty)) return true;
    }
    return false;
  }

  private checkUnsupportedAttachments(cx: number, cy: number): void {
    const neighbors = [
      [cx, cy],
      [cx, cy - 1],
      [cx, cy + 1],
      [cx - 1, cy],
      [cx + 1, cy],
    ];
    for (const [nx, ny] of neighbors) {
      if (!this.world.inBounds(nx, ny)) continue;
      const bId = this.world.getBlock(nx, ny);
      const bDef = BLOCKS[bId];
      if (bDef?.attached && !this.world.hasSupportForAttachment(nx, ny)) {
        this.world.setBlock(nx, ny, BLOCK_IDS.AIR);
        this.markTileModified(nx, ny);
        if (bDef.dropItemId > 0) {
          this.spawnItemDrop(nx + 0.5, ny + 0.5, bDef.dropItemId, bDef.dropCount);
        }
      }
    }
  }

  /** Step a single column of gravity blocks (e.g. Sand) downward by 1 tile */
  public stepGravityColumn(x: number, startY: number): boolean {
    let moved = false;
    for (let y = Math.min(this.world.height - 2, startY); y >= 0; y--) {
      const bId = this.world.getBlock(x, y);
      const bDef = BLOCKS[bId];
      if (bDef?.gravity && this.world.getBlock(x, y + 1) === BLOCK_IDS.AIR) {
        this.world.setBlock(x, y, BLOCK_IDS.AIR);
        this.world.setBlock(x, y + 1, bId);
        this.markTileModified(x, y);
        this.markTileModified(x, y + 1);
        this.checkUnsupportedAttachments(x, y);
        moved = true;
      }
    }
    return moved;
  }

  private stepGravityBlocksAroundPlayer(): void {
    const px = Math.floor(this.player.body.x);
    const py = Math.floor(this.player.body.y);
    const minX = Math.max(0, px - 24);
    const maxX = Math.min(this.world.width - 1, px + 24);
    const minY = Math.max(0, py - 18);
    const maxY = Math.min(this.world.height - 2, py + 18);

    for (let y = maxY; y >= minY; y--) {
      for (let x = minX; x <= maxX; x++) {
        const bId = this.world.getBlock(x, y);
        if (BLOCKS[bId]?.gravity && this.world.getBlock(x, y + 1) === BLOCK_IDS.AIR) {
          this.world.setBlock(x, y, BLOCK_IDS.AIR);
          this.world.setBlock(x, y + 1, bId);
          this.markTileModified(x, y);
          this.markTileModified(x, y + 1);
          this.checkUnsupportedAttachments(x, y);
        }
      }
    }
  }

  private checkEnvironmentHazards(dt: number): void {
    const px = Math.floor(this.player.body.x);
    const feetY = Math.floor(this.player.body.y + 0.05);
    const bodyY = Math.floor(this.player.body.y - 0.8);

    const underBlock = this.world.getBlockDef(px, feetY);
    if (underBlock.contactDamage) {
      this.damagePlayer(underBlock.contactDamage, 0, underBlock.name);
    }
    const insideBlock = this.world.getBlockDef(px, bodyY);
    if (insideBlock.contactDamage) {
      this.damagePlayer(insideBlock.contactDamage, 0, insideBlock.name);
    }
  }

  private tickSurvivalStats(dt: number, isMoving: boolean): void {
    const drainRate = isMoving ? 1 / 12 : 1 / 18;
    this.hungerDrainTimer += dt * drainRate;
    if (this.hungerDrainTimer >= 1.0) {
      this.hungerDrainTimer -= 1.0;
      this.player.hunger = Math.max(0, this.player.hunger - 1);
    }

    // Regenerate HP when well-fed (hunger >= 80) and out of combat for 5s
    if (
      this.player.hunger >= 80 &&
      this.player.hp < this.player.maxHp &&
      this.player.timeSinceLastHurt >= 5.0
    ) {
      this.healTickTimer += dt;
      if (this.healTickTimer >= 1.0) {
        this.healTickTimer -= 1.0;
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
      }
    } else {
      this.healTickTimer = 0;
    }

    // Starvation penalty when hunger == 0 (down to minimum 10 HP)
    if (this.player.hunger <= 0) {
      this.starveTickTimer += dt;
      if (this.starveTickTimer >= 3.0) {
        this.starveTickTimer -= 3.0;
        if (this.player.hp > 10) {
          this.player.hp = Math.max(10, this.player.hp - 2);
        }
      }
    } else {
      this.starveTickTimer = 0;
    }
  }

  private tickItemDrops(dt: number): void {
    const px = this.player.body.x;
    const py = this.player.body.y - this.player.body.height * 0.5;

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      if (d.age > 300) {
        this.drops.splice(i, 1);
        continue;
      }

      // Check merge with other nearby drops
      const def = ITEMS[d.itemId];
      if (def && def.maxStack > 1) {
        for (let j = i - 1; j >= 0; j--) {
          const other = this.drops[j];
          if (
            other.itemId === d.itemId &&
            other.count + d.count <= def.maxStack &&
            Math.hypot(other.body.x - d.body.x, other.body.y - d.body.y) < 0.6
          ) {
            other.count += d.count;
            this.drops.splice(i, 1);
            break;
          }
        }
        if (this.drops[i] !== d) continue;
      }

      const dx = px - d.body.x;
      const dy = py - d.body.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= PICKUP_MAGNET_RANGE && this.player.inventory.canAddItem(d.itemId, d.count)) {
        // Magnet pull towards player
        const pullSpeed = 14.0;
        const norm = dist || 1;
        d.body.x += (dx / norm) * pullSpeed * dt;
        d.body.y += (dy / norm) * pullSpeed * dt;

        if (dist <= PICKUP_COLLECT_RANGE) {
          const leftover = this.player.inventory.addItem(d.itemId, d.count, d.durability);
          if (leftover <= 0) {
            this.drops.splice(i, 1);
          } else {
            d.count = leftover;
          }
          continue;
        }
      } else {
        // Normal gravity & friction
        d.body.vx *= 0.9;
        PhysicsEngine.stepBody(
          this.world,
          d.body,
          {
            moveLeft: false,
            moveRight: false,
            jumpPressed: false,
            jumpHeld: false,
            dropDown: false,
          },
          dt
        );
      }
    }
  }

  private tickProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Apply light ballistic gravity
      p.vy += 9.0 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (this.world.isSolid(p.x, p.y)) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const projBox = { x: p.x, y: p.y + 0.15, width: 0.3, height: 0.3 };

      if (p.fromPlayer) {
        let hit = false;
        for (let mIdx = this.monsters.length - 1; mIdx >= 0; mIdx--) {
          const m = this.monsters[mIdx];
          if (PhysicsEngine.boxesOverlap(projBox, m.body)) {
            this.damageMonster(m, p.damage, p.vx >= 0 ? 1 : -1);
            hit = true;
            break;
          }
        }
        if (hit) {
          this.projectiles.splice(i, 1);
        }
      } else {
        if (PhysicsEngine.boxesOverlap(projBox, this.player.body)) {
          this.damagePlayer(p.damage, p.vx >= 0 ? 1 : -1, '骷髏骨箭');
          this.projectiles.splice(i, 1);
        }
      }
    }
  }

  private tickMonsters(dt: number): void {
    const px = this.player.body.x;
    const py = this.player.body.y;
    const isDay = LightingEngine.isDaytime(this.worldTime);

    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];

      // Despawn if too far from player (> 65 tiles)
      if (Math.hypot(m.body.x - px, m.body.y - py) > 65) {
        this.monsters.splice(i, 1);
        continue;
      }

      // Undead sunlight burn during daytime on unshaded surface
      if (
        isDay &&
        (m.type === 'zombie' || m.type === 'skeleton') &&
        m.body.y <= this.info.surfaceHeights[Math.floor(m.body.x)] + 1 &&
        this.world.getLight(m.body.x, m.body.y - 1) >= 14
      ) {
        m.hp -= 3 * dt;
        if (m.hp <= 0) {
          this.monsters.splice(i, 1);
          continue;
        }
      }

      CombatSystem.tickMonster(this.world, m, px, py, dt, (proj) => {
        this.projectiles.push({ id: this.nextEntityId++, ...proj });
      });

      // Player contact damage check
      if (PhysicsEngine.boxesOverlap(this.player.body, m.body)) {
        const kbDir = this.player.body.x >= m.body.x ? 1 : -1;
        this.damagePlayer(m.attackDamage, kbDir, m.type === 'zombie' ? '殭屍' : '史萊姆');
      }
    }
  }

  /** Serializes current world delta, tileEntities, and player state into a compact JSON string */
  public serializeSave(): string {
    const modifiedTiles: [number, number, number][] = [];
    for (const idx of this.modifiedIndices) {
      modifiedTiles.push([idx, this.world.foreground[idx], this.world.background[idx]]);
    }

    const tileEntities: [number, FurnaceData | ChestData][] = [];
    for (const [idx, te] of this.world.tileEntities.entries()) {
      tileEntities.push([idx, JSON.parse(JSON.stringify(te))]);
    }

    const payload: SerializedSaveData = {
      version: SAVE_VERSION,
      seed: this.info.seed,
      timestamp: Date.now(),
      worldTime: this.worldTime,
      player: {
        x: this.player.body.x,
        y: this.player.body.y,
        vx: this.player.body.vx,
        vy: this.player.body.vy,
        hp: this.player.hp,
        hunger: this.player.hunger,
        gameMode: this.player.gameMode,
        flying: this.player.flying,
        spawnPoint: { ...this.player.spawnPoint },
        bedPoint: this.player.bedPoint ? { ...this.player.bedPoint } : null,
        selectedHotbarIndex: this.player.inventory.selectedHotbarIndex,
        slots: this.player.inventory.cloneSlots(),
        armor: {
          helmet: { ...this.player.inventory.armor.helmet },
          chestplate: { ...this.player.inventory.armor.chestplate },
          leggings: { ...this.player.inventory.armor.leggings },
        },
      },
      modifiedTiles,
      tileEntities,
    };

    return JSON.stringify(payload);
  }

  /**
   * Validates and loads a serialized JSON save string without corrupting current state on failure.
   */
  public loadSave(rawJson: string): { ok: boolean; error?: string } {
    const validation = SaveService.validateSaveJson(rawJson, this.world.width, this.world.height);
    if (!validation.valid || !validation.data) {
      return { ok: false, error: validation.error ?? 'Unknown save format error' };
    }

    const data = validation.data;

    // 1. Rebuild deterministic base world from seed
    this.info = WorldGenerator.generate(this.world, data.seed);
    this.initialForeground.set(this.world.foreground);
    this.initialBackground.set(this.world.background);
    this.modifiedIndices.clear();
    this.world.tileEntities.clear();

    // 2. Apply modified tile deltas
    for (const [idx, fg, bg] of data.modifiedTiles) {
      this.world.foreground[idx] = fg;
      this.world.background[idx] = bg;
      this.modifiedIndices.add(idx);
    }

    // 3. Apply tile entities
    for (const [idx, te] of data.tileEntities) {
      this.world.tileEntities.set(idx, JSON.parse(JSON.stringify(te)));
    }

    // 4. Restore player state
    this.worldTime = data.worldTime;
    this.player.body.x = data.player.x;
    this.player.body.y = data.player.y;
    this.player.body.vx = data.player.vx;
    this.player.body.vy = data.player.vy;
    this.player.body.peakY = data.player.y;
    this.player.hp = data.player.hp;
    this.player.hunger = data.player.hunger;
    this.player.gameMode = data.player.gameMode ?? 'survival';
    this.player.flying =
      this.player.gameMode === 'creative' ? (data.player.flying ?? true) : false;
    this.player.spawnPoint = { ...data.player.spawnPoint };
    this.player.bedPoint = data.player.bedPoint ? { ...data.player.bedPoint } : null;
    this.player.inventory.selectedHotbarIndex = data.player.selectedHotbarIndex;

    for (let i = 0; i < 36; i++) {
      this.player.inventory.slots[i] = { ...data.player.slots[i] };
    }
    if (data.player.armor) {
      this.player.inventory.armor.helmet = { ...data.player.armor.helmet };
      this.player.inventory.armor.chestplate = { ...data.player.armor.chestplate };
      this.player.inventory.armor.leggings = { ...data.player.armor.leggings };
    }

    this.monsters = [];
    this.drops = [];
    this.projectiles = [];
    this.openContainer = null;

    this.updateLocalLighting(Math.floor(this.player.body.x), Math.floor(this.player.body.y), 38);
    this.setStatus('成功載入世界存檔！', 3.0);
    return { ok: true };
  }
}
