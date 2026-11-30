import { BLOCKS, BLOCK_IDS, WALL_IDS } from './registry';
import { WorldGrid } from './world';

export const DAY_DURATION_SECONDS = 1200; // 20 minutes per full day cycle

export class LightingEngine {
  /**
   * Computes global skylight (3 ~ 15) from world time in seconds.
   * t = 0 starts at 08:00 AM (bright morning).
   * Map 24h clock:
   * 06:00 - 18:00: Day (15)
   * 18:00 - 19:30: Dusk (15 -> 3)
   * 19:30 - 04:30: Night (3)
   * 04:30 - 06:00: Dawn (3 -> 15)
   */
  public static getHourOfDay(worldTimeSeconds: number): number {
    const startHour = 8.0; // Start new game at 08:00 AM
    const cycleHours = ((worldTimeSeconds / DAY_DURATION_SECONDS) * 24 + startHour) % 24;
    return cycleHours < 0 ? cycleHours + 24 : cycleHours;
  }

  public static getGlobalSkyLight(worldTimeSeconds: number): number {
    const hour = LightingEngine.getHourOfDay(worldTimeSeconds);
    if (hour >= 6.0 && hour < 18.0) {
      return 15;
    }
    if (hour >= 18.0 && hour < 19.5) {
      const t = (hour - 18.0) / 1.5;
      return Math.round(15 - t * 12);
    }
    if (hour >= 4.5 && hour < 6.0) {
      const t = (hour - 4.5) / 1.5;
      return Math.round(3 + t * 12);
    }
    return 3;
  }

  public static isDaytime(worldTimeSeconds: number): boolean {
    const hour = LightingEngine.getHourOfDay(worldTimeSeconds);
    return hour >= 6.0 && hour < 18.5;
  }

  /**
   * Updates light within a rectangular region [minX..maxX, minY..maxY] with a 15-tile padding
   * so light propagation across boundaries is exact.
   */
  public static updateRegion(
    world: WorldGrid,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    skyLight: number
  ): void {
    const pad = 15;
    const x0 = Math.max(0, Math.floor(minX) - pad);
    const x1 = Math.min(world.width - 1, Math.floor(maxX) + pad);
    const y0 = Math.max(0, Math.floor(minY) - pad);
    const y1 = Math.min(world.height - 1, Math.floor(maxY) + pad);

    const queueX: number[] = [];
    const queueY: number[] = [];

    // 1. Initialize region light & direct vertical skylight + block light emitters
    for (let x = x0; x <= x1; x++) {
      // Trace skylight from top of world down to y1
      let skyBlocked = false;
      for (let y = 0; y < y0; y++) {
        const fg = world.getBlock(x, y);
        const bg = world.getWall(x, y);
        if ((fg !== BLOCK_IDS.AIR && fg !== BLOCK_IDS.GLASS) || bg !== WALL_IDS.NONE) {
          skyBlocked = true;
          break;
        }
      }

      for (let y = y0; y <= y1; y++) {
        const fg = world.getBlock(x, y);
        const bg = world.getWall(x, y);
        const def = BLOCKS[fg] ?? BLOCKS[BLOCK_IDS.AIR];

        if (!skyBlocked) {
          if ((fg !== BLOCK_IDS.AIR && fg !== BLOCK_IDS.GLASS) || bg !== WALL_IDS.NONE) {
            skyBlocked = true;
          }
        }

        let initialLight = !skyBlocked ? skyLight : 0;
        let emission = def.lightEmission;
        if (fg === BLOCK_IDS.FURNACE) {
          const te = world.getTileEntity(x, y);
          if (te && te.type === 'furnace' && te.burnTimeRemaining > 0) {
            emission = 11;
          }
        }
        if (emission > initialLight) {
          initialLight = emission;
        }

        world.setLight(x, y, initialLight);
        if (initialLight > 1) {
          queueX.push(x);
          queueY.push(y);
        }
      }
    }

    // Seed boundary neighbors just outside [x0..x1, y0..y1] so existing light flows in
    for (let x = x0; x <= x1; x++) {
      if (y0 > 0 && world.getLight(x, y0 - 1) > 1) {
        queueX.push(x);
        queueY.push(y0 - 1);
      }
      if (y1 < world.height - 1 && world.getLight(x, y1 + 1) > 1) {
        queueX.push(x);
        queueY.push(y1 + 1);
      }
    }
    for (let y = y0; y <= y1; y++) {
      if (x0 > 0 && world.getLight(x0 - 1, y) > 1) {
        queueX.push(x0 - 1);
        queueY.push(y);
      }
      if (x1 < world.width - 1 && world.getLight(x1 + 1, y) > 1) {
        queueX.push(x1 + 1);
        queueY.push(y);
      }
    }

    // 2. BFS Light Propagation
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    let head = 0;
    while (head < queueX.length) {
      const cx = queueX[head];
      const cy = queueY[head];
      head++;

      const currentLight = world.getLight(cx, cy);
      if (currentLight <= 1) continue;

      for (let d = 0; d < 4; d++) {
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;

        const targetDef = world.getBlockDef(nx, ny);
        const atten = Math.max(1, targetDef.lightAttenuation);
        const nextLight = currentLight - atten;

        if (nextLight > world.getLight(nx, ny)) {
          world.setLight(nx, ny, nextLight);
          if (nextLight > 1) {
            queueX.push(nx);
            queueY.push(ny);
          }
        }
      }
    }
  }
}
