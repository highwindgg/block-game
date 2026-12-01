import { WorldGrid } from './world';

export interface PhysicsBody {
  x: number;          // Center X in world tile coordinates
  y: number;          // Bottom Y (feet) in world tile coordinates
  width: number;      // e.g. 0.75
  height: number;     // e.g. 1.75
  vx: number;
  vy: number;
  onGround: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  peakY: number;      // Highest airborne point (minimum Y value since Y grows downward)
  dropThroughTimer: number;
}

export interface PhysicsInput {
  moveLeft: boolean;
  moveRight: boolean;
  jumpPressed: boolean;     // Edge trigger or buffered press
  jumpHeld: boolean;        // Held down for variable jump height
  dropDown: boolean;        // S + Space to drop through one-way platforms
  flying?: boolean;         // Creative free-flight mode (no gravity)
  flyUp?: boolean;          // Ascend in flight mode
  flyDown?: boolean;        // Descend in flight mode
  flySprint?: boolean;      // Boost flight speed
}

export interface PhysicsStepResult {
  landed: boolean;
  fallDistance: number;
  fallDamage: number;
  hitWallX: boolean;
}

export const GRAVITY = 28.0;
export const TERMINAL_VELOCITY = 24.0;
export const JUMP_VELOCITY = -10.8;
export const MOVE_SPEED = 6.5;
export const FLY_SPEED = 12.0;
export const COYOTE_TIME = 0.1;     // 6 ticks at 60 TPS
export const JUMP_BUFFER_TIME = 0.1;
export const SAFE_FALL_DISTANCE = 7.0;

export class PhysicsEngine {
  public static createPlayerBody(spawnX: number, spawnY: number): PhysicsBody {
    return {
      x: spawnX + 0.5,
      y: spawnY + 1.0,
      width: 0.75,
      height: 1.75,
      vx: 0,
      vy: 0,
      onGround: false,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      peakY: spawnY + 1.0,
      dropThroughTimer: 0,
    };
  }

  public static getAABB(body: { x: number; y: number; width: number; height: number }) {
    const halfW = body.width * 0.5;
    return {
      left: body.x - halfW,
      right: body.x + halfW,
      top: body.y - body.height,
      bottom: body.y,
    };
  }

  public static overlapsTile(
    body: { x: number; y: number; width: number; height: number },
    tx: number,
    ty: number
  ): boolean {
    const box = PhysicsEngine.getAABB(body);
    const eps = 1e-4;
    return (
      box.right - eps > tx &&
      box.left + eps < tx + 1 &&
      box.bottom - eps > ty &&
      box.top + eps < ty + 1
    );
  }

  public static boxesOverlap(
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number }
  ): boolean {
    const boxA = PhysicsEngine.getAABB(a);
    const boxB = PhysicsEngine.getAABB(b);
    return (
      boxA.right > boxB.left &&
      boxA.left < boxB.right &&
      boxA.bottom > boxB.top &&
      boxA.top < boxB.bottom
    );
  }

  public static stepBody(
    world: WorldGrid,
    body: PhysicsBody,
    input: PhysicsInput,
    dt: number
  ): PhysicsStepResult {
    if (input.flying) {
      return PhysicsEngine.stepFlyingBody(world, body, input, dt);
    }

    const wasOnGround = body.onGround;

    // 1. Timers
    if (body.onGround) {
      body.coyoteTimer = COYOTE_TIME;
      body.peakY = body.y;
    } else {
      body.coyoteTimer = Math.max(0, body.coyoteTimer - dt);
      if (body.y < body.peakY) {
        body.peakY = body.y;
      }
    }

    if (input.jumpPressed) {
      body.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      body.jumpBufferTimer = Math.max(0, body.jumpBufferTimer - dt);
    }

    if (input.dropDown) {
      body.dropThroughTimer = 0.22;
      if (body.onGround) {
        body.onGround = false;
        body.coyoteTimer = 0;
        body.jumpBufferTimer = 0;
      }
    } else {
      body.dropThroughTimer = Math.max(0, body.dropThroughTimer - dt);
    }

    // 2. Horizontal movement
    const dir = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);
    const targetVx = dir * MOVE_SPEED;
    const accel = body.onGround ? 55.0 : 40.0;
    if (body.vx < targetVx) {
      body.vx = Math.min(targetVx, body.vx + accel * dt);
    } else if (body.vx > targetVx) {
      body.vx = Math.max(targetVx, body.vx - accel * dt);
    }

    // 3. Jump execution (Coyote Time + Jump Buffer)
    if (!input.dropDown && body.jumpBufferTimer > 0 && body.coyoteTimer > 0) {
      body.vy = JUMP_VELOCITY;
      body.onGround = false;
      body.coyoteTimer = 0;
      body.jumpBufferTimer = 0;
      body.peakY = body.y;
    }

    // Variable jump height cut
    if (!input.jumpHeld && body.vy < -2.5) {
      body.vy *= 0.55;
    }

    // 4. Gravity
    body.vy = Math.min(TERMINAL_VELOCITY, body.vy + GRAVITY * dt);

    // 5. Sub-stepped swept collision to prevent tunneling at high speed
    const totalDx = body.vx * dt;
    const totalDy = body.vy * dt;
    const maxDelta = Math.max(Math.abs(totalDx), Math.abs(totalDy));
    const steps = Math.max(1, Math.ceil(maxDelta / 0.2));
    const stepDx = totalDx / steps;
    const stepDy = totalDy / steps;

    let hitWallX = false;
    let landedThisTick = false;
    body.onGround = false;

    for (let s = 0; s < steps; s++) {
      // X-axis movement & collision
      if (stepDx !== 0) {
        body.x += stepDx;
        if (PhysicsEngine.resolveX(world, body, stepDx)) {
          hitWallX = true;
          body.vx = 0;
        }
      }

      // Y-axis movement & collision
      const prevBottom = body.y;
      body.y += stepDy;
      const hitY = PhysicsEngine.resolveY(world, body, stepDy, prevBottom);
      if (hitY === 'floor') {
        body.onGround = true;
        body.vy = 0;
        if (!wasOnGround) {
          landedThisTick = true;
        }
      } else if (hitY === 'ceiling') {
        body.vy = 0;
      }
    }

    // Clamp to world boundaries
    const halfW = body.width * 0.5;
    if (body.x < halfW) {
      body.x = halfW;
      body.vx = 0;
    } else if (body.x > world.width - halfW) {
      body.x = world.width - halfW;
      body.vx = 0;
    }

    let fallDistance = 0;
    let fallDamage = 0;
    if (body.onGround) {
      fallDistance = Math.max(0, body.y - body.peakY);
      if (!wasOnGround && fallDistance > SAFE_FALL_DISTANCE) {
        fallDamage = Math.floor((fallDistance - SAFE_FALL_DISTANCE) * 4);
      }
      body.peakY = body.y;
    }

    return {
      landed: landedThisTick,
      fallDistance,
      fallDamage,
      hitWallX,
    };
  }

  private static stepFlyingBody(
    world: WorldGrid,
    body: PhysicsBody,
    input: PhysicsInput,
    dt: number
  ): PhysicsStepResult {
    body.coyoteTimer = 0;
    body.jumpBufferTimer = 0;
    // Allow descending smoothly through one-way platforms when holding flyDown
    body.dropThroughTimer = input.flyDown ? 0.2 : 0;

    const maxSpeed = FLY_SPEED * (input.flySprint ? 1.75 : 1.0);
    const dirX = (input.moveRight ? 1 : 0) - (input.moveLeft ? 1 : 0);
    const ascend = input.flyUp !== undefined ? input.flyUp : input.jumpHeld;
    const dirY = (input.flyDown ? 1 : 0) - (ascend ? 1 : 0);

    const targetVx = dirX * maxSpeed;
    const targetVy = dirY * maxSpeed;
    const accel = 90.0;

    if (body.vx < targetVx) body.vx = Math.min(targetVx, body.vx + accel * dt);
    else if (body.vx > targetVx) body.vx = Math.max(targetVx, body.vx - accel * dt);

    if (body.vy < targetVy) body.vy = Math.min(targetVy, body.vy + accel * dt);
    else if (body.vy > targetVy) body.vy = Math.max(targetVy, body.vy - accel * dt);

    const totalDx = body.vx * dt;
    const totalDy = body.vy * dt;
    const maxDelta = Math.max(Math.abs(totalDx), Math.abs(totalDy));
    const steps = Math.max(1, Math.ceil(maxDelta / 0.2));
    const stepDx = totalDx / steps;
    const stepDy = totalDy / steps;

    let hitWallX = false;
    body.onGround = false;

    for (let s = 0; s < steps; s++) {
      if (stepDx !== 0) {
        body.x += stepDx;
        if (PhysicsEngine.resolveX(world, body, stepDx)) {
          hitWallX = true;
          body.vx = 0;
        }
      }
      if (stepDy !== 0) {
        const prevBottom = body.y;
        body.y += stepDy;
        const hitY = PhysicsEngine.resolveY(world, body, stepDy, prevBottom);
        if (hitY === 'floor') {
          body.onGround = true;
          body.vy = 0;
        } else if (hitY === 'ceiling') {
          body.vy = 0;
        }
      }
    }

    const halfW = body.width * 0.5;
    if (body.x < halfW) {
      body.x = halfW;
      body.vx = 0;
    } else if (body.x > world.width - halfW) {
      body.x = world.width - halfW;
      body.vx = 0;
    }
    if (body.y < body.height) {
      body.y = body.height;
      body.vy = 0;
    } else if (body.y > world.height - 1) {
      body.y = world.height - 1;
      body.vy = 0;
    }

    body.peakY = body.y;
    return {
      landed: false,
      fallDistance: 0,
      fallDamage: 0,
      hitWallX,
    };
  }

  private static resolveX(world: WorldGrid, body: PhysicsBody, dx: number): boolean {
    const eps = 1e-4;
    const box = PhysicsEngine.getAABB(body);
    const minY = Math.floor(box.top + eps);
    const maxY = Math.floor(box.bottom - eps);

    if (dx > 0) {
      const tx = Math.floor(box.right - eps);
      for (let ty = minY; ty <= maxY; ty++) {
        if (world.isSolid(tx, ty)) {
          body.x = tx - body.width * 0.5;
          return true;
        }
      }
    } else if (dx < 0) {
      const tx = Math.floor(box.left + eps);
      for (let ty = minY; ty <= maxY; ty++) {
        if (world.isSolid(tx, ty)) {
          body.x = tx + 1 + body.width * 0.5;
          return true;
        }
      }
    }
    return false;
  }

  private static resolveY(
    world: WorldGrid,
    body: PhysicsBody,
    dy: number,
    prevBottom: number
  ): 'none' | 'floor' | 'ceiling' {
    const eps = 1e-4;
    const box = PhysicsEngine.getAABB(body);
    const minX = Math.floor(box.left + eps);
    const maxX = Math.floor(box.right - eps);

    if (dy >= 0) {
      const ty = Math.floor(box.bottom - eps);
      for (let tx = minX; tx <= maxX; tx++) {
        if (world.isSolid(tx, ty)) {
          body.y = ty;
          return 'floor';
        }
        // Check one-way platform
        if (
          body.dropThroughTimer <= 0 &&
          world.isPlatform(tx, ty) &&
          prevBottom <= ty + 0.05
        ) {
          body.y = ty;
          return 'floor';
        }
      }
    } else if (dy < 0) {
      const ty = Math.floor(box.top + eps);
      for (let tx = minX; tx <= maxX; tx++) {
        if (world.isSolid(tx, ty)) {
          body.y = ty + 1 + body.height;
          return 'ceiling';
        }
      }
    }
    return 'none';
  }
}
