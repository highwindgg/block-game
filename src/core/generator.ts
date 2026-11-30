import { PRNG } from './rng';
import { BLOCK_IDS, WALL_IDS } from './registry';
import { WorldGrid } from './world';

export type BiomeType = 'forest' | 'plains' | 'desert' | 'snow';

export interface GeneratedWorldInfo {
  seed: number;
  spawnX: number;
  spawnY: number;
  surfaceHeights: Int16Array;
  biomes: BiomeType[];
}

export class WorldGenerator {
  public static getBiomeAt(x: number, width: number, seed: number): BiomeType {
    const center = Math.floor(width / 2);
    // Guarantee safe temperate forest/plains near spawn center [center - 100, center + 100]
    if (Math.abs(x - center) <= 100) {
      return Math.abs(x - center) < 45 ? 'forest' : 'plains';
    }
    const n = PRNG.noise1D(x / 180, seed + 101);
    if (n < 0.28) return 'snow';
    if (n < 0.52) return 'forest';
    if (n < 0.72) return 'plains';
    return 'desert';
  }

  public static getSurfaceHeight(x: number, seed: number): number {
    const n1 = PRNG.noise1D(x / 64, seed + 17) * 18;
    const n2 = PRNG.noise1D(x / 20, seed + 53) * 7;
    const n3 = PRNG.noise1D(x / 7, seed + 99) * 2.5;
    const h = Math.round(92 + n1 + n2 + n3);
    return Math.max(85, Math.min(125, h));
  }

  public static generate(world: WorldGrid, rawSeed: number | string): GeneratedWorldInfo {
    const rng = new PRNG(rawSeed);
    const seed = typeof rawSeed === 'string' ? PRNG.hashString(rawSeed) : (rawSeed >>> 0) || 12345;
    const { width, height } = world;

    const surfaceHeights = new Int16Array(width);
    const biomes: BiomeType[] = new Array(width);

    for (let x = 0; x < width; x++) {
      biomes[x] = WorldGenerator.getBiomeAt(x, width, seed);
      surfaceHeights[x] = WorldGenerator.getSurfaceHeight(x, seed);
    }

    // 1. Base Stratification & Background Walls
    for (let x = 0; x < width; x++) {
      const sy = surfaceHeights[x];
      const biome = biomes[x];

      for (let y = 0; y < height; y++) {
        if (y >= height - 5) {
          world.setBlock(x, y, BLOCK_IDS.BEDROCK);
          world.setWall(x, y, WALL_IDS.STONE_WALL);
          continue;
        }

        if (y < sy) {
          world.setBlock(x, y, BLOCK_IDS.AIR);
          world.setWall(x, y, WALL_IDS.NONE);
          continue;
        }

        const depth = y - sy;
        if (depth === 0) {
          if (biome === 'desert') {
            world.setBlock(x, y, BLOCK_IDS.SAND);
          } else if (biome === 'snow') {
            world.setBlock(x, y, BLOCK_IDS.SNOW);
          } else {
            world.setBlock(x, y, BLOCK_IDS.GRASS);
          }
          world.setWall(x, y, WALL_IDS.DIRT_WALL);
        } else if (depth <= 12) {
          if (biome === 'desert') {
            world.setBlock(x, y, depth <= 5 ? BLOCK_IDS.SAND : BLOCK_IDS.SANDSTONE);
          } else if (biome === 'snow') {
            world.setBlock(x, y, depth <= 6 ? BLOCK_IDS.SNOW : BLOCK_IDS.ICE);
          } else {
            world.setBlock(x, y, BLOCK_IDS.DIRT);
          }
          world.setWall(x, y, WALL_IDS.DIRT_WALL);
        } else if (y <= 320) {
          world.setBlock(x, y, BLOCK_IDS.STONE);
          world.setWall(x, y, WALL_IDS.STONE_WALL);
        } else {
          // Deep abyss layer
          const magmaChance = y >= height - 15 ? 0.14 : 0.03;
          const n = PRNG.hashCoord(x, y, seed + 333);
          world.setBlock(x, y, n < magmaChance ? BLOCK_IDS.MAGMA : BLOCK_IDS.DEEPSLATE);
          world.setWall(x, y, WALL_IDS.STONE_WALL);
        }
      }
    }

    // 2. Cave Carving using multi-frequency 2D noise
    for (let y = 96; y < height - 8; y++) {
      for (let x = 4; x < width - 4; x++) {
        const sy = surfaceHeights[x];
        if (y <= sy + 6) continue; // Keep surface crust mostly intact

        const c1 = PRNG.noise2D(x / 16, y / 14, seed + 701);
        const c2 = PRNG.noise2D(x / 7, y / 7, seed + 709);
        const combined = c1 * 0.68 + c2 * 0.32;

        if (combined > 0.63) {
          world.setBlock(x, y, BLOCK_IDS.AIR);
        }
      }
    }

    // 3. Ore Veins Generation
    WorldGenerator.populateOreVeins(world, rng, BLOCK_IDS.COAL_ORE, 95, 350, 260, 4, 8);
    WorldGenerator.populateOreVeins(world, rng, BLOCK_IDS.IRON_ORE, 110, 360, 210, 3, 7);
    WorldGenerator.populateOreVeins(world, rng, BLOCK_IDS.GOLD_ORE, 200, 385, 115, 3, 6);
    WorldGenerator.populateOreVeins(world, rng, BLOCK_IDS.DIAMOND_ORE, 280, 394, 70, 2, 5);

    // 4. Surface Flora (Trees & Cactus)
    let lastTreeX = -10;
    for (let x = 15; x < width - 15; x++) {
      if (x - lastTreeX < 6) continue;
      const centerDist = Math.abs(x - Math.floor(width / 2));
      if (centerDist <= 3) continue; // Keep immediate spawn clear

      const biome = biomes[x];
      const sy = surfaceHeights[x];

      if ((biome === 'forest' || biome === 'plains' || biome === 'snow') && rng.next() < (biome === 'forest' ? 0.28 : 0.11)) {
        const trunkHeight = rng.nextInt(4, 7);
        for (let ty = 1; ty <= trunkHeight; ty++) {
          world.setBlock(x, sy - ty, BLOCK_IDS.WOOD_LOG);
        }
        // Canopy
        const topY = sy - trunkHeight;
        for (let lx = -2; lx <= 2; lx++) {
          for (let ly = -2; ly <= 1; ly++) {
            if (Math.abs(lx) === 2 && ly === -2) continue;
            const tx = x + lx;
            const ty = topY + ly;
            if (world.getBlock(tx, ty) === BLOCK_IDS.AIR) {
              world.setBlock(tx, ty, BLOCK_IDS.LEAVES);
            }
          }
        }
        lastTreeX = x;
      } else if (biome === 'desert' && rng.next() < 0.14) {
        const cactusHeight = rng.nextInt(2, 4);
        for (let cy = 1; cy <= cactusHeight; cy++) {
          world.setBlock(x, sy - cy, BLOCK_IDS.CACTUS);
        }
        lastTreeX = x;
      }
    }

    // 5. Safe Spawn Verification & Correction
    const spawnX = Math.floor(width / 2);
    const surfaceY = surfaceHeights[spawnX];
    // Ensure solid benign ground under spawn
    for (let dx = -2; dx <= 2; dx++) {
      const gx = spawnX + dx;
      const gy = surfaceHeights[gx];
      const b = world.getBlock(gx, gy);
      if (b === BLOCK_IDS.AIR || b === BLOCK_IDS.MAGMA || b === BLOCK_IDS.CACTUS) {
        world.setBlock(gx, gy, BLOCK_IDS.GRASS);
      }
      // Clear 3 tiles above surface so player never spawns suffocating or touching cactus
      for (let clearY = gy - 3; clearY < gy; clearY++) {
        world.setBlock(gx, clearY, BLOCK_IDS.AIR);
      }
    }
    const spawnY = surfaceY - 2;

    return {
      seed,
      spawnX,
      spawnY,
      surfaceHeights,
      biomes,
    };
  }

  private static populateOreVeins(
    world: WorldGrid,
    rng: PRNG,
    oreBlockId: number,
    minY: number,
    maxY: number,
    veinCount: number,
    minSize: number,
    maxSize: number
  ): void {
    const clampedMaxY = Math.min(maxY, world.height - 6);
    if (clampedMaxY <= minY) return;

    for (let i = 0; i < veinCount; i++) {
      let vx = rng.nextInt(4, world.width - 5);
      let vy = rng.nextInt(minY, clampedMaxY);
      const steps = rng.nextInt(minSize, maxSize);

      for (let s = 0; s < steps; s++) {
        const current = world.getBlock(vx, vy);
        if (current === BLOCK_IDS.STONE || current === BLOCK_IDS.DEEPSLATE || current === BLOCK_IDS.DIRT) {
          world.setBlock(vx, vy, oreBlockId);
        }
        vx = Math.max(2, Math.min(world.width - 3, vx + rng.nextInt(-1, 1)));
        vy = Math.max(minY, Math.min(clampedMaxY, vy + rng.nextInt(-1, 1)));
      }
    }
  }
}
