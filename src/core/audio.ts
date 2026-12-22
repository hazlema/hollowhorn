import { url } from './assets';

const SFX = ['barrel', 'bones', 'burst', 'cast', 'chest', 'crossbow', 'gate', 'heal', 'hit_bone', 'hit_stone', 'hoof', 'hurt', 'key', 'pickup', 'roar', 'smash',
  'snarl', 'spray', 'step', 'swing', 'torch', 'ring_hum', 'ring_charge', 'ring_jump', 'trap_click', 'trap_spikes', 'trap_blade', 'hollow', 'secret', 'relic', 'ignite', 'amb1', 'amb2', 'amb3'] as const;
export type Sfx = (typeof SFX)[number];
export type Music = 'title' | 'floor1' | 'floor2' | 'floor3' | 'victory';

export interface Loop {
  gain: GainNode;
  stop(fade: number): void;
}

export interface Voice {
  x: number;
  z: number;
  /** 0 = in plain sight, 1 = behind walls. */
  muffled: number;
}

/** Web Audio: placed one-shots that dull behind walls, and cross-faded loops for music and ambience. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private echo!: ConvolverNode;
  private readonly raw = new Map<string, ArrayBuffer>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private music: { name: Music; loop: Loop } | null = null;
  private ambience: Loop | null = null;
  private wanted: Music | null = null;
  private readonly lastPlayed = new Map<string, number>();
  private lx = 0;
  private lz = 0;
  private yaw = 0;
  volume = { sfx: 0.9, music: 0.55 };

  async load(progress?: () => void): Promise<void> {
    await Promise.all(SFX.map(async (n) => {
      const r = await fetch(url(`audio/${n}.mp3`));
      if (r.ok) this.raw.set(n, await r.arrayBuffer());
      progress?.();
    }));
  }

  /** Is sound really coming out? A press on a controller may not count as a click. */
  get awake(): boolean {
    return this.ctx?.state === 'running';
  }
  /** Browsers only allow sound after a click, so call this from one. */
  async start(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.ratio.value = 8;
    this.master.connect(limit).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.echo = ctx.createConvolver();
    this.echo.buffer = this.hall(1.9);
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    this.echo.connect(wet).connect(this.sfxBus);
    this.applyVolume();
    await Promise.all([...this.raw].map(async ([n, b]) => {
      this.buffers.set(n, await ctx.decodeAudioData(b.slice(0)));
    }));
    this.raw.clear();
    if (this.wanted) {
      const w = this.wanted;
      this.wanted = null;
      this.playMusic(w);
    }
  }

  applyVolume(): void {
    if (!this.ctx) return;
    this.sfxBus.gain.value = this.volume.sfx;
    this.musicBus.gain.value = this.volume.music;
  }

  private hall(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const n = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        low += (Math.random() * 2 - 1 - low) * 0.35;
        d[i] = low * (1 - i / n) ** 3.2;
      }
    }
    return b;
  }

  listener(x: number, z: number, yaw: number): void {
    this.lx = x;
    this.lz = z;
    this.yaw = yaw;
  }

  /** Play once. With a place, it fades with distance, pans, and dulls behind walls. */
  play(name: Sfx, opt: { at?: Voice; gain?: number; rate?: number; vary?: number; gap?: number; range?: number } = {}): void {
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    if (!ctx || !buf) return;
    const now = ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -9) < (opt.gap ?? 0.03)) return;
    let gain = opt.gain ?? 1;
    let pan = 0;
    let cut = 20000;
    if (opt.at) {
      const dx = opt.at.x - this.lx;
      const dz = opt.at.z - this.lz;
      const d = Math.hypot(dx, dz);
      const range = opt.range ?? 26;
      if (d > range) return;
      gain *= (1 - d / range) ** 1.6;
      // Screen right is (-cos yaw, sin yaw) in x, z.
      pan = d > 0.5 ? ((-dx * Math.cos(this.yaw) + dz * Math.sin(this.yaw)) / d) * 0.75 : 0;
      cut = 20000 * (1 - opt.at.muffled) + 900 * opt.at.muffled;
      gain *= 1 - 0.35 * opt.at.muffled;
    }
    if (gain < 0.01) return;
    this.lastPlayed.set(name, now);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const v = opt.vary ?? 0.06;
    src.playbackRate.value = (opt.rate ?? 1) * (1 + (Math.random() * 2 - 1) * v);
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cut;
    src.connect(f).connect(g).connect(p);
    p.connect(this.sfxBus);
    p.connect(this.echo);
    src.start();
    src.onended = () => p.disconnect();
  }

  /** Endless playback by overlapping copies, so MP3 padding never clicks. */
  private loop(buf: AudioBuffer, out: AudioNode, level: number, fade: number, fadeIn: number): Loop {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(level, ctx.currentTime + fadeIn);
    gain.connect(out);
    let live = true;
    let timer = 0;
    const active = new Set<AudioBufferSourceNode>();
    const step = (when: number): void => {
      if (!live) return;
      const s = ctx.createBufferSource();
      s.buffer = buf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(1, when + fade);
      g.gain.setValueAtTime(1, when + buf.duration - fade);
      g.gain.linearRampToValueAtTime(0, when + buf.duration);
      s.connect(g).connect(gain);
      s.start(when);
      active.add(s);
      s.onended = () => {
        active.delete(s);
        g.disconnect();
      };
      const next = when + buf.duration - fade;
      timer = window.setTimeout(() => step(Math.max(next, ctx.currentTime)), Math.max(0, (next - ctx.currentTime - 0.25) * 1000));
    };
    step(ctx.currentTime + 0.02);
    return {
      gain,
      stop: (f) => {
        live = false;
        clearTimeout(timer);
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + f);
        window.setTimeout(() => {
          for (const s of active) s.stop();
          gain.disconnect();
        }, f * 1000 + 100);
      },
    };
  }

  playMusic(name: Music): void {
    if (this.music?.name === name || this.wanted === name) return;
    this.wanted = name;
    const ctx = this.ctx;
    if (!ctx) return;
    void fetch(url(`audio/music_${name}.mp3`))
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        if (this.wanted !== name) return;
        this.wanted = null;
        this.music?.loop.stop(2.5);
        this.music = { name, loop: this.loop(buf, this.musicBus, 1, 3, 2.5) };
      })
      .catch(() => {
        if (this.wanted === name) this.wanted = null;
      });
  }

  /** Duck or lift the music, for example while something is chasing you. */
  mood(level: number, time = 1.2): void {
    if (this.ctx && this.music) this.music.loop.gain.gain.setTargetAtTime(level, this.ctx.currentTime, time / 3);
  }

  playAmbience(floor: 1 | 2 | 3 | null): void {
    this.ambience?.stop(1.5);
    this.ambience = null;
    const buf = floor && this.buffers.get(`amb${floor}`);
    if (buf && this.ctx) this.ambience = this.loop(buf, this.sfxBus, floor === 2 ? 0.7 : 0.42, 2, 2);
  }

  /** Bring a held loop to a new loudness without a click. */
  swell(loop: Loop, level: number, time = 0.15): void {
    if (this.ctx) loop.gain.gain.setTargetAtTime(level, this.ctx.currentTime, time);
  }

  /** A held loop such as the spray hiss. Returns a stopper. */
  hold(name: Sfx, gain: number, fade = 0.25): Loop | null {
    const buf = this.buffers.get(name);
    return buf && this.ctx ? this.loop(buf, this.sfxBus, gain, fade, 0.05) : null;
  }
}
