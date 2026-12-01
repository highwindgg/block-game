import { GameSimulation } from '../core/game';
import { LightingEngine } from '../core/lighting';
import { BLOCKS, BLOCK_IDS, ITEMS, WALLS, WALL_IDS } from '../core/registry';

export const TILE_PIXEL_SIZE = 28; // Crisp 28x28 pixels per tile on screen

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly blockPatternCache: Map<number, HTMLCanvasElement> = new Map();
  private readonly wallPatternCache: Map<number, HTMLCanvasElement> = new Map();

  public cameraX = 0;
  public cameraY = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Canvas context unavailable');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
    this.prebakeProceduralTiles();
  }

  /** Pre-renders procedural pixel art textures into offscreen canvases for 60 FPS zero-network rendering */
  private prebakeProceduralTiles(): void {
    for (const key of Object.keys(BLOCKS)) {
      const id = Number(key);
      if (id === BLOCK_IDS.AIR) continue;
      const def = BLOCKS[id];
      const off = document.createElement('canvas');
      off.width = TILE_PIXEL_SIZE;
      off.height = TILE_PIXEL_SIZE;
      const c = off.getContext('2d')!;
      c.imageSmoothingEnabled = false;

      if (def.platform) {
        c.fillStyle = def.color;
        c.fillRect(0, 0, TILE_PIXEL_SIZE, 8);
        c.fillStyle = def.accentColor ?? '#4a3219';
        c.fillRect(2, 2, TILE_PIXEL_SIZE - 4, 3);
      } else if (id === BLOCK_IDS.TORCH) {
        c.fillStyle = '#7a4e24';
        c.fillRect(12, 10, 4, 16);
        c.fillStyle = '#ff5500';
        c.fillRect(10, 4, 8, 8);
        c.fillStyle = '#ffe169';
        c.fillRect(12, 6, 4, 4);
      } else if (id === BLOCK_IDS.WORKBENCH) {
        c.fillStyle = def.color;
        c.fillRect(2, 6, TILE_PIXEL_SIZE - 4, 6);
        c.fillStyle = def.accentColor ?? '#4a2f13';
        c.fillRect(5, 12, 4, 16);
        c.fillRect(TILE_PIXEL_SIZE - 9, 12, 4, 16);
      } else if (id === BLOCK_IDS.FURNACE) {
        c.fillStyle = def.color;
        c.fillRect(2, 2, TILE_PIXEL_SIZE - 4, TILE_PIXEL_SIZE - 2);
        c.fillStyle = '#22252a';
        c.fillRect(7, 12, 14, 12);
        c.fillStyle = '#ff6a00';
        c.fillRect(9, 16, 10, 6);
      } else if (id === BLOCK_IDS.CHEST) {
        c.fillStyle = def.color;
        c.fillRect(3, 6, TILE_PIXEL_SIZE - 6, TILE_PIXEL_SIZE - 6);
        c.fillStyle = '#3d2610';
        c.fillRect(3, 13, TILE_PIXEL_SIZE - 6, 3);
        c.fillStyle = def.accentColor ?? '#f0d040';
        c.fillRect(12, 11, 4, 6);
      } else if (id === BLOCK_IDS.BED) {
        c.fillStyle = '#7a4e24';
        c.fillRect(1, 16, TILE_PIXEL_SIZE - 2, 12);
        c.fillStyle = def.color;
        c.fillRect(2, 10, TILE_PIXEL_SIZE - 10, 8);
        c.fillStyle = def.accentColor ?? '#ffffff';
        c.fillRect(TILE_PIXEL_SIZE - 9, 10, 7, 7);
      } else if (id === BLOCK_IDS.WOOD_DOOR_CLOSED || id === BLOCK_IDS.WOOD_DOOR_OPEN) {
        const w = id === BLOCK_IDS.WOOD_DOOR_CLOSED ? 10 : 18;
        c.fillStyle = def.color;
        c.fillRect(9, 0, w, TILE_PIXEL_SIZE);
        c.fillStyle = def.accentColor ?? '#e6c34c';
        c.fillRect(12, 13, 3, 3);
      } else {
        // Full solid/natural block with pixel noise Speckles
        c.fillStyle = def.color;
        c.fillRect(0, 0, TILE_PIXEL_SIZE, TILE_PIXEL_SIZE);

        if (id === BLOCK_IDS.GRASS) {
          c.fillStyle = def.accentColor ?? '#3d9e42';
          c.fillRect(0, 0, TILE_PIXEL_SIZE, 7);
          c.fillRect(4, 7, 4, 3);
          c.fillRect(16, 7, 5, 2);
        } else if (def.accentColor) {
          c.fillStyle = def.accentColor;
          // Draw deterministic pixel speckles or ore nuggets
          const isOre =
            id === BLOCK_IDS.COAL_ORE ||
            id === BLOCK_IDS.IRON_ORE ||
            id === BLOCK_IDS.GOLD_ORE ||
            id === BLOCK_IDS.DIAMOND_ORE;
          const spots = isOre
            ? [
                [5, 5, 5, 5],
                [16, 7, 6, 4],
                [8, 17, 5, 5],
                [18, 18, 4, 5],
              ]
            : [
                [4, 4, 4, 4],
                [18, 6, 4, 4],
                [10, 14, 5, 4],
                [4, 20, 4, 4],
                [20, 19, 4, 4],
              ];
          for (const [sx, sy, sw, sh] of spots) {
            c.fillRect(sx, sy, sw, sh);
          }
        }
        // Subtle pixel border
        c.strokeStyle = 'rgba(0,0,0,0.18)';
        c.lineWidth = 1;
        c.strokeRect(0.5, 0.5, TILE_PIXEL_SIZE - 1, TILE_PIXEL_SIZE - 1);
      }

      this.blockPatternCache.set(id, off);
    }

    for (const key of Object.keys(WALLS)) {
      const id = Number(key);
      if (id === WALL_IDS.NONE) continue;
      const def = WALLS[id];
      const off = document.createElement('canvas');
      off.width = TILE_PIXEL_SIZE;
      off.height = TILE_PIXEL_SIZE;
      const c = off.getContext('2d')!;
      c.fillStyle = def.color;
      c.fillRect(0, 0, TILE_PIXEL_SIZE, TILE_PIXEL_SIZE);
      if (def.accentColor) {
        c.fillStyle = def.accentColor;
        c.fillRect(3, 4, 8, 5);
        c.fillRect(15, 14, 9, 5);
      }
      this.wallPatternCache.set(id, off);
    }
  }

  public render(
    sim: GameSimulation,
    mouseWorldX: number,
    mouseWorldY: number
  ): void {
    const { width, height } = this.canvas;
    const ctx = this.ctx;

    // Smooth camera follow centered on player
    this.cameraX = sim.player.body.x * TILE_PIXEL_SIZE - width * 0.5;
    this.cameraY = (sim.player.body.y - 1.0) * TILE_PIXEL_SIZE - height * 0.5;

    // Clamp camera to world boundaries
    const maxCamX = sim.world.width * TILE_PIXEL_SIZE - width;
    const maxCamY = sim.world.height * TILE_PIXEL_SIZE - height;
    this.cameraX = Math.max(0, Math.min(maxCamX, this.cameraX));
    this.cameraY = Math.max(0, Math.min(maxCamY, this.cameraY));

    // 1. Sky Background Gradient based on Time of Day
    this.drawSkyBackground(sim.worldTime, width, height);

    // 2. Frustum Culling Bounds
    const startCol = Math.max(0, Math.floor(this.cameraX / TILE_PIXEL_SIZE));
    const endCol = Math.min(
      sim.world.width - 1,
      Math.ceil((this.cameraX + width) / TILE_PIXEL_SIZE)
    );
    const startRow = Math.max(0, Math.floor(this.cameraY / TILE_PIXEL_SIZE));
    const endRow = Math.min(
      sim.world.height - 1,
      Math.ceil((this.cameraY + height) / TILE_PIXEL_SIZE)
    );

    // 3. Draw Visible Tiles (Walls -> Foreground -> Lighting Shadow Overlay + Player Ambient Aura)
    const pCenterX = sim.player.body.x;
    const pCenterY = sim.player.body.y - sim.player.body.height * 0.5;
    const heldItem = ITEMS[sim.player.inventory.getSelectedSlot().itemId];
    const holdingTorch = heldItem?.placeBlockId === BLOCK_IDS.TORCH;
    const isCreative = sim.isCreative();
    const auraRadius = isCreative ? 16.0 : holdingTorch ? 11.5 : 5.5;
    const auraPeakLight = isCreative ? 14 : holdingTorch ? 14 : 9;

    for (let y = startRow; y <= endRow; y++) {
      const screenY = Math.floor(y * TILE_PIXEL_SIZE - this.cameraY);
      for (let x = startCol; x <= endCol; x++) {
        const screenX = Math.floor(x * TILE_PIXEL_SIZE - this.cameraX);
        const wallId = sim.world.getWall(x, y);
        const blockId = sim.world.getBlock(x, y);
        let light = sim.world.getLight(x, y);

        // Player personal visibility aura so nearby blocks are always visible even deep underground
        const distToPlayer = Math.hypot(x + 0.5 - pCenterX, y + 0.5 - pCenterY);
        if (distToPlayer < auraRadius) {
          const auraLight = Math.round(auraPeakLight * (1 - distToPlayer / auraRadius));
          if (auraLight > light) {
            light = auraLight;
          }
        }

        if (light <= 0 && (wallId !== WALL_IDS.NONE || blockId !== BLOCK_IDS.AIR)) {
          ctx.fillStyle = '#050608';
          ctx.fillRect(screenX, screenY, TILE_PIXEL_SIZE, TILE_PIXEL_SIZE);
          continue;
        }

        if (wallId !== WALL_IDS.NONE) {
          const wallTex = this.wallPatternCache.get(wallId);
          if (wallTex) {
            ctx.drawImage(wallTex, screenX, screenY);
          }
        }

        if (blockId !== BLOCK_IDS.AIR) {
          const blockTex = this.blockPatternCache.get(blockId);
          if (blockTex) {
            ctx.drawImage(blockTex, screenX, screenY);
          }
        }

        // Apply lighting darkness overlay
        if (light < 15 && (wallId !== WALL_IDS.NONE || blockId !== BLOCK_IDS.AIR || y > sim.info.surfaceHeights[x])) {
          const alpha = Math.min(0.92, ((15 - light) / 15) * 0.9);
          ctx.fillStyle = `rgba(4, 6, 12, ${alpha.toFixed(2)})`;
          ctx.fillRect(screenX, screenY, TILE_PIXEL_SIZE, TILE_PIXEL_SIZE);
        }
      }
    }

    // 4. Mining crack progress overlay
    if (sim.mining) {
      const mx = Math.floor(sim.mining.targetX * TILE_PIXEL_SIZE - this.cameraX);
      const my = Math.floor(sim.mining.targetY * TILE_PIXEL_SIZE - this.cameraY);
      const ratio = Math.min(1, sim.mining.progress / sim.mining.requiredTime);
      ctx.strokeStyle = sim.mining.insufficientTier ? '#ff3b3b' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(mx + 2, my + 2, TILE_PIXEL_SIZE - 4, TILE_PIXEL_SIZE - 4);
      ctx.fillStyle = sim.mining.insufficientTier
        ? 'rgba(255, 50, 50, 0.35)'
        : 'rgba(255, 255, 255, 0.35)';
      ctx.fillRect(
        mx + 4,
        my + TILE_PIXEL_SIZE - 8,
        (TILE_PIXEL_SIZE - 8) * ratio,
        4
      );
    }

    // 5. Mouse Tile Cursor Box
    const hoverTileX = Math.floor(mouseWorldX);
    const hoverTileY = Math.floor(mouseWorldY);
    const inRange = sim.isWithinInteractRange(hoverTileX, hoverTileY);
    const hx = Math.floor(hoverTileX * TILE_PIXEL_SIZE - this.cameraX);
    const hy = Math.floor(hoverTileY * TILE_PIXEL_SIZE - this.cameraY);
    ctx.strokeStyle = inRange ? 'rgba(255, 235, 120, 0.75)' : 'rgba(255, 80, 80, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(hx + 1, hy + 1, TILE_PIXEL_SIZE - 2, TILE_PIXEL_SIZE - 2);

    // 6. Item Drops
    for (const drop of sim.drops) {
      const dx = Math.floor(drop.body.x * TILE_PIXEL_SIZE - this.cameraX);
      const dy = Math.floor(drop.body.y * TILE_PIXEL_SIZE - this.cameraY);
      const bob = Math.sin(drop.age * 5) * 2.5;
      const itemDef = ITEMS[drop.itemId];
      ctx.fillStyle = itemDef?.color ?? '#ffffff';
      ctx.fillRect(dx - 6, dy - 12 + bob, 12, 12);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1;
      ctx.strokeRect(dx - 6, dy - 12 + bob, 12, 12);
    }

    // 7. Monsters
    for (const m of sim.monsters) {
      const mx = Math.floor(m.body.x * TILE_PIXEL_SIZE - this.cameraX);
      const my = Math.floor(m.body.y * TILE_PIXEL_SIZE - this.cameraY);
      const mw = Math.floor(m.body.width * TILE_PIXEL_SIZE);
      const mh = Math.floor(m.body.height * TILE_PIXEL_SIZE);

      if (m.type === 'slime' || m.type === 'blue_slime') {
        ctx.fillStyle =
          m.hurtTimer > 0
            ? '#ff6b6b'
            : m.type === 'slime'
            ? 'rgba(56, 217, 96, 0.88)'
            : 'rgba(66, 155, 245, 0.88)';
        ctx.fillRect(mx - mw / 2, my - mh, mw, mh);
        // Eyes
        ctx.fillStyle = '#111';
        const eyeOffset = m.facing * 3;
        ctx.fillRect(mx - 4 + eyeOffset, my - mh + 7, 3, 3);
        ctx.fillRect(mx + 3 + eyeOffset, my - mh + 7, 3, 3);
      } else if (m.type === 'zombie') {
        ctx.fillStyle = m.hurtTimer > 0 ? '#ff6b6b' : '#4a8f46';
        ctx.fillRect(mx - mw / 2, my - mh, mw, 16); // Head
        ctx.fillStyle = '#3b5998';
        ctx.fillRect(mx - mw / 2 + 2, my - mh + 16, mw - 4, mh - 16); // Torso/Legs
        ctx.fillStyle = '#b31b1b';
        ctx.fillRect(mx + m.facing * 4 - 2, my - mh + 5, 4, 3); // Red eye
      } else if (m.type === 'skeleton') {
        ctx.fillStyle = m.hurtTimer > 0 ? '#ff6b6b' : '#e2e6eb';
        ctx.fillRect(mx - mw / 2, my - mh, mw, 15);
        ctx.fillStyle = '#9aa1ab';
        ctx.fillRect(mx - 5, my - mh + 15, 10, mh - 15);
        ctx.fillStyle = '#111';
        ctx.fillRect(mx + m.facing * 4 - 2, my - mh + 5, 4, 4);
      }

      // Monster HP Bar
      if (m.hp < m.maxHp) {
        const barW = 28;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(mx - barW / 2, my - mh - 9, barW, 5);
        ctx.fillStyle = '#ff4242';
        ctx.fillRect(mx - barW / 2 + 1, my - mh - 8, (barW - 2) * Math.max(0, m.hp / m.maxHp), 3);
      }
    }

    // 8. Projectiles (Arrows)
    for (const p of sim.projectiles) {
      const px = Math.floor(p.x * TILE_PIXEL_SIZE - this.cameraX);
      const py = Math.floor(p.y * TILE_PIXEL_SIZE - this.cameraY);
      const angle = Math.atan2(p.vy, p.vx);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = p.fromPlayer ? '#ffd747' : '#e0e6ed';
      ctx.fillRect(-8, -2, 16, 4);
      ctx.restore();
    }

    // 9. Player Character & Weapon Swing
    if (!sim.player.dead) {
      this.drawPlayer(sim);
    }
  }

  private drawSkyBackground(worldTime: number, width: number, height: number): void {
    const ctx = this.ctx;
    const skyLight = LightingEngine.getGlobalSkyLight(worldTime);
    const ratio = (skyLight - 3) / 12; // 0 at night, 1 at day

    const rTop = Math.round(10 + ratio * 75);
    const gTop = Math.round(14 + ratio * 155);
    const bTop = Math.round(32 + ratio * 215);

    const rBot = Math.round(18 + ratio * 145);
    const gBot = Math.round(24 + ratio * 195);
    const bBot = Math.round(48 + ratio * 225);

    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, `rgb(${rTop}, ${gTop}, ${bTop})`);
    grad.addColorStop(1, `rgb(${rBot}, ${gBot}, ${bBot})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  private drawPlayer(sim: GameSimulation): void {
    const ctx = this.ctx;
    const p = sim.player;
    const px = Math.floor(p.body.x * TILE_PIXEL_SIZE - this.cameraX);
    const py = Math.floor(p.body.y * TILE_PIXEL_SIZE - this.cameraY);
    const pw = Math.floor(p.body.width * TILE_PIXEL_SIZE);
    const ph = Math.floor(p.body.height * TILE_PIXEL_SIZE);

    // Flash during invulnerability frames
    if (p.iframeTimer > 0 && Math.floor(p.iframeTimer * 20) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    // Legs
    const legColor =
      p.inventory.armor.leggings.itemId > 0
        ? ITEMS[p.inventory.armor.leggings.itemId]?.color ?? '#2b4570'
        : '#2b4570';
    ctx.fillStyle = legColor;
    ctx.fillRect(px - pw / 2 + 3, py - 16, pw - 6, 16);

    // Torso / Chestplate
    const torsoColor =
      p.inventory.armor.chestplate.itemId > 0
        ? ITEMS[p.inventory.armor.chestplate.itemId]?.color ?? '#d94c3d'
        : '#d94c3d';
    ctx.fillStyle = torsoColor;
    ctx.fillRect(px - pw / 2 + 1, py - 32, pw - 2, 16);

    // Head & Hair / Helmet
    ctx.fillStyle = '#f5cba7';
    ctx.fillRect(px - pw / 2 + 1, py - ph, pw - 2, 17);

    const helmetColor =
      p.inventory.armor.helmet.itemId > 0
        ? ITEMS[p.inventory.armor.helmet.itemId]?.color ?? '#4a2f1d'
        : '#4a2f1d';
    ctx.fillStyle = helmetColor;
    ctx.fillRect(px - pw / 2, py - ph - 1, pw, 7);

    // Eye
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(px + p.facing * 5 - 2, py - ph + 8, 3, 4);

    // Weapon / Tool swing arc
    if (p.swingTimer > 0) {
      const held = ITEMS[p.inventory.getSelectedSlot().itemId];
      ctx.save();
      ctx.translate(px + p.facing * 8, py - 24);
      const progress = 1 - p.swingTimer / 0.3;
      const angle = p.facing * (-0.9 + progress * 1.8);
      ctx.rotate(angle);
      ctx.fillStyle = held?.color ?? '#d8dee6';
      ctx.fillRect(-3, -26, 6, 26);
      ctx.restore();
    }

    ctx.globalAlpha = 1.0;
  }
}
