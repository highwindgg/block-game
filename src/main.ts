import { SoundEffects } from './client/audio';
import { GameRenderer, TILE_PIXEL_SIZE } from './client/renderer';
import { CraftingService } from './core/crafting';
import { GameSimulation } from './core/game';
import { HOTBAR_SIZE, Inventory } from './core/inventory';
import { LightingEngine } from './core/lighting';
import { ITEMS } from './core/registry';
import { InventorySlot } from './core/types';

const LOCAL_STORAGE_KEY = 'block_game_save_v1';
const LOCAL_STORAGE_BACKUP_KEY = 'block_game_save_bak';

class BlockGameApp {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameRenderer;
  private readonly sfx: SoundEffects;
  public readonly sim: GameSimulation;

  private readonly keys: Set<string> = new Set();
  private jumpJustPressed = false;
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private mouseRightJustPressed = false;
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private inventoryOpen = false;
  private cursorSlot: InventorySlot = { itemId: 0, count: 0 };
  private creativeTab: 'all' | 'blocks' | 'tools' | 'gear' | 'craft' = 'all';

  private lastTimestamp = 0;
  private accumulator = 0;
  private autoSaveTimer = 15.0;
  private uiRefreshTimer = 0;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());

    this.sim = new GameSimulation(20261201);
    this.renderer = new GameRenderer(this.canvas);
    this.sfx = new SoundEffects();

    // Auto-load saved world from LocalStorage if valid
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (saved) {
      const res = this.sim.loadSave(saved);
      if (!res.ok) {
        const bak = localStorage.getItem(LOCAL_STORAGE_BACKUP_KEY);
        if (bak) this.sim.loadSave(bak);
      }
    }

    this.bindInputEvents();
    this.bindHudButtons();
    this.updateModeButtonsDOM();
    this.renderHotbarDOM();
    this.updateTopHudDOM();

    requestAnimationFrame((ts) => this.loop(ts));
  }

  private resizeCanvas(): void {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  private getMouseWorldCoords(): { wx: number; wy: number } {
    return {
      wx: (this.mouseScreenX + this.renderer.cameraX) / TILE_PIXEL_SIZE,
      wy: (this.mouseScreenY + this.renderer.cameraY) / TILE_PIXEL_SIZE,
    };
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (code === 'KeyE' || code === 'Tab') {
        e.preventDefault();
        this.toggleInventoryModal();
        return;
      }
      if (code === 'Escape' && this.inventoryOpen) {
        this.toggleInventoryModal(false);
        return;
      }
      if (code === 'KeyC' && !e.ctrlKey && !e.metaKey) {
        this.sim.toggleGameMode();
        this.updateModeButtonsDOM();
        this.updateTopHudDOM();
        if (this.inventoryOpen) this.renderInventoryModalDOM();
        return;
      }
      if (code === 'KeyF' && !this.inventoryOpen && this.sim.isCreative()) {
        this.sim.toggleFlying();
        this.updateModeButtonsDOM();
        this.updateTopHudDOM();
        return;
      }

      if (code.startsWith('Digit')) {
        const num = Number(code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          this.sim.player.inventory.selectedHotbarIndex = num - 1;
          this.renderHotbarDOM();
        }
      }

      if ((code === 'Space' || code === 'KeyW' || code === 'ArrowUp') && !this.keys.has(code)) {
        this.jumpJustPressed = true;
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('wheel', (e) => {
      if (this.inventoryOpen) return;
      const delta = e.deltaY > 0 ? 1 : -1;
      this.sim.player.inventory.selectedHotbarIndex =
        (this.sim.player.inventory.selectedHotbarIndex + delta + HOTBAR_SIZE) % HOTBAR_SIZE;
      this.renderHotbarDOM();
    });

    this.canvas.addEventListener('mousemove', (e) => {
      this.mouseScreenX = e.clientX;
      this.mouseScreenY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      const floating = document.getElementById('cursor-floating')!;
      if (this.cursorSlot.itemId > 0) {
        floating.style.display = 'flex';
        floating.style.left = `${e.clientX + 12}px`;
        floating.style.top = `${e.clientY + 12}px`;
        const def = ITEMS[this.cursorSlot.itemId];
        floating.textContent = `${def?.name ?? ''} x${this.cursorSlot.count}`;
      } else {
        floating.style.display = 'none';
      }
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.inventoryOpen) return;
      if (e.button === 0) {
        this.mouseLeftDown = true;
        const { wx, wy } = this.getMouseWorldCoords();
        const held = ITEMS[this.sim.player.inventory.getSelectedSlot().itemId];
        // If holding weapon or clicking near a monster, trigger attack
        if (
          held?.toolType === 'sword' ||
          held?.toolType === 'bow' ||
          this.sim.monsters.some((m) => Math.hypot(m.body.x - wx, m.body.y - 0.8 - wy) < 2.2)
        ) {
          const hits = this.sim.performAttack(wx, wy);
          if (hits > 0) this.sfx.playHitMonster();
          else this.sfx.playSwing();
        }
      } else if (e.button === 1 && this.sim.isCreative()) {
        // Creative Pick-Block (middle mouse button)
        e.preventDefault();
        const { wx, wy } = this.getMouseWorldCoords();
        const bId = this.sim.world.getBlock(Math.floor(wx), Math.floor(wy));
        if (bId > 0 && ITEMS[bId]) {
          this.sim.giveCreativeItem(bId, ITEMS[bId].maxStack);
          this.renderHotbarDOM();
        }
      } else if (e.button === 2) {
        this.mouseRightDown = true;
        this.mouseRightJustPressed = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseLeftDown = false;
        this.sim.mining = null;
      } else if (e.button === 2) {
        this.mouseRightDown = false;
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindHudButtons(): void {
    document.getElementById('btn-mode')?.addEventListener('click', () => {
      this.sim.toggleGameMode();
      this.updateModeButtonsDOM();
      this.updateTopHudDOM();
      if (this.inventoryOpen) this.renderInventoryModalDOM();
    });
    document.getElementById('btn-fly')?.addEventListener('click', () => {
      this.sim.toggleFlying();
      this.updateModeButtonsDOM();
      this.updateTopHudDOM();
    });
    document.getElementById('trash-slot')?.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (this.cursorSlot.itemId > 0) {
        Inventory.clearSlot(this.cursorSlot);
        document.getElementById('cursor-floating')!.style.display = 'none';
      } else if (e.button === 2 && this.sim.isCreative()) {
        Inventory.clearSlot(this.sim.player.inventory.getSelectedSlot());
      }
      this.renderInventoryModalDOM();
      this.renderHotbarDOM();
    });
    document.getElementById('btn-inventory')?.addEventListener('click', () => {
      this.toggleInventoryModal();
    });
    document.getElementById('btn-close-inv')?.addEventListener('click', () => {
      this.toggleInventoryModal(false);
    });
    document.getElementById('btn-time')?.addEventListener('click', () => {
      this.sim.worldTime += 600; // Advance 12 game hours
      this.sim.updateLocalLighting(
        Math.floor(this.sim.player.body.x),
        Math.floor(this.sim.player.body.y),
        38
      );
      this.updateTopHudDOM();
    });
    document.getElementById('btn-save')?.addEventListener('click', () => {
      this.saveToLocalStorage();
      this.sim.setStatus('已將世界差量與角色狀態儲存至瀏覽器！', 2.5);
    });
    document.getElementById('btn-export')?.addEventListener('click', () => {
      const json = this.sim.serializeSave();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `block-game-save-${this.sim.info.seed}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    const fileInput = document.getElementById('file-import') as HTMLInputElement;
    document.getElementById('btn-import')?.addEventListener('click', () => {
      fileInput.click();
    });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      file.text().then((txt) => {
        const res = this.sim.loadSave(txt);
        if (res.ok) {
          this.saveToLocalStorage();
          this.updateModeButtonsDOM();
          this.renderHotbarDOM();
          this.updateTopHudDOM();
        } else {
          this.sim.setStatus(`存檔載入失敗: ${res.error}`, 4.0);
        }
      });
    });
    const muteBtn = document.getElementById('btn-mute')!;
    muteBtn.addEventListener('click', () => {
      this.sfx.muted = !this.sfx.muted;
      muteBtn.textContent = this.sfx.muted ? '🔇 音效: 關' : '🔊 音效: 開';
    });
  }

  public toggleInventoryModal(force?: boolean): void {
    this.inventoryOpen = force !== undefined ? force : !this.inventoryOpen;
    const modal = document.getElementById('inventory-modal')!;
    if (this.inventoryOpen) {
      modal.classList.add('open');
      this.renderInventoryModalDOM();
    } else {
      // Return any held cursor item back to inventory or drop it on ground so items are never lost
      if (this.cursorSlot.itemId > 0 && this.cursorSlot.count > 0) {
        const leftover = this.sim.player.inventory.addItem(
          this.cursorSlot.itemId,
          this.cursorSlot.count,
          this.cursorSlot.durability
        );
        if (leftover > 0) {
          this.sim.spawnItemDrop(
            this.sim.player.body.x,
            this.sim.player.body.y - 0.8,
            this.cursorSlot.itemId,
            leftover,
            this.cursorSlot.durability
          );
        }
        Inventory.clearSlot(this.cursorSlot);
        document.getElementById('cursor-floating')!.style.display = 'none';
      }
      this.sim.openContainer = null;
      modal.classList.remove('open');
      this.renderHotbarDOM();
    }
  }

  private saveToLocalStorage(): void {
    try {
      const prev = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (prev) {
        localStorage.setItem(LOCAL_STORAGE_BACKUP_KEY, prev);
      }
      localStorage.setItem(LOCAL_STORAGE_KEY, this.sim.serializeSave());
    } catch {
      // Ignore storage quota warnings in private mode
    }
  }

  private loop(timestamp: number): void {
    if (this.lastTimestamp === 0) this.lastTimestamp = timestamp;
    const frameTime = Math.min(0.1, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;

    this.accumulator += frameTime;
    const fixedDt = 1 / 60;

    let steps = 0;
    while (this.accumulator >= fixedDt && steps < 5) {
      this.stepSimulation(fixedDt);
      this.accumulator -= fixedDt;
      steps++;
    }

    const { wx, wy } = this.getMouseWorldCoords();
    this.renderer.render(this.sim, wx, wy);

    requestAnimationFrame((ts) => this.loop(ts));
  }

  private stepSimulation(dt: number): void {
    const moveLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const moveRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const jumpHeld =
      this.keys.has('Space') || this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const downHeld = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const dropDown = downHeld && jumpHeld;
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const prevHp = this.sim.player.hp;
    const prevDropsCount = this.sim.drops.length;

    this.sim.tick(dt, {
      moveLeft,
      moveRight,
      jumpPressed: this.jumpJustPressed,
      jumpHeld,
      dropDown,
      flyUp: jumpHeld,
      flyDown: downHeld,
      flySprint: shiftHeld && !this.mouseLeftDown,
    });
    this.jumpJustPressed = false;

    if (this.sim.player.hp < prevHp) {
      this.sfx.playPlayerHurt();
    }
    if (this.sim.drops.length < prevDropsCount) {
      this.sfx.playPickup();
      this.renderHotbarDOM();
    }

    const { wx, wy } = this.getMouseWorldCoords();

    if (!this.inventoryOpen && this.mouseLeftDown) {
      const breakWall = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const broke = this.sim.mineTile(wx, wy, dt, breakWall);
      if (broke) {
        this.sfx.playBlockBreak();
        this.renderHotbarDOM();
      }
    }

    if (!this.inventoryOpen && (this.mouseRightJustPressed || this.mouseRightDown)) {
      const isFirstClick = this.mouseRightJustPressed;
      this.mouseRightJustPressed = false;
      const forcePlace = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
      const prevContainer = this.sim.openContainer;
      // Only trigger door/bed/container/food on initial right-click; holding right-click smoothly places blocks/walls
      const acted = this.sim.interactOrPlace(wx, wy, forcePlace, isFirstClick);
      if (acted) {
        this.sfx.playBlockPlace();
        this.renderHotbarDOM();
        if (this.sim.openContainer && this.sim.openContainer !== prevContainer) {
          this.mouseRightDown = false;
          this.toggleInventoryModal(true);
        }
      }
    }

    this.autoSaveTimer -= dt;
    if (this.autoSaveTimer <= 0) {
      this.autoSaveTimer = 15.0;
      this.saveToLocalStorage();
    }

    this.uiRefreshTimer -= dt;
    if (this.uiRefreshTimer <= 0) {
      this.uiRefreshTimer = 0.2;
      this.updateTopHudDOM();
      if (this.inventoryOpen && this.sim.openContainer?.type === 'furnace') {
        this.renderContainerSectionDOM();
      }
    }
  }

  private updateModeButtonsDOM(): void {
    const modeBtn = document.getElementById('btn-mode');
    const flyBtn = document.getElementById('btn-fly');
    const hint = document.getElementById('controls-hint');
    const isCreative = this.sim.isCreative();

    if (modeBtn) {
      modeBtn.textContent = isCreative ? '✨ 模式: 創造 (C)' : '🛠️ 模式: 生存 (C)';
      modeBtn.classList.toggle('creative-active', isCreative);
    }
    if (flyBtn) {
      flyBtn.style.display = isCreative ? 'inline-block' : 'none';
      flyBtn.textContent = this.sim.player.flying ? '🕊️ 飛行: 開 (F)' : '🚶 飛行: 關 (F)';
    }
    if (hint) {
      hint.textContent = isCreative
        ? '創造操作: W/A/S/D 自由飛行(Shift加速, F切換飛行), 左鍵 遠距秒挖, 右鍵按住 無限連放, 中鍵 吸取方塊, E 全物品庫'
        : '生存操作: A/D 移動, Space 跳躍, C 切換創造模式, 左鍵 挖掘/揮劍, 右鍵 放置/互動/進食, Shift+左鍵 拆背景牆, E 背包合成';
    }
  }

  private updateTopHudDOM(): void {
    const p = this.sim.player;
    const isCreative = this.sim.isCreative();
    document.getElementById('hp-fill')!.style.width = `${(p.hp / p.maxHp) * 100}%`;
    document.getElementById('hp-text')!.textContent = isCreative
      ? '∞ 無敵'
      : `${Math.ceil(p.hp)} / ${p.maxHp}`;
    document.getElementById('hunger-fill')!.style.width = `${(p.hunger / p.maxHunger) * 100}%`;
    document.getElementById('hunger-text')!.textContent = isCreative
      ? '∞ 無限'
      : `${Math.ceil(p.hunger)} / ${p.maxHunger}`;

    const hour = LightingEngine.getHourOfDay(this.sim.worldTime);
    const hh = String(Math.floor(hour)).padStart(2, '0');
    const mm = String(Math.floor((hour % 1) * 60)).padStart(2, '0');
    const isDay = LightingEngine.isDaytime(this.sim.worldTime);
    const px = Math.floor(p.body.x);
    const py = Math.floor(p.body.y);
    const biomeMap: Record<string, string> = {
      forest: '溫帶森林',
      plains: '翠綠平原',
      desert: '荒漠沙丘',
      snow: '極地雪原',
    };
    const biomeName = biomeMap[this.sim.info.biomes[px]] ?? '未知';
    const modeTag = isCreative ? (p.flying ? '✨ 創造(飛行中)' : '✨ 創造(步行)') : '🛠️ 生存';

    document.getElementById('meta-info')!.textContent =
      `[${modeTag}] 時間: ${hh}:${mm} (${isDay ? '☀️ 白天' : '🌙 黑夜'}) | 座標: (${px}, ${py}) | 生態: ${biomeName} | 怪物: ${this.sim.monsters.length}`;

    const banner = document.getElementById('status-banner')!;
    if (p.statusTimer > 0 && p.statusMessage) {
      banner.style.opacity = '1';
      banner.textContent = p.statusMessage;
    } else {
      banner.style.opacity = '0';
    }
  }

  private createSlotElement(
    slot: InventorySlot,
    keyHint: string | null,
    isSelected: boolean,
    onClick: (e: MouseEvent) => void
  ): HTMLElement {
    const el = document.createElement('div');
    el.className = `slot${isSelected ? ' selected' : ''}`;
    if (keyHint) {
      const k = document.createElement('span');
      k.className = 'slot-key';
      k.textContent = keyHint;
      el.appendChild(k);
    }

    if (slot.itemId > 0 && slot.count > 0) {
      const def = ITEMS[slot.itemId];
      if (def) {
        el.title = def.name;
        const swatch = document.createElement('div');
        swatch.className = 'slot-swatch';
        swatch.style.background = def.color;
        el.appendChild(swatch);

        const lbl = document.createElement('div');
        lbl.className = 'slot-label';
        lbl.textContent = def.name;
        el.appendChild(lbl);

        if (def.maxStack > 1 || slot.count > 1) {
          const cnt = document.createElement('span');
          cnt.className = 'slot-count';
          cnt.textContent = String(slot.count);
          el.appendChild(cnt);
        }

        if (def.maxDurability && slot.durability !== undefined) {
          const dTrack = document.createElement('div');
          dTrack.className = 'slot-durability';
          const dFill = document.createElement('div');
          dFill.className = 'slot-durability-fill';
          dFill.style.width = `${Math.max(0, (slot.durability / def.maxDurability) * 100)}%`;
          dTrack.appendChild(dFill);
          el.appendChild(dTrack);
        }
      }
    }

    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      onClick(e);
    });
    return el;
  }

  private renderHotbarDOM(): void {
    const hotbar = document.getElementById('hotbar')!;
    hotbar.innerHTML = '';
    const inv = this.sim.player.inventory;

    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const slot = inv.slots[i];
      const el = this.createSlotElement(
        slot,
        String(i + 1),
        inv.selectedHotbarIndex === i,
        () => {
          inv.selectedHotbarIndex = i;
          this.renderHotbarDOM();
        }
      );
      hotbar.appendChild(el);
    }
  }

  private handleModalSlotClick(slot: InventorySlot, e: MouseEvent): void {
    if (e.button === 2) {
      // Right-click split or place 1
      if (this.cursorSlot.itemId === 0) {
        Inventory.splitSlot(slot, this.cursorSlot);
      } else {
        Inventory.splitSlot(this.cursorSlot, slot);
      }
    } else {
      // Left-click swap or merge
      if (this.cursorSlot.itemId === 0) {
        Inventory.swapOrMergeSlots(slot, this.cursorSlot);
      } else {
        Inventory.swapOrMergeSlots(this.cursorSlot, slot);
      }
    }
    this.renderInventoryModalDOM();
    this.renderHotbarDOM();
  }

  private renderInventoryModalDOM(): void {
    const inv = this.sim.player.inventory;

    // 1. Armor Slots
    const armorContainer = document.getElementById('armor-slots')!;
    armorContainer.innerHTML = '';
    document.getElementById('armor-pct')!.textContent = `${Math.round(
      inv.getTotalArmorReduction() * 100
    )}%`;

    const armorKeys = [
      { key: 'helmet', label: '頭' },
      { key: 'chestplate', label: '胸' },
      { key: 'leggings', label: '腿' },
    ] as const;

    for (const { key, label } of armorKeys) {
      const aSlot = inv.armor[key];
      const el = this.createSlotElement(aSlot, label, false, () => {
        if (this.cursorSlot.itemId > 0) {
          const def = ITEMS[this.cursorSlot.itemId];
          if (def?.armorSlot !== key) return;
        }
        Inventory.swapOrMergeSlots(
          this.cursorSlot.itemId > 0 ? this.cursorSlot : aSlot,
          this.cursorSlot.itemId > 0 ? aSlot : this.cursorSlot
        );
        this.renderInventoryModalDOM();
      });
      armorContainer.appendChild(el);
    }

    // 2. Main Inventory (slots 9..35)
    const mainGrid = document.getElementById('main-inv-grid')!;
    mainGrid.innerHTML = '';
    for (let i = 9; i < 36; i++) {
      mainGrid.appendChild(
        this.createSlotElement(inv.slots[i], null, false, (e) =>
          this.handleModalSlotClick(inv.slots[i], e)
        )
      );
    }

    // 3. Hotbar inside Modal (slots 0..8)
    const modalHotbar = document.getElementById('modal-hotbar-grid')!;
    modalHotbar.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      modalHotbar.appendChild(
        this.createSlotElement(
          inv.slots[i],
          String(i + 1),
          inv.selectedHotbarIndex === i,
          (e) => this.handleModalSlotClick(inv.slots[i], e)
        )
      );
    }

    // 4. Open Furnace or Chest Section
    this.renderContainerSectionDOM();

    // 5. Right Panel: Creative Item Catalog (when Creative) OR Crafting Recipes List
    const px = this.sim.player.body.x;
    const py = this.sim.player.body.y - 0.8;
    const nearWorkbench = CraftingService.isNearWorkbench(this.sim.world, px, py);
    const isCreative = this.sim.isCreative();

    const tabsEl = document.getElementById('right-panel-tabs')!;
    const catalogEl = document.getElementById('creative-catalog')!;
    const listEl = document.getElementById('recipe-list')!;

    if (isCreative) {
      tabsEl.style.display = 'flex';
      tabsEl.innerHTML = '';
      const tabs: { id: 'all' | 'blocks' | 'tools' | 'gear' | 'craft'; label: string }[] = [
        { id: 'all', label: '✨ 全部物品' },
        { id: 'blocks', label: '🧱 方塊/牆壁/家具' },
        { id: 'tools', label: '⚔️ 工具/武器' },
        { id: 'gear', label: '🛡️ 護甲/食物/材料' },
        { id: 'craft', label: '⚒️ 合成表' },
      ];
      for (const t of tabs) {
        const b = document.createElement('button');
        b.className = `tab-btn${this.creativeTab === t.id ? ' active' : ''}`;
        b.textContent = t.label;
        b.addEventListener('click', () => {
          this.creativeTab = t.id;
          this.renderInventoryModalDOM();
        });
        tabsEl.appendChild(b);
      }

      if (this.creativeTab !== 'craft') {
        document.getElementById('craft-station-title')!.textContent =
          '✨ 創造物品百寶箱 (左鍵領取整組，右鍵領取 1 個)';
        catalogEl.style.display = 'grid';
        listEl.style.display = 'none';
        catalogEl.innerHTML = '';

        const allItems = Object.values(ITEMS).filter((it) => {
          if (this.creativeTab === 'blocks') {
            return it.placeBlockId !== undefined || it.placeWallId !== undefined;
          }
          if (this.creativeTab === 'tools') {
            return it.toolType !== undefined;
          }
          if (this.creativeTab === 'gear') {
            return (
              it.placeBlockId === undefined &&
              it.placeWallId === undefined &&
              it.toolType === undefined
            );
          }
          return true;
        });

        for (const item of allItems) {
          const fakeSlot: InventorySlot = {
            itemId: item.id,
            count: item.maxStack,
          };
          const el = this.createSlotElement(fakeSlot, null, false, (e) => {
            const giveQty = e.button === 2 ? 1 : item.maxStack;
            this.sim.giveCreativeItem(item.id, giveQty);
            this.sfx.playCraft();
            this.renderInventoryModalDOM();
            this.renderHotbarDOM();
          });
          catalogEl.appendChild(el);
        }
        return;
      }
    } else {
      tabsEl.style.display = 'none';
    }

    catalogEl.style.display = 'none';
    listEl.style.display = 'flex';
    document.getElementById('craft-station-title')!.textContent = nearWorkbench
      ? '⚒️ 合成配方 (已鄰近工作台：解鎖全配方)'
      : '⚒️ 合成配方 (徒手合成 — 靠近工作台解鎖更多)';

    const recipes = CraftingService.getAvailableRecipes(this.sim.world, px, py);
    listEl.innerHTML = '';

    for (const r of recipes) {
      const resDef = ITEMS[r.resultItemId];
      const can = CraftingService.canCraft(r, inv, nearWorkbench);
      const row = document.createElement('div');
      row.className = `recipe-item${can ? ' can-craft' : ''}`;

      const ingText = r.ingredients
        .map((ing) => `${ITEMS[ing.itemId]?.name} ${inv.countItem(ing.itemId)}/${ing.count}`)
        .join(' + ');

      row.innerHTML = `
        <div>
          <div style="font-weight:700; color:${can ? '#fff' : '#8b9bb4'}">${resDef?.name} ×${r.resultCount}</div>
          <div style="font-size:11px; color:#9aa8bc;">材料: ${ingText}</div>
        </div>
      `;

      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = can ? '合成' : '材料不足';
      btn.disabled = !can;
      btn.addEventListener('click', () => {
        if (CraftingService.craft(r.id, inv, this.sim.world, px, py)) {
          this.sfx.playCraft();
          this.renderInventoryModalDOM();
          this.renderHotbarDOM();
        }
      });
      row.appendChild(btn);
      listEl.appendChild(row);
    }
  }

  private renderContainerSectionDOM(): void {
    const panel = document.getElementById('container-panel')!;
    const oc = this.sim.openContainer;
    if (!oc) {
      panel.style.display = 'none';
      return;
    }

    const te = this.sim.world.getTileEntity(oc.x, oc.y);
    if (!te) {
      panel.style.display = 'none';
      return;
    }

    panel.style.display = 'block';
    panel.innerHTML = '';

    if (te.type === 'furnace') {
      const title = document.createElement('div');
      title.className = 'panel-title';
      title.textContent = `🔥 熔爐 (${oc.x}, ${oc.y}) — 剩餘燃料: ${te.burnTimeRemaining.toFixed(1)}s | 進度: ${te.smeltProgress.toFixed(1)}s`;
      panel.appendChild(title);

      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.gap = '14px';
      row.style.alignItems = 'center';

      row.appendChild(
        this.createSlotElement(te.input, '礦/肉', false, (e) =>
          this.handleModalSlotClick(te.input, e)
        )
      );
      row.appendChild(
        this.createSlotElement(te.fuel, '燃料', false, (e) =>
          this.handleModalSlotClick(te.fuel, e)
        )
      );
      row.appendChild(
        this.createSlotElement(te.output, '成品', false, (e) =>
          this.handleModalSlotClick(te.output, e)
        )
      );
      panel.appendChild(row);
    } else if (te.type === 'chest') {
      const title = document.createElement('div');
      title.className = 'panel-title';
      title.textContent = `📦 儲物箱 (${oc.x}, ${oc.y})`;
      panel.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'grid-9';
      for (let i = 0; i < te.slots.length; i++) {
        grid.appendChild(
          this.createSlotElement(te.slots[i], null, false, (e) =>
            this.handleModalSlotClick(te.slots[i], e)
          )
        );
      }
      panel.appendChild(grid);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new BlockGameApp();
});
