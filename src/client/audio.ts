export class SoundEffects {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'square',
    volume = 0.08
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  public playMineHit(): void {
    this.playTone(180, 90, 0.05, 'triangle', 0.06);
  }

  public playBlockBreak(): void {
    this.playTone(140, 55, 0.11, 'sawtooth', 0.1);
  }

  public playBlockPlace(): void {
    this.playTone(220, 320, 0.07, 'sine', 0.08);
  }

  public playPickup(): void {
    this.playTone(520, 880, 0.09, 'sine', 0.07);
  }

  public playSwing(): void {
    this.playTone(300, 120, 0.1, 'triangle', 0.07);
  }

  public playHitMonster(): void {
    this.playTone(240, 110, 0.12, 'square', 0.1);
  }

  public playPlayerHurt(): void {
    this.playTone(190, 70, 0.22, 'sawtooth', 0.13);
  }

  public playCraft(): void {
    this.playTone(440, 660, 0.12, 'triangle', 0.08);
  }
}
