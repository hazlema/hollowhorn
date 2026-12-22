import * as THREE from 'three';
import '@fontsource/pirata-one/latin-400.css';
import '@fontsource/im-fell-english/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './style.css';
import { freshStats, type Stats } from './actors/context';
import { type Carry, freshCarry } from './actors/player';
import { Assets, url } from './core/assets';
import { type Music, Sound } from './core/audio';
import { Input } from './core/input';
import { Game, type Outcome } from './game';
import { FLOORS } from './maze/floors';
import { Post } from './render/post';
import { Hud, stencilIcons } from './ui/hud';
import { drawMap } from './ui/map';
import { photoName, savePhoto } from './ui/photo';

const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const params = new URLSearchParams(location.search);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type ScreenName = 'loading' | 'title' | 'how' | 'floor' | 'pause' | 'dead' | 'clear' | 'won';
const show = (name: ScreenName | null): void => {
  $('#view').classList.toggle('play', !name);
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.classList.toggle('show', s.id === name);
  const v = $<HTMLVideoElement>('#title video');
  if (name === 'title' || name === 'how') void v.play().catch(() => {});
  else v.pause();
  $(`#${name ?? 'x'} button:not([hidden])`)?.focus({ preventScroll: true });
};

/* Saved between visits. Private browsing may refuse, which only costs you the checkpoint. */
interface Save {
  floor: number;
  carry: Carry;
  total: Stats;
}
const store = {
  get<T>(k: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(`hollowhorn.${k}`) ?? 'null') as T | null;
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown): void {
    try {
      localStorage.setItem(`hollowhorn.${k}`, JSON.stringify(v));
    } catch { /* nothing to be done */ }
  },
};

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function table(dl: HTMLElement, s: Stats): void {
  const rows: [string, string][] = [
    ['Time', clock(s.time)],
    ['Laid to rest', String(s.kills)],
    ['Bolts on target', s.fired ? `${s.landed} of ${s.fired}` : 'None fired'],
    ['Walked', `${Math.round(s.walked)} m`],
    ['Wounds taken', String(Math.round(s.hurt))],
  ];
  dl.replaceChildren(...rows.flatMap(([a, b]) => {
    const t = document.createElement('dt');
    const d = document.createElement('dd');
    t.textContent = a;
    d.textContent = b;
    return [t, d];
  }));
}

async function boot(): Promise<void> {
  show('loading');
  const canvas = $<HTMLCanvasElement>('#view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const post = new Post(renderer);
  const assets = new Assets();
  assets.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const sound = new Sound();
  const bar = $('.rule i');
  const parchment = new Image();
  parchment.src = url('art/parchment.webp');
  await Promise.all([
    assets.load((d, t) => (bar.style.transform = `scaleX(${d / t})`)),
    sound.load(),
    parchment.decode(),
    document.fonts.load('40px "Pirata One"'),
    document.fonts.load('italic 20px "IM Fell English"'),
    document.fonts.load('20px "IM Fell English"'),
  ]);
  const input = new Input(canvas);
  const icons = stencilIcons(assets.tex2('paint').image as HTMLImageElement);
  const hud = new Hud(icons);
  const game = new Game(assets, input, sound, renderer, post, hud);
  const test = params.has('test');
  let paused = false;
  let total = freshStats();

  const opts = { sens: 1, sfx: sound.volume.sfx, music: sound.volume.music, lock: true, ...store.get<object>('options') };
  const apply = (): void => {
    game.sens = opts.sens;
    sound.volume.sfx = opts.sfx;
    sound.volume.music = opts.music;
    sound.applyVolume();
  };
  for (const [id, key] of [['#r-sens', 'sens'], ['#r-sfx', 'sfx'], ['#r-music', 'music']] as const) {
    const r = $<HTMLInputElement>(id);
    r.value = String(opts[key]);
    r.addEventListener('input', () => {
      opts[key] = Number(r.value);
      apply();
      store.set('options', opts);
    });
  }
  const lock = $<HTMLInputElement>('#c-lock');
  lock.checked = game.recentre.on = opts.lock;
  const setLock = (on: boolean): void => {
    lock.checked = game.recentre.on = opts.lock = on;
    store.set('options', opts);
  };
  lock.addEventListener('change', () => setLock(lock.checked));
  game.onCameraLock = setLock;
  apply();

  const fade = async (on: boolean): Promise<void> => {
    $('#fade').classList.toggle('on', on);
    await wait(test ? 0 : 480);
  };
  const resume = (): void => {
    paused = false;
    show(null);
    canvas.focus();
    input.enabled = game.running = true;
    if (!test) void input.lock();
  };
  const pause = (): void => {
    if (!game.running || paused) return;
    paused = true;
    game.running = input.enabled = false;
    input.unlock();
    show('pause');
  };
  input.onLockLost = pause;
  addEventListener('blur', () => {
    if (!test) pause();
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !input.locked && game.running) pause();
  });

  /** Taking a picture with the system's own tool steals the focus, and that opens the pause menu. */
  const photo = async (): Promise<void> => {
    const { pos } = game.ctx!.player;
    const ok = await savePhoto(canvas, photoName({ floor: game.floor, seed: game.seed, x: pos.x, z: pos.z, yaw: game.follow.yaw, pitch: game.follow.pitch }));
    hud.toast(ok ? 'Picture saved to your downloads' : 'The picture could not be saved');
  };

  const enter = async (floor: number, carry: Carry, seed = params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 2 ** 31)): Promise<void> => {
    game.running = input.enabled = false;
    await fade(true);
    const spec = FLOORS[floor];
    const card = $('#floor .card');
    card.querySelector('span')!.textContent = ['The first floor', 'The second floor', 'The last floor'][floor];
    card.querySelector('h2')!.textContent = spec.name;
    card.querySelector('p')!.textContent = spec.intro;
    show('floor');
    hud.show(false);
    await fade(false);
    sound.playMusic(`floor${spec.id}` as Music);
    sound.playAmbience(spec.id);
    const shown = wait(test ? 0 : 3200);
    await game.enter(floor, carry, seed);
    game.total = { ...total };
    if (!test) store.set('save', { floor, carry, total } satisfies Save);
    // Draw one frame behind the card, so the first step isn't a stutter.
    game.step(1 / 60);
    game.render(0.016);
    await shown;
    hud.show(true);
    resume();
  };

  const title = (): void => {
    game.running = input.enabled = false;
    input.unlock();
    hud.show(false);
    game.leave();
    sound.playAmbience(null);
    sound.playMusic('title');
    const save = store.get<Save>('save');
    const b = $<HTMLButtonElement>('#b-continue');
    b.hidden = !save || save.floor === 0;
    if (save) b.textContent = `Return to ${FLOORS[save.floor].name}`;
    show('title');
  };

  game.onMap = (info) => {
    const s = $('#scroll');
    s.hidden = !info;
    if (info) drawMap(s.querySelector('canvas')!, parchment, icons, info);
  };
  game.onEnd = (o: Outcome) => {
    game.running = input.enabled = false;
    input.unlock();
    $('#scroll').hidden = true;
    const c = game.ctx!;
    if (o === 'dead') {
      const n = c.stats.kills;
      $('#dead p').textContent = n ? `You put ${n} of them back to rest first.` : 'It hardly noticed.';
      show('dead');
      return;
    }
    hud.show(false);
    total = { ...game.total };
    if (o === 'won') {
      store.set('save', null);
      table($('#won dl'), total);
      sound.playAmbience(null);
      sound.playMusic('victory');
      show('won');
      return;
    }
    $('#clear h2').textContent = `${game.spec.name} is behind you`;
    table($('#clear dl'), c.stats);
    drawMap($<HTMLCanvasElement>('#clear canvas'), parchment, icons, game.mapInfo(false));
    show('clear');
  };

  const click = (id: string, f: () => void): void => $(id).addEventListener('click', () => {
    void sound.start().then(apply);
    f();
  });
  click('#b-new', () => {
    total = freshStats();
    void enter(0, freshCarry());
  });
  click('#b-continue', () => {
    const s = store.get<Save>('save');
    if (!s) return;
    total = s.total;
    void enter(s.floor, s.carry);
  });
  click('#b-how', () => show('how'));
  click('#b-back', () => show('title'));
  click('#b-resume', resume);
  click('#b-restart', () => void enter(game.floor, game.entry));
  click('#b-quit', title);
  click('#b-retry', () => void enter(game.floor, { ...game.entry, hp: 100, bolts: Math.max(8, game.entry.bolts), medkits: Math.max(1, game.entry.medkits) }));
  click('#b-dead-quit', title);
  click('#b-next', () => {
    const c = game.ctx!.player.carry();
    void enter(game.floor + 1, { ...c, hp: Math.max(70, c.hp), bolts: Math.max(6, c.bolts) });
  });
  click('#b-again', title);
  // Browsers hold sound back until the first click or key.
  addEventListener('pointerdown', () => void sound.start().then(apply), { once: true });

  addEventListener('resize', () => {
    post.resize();
    game.resize();
  });

  const timer = new THREE.Timer();
  timer.connect(document);
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const real = timer.getDelta();
    if (!game.ctx || test) return;
    if (game.running) {
      if (post.adapt(real)) game.resize();
      game.step(Math.min(real, 1 / 20));
      game.render(real);
      if (input.pressed('KeyP')) void photo();
      input.endFrame();
    }
  });

  if (test) Object.assign(window, { game, input, enter, freshCarry, post, renderer, THREE, FLOORS, title, show, sound });
  title();
}

boot().catch((e: unknown) => {
  console.error(e);
  $('#loading p').textContent = 'The maze would not open. This game needs WebGL 2 and a recent browser.';
});
