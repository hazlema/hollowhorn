import type { Player } from '../actors/player';
import { url } from '../core/assets';
import type { Input } from '../core/input';
import { type Deed, DEEDS } from '../maze/deeds';
import { type BowId, bow, FOODS, type FoodId } from '../maze/loot';
import { type RelicId, relicCell } from '../maze/relics';
import { PAINTS, STENCILS } from '../world/paint';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** Stencil pictures tinted in every colour, cut from the same atlas the walls use. */
export function stencilIcons(atlas: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement[][] {
  const N = 96;
  const w = atlas.width / 4;
  const h = atlas.height / 3;
  return PAINTS.map((p) => STENCILS.map((s) => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.translate(N / 2, N / 2);
    g.rotate((s.turn * Math.PI) / 2);
    g.drawImage(atlas, s.c * w, s.r * h, w, h, -N / 2, -N / 2, N, N);
    const d = g.getImageData(0, 0, N, N);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i + 3] = d.data[i];
      d.data[i] = (p.hex >> 16) & 255;
      d.data[i + 1] = (p.hex >> 8) & 255;
      d.data[i + 2] = p.hex & 255;
    }
    g.putImageData(d, 0, 0);
    return c;
  }));
}

/** A picture cut from a sheet of nine. */
function cut(sheet: 'relics' | 'goods', c: number, r: number): HTMLElement {
  const i = document.createElement('i');
  i.className = 'relic';
  i.style.backgroundImage = `url(${url(`textures/${sheet}.webp`)})`;
  i.style.backgroundPosition = `${c * 50}% ${r * 50}%`;
  return i;
}

export const relicIcon = (id: RelicId): HTMLElement => cut('relics', relicCell(id).c, relicCell(id).r);
const goods = (n: number): HTMLElement => cut('goods', n % 3, Math.floor(n / 3));
/** The crossbow you start with has no picture. */
export const bowIcon = (id: BowId): HTMLElement | null => (bow(id).icon < 0 ? null : goods(bow(id).icon));

export class Hud {
  private readonly root = $('#hud');
  private readonly cross = $('#cross');
  private readonly arc = $('#cross .arc');
  private readonly mark = $('#cross .hit');
  private readonly dir = $('#hurtdir');
  private readonly promptEl = $('#prompt');
  private readonly voiceEl = $('#voice');
  private readonly toasts = $('#toasts');
  private readonly goalEl = $('#goal');
  private readonly compass = $<HTMLCanvasElement>('#compass').getContext('2d')!;
  private readonly life = $('.life');
  private readonly breath = $('.breath');
  private readonly boss = $('#boss');
  private readonly relics = $('#relics');
  private readonly foundEl = $('#found');
  private readonly deedsEl = $('#deeds');
  private readonly buffs = new Map<FoodId, HTMLElement>();
  private foundFor = 0;
  private readonly stencilEls: HTMLElement[] = [];
  private readonly swatches: HTMLElement[] = [];
  private readonly seen = new Map<string, number | string>();
  private voiceFor = 0;
  private color = -1;

  constructor(private readonly icons: HTMLCanvasElement[][]) {
    STENCILS.forEach((s, i) => {
      const d = document.createElement('div');
      d.title = s.name;
      const c = document.createElement('canvas');
      c.width = c.height = 96;
      const n = document.createElement('span');
      n.textContent = String(i + 1);
      d.append(c, n);
      $('#stencils').append(d);
      this.stencilEls.push(d);
    });
    for (const f of FOODS) {
      const d = document.createElement('div');
      d.append(goods(f.icon), document.createElement('b'));
      d.style.setProperty('--c', css(f.hex));
      d.title = f.name;
      d.hidden = true;
      $('#buffs').append(d);
      this.buffs.set(f.id, d);
    }
    for (const p of PAINTS) {
      const i = document.createElement('i');
      i.style.setProperty('--c', css(p.hex));
      $('#swatches').append(i);
      this.swatches.push(i);
    }
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }
  reset(): void {
    this.toasts.replaceChildren();
    this.voiceEl.classList.remove('on');
    this.voiceFor = 0;
    this.boss.hidden = true;
    this.foundEl.classList.remove('on');
    this.foundFor = 0;
    this.seen.clear();
  }

  goal(text: string): void {
    this.goalEl.textContent = text;
  }
  say(text: string, seconds: number): void {
    this.voiceEl.textContent = text;
    this.voiceEl.classList.add('on');
    this.voiceFor = seconds;
  }
  get speaking(): boolean {
    return this.voiceFor > 0;
  }
  toast(text: string): void {
    const d = document.createElement('div');
    d.textContent = text;
    this.toasts.append(d);
    while (this.toasts.childElementCount > 4) this.toasts.firstElementChild!.remove();
    window.setTimeout(() => d.remove(), 2400);
  }
  /** What there is to do here besides leaving. */
  deeds(list: readonly Deed[]): void {
    this.deedsEl.replaceChildren(...list.map((d) => {
      const [row, n, s] = [document.createElement('div'), document.createElement('span'), document.createElement('small')];
      row.className = d.done ? 'done' : '';
      n.textContent = d.need > 1 && !d.done ? ` ${d.have}/${d.need}` : '';
      s.textContent = d.done ? '' : DEEDS[d.id].gives;
      row.append(d.text, n, s);
      return row;
    }));
  }
  /** You picked up something rare: what it is, and what it does. */
  found(icon: HTMLElement, name: string, does: string): void {
    const text = document.createElement('div');
    const [h, p] = [document.createElement('h3'), document.createElement('p')];
    h.textContent = name;
    p.textContent = does;
    text.append(h, p);
    this.foundEl.replaceChildren(icon, text);
    this.foundEl.classList.add('on');
    this.foundFor = 6;
  }
  /** Name the keys or buttons for whatever you play with. */
  labels(input: Input): void {
    document.body.classList.toggle('pad', input.device === 'pad');
    for (const e of document.querySelectorAll<HTMLElement>('[data-key]')) e.textContent = input.label(e.dataset.key!);
    for (const e of document.querySelectorAll<HTMLElement>('[data-pad]')) e.textContent = input.button(e.dataset.pad!);
    this.pick(input.stencil);
  }
  /** The stencil a controller will stamp. */
  pick(n: number): void {
    this.stencilEls.forEach((e, i) => e.classList.toggle('pick', i === n));
  }
  prompt(html: string): void {
    if (html) this.promptEl.innerHTML = html;
    this.promptEl.classList.toggle('on', !!html);
  }
  hit(head: boolean, dead: boolean): void {
    this.mark.setAttribute('class', 'hit');
    void this.mark.getBoundingClientRect();
    this.mark.setAttribute('class', `hit on${dead ? ' kill' : head ? ' head' : ''}`);
  }
  stamped(i: number): void {
    const e = this.stencilEls[i];
    e.classList.remove('on');
    void e.offsetWidth;
    e.classList.add('on');
  }

  private changed(key: string, v: number | string): boolean {
    if (this.seen.get(key) === v) return false;
    this.seen.set(key, v);
    return true;
  }

  update(dt: number, p: Player, camYaw: number, foe: boolean, need: number, boss: { name: string; hp: number; max: number } | null, wind: number | null): void {
    if (this.voiceFor > 0 && (this.voiceFor -= dt) <= 0) this.voiceEl.classList.remove('on');
    if (this.foundFor > 0 && (this.foundFor -= dt) <= 0) this.foundEl.classList.remove('on');

    const hp = Math.ceil(p.hp);
    if (this.changed('hp', `${hp}/${p.maxHp}`)) {
      const t = `scaleX(${hp / p.maxHp})`;
      this.life.querySelector('b')!.style.transform = t;
      this.life.querySelector('i')!.style.transform = t;
      this.life.querySelector('span')!.textContent = String(hp);
      this.life.classList.toggle('low', hp > 0 && hp <= 30);
    }
    this.breath.querySelector('i')!.style.transform = `scaleX(${p.stamina / 100})`;
    this.breath.classList.toggle('spent', p.stamina < 22);

    for (const [k, v, low] of [['bolts', p.bolts, 3], ['medkit', p.medkits, 0], ['map', p.maps, 0]] as const) {
      const was = this.seen.get(k);
      if (!this.changed(k, v)) continue;
      const s = $(`#s-${k}`);
      s.querySelector('span')!.textContent = String(v);
      s.classList.toggle('none', v === 0);
      s.classList.toggle('low', k === 'bolts' && v <= low);
      s.title = k === 'bolts' ? `${v} of ${p.maxBolts}` : '';
      if (typeof was === 'number' && v > was) {
        s.classList.remove('bump');
        void s.offsetWidth;
        s.classList.add('bump');
      }
    }
    if (this.changed('keys', `${p.keys}/${need}`)) {
      const s = $('#s-key');
      s.querySelector('span')!.textContent = need > 1 ? `${p.keys}/${need}` : p.keys ? '1' : '';
      s.classList.toggle('none', p.keys === 0);
    }

    if (this.changed('relics', `${[...p.relics].join()} ${p.coin}`)) {
      this.relics.replaceChildren(...[...p.relics].map((id) => {
        const i = relicIcon(id);
        i.classList.toggle('spent', id === 'coin' && !p.coin);
        return i;
      }));
    }

    for (const f of FOODS) {
      const left = p.fed.get(f.id) ?? 0;
      const e = this.buffs.get(f.id)!;
      e.hidden = left <= 0;
      if (left > 0) (e.lastElementChild as HTMLElement).style.transform = `scaleX(${left / f.seconds})`;
    }
    if (this.changed('bow', p.bow.id)) $('#bow').replaceChildren(...[bowIcon(p.bow.id)].filter((i) => i !== null));

    if (p.color !== this.color) {
      this.color = p.color;
      this.swatches.forEach((s, i) => s.classList.toggle('on', i === p.color));
      this.stencilEls.forEach((e, i) => {
        const g = e.querySelector('canvas')!.getContext('2d')!;
        g.clearRect(0, 0, 96, 96);
        g.drawImage(this.icons[p.color][i], 0, 0);
      });
      this.cross.style.setProperty('--c', css(PAINTS[p.color].hex));
    }

    this.cross.classList.toggle('aim', p.aiming);
    this.cross.classList.toggle('foe', foe);
    this.cross.classList.toggle('paint', !foe && !p.aiming && p.canPaint);
    this.arc.style.strokeDashoffset = String(1 - p.loaded);
    this.cross.style.opacity = p.alive ? '1' : '0';

    this.dir.style.opacity = String(Math.min(1, p.pain * 1.3));
    if (p.pain > 0) this.dir.style.transform = `rotate(${camYaw - p.painFrom}rad)`;

    this.boss.hidden = !boss;
    if (boss && this.changed('boss', `${boss.name} ${Math.ceil(boss.hp)}`)) {
      const t = `scaleX(${Math.max(0, boss.hp / boss.max)})`;
      this.boss.querySelector('span')!.textContent = boss.name;
      this.boss.querySelector('b')!.style.transform = t;
      this.boss.querySelector('i')!.style.transform = t;
    }
    this.drawCompass(camYaw, wind);
  }

  private drawCompass(yaw: number, wind: number | null): void {
    const g = this.compass;
    const W = 840;
    g.clearRect(0, 0, W, 64);
    // Yaw 0 looks south, and yaw grows towards the east.
    const bearing = 180 - (yaw * 180) / Math.PI;
    const span = 130;
    const at = (deg: number): number => {
      const d = ((((deg - bearing) % 360) + 540) % 360) - 180;
      return W / 2 + (d / span) * W;
    };
    const fade = (x: number): number => Math.max(0, 1 - (Math.abs(x - W / 2) / (W / 2)) ** 2.2);
    g.textAlign = 'center';
    g.lineWidth = 2;
    for (let d = 0; d < 360; d += 15) {
      const x = at(d);
      const f = fade(x);
      if (f <= 0 || x < 0 || x > W) continue;
      if (d % 90 === 0) {
        g.fillStyle = `rgba(243, 232, 207, ${f})`;
        g.font = '40px "IM Fell English"';
        g.fillText('NESW'[d / 90], x, 46);
      } else {
        g.fillStyle = `rgba(200, 188, 160, ${f * 0.6})`;
        g.fillRect(x - 1, 24, 2, d % 45 === 0 ? 20 : 11);
      }
    }
    if (wind !== null) {
      const x = Math.max(14, Math.min(W - 14, at(180 - (wind * 180) / Math.PI)));
      g.fillStyle = '#ffd98c';
      g.shadowColor = '#ffb84a';
      g.shadowBlur = 16;
      g.beginPath();
      g.moveTo(x, 62);
      g.lineTo(x - 11, 50);
      g.lineTo(x + 11, 50);
      g.fill();
      g.shadowBlur = 0;
    }
  }
}
