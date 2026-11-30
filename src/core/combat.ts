import { PhysicsBody, PhysicsEngine } from './physics';
import { PRNG } from './rng';
import { BLOCK_IDS, ITEM_IDS } from './registry';
import { LightingEngine } from './lighting';
import { WorldGrid } from './world';

export type MonsterType = 'slime' | 'blue_slime' | 'zombie' | 'skeleton';

export interface MonsterEntity {
  id: number;
  type: MonsterType;
  body: PhysicsBody;
  hp: number;
  maxHp: number;
  attackDamage: number;
  facing: 1 | -1;
  aiTimer: number;
  hurtTimer: number;
}

export interface ProjectileEntity {
  id: number;
  fromPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  ttl: number;
}

export interface ItemDropEntity {
  id: number;
  itemId: number;
  count: number;
  durability?: number;
  body: PhysicsBody;
  age: number;
}

export const MAX_MONSTERS = 18;
export const PLAYER_IFRAME_DURATION = 0.6; // 36 ticks at 60 TPS

export class CombatSystem {
  public static createMonster(
    id: number,
    type: MonsterType,
    x: number,
    y: number
  ): MonsterEntity {
    const isSlime = type === 'slime' || type === 'blue_slime';
    const maxHp =
      type === 'slime' ? 25 : type === 'blue_slime' ? 45 : type === 'zombie' ? 60 : 50;
    const attackDamage =
      type === 'slime' ? 8 : type === 'blue_slime' ? 12 : type === 'zombie' ? 14 : 10;

    return {
      id,
      type,
      body: {
        x,
        y,
        width: isSlime ? 0.8 : 0.75,
        height: isSlime ? 0.8 : 1.75,
        vx: 0,
        vy: 0,
        onGround: false,
        coyoteTimer: 0,
        jumpBufferTimer: 0,
        peakY: y,
        dropThroughTimer: 0,
      },
      hp: maxHp,
      maxHp,
      attackDamage,
      facing: 1,
      aiTimer: 0.8,
      hurtTimer: 0,
    };
  }

  /**
   * Attempts to spawn a monster around (px, py) respecting light levels and distance rules.
   * Torch Protection Contract: Monsters NEVER spawn where light >= 7 (or >= 8 for daytime surface slimes).
   */
  public static trySpawnMonster(
    world: WorldGrid,
    rng: PRNG,
    monsters: MonsterEntity[],
    nextId: number,
    px: number,
    py: number,
    worldTime: number,
    surfaceHeights: Int16Array
  ): MonsterEntity | null {
    if (monsters.length >= MAX_MONSTERS) return null;

    const isDay = LightingEngine.isDaytime(worldTime);

    for (let attempt = 0; attempt < 12; attempt++) {
      const dir = rng.next() < 0.5 ? -1 : 1;
      const distX = rng.nextInt(18, 36);
      const offsetY = rng.nextInt(-14, 14);
      const sx = Math.floor(px) + dir * distX;
      let sy = Math.floor(py) + offsetY;

      if (!world.inBounds(sx, sy)) continue;

      // Drop down up to 10 tiles to find a solid floor
      let foundFloor = false;
      for (let drop = 0; drop < 10; drop++) {
        if (!world.inBounds(sx, sy + 1)) break;
        if (
          world.getBlock(sx, sy) === BLOCK_IDS.AIR &&
          world.getBlock(sx, sy - 1) === BLOCK_IDS.AIR &&
          world.isSolid(sx, sy + 1) &&
          world.getBlock(sx, sy + 1) !== BLOCK_IDS.MAGMA
        ) {
          foundFloor = true;
          break;
        }
        sy++;
      }

      if (!foundFloor) continue;

      const light = world.getLight(sx, sy);
      const isUnderground = sy > surfaceHeights[sx] + 8;

      if (isUnderground) {
        // Torch protection contract: light >= 7 blocks all underground spawns
        if (light >= 7) continue;
        const roll = rng.next();
        const type: MonsterType =
          roll < 0.35 ? 'blue_slime' : roll < 0.7 ? 'zombie' : 'skeleton';
        return CombatSystem.createMonster(nextId, type, sx + 0.5, sy + 1.0);
      } else {
        // Surface spawns
        if (!isDay) {
          // Night surface: Zombie & Skeleton spawn only in dark areas (light <= 6)
          if (light >= 7) continue;
          const type: MonsterType = rng.next() < 0.65 ? 'zombie' : 'skeleton';
          return CombatSystem.createMonster(nextId, type, sx + 0.5, sy + 1.0);
        } else {
          // Daytime surface: occasional green slimes if total slimes < 4
          const slimeCount = monsters.filter((m) => m.type === 'slime').length;
          if (slimeCount >= 4 || rng.next() > 0.35) continue;
          return CombatSystem.createMonster(nextId, 'slime', sx + 0.5, sy + 1.0);
        }
      }
    }
    return null;
  }

  public static hasLineOfSight(
    world: WorldGrid,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): boolean {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist * 2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      if (world.isSolid(cx, cy)) return false;
    }
    return true;
  }

  public static tickMonster(
    world: WorldGrid,
    monster: MonsterEntity,
    px: number,
    py: number,
    dt: number,
    onShootArrow: (proj: Omit<ProjectileEntity, 'id'>) => void
  ): void {
    monster.hurtTimer = Math.max(0, monster.hurtTimer - dt);
    monster.aiTimer -= dt;

    const dx = px - monster.body.x;
    const dy = py - 0.9 - (monster.body.y - monster.body.height * 0.5);
    const dist = Math.hypot(dx, dy);
    monster.facing = dx >= 0 ? 1 : -1;

    let moveLeft = false;
    let moveRight = false;
    let jumpPressed = false;

    if (monster.type === 'slime' || monster.type === 'blue_slime') {
      // Hop towards player every ~1.2 seconds when on ground
      if (monster.body.onGround && monster.aiTimer <= 0) {
        monster.body.vy = -8.5;
        monster.body.vx = monster.facing * 5.2;
        monster.body.onGround = false;
        monster.aiTimer = 1.2;
      } else if (monster.body.onGround) {
        monster.body.vx *= 0.8;
      }
    } else if (monster.type === 'zombie') {
      if (Math.abs(dx) > 0.3) {
        if (dx > 0) moveRight = true;
        else moveLeft = true;
      }
      // Jump over 1-2 block obstacles if blocked ahead (unless it's a closed door)
      const frontX = Math.floor(monster.body.x + monster.facing * (monster.body.width * 0.5 + 0.25));
      const feetY = Math.floor(monster.body.y - 0.1);
      const frontBlock = world.getBlock(frontX, feetY);
      if (
        monster.body.onGround &&
        world.isSolid(frontX, feetY) &&
        frontBlock !== BLOCK_IDS.WOOD_DOOR_CLOSED
      ) {
        jumpPressed = true;
      }
    } else if (monster.type === 'skeleton') {
      // Maintain 6 ~ 10 tile distance
      if (dist > 9.5) {
        if (dx > 0) moveRight = true;
        else moveLeft = true;
      } else if (dist < 5.0) {
        if (dx > 0) moveLeft = true;
        else moveRight = true;
      }

      const frontX = Math.floor(monster.body.x + monster.facing * (monster.body.width * 0.5 + 0.25));
      const feetY = Math.floor(monster.body.y - 0.1);
      if (
        monster.body.onGround &&
        world.isSolid(frontX, feetY) &&
        world.getBlock(frontX, feetY) !== BLOCK_IDS.WOOD_DOOR_CLOSED
      ) {
        jumpPressed = true;
      }

      // Shoot arrow every 2.2s if in range and line of sight is clear
      if (monster.aiTimer <= 0 && dist <= 15) {
        const sx = monster.body.x;
        const sy = monster.body.y - 1.1;
        if (CombatSystem.hasLineOfSight(world, sx, sy, px, py - 0.9)) {
          const speed = 15.0;
          const timeToTarget = dist / speed;
          // Gravity compensation for ballistic arc
          const aimDy = dy - 0.5 * 9.0 * timeToTarget * timeToTarget;
          const norm = Math.hypot(dx, aimDy) || 1;
          onShootArrow({
            fromPlayer: false,
            x: sx,
            y: sy,
            vx: (dx / norm) * speed,
            vy: (aimDy / norm) * speed,
            damage: 16,
            ttl: 3.5,
          });
          monster.aiTimer = 2.2;
        }
      }
    }

    // Custom horizontal speed for zombie / skeleton
    if (monster.type === 'zombie' || monster.type === 'skeleton') {
      const speed = monster.type === 'zombie' ? 3.2 : 3.5;
      const dir = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
      if (monster.hurtTimer <= 0) {
        monster.body.vx = dir * speed;
      }
      if (jumpPressed && monster.body.onGround) {
        monster.body.vy = -9.4;
        monster.body.onGround = false;
      }
    }

    // Step physics with no internal directional override so custom vx is preserved
    PhysicsEngine.stepBody(
      world,
      monster.body,
      {
        moveLeft: monster.body.vx < -0.1,
        moveRight: monster.body.vx > 0.1,
        jumpPressed: false,
        jumpHeld: true,
        dropDown: false,
      },
      dt
    );
  }

  public static getMonsterLoot(
    type: MonsterType,
    rng: PRNG
  ): { itemId: number; count: number }[] {
    if (type === 'slime' || type === 'blue_slime') {
      return [{ itemId: ITEM_IDS.GEL, count: rng.nextInt(1, 2) }];
    }
    if (type === 'zombie') {
      const drops: { itemId: number; count: number }[] = [
        { itemId: ITEM_IDS.RAW_MEAT, count: 1 },
      ];
      if (rng.next() < 0.35) {
        drops.push({ itemId: ITEM_IDS.TORCH, count: rng.nextInt(1, 3) });
      }
      if (rng.next() < 0.2) {
        drops.push({ itemId: ITEM_IDS.IRON_INGOT, count: 1 });
      }
      return drops;
    }
    if (type === 'skeleton') {
      return [
        { itemId: ITEM_IDS.ARROW, count: rng.nextInt(3, 6) },
        { itemId: ITEM_IDS.SILK, count: rng.nextInt(1, 2) },
      ];
    }
    return [];
  }
}
