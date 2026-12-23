import * as THREE from 'three';
import '@fontsource/pirata-one/latin-400.css';
import '@fontsource/im-fell-english/latin-400.css';
import '@fontsource/im-fell-english/latin-400-italic.css';
import './style.css';
import { freshStats, type Stats } from './actors/context';
import { type Carry, freshCarry } from './actors/player';
import { ARTIFACT, Assets, url } from './core/assets';
import { type Music, Sound } from './core/audio';
import { Input } from './core/input';
import { Game, type Outcome } from './game';
import { DIFFICULTIES, type Difficulty, difficulty, type DifficultyId, kinder } from './maze/difficulty';
import { PER_FLOOR } from './maze/deeds';
import { FLOORS } from './maze/floors';
import { bow, cloak, CLOAKS, type CloakId } from './maze/loot';
import { maxHp, relic, RELICS } from './maze/relics';
import { Post } from './render/post';
import { dye } from './world/dye';
import { bowIcon, Hud, relicIcon, stencilIcons } from './ui/hud';
import { drawMap } from './ui/map';
import { photoName, savePhoto } from './ui/photo';

const $ = <T extends HTMLElement = HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const params = new URLSearchParams(location.search);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type ScreenName = 'loading' | 'title' | 'choose' | 'how' | 'floor' | 'pause' | 'dead' | 'clear' | 'won';
const show = (name: ScreenName | null): void => {
  $('#view').classList.toggle('play', !name);
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.classList.toggle('show', s.id === name);
  const v = $<HTMLVideoElement>('#title video');
  if (name === 'title' || name === 'how' || name === 'choose') void v.play().catch(() => {});
  else v.pause();
  $(`#${name ?? 'x'} button:not([hidden])`)?.focus({ preventScroll: true });
};

/* Saved between visits. Private browsing may refuse, which only costs you the checkpoint. */
interface Save {
  floor: number;
  carry: Carry;
  total: Stats;
  /** Missing from games saved before there was a choice. */
  hard?: DifficultyId;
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
function table(dl: HTMLElement, s: Stats, rooms: number, deeds: number, more: [string, string][] = []): void {
  const rows: [string, string][] = [
    ['Time', clock(s.time)],
    ['Laid to rest', String(s.kills)],
    ['Bolts on target', s.fired ? `${s.landed} of ${s.fired}` : 'None fired'],
    ['Walked', `${Math.round(s.walked)} m`],
    ['Wounds taken', String(Math.round(s.hurt))],
    ['Hidden rooms', `${s.secrets} of ${rooms}`],
    ['Deeds', `${s.deeds} of ${deeds}`],
    ...more,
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
  // An artifact's page may not save files.
  if (ARTIFACT) document.querySelectorAll('.photo').forEach((e) => e.remove());
  let paused = false;
  let total = freshStats();
  const pads = (): (Gamepad | null)[] => (document.hasFocus() || test ? [...(navigator.getGamepads?.() ?? [])] : []);

  const opts = { sens: 1, sfx: sound.volume.sfx, music: sound.volume.music, lock: true, rumble: true, hard: 'fair' as DifficultyId, ...store.get<object>('options') };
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
  const rumble = $<HTMLInputElement>('#c-rumble');
  rumble.checked = input.rumbles = opts.rumble;
  rumble.addEventListener('change', () => {
    input.rumbles = opts.rumble = rumble.checked;
    store.set('options', opts);
    input.rumble(0.6, 0.6, 200);
  });
  apply();

  const fade = async (on: boolean): Promise<void> => {
    $('#fade').classList.toggle('on', on);
    await wait(test ? 0 : 480);
  };
  /** A controller needs no captured pointer, and its buttons may not ask for one. */
  const capture = (): void => {
    if (!test && input.device === 'keys') void input.lock();
  };
  /** Every cloak you have ever found is yours, whatever becomes of the run. */
  const { own = [], worn = 'moss' } = store.get<{ own?: CloakId[]; worn?: CloakId }>('cloaks') ?? {};
  for (const id of own) game.cloaks.add(cloak(id).id);
  game.dress(game.cloaks.has(worn) ? worn : 'moss');
  const keepCloaks = (): void => {
    if (!test) store.set('cloaks', { own: [...game.cloaks], worn: game.worn });
  };
  const dressing = (): void => {
    const mine = CLOAKS.filter((c) => game.cloaks.has(c.id));
    $('#wardrobe').hidden = mine.length < 2;
    $('#wardrobe em').textContent = cloak(game.worn).name;
    $('#wardrobe div').replaceChildren(...mine.map((c) => {
      const b = document.createElement('button');
      b.ariaLabel = b.title = c.name;
      b.classList.toggle('on', c.id === game.worn);
      b.style.setProperty('--c', `#${c.hex.toString(16).padStart(6, '0')}`);
      b.addEventListener('click', () => {
        game.dress(c.id);
        keepCloaks();
        for (const o of $('#wardrobe div').children) o.classList.toggle('on', o === b);
        $('#wardrobe em').textContent = c.name;
        // Behind the menu, so you see it on.
        game.render(0);
      });
      return b;
    }));
  };
  const resume = (): void => {
    paused = false;
    show(null);
    canvas.focus();
    input.enabled = game.running = true;
    capture();
  };
  const pause = (): void => {
    if (!game.running || paused) return;
    paused = true;
    game.running = input.enabled = false;
    input.unlock();
    $('#pause .where').textContent = `${game.spec.name}, on ${game.hard.name}`;
    const { player } = game.ctx!;
    const arm = bowIcon(player.bow.id);
    const had = [...player.relics].map((id) => ({ ...relic(id), icon: relicIcon(id) }));
    $('#pause .kept').replaceChildren(...[...(arm ? [{ ...player.bow, icon: arm }] : []), ...had].map((k) => {
      const [row, text, b, s] = [document.createElement('div'), document.createElement('div'), document.createElement('b'), document.createElement('span')];
      b.textContent = k.name;
      s.textContent = k.does;
      text.append(b, s);
      text.style.display = 'block';
      row.append(k.icon, text);
      return row;
    }));
    dressing();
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
    // Now, not when the floor is ready: browsers only allow it within a few seconds of the click.
    capture();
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
    if (!test) store.set('save', { floor, carry, total, hard: game.hard.id } satisfies Save);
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
      const k = kinder(game.hard);
      const mercy = $<HTMLButtonElement>('#b-mercy');
      mercy.hidden = !k;
      if (k) mercy.textContent = `Wake at the stairs, on ${k.name}`;
      show('dead');
      return;
    }
    hud.show(false);
    total = { ...game.total };
    if (o === 'won') {
      store.set('save', null);
      table($('#won dl'), total, FLOORS.reduce((n, f) => n + f.secrets, 0), FLOORS.length * PER_FLOOR, [['Relics', `${c.player.relics.size} of ${RELICS.length}`], ['Difficulty', game.hard.name]]);
      sound.playAmbience(null);
      sound.playMusic('victory');
      show('won');
      return;
    }
    $('#clear h2').textContent = `${game.spec.name} is behind you`;
    table($('#clear dl'), c.stats, game.plan.secrets.length, game.deeds.length);
    drawMap($<HTMLCanvasElement>('#clear canvas'), parchment, icons, game.mapInfo(false));
    show('clear');
  };

  game.onRelic = (id) => hud.found(relicIcon(id), relic(id).name, relic(id).does);
  game.onBow = (id) => {
    const i = bowIcon(id);
    if (i) hud.found(i, bow(id).name, bow(id).does);
  };
  game.onCloak = (id) => {
    keepCloaks();
    const img = assets.tex2('goods').image as HTMLImageElement;
    const n = img.width / 3;
    const i = dye(img, n, n * 2, n, n, cloak(id).hex).all;
    i.className = 'relic';
    hud.found(i, `${cloak(id).name} cloak`, 'Yours for good. Change cloaks in the pause menu.');
  };
  input.onDevice = () => hud.labels(input);
  input.onStencil = () => hud.pick(input.stencil);
  hud.labels(input);

  /** Browsers hold sound back until the first click or key, and not all of them count a controller. */
  const wake = (): void => void sound.start().then(apply);
  const click = (id: string, f: () => void): void => $(id).addEventListener('click', () => {
    wake();
    f();
  });
  const begin = (d: Difficulty): void => {
    opts.hard = d.id;
    store.set('options', opts);
    game.hard = d;
    total = freshStats();
    void enter(0, freshCarry(d));
  };
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    const s = document.createElement('small');
    b.id = `b-${d.id}`;
    s.textContent = d.blurb;
    b.append(d.name, s);
    $('#grades').append(b);
    click(`#${b.id}`, () => begin(d));
  }
  click('#b-new', () => {
    show('choose');
    $(`#b-${difficulty(opts.hard).id}`).focus({ preventScroll: true });
  });
  click('#b-choose-back', () => show('title'));
  click('#b-continue', () => {
    const s = store.get<Save>('save');
    if (!s) return;
    // Games saved by an older version know nothing of relics and hidden rooms.
    total = { ...freshStats(), ...s.total };
    game.hard = difficulty(s.hard);
    void enter(s.floor, { ...freshCarry(), ...s.carry });
  });
  click('#b-how', () => show('how'));
  click('#b-back', () => show('title'));
  click('#b-resume', resume);
  click('#b-restart', () => void enter(game.floor, game.entry));
  click('#b-quit', title);
  const again = (): void => {
    const e = game.entry;
    void enter(game.floor, { ...e, hp: maxHp(new Set(e.relics)) + e.vigor, bolts: Math.max(game.hard.bolts, e.bolts), medkits: Math.max(game.hard.medkits, e.medkits) });
  };
  click('#b-retry', again);
  click('#b-mercy', () => {
    game.hard = kinder(game.hard) ?? game.hard;
    again();
  });
  click('#b-dead-quit', title);
  click('#b-next', () => {
    const c = game.ctx!.player.carry();
    void enter(game.floor + 1, { ...c, hp: Math.max(70, c.hp), bolts: Math.max(6, c.bolts) });
  });
  click('#b-again', title);
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => {
    if (!sound.awake) wake();
    note('');
  });

  let noted = 0;
  const note = (text: string, seconds = 6): void => {
    clearTimeout(noted);
    $('#note').classList.toggle('on', !!text);
    if (!text) return;
    $('#note').textContent = text;
    noted = window.setTimeout(() => note(''), seconds * 1000);
  };
  addEventListener('gamepadconnected', () => {
    if (Input.strange(pads())) note('Your browser can’t tell which button is which on this controller. Another browser might.', 9);
  });
  addEventListener('gamepaddisconnected', () => {
    if (input.device === 'pad' && game.running) pause();
  });

  /** Menus with a controller: up and down between the choices, left and right on a slider. */
  const menu = (): void => {
    const { pad } = input;
    const screen = document.querySelector<HTMLElement>('.screen.show');
    if (!screen || (!pad.step && !pad.hit.size)) return;
    const all = [...screen.querySelectorAll<HTMLElement>('button, input')].filter((e) => e.offsetParent);
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    const now = all[i];
    if (pad.step === 'up' || pad.step === 'down') all[i < 0 ? 0 : (i + (pad.step === 'up' ? -1 : 1) + all.length) % all.length].focus();
    else if (pad.step && now instanceof HTMLInputElement && now.type === 'range') {
      if (pad.step === 'left') now.stepDown(2);
      else now.stepUp(2);
      now.dispatchEvent(new Event('input'));
    }
    if (pad.hit.has('a')) (now ?? all[0]).click();
    else if (pad.hit.has('b') || (pad.hit.has('start') && screen.id === 'pause')) {
      const back = { pause: '#b-resume', how: '#b-back', choose: '#b-choose-back' }[screen.id];
      if (back) $(back).click();
    }
    if (pad.hit.size) {
      if (!sound.awake) wake();
      window.setTimeout(() => {
        if (!sound.awake) note('Your browser keeps the sound off until you click once, or press a key.', 8);
      }, 1200);
    }
  };

  addEventListener('resize', () => {
    post.resize();
    game.resize();
  });

  const timer = new THREE.Timer();
  timer.connect(document);
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const real = timer.getDelta();
    if (test) return;
    input.poll(pads(), Math.min(real, 1 / 20));
    if (!game.running) menu();
    else if (input.pad.hit.has('start')) pause();
    if (!game.ctx) return;
    if (game.running) {
      if (post.adapt(real)) game.resize();
      const shook = game.fx.shake;
      game.step(Math.min(real, 1 / 20));
      // Whatever shakes the view shakes your hands.
      const jolt = game.fx.shake - shook;
      if (jolt > 0.05) input.rumble(game.fx.shake * 0.9, game.fx.shake * 0.6, 90 + game.fx.shake * 220);
      game.render(real);
      if (!ARTIFACT && input.pressed('KeyP')) void photo();
      input.endFrame();
    }
  });

  if (test) Object.assign(window, { menu, pause, hud, game, input, enter, freshCarry, post, renderer, THREE, FLOORS, title, show, sound });
  title();
}

boot().catch((e: unknown) => {
  console.error(e);
  $('#loading p').textContent = 'The maze would not open. This game needs WebGL 2 and a recent browser.';
});
