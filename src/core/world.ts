import { BLOCK_IDS, BLOCKS, WALL_IDS, WALLS } from './registry';
import { BlockDef, WallDef, TileEntityData } from './types';

export const DEFAULT_WORLD_WIDTH = 1200;
export const DEFAULT_WORLD_HEIGHT = 400;
export const CHUNK_SIZE = 32;

export class WorldGrid {
  public readonly width: number;
  public readonly height: number;
  public readonly foreground: Uint16Array;
  public readonly background: Uint16Array;
  public readonly light: Uint8Array;
  public readonly tileEntities: Map<number, TileEntityData>;

  constructor(width = DEFAULT_WORLD_WIDTH, height = DEFAULT_WORLD_HEIGHT) {
    this.width = width;
    this.height = height;
    const size = width * height;
    this.foreground = new Uint16Array(size);
    this.background = new Uint16Array(size);
    this.light = new Uint8Array(size);
    this.tileEntities = new Map();
  }

  public inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  public getIndex(x: number, y: number): number {
    return (y | 0) * this.width + (x | 0);
  }

  public getBlock(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) {
      return yi < 0 ? BLOCK_IDS.AIR : BLOCK_IDS.BEDROCK;
    }
    return this.foreground[yi * this.width + xi];
  }

  public getBlockDef(x: number, y: number): BlockDef {
    const id = this.getBlock(x, y);
    return BLOCKS[id] ?? BLOCKS[BLOCK_IDS.AIR];
  }

  public setBlock(x: number, y: number, blockId: number): boolean {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return false;
    const idx = yi * this.width + xi;
    const prev = this.foreground[idx];
    if (prev !== blockId && this.tileEntities.has(idx)) {
      this.tileEntities.delete(idx);
    }
    this.foreground[idx] = blockId;
    return true;
  }

  public getWall(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return WALL_IDS.NONE;
    return this.background[yi * this.width + xi];
  }

  public getWallDef(x: number, y: number): WallDef {
    const id = this.getWall(x, y);
    return WALLS[id] ?? WALLS[WALL_IDS.NONE];
  }

  public setWall(x: number, y: number, wallId: number): boolean {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return false;
    this.background[yi * this.width + xi] = wallId;
    return true;
  }

  public getLight(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return yi < 0 ? 15 : 0;
    return this.light[yi * this.width + xi];
  }

  public setLight(x: number, y: number, level: number): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return;
    this.light[yi * this.width + xi] = Math.max(0, Math.min(15, level | 0));
  }

  public getTileEntity(x: number, y: number): TileEntityData | undefined {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return undefined;
    return this.tileEntities.get(yi * this.width + xi);
  }

  public setTileEntity(x: number, y: number, data: TileEntityData): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return;
    this.tileEntities.set(yi * this.width + xi, data);
  }

  public isSolid(x: number, y: number): boolean {
    return this.getBlockDef(x, y).solid;
  }

  public isPlatform(x: number, y: number): boolean {
    return !!this.getBlockDef(x, y).platform;
  }

  public hasSupportForAttachment(x: number, y: number): boolean {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return false;
    if (this.getWall(xi, yi) !== WALL_IDS.NONE) return true;
    return (
      this.isSolid(xi, yi + 1) ||
      this.isSolid(xi - 1, yi) ||
      this.isSolid(xi + 1, yi) ||
      this.isSolid(xi, yi - 1) ||
      this.isPlatform(xi, yi + 1)
    );
  }

  public hasPlacementAnchor(x: number, y: number): boolean {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return false;
    if (this.getWall(xi, yi) !== WALL_IDS.NONE) return true;
    return (
      this.getBlock(xi, yi + 1) !== BLOCK_IDS.AIR ||
      this.getBlock(xi, yi - 1) !== BLOCK_IDS.AIR ||
      this.getBlock(xi - 1, yi) !== BLOCK_IDS.AIR ||
      this.getBlock(xi + 1, yi) !== BLOCK_IDS.AIR
    );
  }
}
