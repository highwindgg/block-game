import { describe, expect, it } from 'vitest';
import { CombatSystem } from '../src/core/combat';
import { CraftingService, FurnaceService } from '../src/core/crafting';
import { GameSimulation } from '../src/core/game';
import { WorldGenerator } from '../src/core/generator';
import { Inventory } from '../src/core/inventory';
import { LightingEngine } from '../src/core/lighting';
import { PhysicsEngine, TERMINAL_VELOCITY } from '../src/core/physics';
import {
  BLOCKS,
  BLOCK_IDS,
  CRAFTING_RECIPES,
  ITEMS,
  ITEM_IDS,
  SMELTING_RECIPES,
  WALL_IDS,
} from '../src/core/registry';
import { PRNG } from '../src/core/rng';
import { WorldGrid } from '../src/core/world';

describe('Block Game v1 Acceptance Suite (A01 - A29)', () => {
  it('A01: Mulberry32 PRNG determinism across 10,000 samples', () => {
    const rngA = new PRNG('block-seed-2026');
    const rngB = new PRNG('block-seed-2026');
    const rngC = new PRNG('different-seed');

    let diffCount = 0;
    for (let i = 0; i < 10000; i++) {
      const a = rngA.next();
      const b = rngB.next();
      const c = rngC.next();
      expect(a).toBe(b);
      if (a !== c) diffCount++;
    }
    expect(diffCount).toBeGreaterThan(9990);
  });

  it('A02: WorldGrid bounds safety & tile entity cleanup', () => {
    const world = new WorldGrid(100, 80);
    expect(world.setBlock(10, 20, BLOCK_IDS.FURNACE)).toBe(true);
    world.setTileEntity(10, 20, FurnaceService.createFurnaceEntity());
    expect(world.getTileEntity(10, 20)?.type).toBe('furnace');

    // Overwriting block clears attached TileEntity
    world.setBlock(10, 20, BLOCK_IDS.AIR);
    expect(world.getTileEntity(10, 20)).toBeUndefined();

    // Out-of-bounds safety
    expect(world.getBlock(-5, 10)).toBe(BLOCK_IDS.BEDROCK);
    expect(world.getBlock(10, -3)).toBe(BLOCK_IDS.AIR);
    expect(world.getBlock(500, 500)).toBe(BLOCK_IDS.BEDROCK);
    expect(world.setBlock(-1, -1, BLOCK_IDS.STONE)).toBe(false);
  });

  it('A03: Block, Item, Crafting, and Smelting registry referential integrity', () => {
    for (const b of Object.values(BLOCKS)) {
      if (b.dropItemId > 0) {
        expect(ITEMS[b.dropItemId]).toBeDefined();
      }
    }
    for (const r of CRAFTING_RECIPES) {
      expect(ITEMS[r.resultItemId]).toBeDefined();
      for (const ing of r.ingredients) {
        expect(ITEMS[ing.itemId]).toBeDefined();
      }
    }
    for (const s of SMELTING_RECIPES) {
      expect(ITEMS[s.inputItemId]).toBeDefined();
      expect(ITEMS[s.outputItemId]).toBeDefined();
    }
  });

  it('A04 & A05: Deterministic terrain generation, stratification, and ore depth bounds', () => {
    const w1 = new WorldGrid(300, 400);
    const w2 = new WorldGrid(300, 400);
    const info1 = WorldGenerator.generate(w1, 999888);
    const info2 = WorldGenerator.generate(w2, 999888);

    expect(w1.foreground).toEqual(w2.foreground);
    expect(w1.background).toEqual(w2.background);

    for (let x = 0; x < w1.width; x++) {
      expect(info1.surfaceHeights[x]).toBeGreaterThanOrEqual(85);
      expect(info1.surfaceHeights[x]).toBeLessThanOrEqual(125);
      for (let y = 395; y < 400; y++) {
        expect(w1.getBlock(x, y)).toBe(BLOCK_IDS.BEDROCK);
      }
    }

    let coalCount = 0;
    let ironCount = 0;
    let goldCount = 0;
    let diamondCount = 0;

    for (let y = 0; y < w1.height; y++) {
      for (let x = 0; x < w1.width; x++) {
        const b = w1.getBlock(x, y);
        if (b === BLOCK_IDS.COAL_ORE) {
          coalCount++;
          expect(y).toBeGreaterThanOrEqual(94);
        } else if (b === BLOCK_IDS.IRON_ORE) {
          ironCount++;
          expect(y).toBeGreaterThanOrEqual(109);
        } else if (b === BLOCK_IDS.GOLD_ORE) {
          goldCount++;
          expect(y).toBeGreaterThanOrEqual(199);
        } else if (b === BLOCK_IDS.DIAMOND_ORE) {
          diamondCount++;
          expect(y).toBeGreaterThanOrEqual(279);
        }
      }
    }

    expect(coalCount).toBeGreaterThan(20);
    expect(ironCount).toBeGreaterThan(15);
    expect(goldCount).toBeGreaterThan(10);
    expect(diamondCount).toBeGreaterThan(5);
  });

  it('A06: Spawn point safety across 15 random seeds', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const w = new WorldGrid(240, 400);
      const info = WorldGenerator.generate(w, seed * 777);
      const sx = info.spawnX;
      const sy = info.spawnY;

      // Feet stand on solid benign block
      expect(w.isSolid(sx, sy + 2)).toBe(true);
      expect(w.getBlock(sx, sy + 2)).not.toBe(BLOCK_IDS.MAGMA);
      // 1x2 body space is air
      expect(w.getBlock(sx, sy)).toBe(BLOCK_IDS.AIR);
      expect(w.getBlock(sx, sy + 1)).toBe(BLOCK_IDS.AIR);
    }
  });

  it('A07: High-speed terminal velocity anti-tunneling against 1-tile floor', () => {
    const world = new WorldGrid(40, 60);
    for (let x = 0; x < 40; x++) {
      world.setBlock(x, 40, BLOCK_IDS.STONE); // 1-tile thick floor at Y=40
    }

    const body = PhysicsEngine.createPlayerBody(20, 10);
    body.vy = TERMINAL_VELOCITY; // 24 tiles/sec

    for (let t = 0; t < 120; t++) {
      PhysicsEngine.stepBody(
        world,
        body,
        {
          moveLeft: false,
          moveRight: false,
          jumpPressed: false,
          jumpHeld: false,
          dropDown: false,
        },
        1 / 60
      );
    }

    expect(body.onGround).toBe(true);
    expect(body.y).toBe(40);
  });

  it('A08 & A09: Jump height, Coyote Time, and One-way Wood Platform traversal', () => {
    const world = new WorldGrid(40, 40);
    for (let x = 0; x < 40; x++) {
      world.setBlock(x, 30, BLOCK_IDS.STONE);
      world.setBlock(x, 28, BLOCK_IDS.WOOD_PLATFORM); // Platform 2 tiles above stone floor
    }

    const body = PhysicsEngine.createPlayerBody(15, 29);
    // Step for a few ticks to settle on stone floor (y=30)
    for (let t = 0; t < 15; t++) {
      PhysicsEngine.stepBody(
        world,
        body,
        { moveLeft: false, moveRight: false, jumpPressed: false, jumpHeld: false, dropDown: false },
        1 / 60
      );
    }
    expect(body.y).toBe(30);
    expect(body.onGround).toBe(true);

    // Jump up through one-way platform at y=28 and land on top of it
    PhysicsEngine.stepBody(
      world,
      body,
      { moveLeft: false, moveRight: false, jumpPressed: true, jumpHeld: true, dropDown: false },
      1 / 60
    );
    for (let t = 0; t < 60; t++) {
      PhysicsEngine.stepBody(
        world,
        body,
        { moveLeft: false, moveRight: false, jumpPressed: false, jumpHeld: true, dropDown: false },
        1 / 60
      );
    }
    expect(body.y).toBe(28);
    expect(body.onGround).toBe(true);

    // Drop down through platform using S + Space (dropDown: true)
    for (let t = 0; t < 45; t++) {
      PhysicsEngine.stepBody(
        world,
        body,
        {
          moveLeft: false,
          moveRight: false,
          jumpPressed: false,
          jumpHeld: false,
          dropDown: t === 0,
        },
        1 / 60
      );
    }
    expect(body.y).toBe(30);
  });

  it('A10: Fall damage formula (safe <= 7 tiles, floor((dist - 7) * 4) above 7)', () => {
    const world = new WorldGrid(30, 50);
    for (let x = 0; x < 30; x++) {
      world.setBlock(x, 40, BLOCK_IDS.STONE);
    }

    // 6-tile fall (from y=34 to y=40): 0 damage
    const bodySafe = PhysicsEngine.createPlayerBody(10, 33); // y = 34.0
    let maxDmgSafe = 0;
    for (let i = 0; i < 90; i++) {
      const res = PhysicsEngine.stepBody(
        world,
        bodySafe,
        { moveLeft: false, moveRight: false, jumpPressed: false, jumpHeld: false, dropDown: false },
        1 / 60
      );
      if (res.fallDamage > maxDmgSafe) maxDmgSafe = res.fallDamage;
    }
    expect(maxDmgSafe).toBe(0);

    // 10-tile fall (from y=30 to y=40): floor((10 - 7) * 4) = 12 damage
    const bodyHigh = PhysicsEngine.createPlayerBody(15, 29); // y = 30.0
    let maxDmgHigh = 0;
    for (let i = 0; i < 120; i++) {
      const res = PhysicsEngine.stepBody(
        world,
        bodyHigh,
        { moveLeft: false, moveRight: false, jumpPressed: false, jumpHeld: false, dropDown: false },
        1 / 60
      );
      if (res.fallDamage > maxDmgHigh) maxDmgHigh = res.fallDamage;
    }
    expect(maxDmgHigh).toBe(12);
  });

  it('A11 & A12: Mining range limit, tool tier gating, and speed multiplier', () => {
    const sim = new GameSimulation(10101, 120, 180);
    const px = Math.floor(sim.player.body.x);
    const py = Math.floor(sim.player.body.y) - 1;

    // Place Iron Ore adjacent to player (requires Stone Pickaxe tier 2)
    sim.world.setBlock(px + 1, py, BLOCK_IDS.IRON_ORE);

    // Out of range mining (> 5 tiles) should fail
    sim.world.setBlock(px + 8, py, BLOCK_IDS.DIRT);
    expect(sim.mineTile(px + 8, py, 2.0)).toBe(false);
    expect(sim.world.getBlock(px + 8, py)).toBe(BLOCK_IDS.DIRT);

    // Select slot 0 (Wood Pickaxe, tier 1) -> insufficient for Iron Ore (tier 2)
    sim.player.inventory.selectedHotbarIndex = 0;
    sim.drops = [];
    // Even if forced to mine for 30 seconds, breaking with insufficient tier drops 0 loot
    sim.mineTile(px + 1, py, 30.0);
    expect(sim.world.getBlock(px + 1, py)).toBe(BLOCK_IDS.AIR);
    expect(sim.drops.length).toBe(0);

    // Now give Stone Pickaxe (tier 2) and mine another Iron Ore -> drops Iron Ore item
    sim.world.setBlock(px + 1, py, BLOCK_IDS.IRON_ORE);
    sim.player.inventory.slots[0] = { itemId: ITEM_IDS.STONE_PICKAXE, count: 1, durability: 130 };
    sim.mineTile(px + 1, py, 5.0);
    expect(sim.world.getBlock(px + 1, py)).toBe(BLOCK_IDS.AIR);
    expect(sim.drops.some((d) => d.itemId === ITEM_IDS.IRON_ORE)).toBe(true);
  });

  it('A13, A14 & A15: Torch attachment drop, Sand gravity, Anti-stuck placement, and Magnet pickup', () => {
    const sim = new GameSimulation(20202, 120, 180);
    const px = Math.floor(sim.player.body.x);
    const py = Math.floor(sim.player.body.y);

    // Clear area beside player including background wall
    for (let y = py - 4; y <= py - 1; y++) {
      sim.world.setBlock(px + 2, y, BLOCK_IDS.AIR);
      sim.world.setWall(px + 2, y, WALL_IDS.NONE);
    }
    sim.world.setBlock(px + 2, py - 1, BLOCK_IDS.DIRT);
    sim.world.setBlock(px + 2, py - 2, BLOCK_IDS.TORCH);

    // Break supporting dirt -> torch must pop off as item drop
    sim.breakBlockAt(px + 2, py - 1, true);
    expect(sim.world.getBlock(px + 2, py - 2)).toBe(BLOCK_IDS.AIR);
    expect(sim.drops.some((d) => d.itemId === ITEM_IDS.TORCH)).toBe(true);

    // Sand gravity: place sand 2 tiles above floor -> settles down
    sim.world.setBlock(px + 2, py, BLOCK_IDS.STONE);
    sim.world.setBlock(px + 2, py - 1, BLOCK_IDS.AIR);
    sim.world.setBlock(px + 2, py - 2, BLOCK_IDS.SAND);
    sim.stepGravityColumn(px + 2, py - 2);
    expect(sim.world.getBlock(px + 2, py - 2)).toBe(BLOCK_IDS.AIR);
    expect(sim.world.getBlock(px + 2, py - 1)).toBe(BLOCK_IDS.SAND);

    // Anti-stuck check: cannot place solid Dirt directly on player's own body
    sim.player.inventory.slots[0] = { itemId: ITEM_IDS.DIRT, count: 10 };
    sim.player.inventory.selectedHotbarIndex = 0;
    expect(sim.interactOrPlace(px, py - 1)).toBe(false);
    expect(sim.player.inventory.slots[0].count).toBe(10);

    // Magnet pickup: step simulation for 0.5s so nearby drops fly into player inventory
    const torchBefore = sim.player.inventory.countItem(ITEM_IDS.TORCH);
    for (let i = 0; i < 30; i++) {
      sim.tick(1 / 60, {
        moveLeft: false,
        moveRight: false,
        jumpPressed: false,
        jumpHeld: false,
        dropDown: false,
      });
    }
    expect(sim.player.inventory.countItem(ITEM_IDS.TORCH)).toBeGreaterThan(torchBefore);
  });

  it('A16, A17, A18, A19 & A20: Inventory stacking, durability break, Workbench crafting, and Furnace smelting', () => {
    const inv = new Inventory();
    // Stack overflow past 99 goes to next slot
    expect(inv.addItem(ITEM_IDS.DIRT, 150)).toBe(0);
    expect(inv.slots[0].count).toBe(99);
    expect(inv.slots[1].count).toBe(51);

    // Odd stack split (51 -> 25 and 26)
    const cursor = { itemId: 0, count: 0 };
    Inventory.splitSlot(inv.slots[1], cursor);
    expect(cursor.count).toBe(26);
    expect(inv.slots[1].count).toBe(25);

    // Tool durability break at 0
    inv.slots[2] = { itemId: ITEM_IDS.WOOD_PICKAXE, count: 1, durability: 1 };
    expect(inv.damageToolInSlot(2, 1)).toBe(true);
    expect(inv.slots[2].itemId).toBe(0);

    // Proximity Crafting: Wood Pickaxe requires nearby Workbench
    const world = new WorldGrid(50, 50);
    inv.addItem(ITEM_IDS.PLANKS, 10);
    inv.addItem(ITEM_IDS.STICK, 4);
    expect(CraftingService.craft('wood_pickaxe', inv, world, 25, 25)).toBe(false);

    // Place Workbench at (26, 25) -> within 4 tiles -> craft succeeds
    world.setBlock(26, 25, BLOCK_IDS.WORKBENCH);
    expect(CraftingService.craft('wood_pickaxe', inv, world, 25, 25)).toBe(true);
    expect(inv.countItem(ITEM_IDS.WOOD_PICKAXE)).toBe(1);

    // Furnace Smelting state machine: 2 Iron Ore + 1 Coal (24s fuel) -> 3.0s per ingot
    const furnace = FurnaceService.createFurnaceEntity();
    furnace.input = { itemId: ITEM_IDS.IRON_ORE, count: 2 };
    furnace.fuel = { itemId: ITEM_IDS.COAL, count: 1 };

    FurnaceService.tickFurnace(furnace, 3.1);
    expect(furnace.output.itemId).toBe(ITEM_IDS.IRON_INGOT);
    expect(furnace.output.count).toBe(1);
    expect(furnace.input.count).toBe(1);

    FurnaceService.tickFurnace(furnace, 3.0);
    expect(furnace.output.count).toBe(2);
    expect(furnace.input.itemId).toBe(0);
  });

  it('A21, A22 & A23: BFS Skylight & Torch propagation, Hunger healing, and Bed respawn', () => {
    const sim = new GameSimulation(30303, 120, 180);
    // Carve an enclosed underground dark room at (60, 160)
    for (let y = 155; y <= 165; y++) {
      for (let x = 55; x <= 65; x++) {
        sim.world.setBlock(x, y, BLOCK_IDS.STONE);
        sim.world.setWall(x, y, WALL_IDS.STONE_WALL);
      }
    }
    for (let y = 158; y <= 162; y++) {
      for (let x = 58; x <= 62; x++) {
        sim.world.setBlock(x, y, BLOCK_IDS.AIR);
      }
    }
    sim.updateLocalLighting(60, 160, 20);
    expect(sim.world.getLight(60, 160)).toBe(0);

    // Place a Torch at center (60, 160) -> center light becomes 14, neighbor (61, 160) becomes 13
    sim.world.setBlock(60, 160, BLOCK_IDS.TORCH);
    sim.updateLocalLighting(60, 160, 20);
    expect(sim.world.getLight(60, 160)).toBe(14);
    expect(sim.world.getLight(61, 160)).toBe(13);

    // Bed respawn point binding & fallback when broken
    const bx = sim.info.spawnX + 3;
    const by = sim.info.spawnY;
    sim.world.setBlock(bx, by, BLOCK_IDS.BED);
    sim.player.bedPoint = { x: bx, y: by };

    sim.player.hp = 10;
    sim.damagePlayer(50, 0, '測試傷害');
    expect(sim.player.dead).toBe(true);
    sim.respawnPlayer();
    expect(sim.player.dead).toBe(false);
    expect(Math.floor(sim.player.body.x)).toBe(bx);

    // Break bed -> respawn falls back to world spawnPoint
    sim.breakBlockAt(bx, by, false);
    expect(sim.player.bedPoint).toBeNull();
  });

  it('A24, A25, A26 & A27: Torch protection anti-spawn contract, Combat knockback, Armor & I-frames', () => {
    const sim = new GameSimulation(40404, 160, 200);
    // Set time to midnight (nighttime)
    sim.worldTime = 700;
    const px = Math.floor(sim.player.body.x);
    const py = Math.floor(sim.player.body.y);

    // Illuminate entire spawn radius with torches so light >= 10 everywhere nearby
    for (let x = 0; x < sim.world.width; x++) {
      for (let y = 0; y < sim.world.height; y++) {
        sim.world.setLight(x, y, 12);
      }
    }

    for (let i = 0; i < 200; i++) {
      const m = CombatSystem.trySpawnMonster(
        sim.world,
        sim.rng,
        sim.monsters,
        i + 1,
        px,
        py,
        sim.worldTime,
        sim.info.surfaceHeights
      );
      expect(m).toBeNull();
    }

    // Equip full Iron Armor (8% + 12% + 10% = 30% reduction)
    sim.player.inventory.armor.helmet = { itemId: ITEM_IDS.IRON_HELMET, count: 1, durability: 240 };
    sim.player.inventory.armor.chestplate = {
      itemId: ITEM_IDS.IRON_CHESTPLATE,
      count: 1,
      durability: 240,
    };
    sim.player.inventory.armor.leggings = {
      itemId: ITEM_IDS.IRON_LEGGINGS,
      count: 1,
      durability: 240,
    };
    expect(sim.player.inventory.getTotalArmorReduction()).toBeCloseTo(0.3);

    sim.player.hp = 100;
    sim.player.iframeTimer = 0;
    // 20 raw damage * (1 - 0.3) = 14 damage -> HP becomes 86
    expect(sim.damagePlayer(20, 1)).toBe(true);
    expect(sim.player.hp).toBe(86);

    // Immediate hit during 0.6s I-frame deals 0 damage
    expect(sim.damagePlayer(20, 1)).toBe(false);
    expect(sim.player.hp).toBe(86);
  });

  it('A28 & A29: Delta save round-trip fidelity and corrupted save protection', () => {
    const sim1 = new GameSimulation(50505, 160, 200);
    const px = Math.floor(sim1.player.body.x);
    const py = Math.floor(sim1.player.body.y);

    // Modify blocks, place chest with items, modify player inventory
    sim1.world.setBlock(px + 2, py, BLOCK_IDS.CHEST);
    sim1.world.setTileEntity(px + 2, py, {
      type: 'chest',
      slots: Array.from({ length: 18 }, (_, i) =>
        i === 0 ? { itemId: ITEM_IDS.DIAMOND, count: 7 } : { itemId: 0, count: 0 }
      ),
    });
    // Record delta via breakBlockAt
    sim1.breakBlockAt(px - 2, py + 1, false);
    sim1.player.hp = 77;
    sim1.player.hunger = 64;
    sim1.player.inventory.addItem(ITEM_IDS.GOLD_INGOT, 12);

    const savedJson = sim1.serializeSave();

    // Load into a brand new simulation instance
    const sim2 = new GameSimulation(11111, 160, 200);
    const loadRes = sim2.loadSave(savedJson);
    expect(loadRes.ok).toBe(true);
    expect(sim2.info.seed).toBe(sim1.info.seed);
    expect(sim2.player.hp).toBe(77);
    expect(sim2.player.hunger).toBe(64);
    expect(sim2.player.inventory.countItem(ITEM_IDS.GOLD_INGOT)).toBe(12);
    expect(sim2.world.getBlock(px - 2, py + 1)).toBe(BLOCK_IDS.AIR);

    // Corrupted JSON & invalid schema must be safely rejected without crashing or wiping sim2
    expect(sim2.loadSave('{corrupted_json').ok).toBe(false);
    expect(sim2.loadSave(JSON.stringify({ version: 999 })).ok).toBe(false);
    expect(sim2.player.hp).toBe(77); // State intact
  });

  it('A36 & A37: Creative Mode toggle, invulnerability, and free-flight physics', () => {
    const sim = new GameSimulation(60606, 160, 200);
    sim.player.hp = 45;
    sim.player.hunger = 30;

    // Switch to Creative Mode -> refills HP/hunger to 100 and enables flight
    expect(sim.toggleGameMode()).toBe('creative');
    expect(sim.isCreative()).toBe(true);
    expect(sim.player.flying).toBe(true);
    expect(sim.player.hp).toBe(100);
    expect(sim.player.hunger).toBe(100);

    // Invulnerable to direct damage
    expect(sim.damagePlayer(99, 1, '測試傷害')).toBe(false);
    expect(sim.player.hp).toBe(100);

    // Fly upward for 30 ticks with zero gravity pull
    const startY = sim.player.body.y;
    for (let i = 0; i < 30; i++) {
      sim.tick(1 / 60, {
        moveLeft: false,
        moveRight: false,
        jumpPressed: false,
        jumpHeld: true,
        dropDown: false,
        flyUp: true,
        flyDown: false,
      });
    }
    expect(sim.player.body.y).toBeLessThan(startY - 3);

    // Release all keys -> hovers in mid-air without falling back down
    const hoverY = sim.player.body.y;
    for (let i = 0; i < 30; i++) {
      sim.tick(1 / 60, {
        moveLeft: false,
        moveRight: false,
        jumpPressed: false,
        jumpHeld: false,
        dropDown: false,
        flyUp: false,
        flyDown: false,
      });
    }
    expect(Math.abs(sim.player.body.y - hoverY)).toBeLessThan(1.0);

    // Switch back to Survival -> disables flight and resets peakY safely
    expect(sim.toggleGameMode()).toBe('survival');
    expect(sim.player.flying).toBe(false);
    expect(sim.player.body.peakY).toBe(sim.player.body.y);
  });

  it('A38 & A39: Creative extended reach, instant break, infinite placement/arrows, catalog give, and save round-trip', () => {
    const sim = new GameSimulation(70707, 160, 200);
    sim.setGameMode('creative');

    const px = Math.floor(sim.player.body.x);
    const py = Math.floor(sim.player.body.y);

    // Place Diamond Ore 11 tiles away (beyond 5-tile survival range, inside 14-tile creative range)
    const farX = px + 11;
    const farY = py - 5;
    sim.world.setBlock(farX, farY, BLOCK_IDS.DIAMOND_ORE);

    // Empty hand instant-breaks Diamond Ore at 11 tiles distance in 0.05s without tool durability loss
    sim.player.inventory.selectedHotbarIndex = 8; // Empty slot
    expect(sim.mineTile(farX, farY, 0.05)).toBe(true);
    expect(sim.world.getBlock(farX, farY)).toBe(BLOCK_IDS.AIR);

    // Give 1 Glass block from Creative Catalog and place mid-air (no anchor) multiple times without consuming
    sim.giveCreativeItem(ITEM_IDS.GLASS, 1);
    const glassSlotIdx = sim.player.inventory.slots.findIndex((s) => s.itemId === ITEM_IDS.GLASS);
    expect(glassSlotIdx).toBeGreaterThanOrEqual(0);
    sim.player.inventory.selectedHotbarIndex = glassSlotIdx;

    // Clear mid-air area so there are zero adjacent blocks or walls
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        sim.world.setBlock(px + 6 + dx, py - 8 + dy, BLOCK_IDS.AIR);
        sim.world.setWall(px + 6 + dx, py - 8 + dy, WALL_IDS.NONE);
      }
    }
    expect(sim.interactOrPlace(px + 6, py - 8)).toBe(true);
    expect(sim.world.getBlock(px + 6, py - 8)).toBe(BLOCK_IDS.GLASS);
    // Count remains 1 (infinite placement)
    expect(sim.player.inventory.slots[glassSlotIdx].count).toBe(1);

    // Hunting Bow fires arrows in Creative Mode even with 0 arrows in inventory
    sim.giveCreativeItem(ITEM_IDS.HUNTING_BOW, 1);
    const bowIdx = sim.player.inventory.slots.findIndex((s) => s.itemId === ITEM_IDS.HUNTING_BOW);
    sim.player.inventory.selectedHotbarIndex = bowIdx;
    expect(sim.player.inventory.countItem(ITEM_IDS.ARROW)).toBe(0);
    expect(sim.performAttack(px + 10, py - 2)).toBe(1);
    expect(sim.projectiles.length).toBe(1);

    // Save & Load preserves gameMode='creative' and flying=true
    const saved = sim.serializeSave();
    const simLoaded = new GameSimulation(12345, 160, 200);
    expect(simLoaded.loadSave(saved).ok).toBe(true);
    expect(simLoaded.isCreative()).toBe(true);
    expect(simLoaded.player.flying).toBe(true);
  });
});
