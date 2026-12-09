// Povestea mare (v1.7), dupa viziunea stabilita cu proprietarul (docs/PREDARE.md 7.4):
// podul, satul care renaste prin proiecte, ferma (parcele, utilaje, animale), angajatii cu raportul de seara,
// magazinul „Bubu & Dudu” din oras, contractele cu camionul, targul, nunta la biserica din sat,
// anotimpurile, sarbatorile, evenimentele, prieteniile pe 5 trepte si albumele.
// Tot ce se schimba trece prin s.op (se trimite si partenerului si se salveaza).
import { Ads } from '../engine/ads';
import type { WorldScene } from './world';
import { type Furn } from '../world/map';
import * as Hol from './holidays';
import { FOREST_LOT_RECTS } from '../world/layout';
import { Sfx } from '../engine/sfx';
import { iso } from '../world/iso';
import { g } from '../game/gender';
import { VILLAGERS } from '../game/town';
import { RECIPES, hotMealKeys } from '../game/food';
import { ITEMS } from '../char/outfit';
import { BRIDGE_CHAPTER, VILLAGE_CHAPTER, FARM_CHAPTER, CITY_CHAPTER, SHOP_CHAPTER, WEDDING_CHAPTER, PRICE } from '../game/economy';
import { sawPrice, KEEP_WOOD } from '../minigames/sawmill';
import { CITY_BUILDINGS } from '../world/city';
import { catCount, catPick, CROPS, seedKey, WET_MIN } from '../world/garden';
import { $t } from '../i18n';

type S = WorldScene;
const st = (s: S, k: string) => s.w.stats[k] ?? 0;
const res = (s: S, k: string) => s.w.res?.[k] ?? 0;
const T = <X>(s: S, k: string, def: X): X => ((s.w.town ?? {}) as Record<string, unknown>)[k] as X ?? def;
const setT = (s: S, k: string, v: unknown) => s.op({ k: 'town', key: k, value: JSON.parse(JSON.stringify(v)) });
export const setStaff = (s: S, list: Staff[]) => setT(s, 'staff', list);
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function mulberry(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const fx = (s: S, gx: number, gy: number, text: string, col = '#2ec4b6') => { const p = iso(gx, gy, 90); s.fx.text(p.x, p.y, text, col, 1); };
/** iei din inventar cheile date (in ordine), cat ai, pana la n; intoarce cate ai luat */
function take(s: S, keys: string[], n: number) { let left = n; for (const k of keys) { const h = Math.min(left, res(s, k)); if (h > 0) { s.op({ k: 'res', res: k, delta: -h }); left -= h; } if (!left) break; } return n - left; }
const VEG = ['carrot', 'potato', 'tomato', 'cabbage', 'strawberry', 'veg'];
const FLOWERS = ['flower', 'tulip', 'rose', 'sunflower'];

// ====================================================================== ANOTIMPURILE, SARBATORILE, EVENIMENTELE
/** 4 anotimpuri a cate 7 zile: un an de joc = 28 de zile */
export const SEASONS = [
  { id: 'spring', name: $t('Primăvara'), icon: '🌸' }, { id: 'summer', name: $t('Vara'), icon: '☀️' },
  { id: 'autumn', name: $t('Toamna'), icon: '🍂' }, { id: 'winter', name: $t('Iarna'), icon: '❄️' },
] as const;
export const seasonOf = (day: number) => SEASONS[Math.floor(((day - 1) % 28 + 28) % 28 / 7)];
export const dayOfSeason = (day: number) => (((day - 1) % 7) + 7) % 7 + 1;
/** cat de repede cresc plantele in anotimpul asta */
export const seasonGrowth = (day: number) => ({ spring: 1.15, summer: 1, autumn: 0.8, winter: 0.35 })[seasonOf(day).id];
export interface DayEvent { id: string; icon: string; name: string; text: string }
/** ce se intampla azi (la fel pe ambele telefoane: depinde doar de zi) */
/**
 * Evenimentele zilei. stats = lumea voastra: unele evenimente vin din ce ati facut voi (1.12.0: nunta Inei e la 3 zile
 * dupa nunta voastra, pentru ca Ina a prins buchetul; inainte era mereu primavara si se intampla inaintea nuntii voastre).
 */
export function eventsOf(day: number, stats: Record<string, number> = {}): DayEvent[] {
  const se = seasonOf(day).id, d = dayOfSeason(day), out: DayEvent[] = [];
  if (se === 'spring' && d === 1) out.push({ id: 'martisor', icon: '🌸', name: $t('Mărțișorul'), text: $t('Faceți-vă câte un mărțișor (masa din curte): îl purtați toată primăvara') });
  if (se === 'spring' && d === 5) out.push({ id: 'paste', icon: '🥚', name: $t('Paștele'), text: $t('Vopsiți ouăle și le ciocniți (masa din curte); cozonac de la vecini') });
  if (stats.inaWedDay && day === stats.inaWedDay) out.push({ id: 'villwed', icon: '💒', name: $t('Nunta Inei'), text: $t('Ina a prins buchetul vostru… și se mărită cu Rex! De la 11:00 la biserica din sat, apoi hora în piață') });
  if (se === 'summer' && d === 2) out.push({ id: 'bdaybubu', icon: '🎂', name: $t('Ziua lui Bubu'), text: $t('Petrecere surpriză în piața satului, la 18:00 🤫') });
  if (se === 'summer' && d === 4) out.push({ id: 'grandparents', icon: '👵', name: $t('Vizita bunicilor'), text: $t('Bunicii vin la voi (10:00 – 20:00): gătiți-le ceva bun') });
  if (se === 'summer' && d === 6) out.push({ id: 'swim', icon: '🏊', name: $t('Zi de lac'), text: $t('Concurs de pescuit cu premii și picnic, la lac (8:00 – 19:00)') });
  if (se === 'autumn' && d === 3) out.push({ id: 'storm', icon: '⛈️', name: $t('Furtuna'), text: $t('Furtuna a stricat acoperișul: Dudu îl repară cu lemne și scânduri') });
  if (se === 'autumn' && d === 5) out.push({ id: 'bdaydudu', icon: '🎂', name: $t('Ziua lui Dudu'), text: $t('Petrecere surpriză în piața satului, la 18:00 🤫') });
  if (se === 'winter' && d === 3) out.push({ id: 'craciun', icon: '🎄', name: $t('Crăciunul'), text: $t('Cadourile de sub bradul din piață; seara vin colindătorii') });
  if (se === 'winter' && d === 5) out.push({ id: 'dragobete', icon: '💞', name: $t('Dragobetele'), text: $t('Culegeți ghiocei din pădure și dați-i la masa din curte') });
  if (se === 'winter' && d === 7) out.push({ id: 'revelion', icon: '🎆', name: $t('Revelionul'), text: $t('Petrecere în piață de la 21:00, artificii lansate de voi') });
  if (day % 28 === 14) out.push({ id: 'fairday', icon: '🎪', name: $t('Târgul lunar'), text: $t('Piața plătește mai bine; negustorul ambulant e în piață') });
  return out;
}
export const hasEvent = (s: S, id: string) => eventsOf(s.w.day, s.w.stats).some(e => e.id === id);
/** furtuna de toamna (ziua evenimentului): 1 = in toi (pana la 12), apoi se domoleste spre seara (0,3); 0 = nu e furtuna */
export const stormLevel = (s: S) => { if (!hasEvent(s, 'storm')) return 0; const h = s.w.minutes / 60; return h < 12 ? 1 : Math.max(0.3, 1 - (h - 12) / 6 * 0.7); };

// ====================================================================== PODUL (Capitolul 3)
const BRIDGE_NEED: { key: string; res: string[]; n: number; label: string; icon: string }[] = [
  { key: 'wood', res: ['wood'], n: 20, label: $t('lemne'), icon: '🪵' },
  { key: 'plank', res: ['plank'], n: 6, label: $t('scânduri'), icon: '📏' },
  { key: 'stone', res: ['stone'], n: 12, label: $t('pietre'), icon: '🪨' },
  { key: 'meal', res: ['meals'], n: 3, label: $t('porții de mâncare caldă'), icon: '🍲' },
  { key: 'money', res: [], n: 150, label: $t('lei pentru meșteri'), icon: '💰' },
];
/** la „mancare calda” merge si ce ati gatit voi (ciorba, sarmale...), nu doar mancarea gata cumparata */
const bridgeKeys = (s: S, b: { key: string; res: string[] }) => b.key === 'meal' ? hotMealKeys(s.w.res ?? {}) : b.res;
export function openBridge(s: S) {
  if (s.bridgeFixed()) { s.hud.toast($t('🌉 Podul Mare e reparat: drumul spre sat e deschis')); return; }
  if (s.chapter < BRIDGE_CHAPTER) { s.hud.toast($t('🌉 Podul Mare e rupt. Îl reparați în Capitolul 3 (după pădure)')); return; }
  const rows = BRIDGE_NEED.map(b => { const have = st(s, 'bridge-' + b.key), left = Math.max(0, b.n - have), mine = b.key === 'money' ? (s.w.money ?? 0) : bridgeKeys(s, b).reduce((a, k) => a + res(s, k), 0) - (b.key === 'wood' ? 5 : 0);
    return `<li class="${left ? '' : 'done'}"><b>${b.icon} ${have}/${b.n} ${b.label}</b><small>${left ? $t('ai {0}{1}', Math.max(0, mine), b.key === 'wood' ? $t(' (5 rămân pentru sobă)') : '') : $t('✔ gata')}</small>${left ? `<button data-give="${b.key}" ${mine > 0 ? '' : 'disabled'}>${$t('Dă {0}', Math.min(left, Math.max(0, mine)))}</button>` : ''}</li>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('🌉 Podul Mare')}</h3><p class="sub">${$t('Meșterii din sat (Nea Gogu și Rex) repară podul. Aduceți ce le trebuie: când e tot, se apucă de treabă.')}</p><ul class="goals give">${rows}</ul>`);
  m.querySelectorAll('[data-give]').forEach(b => b.addEventListener('click', () => { giveBridge(s, (b as HTMLElement).dataset.give!); openBridge(s); }));
}
function giveBridge(s: S, key: string) {
  const b = BRIDGE_NEED.find(x => x.key === key)!; const left = b.n - st(s, 'bridge-' + key); if (left <= 0) return;
  let n = 0;
  if (key === 'money') { n = Math.min(left, s.w.money ?? 0); if (n) s.op({ k: 'money', delta: -n }); }
  else if (key === 'wood') { n = Math.min(left, Math.max(0, res(s, 'wood') - 5)); if (n) s.op({ k: 'res', res: 'wood', delta: -n }); }
  else n = take(s, bridgeKeys(s, b), left);
  if (!n) { Sfx.play('bad'); return; }
  s.op({ k: 'stat', key: 'bridge-' + key, delta: n });
  Sfx.play(key === 'money' ? 'coin' : 'wood_drop'); s.me.actor.play(key === 'money' ? 'wave' : 'act_carry');
  s.log($t('{0} a dus {1} {2} la Podul Mare {3}', s.me.actor.spec.name, n, b.label, b.icon));
  if (BRIDGE_NEED.every(x => st(s, 'bridge-' + x.key) >= x.n)) setTimeout(() => { s.hud.closeModal(); s.playScene('bridge', true); }, 300);
}
/** finalul podului (dupa animatie): podul e reparat */
export function bridgeDone(s: S) { if (st(s, 'bridgeFixed') > 0) return; s.op({ k: 'stat', key: 'bridgeFixed', delta: 1 }); s.log($t('Meșterii au reparat Podul Mare! Drumul spre sat e deschis 🌉🎉')); }

// ====================================================================== SATUL RENASTE (Capitolul 4): proiectele de la Primarie
export interface Project { id: string; name: string; icon: string; text: string; cost: { money: number } & Record<string, number>; opens: string[] }
export const PROJECTS: Project[] = [
  { id: 'bakery', name: $t('Brutăria'), icon: '🍞', text: $t('Brutarul se întoarce: pâine caldă și slujbă de dimineață'), cost: { money: 120, wood: 10, flour: 6 }, opens: ['v-bakery'] },
  { id: 'market', name: $t('Piața'), icon: '💱', text: $t('Tarabele din piață se deschid: vindeți recoltele'), cost: { money: 100, veg: 12 }, opens: ['v-market'] },
  { id: 'school', name: $t('Școala'), icon: '🏫', text: $t('Copiii se întorc în sat: lecții și o învățătoare nouă'), cost: { money: 200, plank: 10 }, opens: ['v-school'] },
  { id: 'park', name: $t('Parcul'), icon: '🎡', text: $t('Roata mare și călușeii pornesc din nou'), cost: { money: 250, flower: 10, wood: 10 }, opens: ['v-ferris', 'v-carousel'] },
  { id: 'lights', name: $t('Iluminatul'), icon: '💡', text: $t('Felinare aprinse pe ulițe: satul e frumos și noaptea'), cost: { money: 150, plank: 8, stone: 10 }, opens: [] },
  { id: 'road', name: $t('Drumul pietruit'), icon: '🛤️', text: $t('Ulițele pietruite aduc negustori și o familie nouă'), cost: { money: 180, stone: 25 }, opens: [] },
];
const RES_KEYS: Record<string, string[]> = { veg: VEG, flower: FLOWERS };
const RES_LABEL: Record<string, string> = { wood: $t('🪵 lemne'), flour: $t('🥡 făină'), veg: $t('🥕 legume'), plank: $t('📏 scânduri'), flower: $t('🌸 flori'), stone: $t('🪨 pietre'), money: '💰 lei' };
export const projectDone = (s: S, id: string) => st(s, 'proj-' + id) > 0;
/** cladirea din sat e inca inchisa (proiectul ei nu e facut)? */
export function villageClosed(s: S, id: string) { const p = PROJECTS.find(x => x.opens.includes(id)); return p && !projectDone(s, p.id) ? p : null; }
export function openProjects(s: S) {
  const list = PROJECTS.map(p => {
    const done = projectDone(s, p.id);
    const need = Object.entries(p.cost).map(([k, n]) => { const have = st(s, `pj-${p.id}-${k}`); return `<span class="${have >= n ? 'ok' : ''}">${RES_LABEL[k] ?? k} ${Math.min(have, n)}/${n}</span>`; }).join(' · ');
    return `<li class="${done ? 'done' : ''}"><b>${done ? '✅' : p.icon} ${p.name}</b><small>${p.text}</small><small class="need">${done ? $t('Gata: satul a prins viață aici') : need}</small>${done ? '' : `<button data-pj="${p.id}">${$t('Contribuie')}</button>`}</li>`;
  }).join('');
  const m = s.hud.modal(`<h3>${$t('📋 Proiectele satului')}</h3><p class="sub">${$t('Satul e pe moarte: îl readuceți la viață. Contribuiți amândoi cu ce aveți; după fiecare proiect se mută săteni noi. ({0}/{1} gata)', st(s, 'projectsDone'), PROJECTS.length)}</p><ul class="goals give">${list}</ul>`);
  m.querySelectorAll('[data-pj]').forEach(b => b.addEventListener('click', () => { contribute(s, (b as HTMLElement).dataset.pj!); openProjects(s); }));
}
function contribute(s: S, id: string) {
  if (s.chapter < VILLAGE_CHAPTER) { s.hud.toast($t('📋 Proiectele încep în Capitolul 4 · Satul renaște')); return; }
  const p = PROJECTS.find(x => x.id === id)!; let gave = 0;
  for (const [k, n] of Object.entries(p.cost)) {
    const key = `pj-${p.id}-${k}`, left = n - st(s, key); if (left <= 0) continue;
    let d = 0;
    if (k === 'money') { d = Math.min(left, s.w.money ?? 0); if (d) s.op({ k: 'money', delta: -d }); }
    else if (k === 'wood') { d = Math.min(left, Math.max(0, res(s, 'wood') - 5)); if (d) s.op({ k: 'res', res: 'wood', delta: -d }); }
    else d = take(s, RES_KEYS[k] ?? [k], left);
    if (d) { s.op({ k: 'stat', key, delta: d }); gave += d; }
  }
  if (!gave) { s.hud.toast($t('N-ai nimic din ce trebuie acum 🙂 (lemnele: 5 rămân pentru sobă)')); Sfx.play('bad'); return; }
  Sfx.play('coin');
  if (Object.entries(p.cost).every(([k, n]) => st(s, `pj-${p.id}-${k}`) >= n)) finishProject(s, p);
  else s.hud.toast($t('{0} Ai contribuit la {1}. Mai lipsesc câteva lucruri', p.icon, p.name));
}
const NEW_FAMILIES = [$t('familia Ionescu'), $t('doamna învățătoare Maria'), $t('brutarul Vasilică'), $t('familia Moldovan'), $t('tânărul Andrei, întors de la oraș'), $t('familia Pop cu trei copii')];
function finishProject(s: S, p: Project) {
  s.op({ k: 'stat', key: 'proj-' + p.id, delta: 1 }); s.op({ k: 'stat', key: 'projectsDone', delta: 1 });
  const fam = NEW_FAMILIES[(st(s, 'projectsDone') - 1) % NEW_FAMILIES.length];
  s.log($t('Satul renaște: {0} {1}! S-a mutat în sat {2} 🏡', p.icon, p.name, fam));
  s.hud.closeModal(); s.hud.toast($t('🎉 {0} {1}! {2}. S-a mutat în sat {3}', p.icon, p.name, p.text, fam));
  Sfx.play('victory'); Sfx.play('applause', { delay: 0.4, vol: 0.6 }); s.me.actor.play('dance_hop'); s.partner.actor.play('dance_hop');
  s.syncPlaced();
}
/** casele parasite din sat (se repara cate doua dupa fiecare proiect) */
export function abandonedHouses(s: S): Set<string> {
  const ids = ['vh-103--1', 'vh-107--1', 'vh-111--1', 'vh-115--1', 'vh-143--1', 'vh-144-35', 'vh-132-42', 'vh-132-46', 'vh-103-42'];
  const fixed = s.chapter < VILLAGE_CHAPTER && !s.bridgeFixed() ? 0 : st(s, 'projectsDone') * 2 + (s.chapter > VILLAGE_CHAPTER ? 99 : 0);
  return new Set(ids.slice(Math.min(ids.length, fixed)));
}

// ====================================================================== FERMA (Capitolul 5)
export interface Parcel { owned?: boolean; stage: 'wild' | 'plowed' | 'sown' | 'ripe'; crop?: string; prog: number; wet: number }
export const PARCELS = [
  { id: 'parcel-1', name: $t('Parcela de lângă drum'), price: 300, x0: 3, y0: 29, x1: 15, y1: 35 },
  { id: 'parcel-2', name: $t('Parcela cu porumb'), price: 400, x0: 17, y0: 29, x1: 27, y1: 35 },
  { id: 'parcel-3', name: $t('Parcela de lângă moară'), price: 500, x0: 30, y0: 29, x1: 42, y1: 34 },
  { id: 'parcel-4', name: $t('Parcela din vest'), price: 450, x0: -11, y0: 29, x1: -2, y1: 34 },
];
export const FIELD_CROPS: Record<string, { name: string; icon: string; res: string; yieldPer: number; price: number }> = {
  wheat: { name: $t('Grâu'), icon: '🌾', res: 'grain', yieldPer: 2.5, price: 3 },
  corn: { name: $t('Porumb'), icon: '🌽', res: 'corn', yieldPer: 2, price: 4 },
  sunflower: { name: $t('Floarea-soarelui'), icon: '🌻', res: 'sunseed', yieldPer: 1.6, price: 5 },
};
export const MACHINES: Record<string, { name: string; icon: string; price: number; op: string }> = {
  plow: { name: $t('Plugul'), icon: '🚜', price: 350, op: 'Ară' },
  seeder: { name: $t('Semănătoarea'), icon: '🌱', price: 450, op: 'Seamănă' },
  tanker: { name: $t('Cisterna cu apă'), icon: '💧', price: 300, op: 'Udă' },
  combine: { name: $t('Combina'), icon: '🌾', price: 900, op: 'Recoltează' },
};
export const parcelsOf = (s: S): Record<string, Parcel> => T(s, 'parcels', {} as Record<string, Parcel>);
export const hasMachine = (s: S, m: string) => st(s, 'mach-' + m) > 0;
export function openParcel(s: S, id: string) {
  const P = PARCELS.find(p => p.id === id)!; const all = parcelsOf(s), p = all[id];
  if (s.chapter < FARM_CHAPTER) { s.hud.toast($t('🌾 Câmpul vecinilor. Parcelele se vând în Capitolul 5 · Ferma')); return; }
  if (!p?.owned) {
    s.choice(`🟫 ${P.name}`, $t('O parcelă de câmp de {0} de dale, a voastră pentru totdeauna. Preț: {1} lei.', (P.x1 - P.x0) * (P.y1 - P.y0), P.price), [
      ['🟫', $t('Cumpără ({0} lei)', P.price), () => { if ((s.w.money ?? 0) < P.price) { s.hud.toast($t('Nu aveți destui bani')); Sfx.play('bad'); return; }
        s.op({ k: 'money', delta: -P.price }); all[id] = { owned: true, stage: 'wild', prog: 0, wet: 0 }; setT(s, 'parcels', all); s.op({ k: 'stat', key: 'parcels', delta: 1 });
        s.log($t('Ați cumpărat {0} 🟫', P.name.toLowerCase())); Sfx.play('good'); s.hud.toast($t('🟫 Parcela e a voastră! Ară-o cu plugul (laptopul → Utilaje)')); }],
      ['✖', $t('Nu acum'), () => {}]]);
    return;
  }
  const next = p.stage === 'wild' ? 'plow' : p.stage === 'plowed' ? 'seeder' : p.stage === 'sown' ? 'tanker' : 'combine';
  const info = p.stage === 'wild' ? $t('Pământul e tare, cu buruieni: trebuie arat.') : p.stage === 'plowed' ? $t('Arat frumos: alege ce semeni.') : p.stage === 'sown' ? $t('Crește {0}: {1}%{2}', FIELD_CROPS[p.crop!].name.toLowerCase(), Math.round(p.prog * 100), p.wet > s.w.gameMin! ? $t(' · udat 💧') : $t(' · udă-l ca să crească mai repede')) : $t('{0} E copt! Recoltează cu combina.', FIELD_CROPS[p.crop!].icon);
  const opts: [string, string, () => void][] = [];
  const need = (m: string) => hasMachine(s, m) ? '' : $t(' (n-aveți {0})', MACHINES[m].name.toLowerCase());
  if (p.stage === 'plowed') for (const [c, d] of Object.entries(FIELD_CROPS)) opts.push([d.icon, $t('Seamănă {0}{1}', d.name.toLowerCase(), need('seeder')), () => fieldWork(s, id, 'seeder', c)]);
  else if (p.stage === 'sown') opts.push(['💧', $t('Udă cu cisterna{0}', need('tanker')), () => fieldWork(s, id, 'tanker')]);
  else opts.push([MACHINES[next].icon, $t('{0} cu {1}{2}', MACHINES[next].op, MACHINES[next].name.toLowerCase(), need(next)), () => fieldWork(s, id, next)]);
  opts.push(['✖', $t('Gata'), () => {}]);
  s.choice(`🟫 ${P.name}`, info, opts);
}
/** lucrul pe camp: tractorul cu utilajul merge singur pe randuri (semi-automat) */
function fieldWork(s: S, id: string, mach: string, crop?: string) {
  if (!hasMachine(s, mach)) { s.hud.toast($t('{0} Vă trebuie {1}: laptopul din casă → Utilaje', MACHINES[mach].icon, MACHINES[mach].name.toLowerCase())); Sfx.play('bad'); return; }
  if (s.ride) return;
  const P = PARCELS.find(p => p.id === id)!;
  s.startFieldRide(P, mach, () => fieldDone(s, id, mach, crop));
}
function fieldDone(s: S, id: string, mach: string, crop?: string) {
  const all = parcelsOf(s), p = all[id]; if (!p) return;
  const P = PARCELS.find(x => x.id === id)!, area = (P.x1 - P.x0) * (P.y1 - P.y0);
  if (mach === 'plow') { p.stage = 'plowed'; s.op({ k: 'stat', key: 'fieldPlowed', delta: 1 }); s.hud.toast($t('🚜 Parcela e arată! Acum semănătoarea')); }
  else if (mach === 'seeder') { p.stage = 'sown'; p.crop = crop ?? 'wheat'; p.prog = 0; s.op({ k: 'stat', key: 'fieldSown', delta: 1 }); s.hud.toast($t('🌱 Ai semănat {0}. Udă-l cu cisterna ca să crească repede', FIELD_CROPS[p.crop].name.toLowerCase())); }
  else if (mach === 'tanker') { p.wet = (s.w.gameMin ?? 0) + 24 * 60; s.op({ k: 'stat', key: 'fieldWatered', delta: 1 }); s.hud.toast($t('💧 Câmpul e udat pentru o zi întreagă')); }
  else if (mach === 'combine') {
    const c = FIELD_CROPS[p.crop ?? 'wheat'], n = Math.round(area * c.yieldPer / 4);
    s.op({ k: 'res', res: c.res, delta: n }); s.op({ k: 'stat', key: 'fieldHarvested', delta: 1 }); s.op({ k: 'stat', key: 'harvest-' + (p.crop ?? 'wheat'), delta: n });
    p.stage = 'wild'; p.crop = undefined; p.prog = 0; p.wet = 0;
    s.hud.toast($t('{0} Recoltă: +{1} {2}! Le vindeți angro la moara de lângă câmpuri sau le măcinați acolo în făină / mălai', c.icon, n, c.name.toLowerCase()));
    s.log($t('{0} a recoltat {1} {2} cu combina 🌾', s.me.actor.spec.name, n, c.name.toLowerCase())); Sfx.play('victory');
  }
  all[id] = p; setT(s, 'parcels', all); s.syncPlaced();
}
/** cresterea culturilor de pe parcele (la fiecare minut de joc, pe telefonul gazda) */
function growFields(s: S, minutes: number) {
  const all = parcelsOf(s); let ch = false;
  for (const p of Object.values(all)) if (p.owned && p.stage === 'sown') {
    const wet = p.wet > (s.w.gameMin ?? 0);
    // copt in ~2 zile de joc fara apa, ~1 zi cu apa; iarna mult mai incet
    const before = p.prog; p.prog = Math.min(1, p.prog + minutes / (wet ? 1440 : 2880) * seasonGrowth(s.w.day));
    if (p.prog >= 1 && before < 1) { p.stage = 'ripe'; ch = true; s.hud.toast($t('🌾 Un câmp e copt! Recoltează-l cu combina')); }
    if (Math.floor(p.prog * 4) !== Math.floor(before * 4)) ch = true;
  }
  if (ch) { setT(s, 'parcels', all); s.syncPlaced(); }
}

// --- moara de langa campuri (1.9.9): cerealele se vand angro (oricat, pe loc) sau se macina in faina / malai
export const MILL_PRICE: Record<string, number> = { grain: 5, corn: 6, sunseed: 8 };
export const MILL_GRIND: { from: string; to: string; label: string; icon: string }[] = [
  { from: 'grain', to: 'flour', label: $t('făină'), icon: '🥡' },
  { from: 'corn', to: 'cornmeal', label: $t('mălai'), icon: '🌽' },
];
const GRAIN_NAME: Record<string, string> = { grain: $t('grâu'), corn: $t('porumb'), sunseed: $t('semințe de floarea-soarelui') };
const GRAIN_ICON: Record<string, string> = { grain: '🌾', corn: '🌽', sunseed: '🌻' };
export function openMill(s: S) {
  if (s.chapter < FARM_CHAPTER) { s.hud.toast($t('🌾 Moara satului: cumpără cereale de la cine are câmp (din Capitolul 5 · Ferma)')); return; }
  const sell = Object.entries(MILL_PRICE).map(([k, p]) => { const n = res(s, k); return `<button data-sell="${k}" class="${n ? '' : 'poor'}"><span>${GRAIN_ICON[k]}</span><b>${$t('Vinde tot {0}', GRAIN_NAME[k])}</b><small>${n ? $t('ai {0} · {1} lei bucata = {2} lei', n, p, n * p) : $t('n-ai · {0} lei bucata', p)}</small></button>`; }).join('');
  const grind = MILL_GRIND.map(g => { const n = res(s, g.from); return `<button data-grind="${g.from}" class="${n ? '' : 'poor'}"><span>${g.icon}</span><b>${$t('Macină {0} → {1}', GRAIN_NAME[g.from], g.label)}</b><small>${n ? $t('ai {0} {1} → {2} {3} (gratis)', n, GRAIN_NAME[g.from], n, g.label) : $t('n-ai {0}', GRAIN_NAME[g.from])}</small></button>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('🌾 Moara satului')}</h3><p class="sub">${$t('Morarul cumpără angro tot ce aduceți de pe câmp, fără limită, și plătește pe loc. Sau vă macină grâul în făină și porumbul în mălai (1 la 1), ca să nu le mai cumpărați: făina merge la clătite, pizza, plăcinte și la tarabă (dulciuri), mălaiul la mămăligă.')}</p><h4>${$t('Vinde angro')}</h4><div class="shop">${sell}</div><h4>${$t('Macină')}</h4><div class="shop">${grind}</div>`);
  m.querySelectorAll('[data-sell]').forEach(b => b.addEventListener('click', () => {
    const k = (b as HTMLElement).dataset.sell!, n = res(s, k); if (!n) { Sfx.play('bad'); s.hud.toast($t('N-ai {0}: îl recoltezi de pe parcele cu combina', GRAIN_NAME[k])); return; }
    const lei = n * MILL_PRICE[k]; s.op({ k: 'res', res: k, delta: -n }); s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'millSold', delta: n });
    Sfx.play('coin'); brief(s.me, 'act_carry'); s.hud.toast($t('🌾 Ai vândut {0} {1} la moară: +{2} lei', n, GRAIN_NAME[k], lei)); s.log($t('{0} a vândut {1} {2} la moară: +{3} lei 🌾', s.me.actor.spec.name, n, GRAIN_NAME[k], lei)); openMill(s);
  }));
  m.querySelectorAll('[data-grind]').forEach(b => b.addEventListener('click', () => {
    const g = MILL_GRIND.find(x => x.from === (b as HTMLElement).dataset.grind)!, n = res(s, g.from); if (!n) { Sfx.play('bad'); s.hud.toast($t('N-ai {0} de măcinat', GRAIN_NAME[g.from])); return; }
    s.op({ k: 'res', res: g.from, delta: -n }); s.op({ k: 'res', res: g.to, delta: n }); s.op({ k: 'stat', key: 'milled', delta: n });
    Sfx.play('leaves', { vol: 0.5, rate: 0.7 }); Sfx.play('good', { delay: 0.5, vol: 0.6 }); brief(s.me, 'act_carry'); s.hud.toast($t('{0} Morarul ți-a măcinat {1} {2}: +{3} {4}', g.icon, n, GRAIN_NAME[g.from], n, g.label)); s.log($t('{0} a măcinat {1} {2} în {3} la moară {4}', s.me.actor.spec.name, n, GRAIN_NAME[g.from], g.label, g.icon)); openMill(s);
  }));
}

// --- animalele (Bubu): gaini, vaca, oi, stupi
export const ANIMALS: Record<string, { name: string; icon: string; price: number; max: number; stat: string; product: string; prodLabel: string; every: number; per: number }> = {
  hens: { name: $t('Găini (coteț)'), icon: '🐔', price: 120, max: Infinity, stat: 'hens', product: 'egg', prodLabel: $t('ouă'), every: 1, per: 1 },
  cows: { name: $t('Văcuță'), icon: '🐄', price: 600, max: Infinity, stat: 'cows', product: 'milk', prodLabel: $t('lapte'), every: 1, per: 2 },
  sheep: { name: $t('Oi'), icon: '🐑', price: 250, max: Infinity, stat: 'sheep', product: 'wool', prodLabel: $t('lână'), every: 3, per: 2 },
  hives: { name: $t('Stup de albine'), icon: '🐝', price: 200, max: Infinity, stat: 'hives', product: 'honey', prodLabel: $t('miere'), every: 2, per: 2 },
};
export function openFarmGate(s: S) {
  if (s.chapter < FARM_CHAPTER) { s.hud.toast($t('🐔 Ferma voastră începe în Capitolul 5')); return; }
  const rows = Object.entries(ANIMALS).map(([k, a]) => { const n = st(s, a.stat); return `<button data-buy="${k}" class="${(s.w.money ?? 0) < a.price ? 'poor' : ''}"><span>${a.icon}</span><b>${a.name}</b><small>${$t('{0} · 💰 {1} lei · {2} {3} la {4}{5}', n ? $t('aveți {0}', n) : $t('niciunul'), a.price, a.per, a.prodLabel, a.every === 1 ? $t('zi') : $t('{0} zile', a.every), k === 'hens' ? $t(' de fiecare') : '')}</small></button>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('🐔 Ferma voastră')}</h3><p class="sub">${$t('Animalele dau produse în fiecare zi: le strângeți voi (sau îngrijitorul angajat). Luați câte vreți: fiecare animal în plus dă mai mult. Produsele merg în rețete, pe tarabă, la magazinul din oraș și la contracte.')}</p><div class="shop">${rows}</div>`);
  m.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => {
    const k = (b as HTMLElement).dataset.buy!, a = ANIMALS[k];
    if (st(s, a.stat) >= a.max) { s.hud.toast($t('Aveți destule 🙂')); return; }
    if ((s.w.money ?? 0) < a.price) { s.hud.toast($t('Nu aveți destui bani')); Sfx.play('bad'); return; }
    s.op({ k: 'money', delta: -a.price }); s.op({ k: 'stat', key: a.stat, delta: 1 }); Sfx.play(k === 'hens' ? 'chicken' : k === 'cows' ? 'pig' : k === 'sheep' ? 'sheep' : 'good');
    s.log($t('Ați luat {0} la fermă {1}', a.name.toLowerCase(), a.icon)); s.syncPlaced(); openFarmGate(s);
  }));
}
/** cat e gata de strans la un animal azi */
/** cate produse sunt gata: toate, daca a trecut perioada; altfel doar de la animalele cumparate dupa ultimul strans
 *  (1.14.2: inainte, dupa ce mulgeai, vaca abia cumparata nu dadea nimic pana a doua zi: „Ai strâns deja”) */
export function ready(s: S, k: string) {
  const a = ANIMALS[k], n = st(s, a.stat); if (!n) return 0;
  const last = st(s, 'got-' + k); if (s.w.day - last >= a.every) return n * a.per;
  const done = st(s, 'gotN-' + k) || n; // salvarile vechi n-au gotN: le socotim stranse pe toate
  return Math.max(0, n - done) * a.per;
}
/** strange produsele unui animal; pawn = null: le strange angajatul (fara animatia voastra) */
/** o animatie de lucru scurta (mulsul, culesul, caratul): animatiile act_ se repeta la nesfarsit, asa ca dupa cateva
 *  secunde personajul revine la normal (inainte ramanea „inghetat” mulgand pana pleca) */
function brief(pawn: S['me'], id: string, sec = 2.6) {
  pawn.actor.play(id);
  setTimeout(() => { if (pawn.actor.anim.id === id && !pawn.activity) pawn.actor.stop(); }, sec * 1000);
}
export function collect(s: S, k: string, pawn: S['me'] | null = s.me) {
  const a = ANIMALS[k], n = ready(s, k);
  if (!n) { if (pawn === s.me) s.hud.toast($t('{0} Ai strâns deja. Revino {1}', a.icon, a.every === 1 ? $t('mâine') : $t('peste {0} zile', a.every))); return; }
  s.op({ k: 'res', res: a.product, delta: n }); s.op({ k: 'stat', key: 'got-' + k, delta: s.w.day - st(s, 'got-' + k) });
  s.op({ k: 'stat', key: 'gotN-' + k, delta: st(s, a.stat) - st(s, 'gotN-' + k) }); // de la cate animale s-a strans in perioada asta
  const statKey = { egg: 'eggsCollected', milk: 'milkCollected', wool: 'woolCollected', honey: 'honeyCollected' }[a.product]!;
  s.op({ k: 'stat', key: statKey, delta: n });
  if (!pawn) return;
  s.op({ k: 'need', who: pawn.id, need: 'fun', delta: 4 });
  brief(pawn, k === 'cows' ? 'act_milk' : 'act_collect'); Sfx.play(k === 'hens' ? 'chicken' : k === 'cows' ? 'pour' : k === 'sheep' ? 'sheep' : 'bubble', { vol: 0.8 });
  if (pawn === s.me) { fx(s, pawn.gx, pawn.gy, `+${n} ${a.prodLabel} ${a.icon}`); s.hud.toast(`${a.icon} +${n} ${a.prodLabel}`); }
}
export function makeCheese(s: S) {
  if (res(s, 'milk') < 3) { s.hud.toast($t('🧀 Pentru brânză îți trebuie 3 lapte (mulge vaca)')); Sfx.play('bad'); return; }
  s.op({ k: 'res', res: 'milk', delta: -3 }); s.op({ k: 'res', res: 'cheese', delta: 1 }); s.op({ k: 'stat', key: 'cheeseMade', delta: 1 });
  brief(s.me, 'act_cook'); Sfx.play('spoon'); s.hud.toast($t('🧀 Ai făcut o roată de brânză de vaci!'));
}

// ====================================================================== ANGAJATII
export interface Staff { id: string; name: string; role: string; wage: number; skill: number; unpaid: number; days: number; f?: boolean; got?: Record<string, number> }
export const ROLES: Record<string, { name: [string, string]; icon: string; text: string; base: number; need?: (s: S) => string | null }> = {
  garden: { name: [$t('Grădinar'), $t('Grădinăreasă')], icon: '🧑‍🌾', text: $t('plantează din semințele voastre, udă și culege grădina (vă spune când nu mai are semințe)'), base: 18 },
  animals: { name: [$t('Îngrijitor de animale'), $t('Îngrijitoare de animale')], icon: '🐄', text: $t('merge pe la animale și strânge ouăle, laptele, mierea și lâna'), base: 20, need: s => Object.values(ANIMALS).some(a => st(s, a.stat)) ? null : $t('Nu aveți încă animale') },
  stall: { name: [$t('Vânzător la tarabă'), $t('Vânzătoare la tarabă')], icon: '🧺', text: $t('vine dimineața, deschide taraba și servește clienții din marfa voastră; banii intră pe loc'), base: 16, need: s => s.w.furn.standBroken ? $t('Taraba e încă stricată') : null },
  florist: { name: [$t('Florar'), $t('Florăreasă')], icon: '💐', text: $t('face buchete din florile voastre (câte 3) și le vinde la florărie'), base: 22, need: s => st(s, 'florarie') ? null : $t('Nu aveți încă florăria') },
  wood: { name: [$t('Tăietor de lemne'), $t('Tăietoare de lemne')], icon: '🪓', text: $t('taie copaci de dimineața până seara; fiecare copac vă dă lemne pe loc'), base: 18 },
  stone: { name: [$t('Spărgător de piatră'), $t('Spărgătoare de piatră')], icon: '⛏️', text: $t('sparge bolovani toată ziua; fiecare piatră intră pe loc la voi'), base: 16 },
  carter: { name: [$t('Căruțaș'), $t('Căruțașă')], icon: '🛒', text: $t('ia lemne de acasă și le vinde la cherestea (banii pe loc; 5 rămân pentru sobă)'), base: 12 },
  joiner: { name: [$t('Vânzător la tâmplărie'), $t('Vânzătoare la tâmplărie')], icon: '🪚', text: $t('face scăunele din lemnele voastre (câte 4) și le vinde la tâmplărie'), base: 20, need: s => st(s, 'workshop') ? null : $t('Nu aveți încă tâmplăria (Primăria satului)') },
  picker: { name: [$t('Culegător de flori'), $t('Culegătoare de flori')], icon: '🌸', text: $t('culege florile de câmp din curte toată ziua'), base: 12 },
  tractor: { name: [$t('Tractorist'), $t('Tractoristă')], icon: '🚜', text: $t('ară, seamănă, udă și recoltează parcelele cu utilajele voastre'), base: 26, need: s => Object.values(parcelsOf(s)).some(p => p.owned) ? null : $t('Nu aveți încă parcele') },
  shop: { name: [$t('Vânzător la magazin'), $t('Vânzătoare la magazin')], icon: '🏪', text: $t('vinde marfa de pe rafturile magazinului „Bubu & Dudu”'), base: 30, need: s => st(s, 'shopBuilt') ? null : $t('Nu aveți încă magazinul din oraș') },
};
// 1.14.2: nume de joc, nu de oameni adevarati (cerut de tester); usor de ghicit daca e baiat sau fata
const NAMES_M = [$t('Morcovel'), $t('Cartofel'), $t('Pufuleț'), $t('Bobiță'), $t('Țăndărică'), $t('Covrigel'), $t('Năsturel'), $t('Fulguț'), $t('Ciupercel'), $t('Ghindocel')];
const NAMES_F = [$t('Gărgărița'), $t('Căpșunica'), $t('Fluturica'), $t('Bomboana'), $t('Cireșica'), $t('Zmeurica'), $t('Brioșa'), $t('Clătita'), $t('Mărgica'), $t('Lăcrămioara')];
const OLD_M = ['Ion', 'Vasile', 'Mihai', 'Andrei', 'Costel', 'Radu', 'Gelu', $t('Petrică'), 'Florin', 'Sorin'];
const OLD_F = ['Maria', 'Ioana', 'Elena', 'Ana', 'Floarea', 'Georgiana', $t('Lenuța'), 'Anca', 'Viorica', 'Irina'];
/** angajatii; cei angajati inainte de 1.14.2 primesc numele noi (acelasi pe ambele telefoane: dupa pozitia numelui vechi) */
export const staffOf = (s: S): Staff[] => {
  const list = T(s, 'staff', [] as Staff[]);
  for (const e of list) { const i = (e.f ? OLD_F : OLD_M).indexOf(e.name); if (i >= 0) e.name = (e.f ? NAMES_F : NAMES_M)[i]; }
  return list;
};
/** 1.10.2: alegeti voi meseria; pentru fiecare meserie vin mereu 3 oameni (aceiasi pe ambele telefoane, se schimba zilnic) */
function candidates(s: S, role: string): Staff[] {
  const ri = Object.keys(ROLES).indexOf(role), r = mulberry(s.w.day * 31337 + ri * 977 + 7), out: Staff[] = [];
  for (let i = 0; i < 3; i++) {
    const f = r() < 0.5, name = (f ? NAMES_F : NAMES_M)[Math.floor(r() * 10)], skill = i === 0 ? 1 : i === 1 ? 2 + Math.floor(r() * 2) : 3 + Math.floor(r() * 2);
    out.push({ id: `e${s.w.day}-${role}-${i}`, name, role, skill, wage: ROLES[role].base + skill * 6, unpaid: 0, days: 0, f });
  }
  return out;
}
/**
 * Oamenii de munca (1.15.0): doua file, ca sa nu mai derulezi peste angajatii tai de fiecare data.
 *  - „Angajații voștri”: cine lucreaza la voi (concediezi; 📺 o reclama = +1 stea de pricepere, o data pe zi de fiecare)
 *  - „Angajează”: meseriile, apoi cei 3 oameni ai zilei pentru meseria aleasa
 * Butonul ⬅ fix sus duce la pagina de dinainte (meserie -> lista meseriilor -> angajatii vostri).
 */
export function openStaff(s: S, role?: string, tab?: 'mine' | 'hire') {
  if (s.chapter < 1) { s.hud.toast($t('🧑‍🌾 Oamenii de muncă se angajează din Capitolul 1 (de la cherestea sau de la Primărie)')); return; }
  const staff = staffOf(s), hiredIds = new Set(staff.map(x => x.id));
  const view: 'mine' | 'hire' = role ? 'hire' : tab ?? (staff.length ? 'mine' : 'hire');
  const ad = Ads.can();
  const boosted = (e: Staff) => st(s, `staffAd-${e.id}-${s.w.day}`) > 0;
  let body: string;
  if (view === 'mine') {
    body = staff.map(e => `<li><b>${ROLES[e.role].icon} ${esc(e.name)} · ${ROLES[e.role].name[e.f ? 1 : 0]}</b><small>${$t('pricepere {0}{1} · salariu {2} lei/zi{3}', '★'.repeat(Math.round(e.skill)), '☆'.repeat(5 - Math.round(e.skill)), e.wage, e.unpaid ? $t(' · ⚠️ neplătit {0} zi', e.unpaid) : '')}</small>${ad && e.skill < 5 && !boosted(e) ? `<button class="adbtn" data-boost="${e.id}">${$t('📺 +1 ★ pricepere')}</button>` : ''}<button data-fire="${e.id}">${$t('Concediază')}</button></li>`).join('') || `<li><small>${$t('Nu aveți încă angajați.')}</small></li>`;
    body = `<ul class="goals give">${body}</ul>`;
  } else if (!role) {
    body = `<h4>${$t('Pe cine căutați?')}</h4><div class="shop">${Object.entries(ROLES).map(([k, r]) => { const why = r.need?.(s), n = staff.filter(e => e.role === k).length;
      return `<button data-role="${k}" class="${why ? 'poor' : ''}"><span>${r.icon}</span><b>${r.name[0]}</b><small>${why ?? r.text}${n ? $t(' · aveți {0}', n) : ''}</small></button>`; }).join('')}</div>`;
  } else {
    const R = ROLES[role], why = R.need?.(s);
    const cand = candidates(s, role).filter(c => !hiredIds.has(c.id)).map(c => `<li><b>${R.icon} ${esc(c.name)} · ${R.name[c.f ? 1 : 0]}</b><small>pricepere ${'★'.repeat(c.skill)}${'☆'.repeat(5 - c.skill)} · ${c.wage} lei/zi</small>${why ? `<small class="need">${why}</small>` : `<button data-hire="${c.id}">${$t('Angajează')}</button>`}</li>`).join('') || `<li><small>${$t('Azi i-ați angajat pe toți. Mâine vin alții.')}</small></li>`;
    body = `<h4>${$t('{0} {1}: vor să lucreze azi', R.icon, R.name[0])}</h4><p class="sub">${$t('{0}. Cu cât pricepe mai bine, cu atât face mai mult (și cere mai mult).', R.text)}</p><ul class="goals give">${cand}</ul>`;
  }
  // ⬅: din meserie inapoi la meserii; din meserii la angajatii vostri (daca aveti); altfel inchide
  const back = role ? () => openStaff(s, undefined, 'hire') : view === 'hire' && staff.length ? () => openStaff(s, undefined, 'mine') : () => s.hud.closeModal();
  const tabs = `<div class="tabs"><button data-tab="mine" class="${view === 'mine' ? 'on' : ''}">${$t('Angajații voștri ({0})', staff.length)}</button><button data-tab="hire" class="${view === 'hire' ? 'on' : ''}">${$t('➕ Angajează')}</button></div>`;
  const intro = view === 'mine' ? `<p class="sub">${$t('Angajații muncesc în fiecare zi de la 8 la 18 și îi vezi la treabă; ce fac intră pe loc la voi. Salariul se plătește dimineața; dacă nu aveți bani două zile, pleacă. Pricepere crește cu fiecare zi. Angajați câți vreți.')}</p>` : '';
  const m = s.hud.modal(`<h3>${$t('🧑‍🌾 Oameni de muncă')}</h3>${tabs}${intro}${body}`, back);
  m.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => openStaff(s, undefined, (b as HTMLElement).dataset.tab as 'mine' | 'hire')));
  m.querySelectorAll('[data-role]').forEach(b => b.addEventListener('click', () => openStaff(s, (b as HTMLElement).dataset.role)));
  m.querySelectorAll('[data-hire]').forEach(b => b.addEventListener('click', () => { const c = candidates(s, role!).find(x => x.id === (b as HTMLElement).dataset.hire)!; const list = staffOf(s); list.push(c); setT(s, 'staff', list); s.op({ k: 'stat', key: 'hired', delta: 1 }); s.log($t('L-ați angajat pe {0} ({1}) {2}', c.name, ROLES[c.role].name[c.f ? 1 : 0].toLowerCase(), ROLES[c.role].icon).replace($t('L-ați angajat pe'), c.f ? $t('Ați angajat-o pe') : $t('L-ați angajat pe'))); Sfx.play('good'); s.syncWalkers(); openStaff(s, role); }));
  m.querySelectorAll('[data-fire]').forEach(b => b.addEventListener('click', () => { setT(s, 'staff', staffOf(s).filter(x => x.id !== (b as HTMLElement).dataset.fire)); s.syncWalkers(); openStaff(s, undefined, 'mine'); }));
  m.querySelectorAll('[data-boost]').forEach(b => b.addEventListener('click', async () => {
    const id = (b as HTMLElement).dataset.boost!;
    if (!(await Ads.rewarded(t => s.hud.toast(t)))) return;
    const list = staffOf(s), e = list.find(x => x.id === id); if (!e) return;
    e.skill = Math.min(5, Math.floor(e.skill) + 1); setT(s, 'staff', list); s.op({ k: 'stat', key: `staffAd-${id}-${s.w.day}`, delta: 1 });
    Sfx.play('good'); s.hud.toast($t('⭐ {0} a învățat ceva nou: pricepere {1}/5', e.name, Math.round(e.skill))); openStaff(s, undefined, 'mine');
  }));
}
// Angajatii muncesc PAS CU PAS, de la 8 la 18: fiecare copac taiat, piatra sparta, floare culeasa, planta semanata /
// udata / culeasa, client servit, drum la cherestea etc. intra pe loc in inventar / bani (staffWork, chemat de
// world.updateStaff cand angajatul termina ce face). Nimic nu se mai „produce din tabel”. Dimineata: salariile + raportul de ieri.
const WORK_H0 = 8, WORK_H1 = 18;
const GOT_LABEL: Record<string, string> = { wood: $t('lemne 🪵'), stone: $t('pietre 🪨'), flower: $t('flori 🌸'), planted: $t('plante semănate 🌱'), watered: $t('plante udate 💧'), harvested: $t('legume și flori culese 🧺'), served: $t('clienți serviți 🧺'), egg: $t('ouă 🥚'), milk: $t('lapte 🥛'), wool: $t('lână 🧶'), honey: $t('miere 🍯'), chairs: $t('scăunele 🪑'), bouquets: $t('buchete 💐'), fields: $t('lucrări pe câmp 🚜'), sold: $t('produse vândute'), woodsold: $t('lemne duse la cherestea'), lei: $t('lei 💰') };
/** ce a facut azi (pentru raport): got[cheie] += n */
export function staffGot(s: S, e: Staff, key: string, n: number) {
  const list = staffOf(s), x = list.find(q => q.id === e.id); if (!x) return;
  x.got = { ...(x.got ?? {}), [key]: (x.got?.[key] ?? 0) + n }; setT(s, 'staff', list);
}
/** un mesaj de la angajat catre voi (o data pe zi pentru acelasi lucru): toast + jurnal */
const noted: Record<string, number> = {};
export function staffNote(s: S, e: Staff, key: string, text: string) {
  const k = e.id + key; if (noted[k] === s.w.day) return; noted[k] = s.w.day;
  s.hud.toast(text); s.log(text);
}
/** compatibilitate: munca nu mai merge pe ore (vezi staffWork) */
export function staffHour(_s: S) { /* nimic */ }
const now = (s: S) => s.w.gameMin ?? 0;
/** angajatul a terminat ce facea (pe gazda): aplica rezultatul real; intoarce textul de deasupra lui */
export function staffWork(s: S, eid: string, fxk: string, tid?: string): string | null {
  if (!s.isHost) return null;
  const e = staffOf(s).find(x => x.id === eid); if (!e) return null;
  if ((e.unpaid ?? 0) > 0 && (s.w.money ?? 0) <= 0) { staffNote(s, e, 'unpaid', $t('😕 {0} nu mai muncește: n-a primit salariul', e.name)); return $t('😕 fără salariu…'); }
  const k = Math.min(5, e.skill);
  const node = (id: string | undefined, sec: number) => { if (id) s.op({ k: 'node', id, until: Date.now() + sec * 1000 }); };
  const gone = (id?: string) => !!id && (s.w.nodes?.[id] ?? 0) > Date.now();
  switch (fxk) {
    case 'chop': { if (gone(tid)) return null; const n = 2 + Math.floor(k / 2); s.op({ k: 'res', res: 'wood', delta: n }); s.op({ k: 'stat', key: 'woodTotal', delta: n }); node(tid, 240); staffGot(s, e, 'wood', n); Sfx.play('wood_drop', { vol: 0.25 }); return `+${n} 🪵`; }
    case 'mine': { if (gone(tid)) return null; const n = 1 + Math.floor(k / 2); s.op({ k: 'res', res: 'stone', delta: n }); node(tid, 150); staffGot(s, e, 'stone', n); return `+${n} 🪨`; }
    case 'pick': { if (gone(tid)) return null; const n = 2 + (k >= 3 ? 1 : 0); s.op({ k: 'res', res: 'flower', delta: n }); s.op({ k: 'stat', key: 'flowerTotal', delta: n }); node(tid, 60); staffGot(s, e, 'flower', n); return `+${n} 🌸`; }
    case 'plant': {
      const p = s.w.plots?.[tid!]; if (!p || p.crop) return null;
      const seed = Object.keys(CROPS).filter(c => res(s, seedKey(c)) > 0).sort((a, b) => res(s, seedKey(b)) - res(s, seedKey(a)))[0];
      if (!seed) { noSeeds(s, e); return $t('🌰 n-am semințe!'); }
      s.op({ k: 'res', res: seedKey(seed), delta: -1 }); s.op({ k: 'plot', key: tid!, plot: { crop: seed, prog: 0, wetUntil: now(s) + WET_MIN, fert: 0 } }); s.op({ k: 'stat', key: 'planted', delta: 1 });
      staffGot(s, e, 'planted', 1); return `🌱 ${CROPS[seed].name} (+💧)`;
    }
    case 'water': { const p = s.w.plots?.[tid!]; if (!p?.crop || p.prog >= 1) return null; s.op({ k: 'plot', key: tid!, plot: { ...p, wetUntil: now(s) + WET_MIN } }); staffGot(s, e, 'watered', 1); return $t('💧 udat'); }
    case 'harvest': {
      const p = s.w.plots?.[tid!]; if (!p?.crop || p.prog < 1) return null;
      const c = CROPS[p.crop], n = c.yield + (p.fert ? 1 : 0);
      s.op({ k: 'res', res: c.id, delta: n }); s.op({ k: 'plot', key: tid!, plot: { crop: null, prog: 0, wetUntil: 0, fert: 0 } });
      s.op({ k: 'stat', key: 'harvested', delta: 1 }); s.op({ k: 'stat', key: c.cat === 'veg' ? 'vegTotal' : 'flowerTotal', delta: n }); s.op({ k: 'stat', key: 'harv-' + c.id, delta: n });
      staffGot(s, e, 'harvested', n); return `+${n} ${c.name.toLowerCase()}`;
    }
    case 'noseed': noSeeds(s, e); return $t('🌰 n-am semințe!');
    case 'collect': { const a = ANIMALS[tid!], n = a ? ready(s, tid!) : 0; if (!n) return null; collect(s, tid!, null); staffGot(s, e, a.product, n); return `+${n} ${a.prodLabel} ${a.icon}`; }
    case 'sellwood': {
      const dayKey = 'woodSold-' + s.w.day, left = Math.max(0, PRICE.sawmillDay - st(s, dayKey));
      const n = Math.min(left, 4 + Math.floor(k), Math.max(0, res(s, 'wood') - KEEP_WOOD)), lei = n * sawPrice(s.w.day, 'dudu');
      if (!n) { if (!left) return $t('🪵 cheresteaua a luat destul azi'); staffNote(s, e, 'nowood', $t('🛒 {0}: n-am lemne de dus la cherestea (5 rămân pentru sobă)', e.name)); return $t('🪵 n-am lemne…'); }
      s.op({ k: 'res', res: 'wood', delta: -n }); s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'woodSold', delta: n }); s.op({ k: 'stat', key: dayKey, delta: n });
      staffGot(s, e, 'woodsold', n); staffGot(s, e, 'lei', lei); Sfx.play('coin', { vol: 0.3 }); return `+${lei} lei (${n} 🪵)`;
    }
    case 'joiner': {
      if (res(s, 'wood') - KEEP_WOOD < 4) { staffNote(s, e, 'nowood', $t('🪚 {0}: n-am lemne pentru scăunele (îmi trebuie câte 4)', e.name)); return $t('🪵 n-am lemne…'); }
      const lei = Math.round(24 * (1 + k * 0.05)); s.op({ k: 'res', res: 'wood', delta: -4 }); s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'crafted', delta: 1 });
      staffGot(s, e, 'chairs', 1); staffGot(s, e, 'lei', lei); return `🪑 +${lei} lei`;
    }
    case 'florist': {
      if (catCount(s.w.res ?? {}, 'flower') < 3) { staffNote(s, e, 'noflower', $t('💐 {0}: n-am flori pentru buchete (culegeți sau creșteți flori)', e.name)); return $t('🌸 n-am flori…'); }
      take(s, FLOWERS, 3); const lei = Math.round(12 + k * 2); s.op({ k: 'money', delta: lei });
      staffGot(s, e, 'bouquets', 1); staffGot(s, e, 'lei', lei); return `💐 +${lei} lei`;
    }
    case 'field': {
      const all = parcelsOf(s), p = all[tid!]; if (!p?.owned) return null; const P = PARCELS.find(x => x.id === tid)!;
      let t: string | null = null;
      if (p.stage === 'wild') { if (!hasMachine(s, 'plow')) return needMachine(s, e, 'plow'); p.stage = 'plowed'; t = $t('🚜 arat'); }
      else if (p.stage === 'plowed') { if (!hasMachine(s, 'seeder')) return needMachine(s, e, 'seeder'); p.stage = 'sown'; p.crop = ['wheat', 'corn', 'sunflower'][st(s, 'fieldSown') % 3]; p.prog = 0; s.op({ k: 'stat', key: 'fieldSown', delta: 1 }); t = `🌱 ${FIELD_CROPS[p.crop].name.toLowerCase()}`; }
      else if (p.stage === 'sown') { if (p.wet > now(s)) return null; if (!hasMachine(s, 'tanker')) return null; p.wet = now(s) + 24 * 60; t = '💧 udat'; }
      else if (p.stage === 'ripe') { if (!hasMachine(s, 'combine')) return needMachine(s, e, 'combine'); const c = FIELD_CROPS[p.crop ?? 'wheat'], n = Math.round((P.x1 - P.x0) * (P.y1 - P.y0) * c.yieldPer / 4); s.op({ k: 'res', res: c.res, delta: n }); s.op({ k: 'stat', key: 'fieldHarvested', delta: 1 }); p.stage = 'wild'; p.crop = undefined; p.prog = 0; p.wet = 0; t = `+${n} ${c.icon}`; }
      if (!t) return null; all[tid!] = p; setT(s, 'parcels', all); s.syncPlaced(); staffGot(s, e, 'fields', 1); return t;
    }
    case 'shop': { const r = shopSell(s, 1 + Math.floor(k / 2)); if (!r) { staffNote(s, e, 'noshop', $t('🏪 {0}: rafturile magazinului sunt goale', e.name)); return $t('🏪 rafturi goale…'); } staffGot(s, e, 'sold', r.n); staffGot(s, e, 'lei', r.lei); return `+${r.lei} lei 🏪`; }
  }
  return null;
}
function noSeeds(s: S, e: Staff) { staffNote(s, e, 'noseed', $t('🌰 {0}: n-am semințe de pus în grădină! Cumpărați de pe laptop (online) sau din sat', e.name)); }
function needMachine(s: S, e: Staff, m: string) { staffNote(s, e, 'mach-' + m, $t('🚜 {0}: vă trebuie {1} (laptopul → Utilaje)', e.name, MACHINES[m].name.toLowerCase())); return `${MACHINES[m].icon} n-am ${MACHINES[m].name.toLowerCase()}`; }
/** salariile (dimineata, pe gazda) + raportul cu ce a facut fiecare ieri; intoarce randurile raportului */
function staffDay(s: S): string[] {
  const list = staffOf(s); if (!list.length) return [];
  const lines: string[] = []; let wages = 0, earned = 0;
  const keep: Staff[] = [];
  for (const e of list) {
    const R = ROLES[e.role], nm = e.name;
    const got = e.got ?? {}; e.got = {};
    const did = Object.entries(got).filter(([q]) => q !== 'lei').map(([q, n]) => `${n} ${GOT_LABEL[q] ?? q}`);
    earned += got.lei ?? 0;
    lines.push($t('{0} {1} ieri: {2}', R.icon, nm, did.length ? did.join(', ') : $t('n-a avut ce face')) + (got.lei ? `, +${got.lei} lei` : ''));
    if ((s.w.money ?? 0) >= e.wage) { s.op({ k: 'money', delta: -e.wage }); wages += e.wage; e.unpaid = 0; }
    else { e.unpaid++; if (e.unpaid >= 2) { lines.push($t('😢 {0} a plecat: n-a primit salariul două zile', nm)); continue; } lines.push($t('⚠️ {0} n-a primit salariul azi', nm)); }
    e.days++; e.skill = Math.min(5, e.skill + 0.15);
    keep.push(e);
  }
  setT(s, 'staff', keep); s.syncWalkers();
  lines.push(`💰 Salarii −${wages} lei${earned ? $t(' · câștigat de angajați ieri +{0} lei', earned) : ''}`);
  return lines;
}
export const staffHours = (h: number) => h >= WORK_H0 && h < WORK_H1;

// ====================================================================== MAGAZINUL DIN ORAS, CONTRACTELE, TARGUL (Capitolul 7)
export const SHOP_ITEMS: Record<string, { label: string; icon: string; price: number }> = {
  egg: { label: $t('Ouă'), icon: '🥚', price: 3 }, milk: { label: $t('Lapte'), icon: '🥛', price: 5 }, cheese: { label: $t('Brânză'), icon: '🧀', price: 18 },
  honey: { label: $t('Miere'), icon: '🍯', price: 16 }, wool: { label: $t('Lână'), icon: '🧶', price: 12 }, grain: { label: $t('Grâu'), icon: '🌾', price: 3 },
  corn: { label: $t('Porumb'), icon: '🌽', price: 4 }, sunseed: { label: $t('Semințe de floarea-soarelui'), icon: '🌻', price: 5 },
  tulip: { label: $t('Lalele'), icon: '🌷', price: 6 }, rose: { label: $t('Trandafiri'), icon: '🌹', price: 9 }, plank: { label: $t('Scânduri'), icon: '📏', price: 10 },
};
export function openLot(s: S) {
  if (s.chapter < SHOP_CHAPTER) { s.hud.toast($t('🏗️ Teren de vânzare. Magazinul vostru vine în Capitolul 7')); return; }
  if (!st(s, 'shopLot')) {
    s.choice($t('🏗️ Terenul din oraș'), $t('Aici poate fi magazinul vostru „Bubu & Dudu”, cu produsele de la fermă. Terenul costă 1500 de lei.'), [
      ['🏗️', $t('Cumpără terenul (1500 lei)'), () => { if ((s.w.money ?? 0) < 1500) { s.hud.toast($t('Nu aveți destui bani')); Sfx.play('bad'); return; } s.op({ k: 'money', delta: -1500 }); s.op({ k: 'stat', key: 'shopLot', delta: 1 }); s.syncPlaced(); s.log($t('Ați cumpărat terenul din oraș 🏗️')); Sfx.play('good'); s.hud.toast($t('🏗️ Terenul e al vostru! Construiți magazinul: 30 scânduri, 20 pietre, 800 lei')); }],
      ['✖', $t('Nu acum'), () => {}]]);
    return;
  }
  if (!st(s, 'shopBuilt')) {
    const ok = res(s, 'plank') >= 30 && res(s, 'stone') >= 20 && (s.w.money ?? 0) >= 800;
    s.choice($t('🏪 Construiți magazinul'), $t('Meșterii din sat construiesc magazinul „Bubu & Dudu”. Trebuie: 📏 30 scânduri (ai {0}), 🪨 20 pietre (ai {1}), 💰 800 lei.', res(s, 'plank'), res(s, 'stone')), [
      ['🏪', ok ? $t('Construiți!') : $t('Încă vă lipsesc lucruri'), () => { if (!ok) { Sfx.play('bad'); return; } s.op({ k: 'res', res: 'plank', delta: -30 }); s.op({ k: 'res', res: 'stone', delta: -20 }); s.op({ k: 'money', delta: -800 }); s.playScene('shopbuilt', true); }],
      ['✖', $t('Mai târziu'), () => {}]]);
    return;
  }
  openShop(s);
}
export function shopBuiltDone(s: S) { if (st(s, 'shopBuilt')) return; s.op({ k: 'stat', key: 'shopBuilt', delta: 1 }); s.log($t('S-a deschis magazinul „Bubu & Dudu” în oraș! 🏪💕')); s.syncPlaced(); }
const shopStock = (s: S): Record<string, number> => T(s, 'shopStock', {} as Record<string, number>);
/** vanzarile de peste zi ale magazinului (de pe rafturi) */
function shopSell(s: S, max: number): { n: number; lei: number } | null {
  const stock = shopStock(s); let n = 0, lei = 0; const mult = 1.5 + st(s, 'vitrina') * 0.15;
  for (const k of Object.keys(stock)) { while (stock[k] > 0 && n < max) { stock[k]--; n++; lei += Math.round((SHOP_ITEMS[k]?.price ?? 4) * mult); } }
  if (!n) return null;
  setT(s, 'shopStock', stock); s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'shopSold', delta: n });
  return { n, lei };
}
// 1.17: alegi cate bucati pui (1 / 5 / 10 / tot) si poti lua marfa inapoi de pe raft (raport 26.11: „pun produsele unu cate unu”)
let shopQty = 5, shopTake = false;
export function openShop(s: S) {
  const stock = shopStock(s), total = Object.values(stock).reduce((a, b) => a + b, 0);
  const shelves = Object.entries(SHOP_ITEMS).map(([k, it]) => `<button data-stock="${k}" class="${(shopTake ? stock[k] ?? 0 : res(s, k)) ? '' : 'poor'}"><span>${it.icon}</span><b>${it.label}</b><small>${$t('pe raft {0} · ai {1} · {2} lei', stock[k] ?? 0, res(s, k), Math.round(it.price * (1.5 + st(s, 'vitrina') * 0.15)))}</small></button>`).join('');
  const vit = st(s, 'vitrina');
  const m = s.hud.modal(`<h3>${$t('🏪 Magazinul „Bubu & Dudu”')}</h3><p class="sub">${$t('Pe rafturi: {0} produse. Se vând singure în fiecare zi ({1} pe zi, mai multe cu vânzător angajat).', total, 6 + vit * 2)}</p>
    <div class="tabs shopq"><button data-mode="put" class="${shopTake ? '' : 'on'}">${$t('📦 Pune pe raft')}</button><button data-mode="take" class="${shopTake ? 'on' : ''}">${$t('↩ Ia înapoi')}</button></div><div class="tabs shopq"><span class="shopq-l">${$t('Câte:')}</span>${[1, 5, 10, 0].map(q => `<button data-q="${q}" class="${shopQty === q ? 'on' : ''}">${q || $t('Tot')}</button>`).join('')}</div>
    <div class="row2"><button data-vit>${$t('🪟 Vitrina (nivel {0}/3){1}', vit, vit < 3 ? $t(' · {0} flori, {1} lei', 10 + vit * 10, 150 + vit * 100) : '')}</button><button data-contracts>${$t('📜 Contracte')}</button><button data-sell>${$t('🧾 Vinde acum')}</button></div>
    <div class="shop">${shelves}</div>`);
  m.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { shopTake = (b as HTMLElement).dataset.mode === 'take'; Sfx.play('click'); openShop(s); }));
  m.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { shopQty = +(b as HTMLElement).dataset.q!; Sfx.play('click'); openShop(s); }));
  m.querySelectorAll('[data-stock]').forEach(b => b.addEventListener('click', () => {
    const k = (b as HTMLElement).dataset.stock!, st2 = shopStock(s), have = shopTake ? st2[k] ?? 0 : res(s, k), n = shopQty ? Math.min(shopQty, have) : have;
    if (!n) { s.hud.toast(shopTake ? $t('Nu e nimic de luat de pe raft') : $t('Nu ai produsul ăsta')); Sfx.play('bad'); return; }
    if (shopTake) { st2[k] -= n; if (!st2[k]) delete st2[k]; s.op({ k: 'res', res: k, delta: n }); s.op({ k: 'stat', key: 'shopStocked', delta: -n }); }
    else { s.op({ k: 'res', res: k, delta: -n }); st2[k] = (st2[k] ?? 0) + n; s.op({ k: 'stat', key: 'shopStocked', delta: n }); }
    setT(s, 'shopStock', st2); Sfx.play('cloth'); openShop(s);
  }));
  m.querySelector('[data-vit]')?.addEventListener('click', () => { const v = st(s, 'vitrina'); if (v >= 3) return; const fl = 10 + v * 10, lei = 150 + v * 100; if (catCount(s.w.res ?? {}, 'flower') < fl || (s.w.money ?? 0) < lei) { s.hud.toast($t('🪟 Pentru vitrină: {0} flori și {1} lei', fl, lei)); Sfx.play('bad'); return; } take(s, FLOWERS, fl); s.op({ k: 'money', delta: -lei }); s.op({ k: 'stat', key: 'vitrina', delta: 1 }); s.me.actor.play('love'); Sfx.play('good'); s.hud.toast($t('🪟 Vitrina arată minunat: clienții plătesc mai mult')); openShop(s); });
  m.querySelector('[data-contracts]')?.addEventListener('click', () => openContracts(s));
  m.querySelector('[data-sell]')?.addEventListener('click', () => { const r = shopSell(s, 4 + vit * 2); s.hud.toast(r ? $t('🧾 Au intrat clienți: {0} produse, +{1} lei', r.n, r.lei) : $t('Rafturile sunt goale')); Sfx.play(r ? 'register' : 'bad'); openShop(s); });
}
interface Contract { idx: number; client: string; icon: string; need: Record<string, number>; pay: number }
const CLIENTS = [{ client: $t('Restaurant La Doi'), icon: '🍽️' }, { client: $t('Cafeneaua'), icon: '☕' }, { client: $t('Supermarketul'), icon: '🛒' }, { client: $t('Hotelul Central'), icon: '🏨' }];
export function contractsOf(s: S): Contract[] {
  const week = Math.floor((s.w.day - 1) / 7), r = mulberry(week * 7907 + 3), keys = ['egg', 'milk', 'cheese', 'honey', 'grain', 'corn', 'wool'];
  return [0, 1].map(idx => { const c = CLIENTS[Math.floor(r() * CLIENTS.length)], need: Record<string, number> = {}; for (let i = 0; i < 2; i++) { const k = keys[Math.floor(r() * keys.length)]; need[k] = (need[k] ?? 0) + (k === 'cheese' || k === 'honey' ? 3 : 8) + Math.floor(r() * 6); }
    const pay = Math.round(Object.entries(need).reduce((a, [k, n]) => a + (SHOP_ITEMS[k]?.price ?? 4) * n, 0) * 2.2 + 40); return { idx, ...c, need, pay }; });
}
export function openContracts(s: S) {
  const week = Math.floor((s.w.day - 1) / 7);
  const rows = contractsOf(s).map(c => { const done = st(s, `ctr-${week}-${c.idx}`) > 0, has = Object.entries(c.need).every(([k, n]) => res(s, k) >= n);
    return `<li class="${done ? 'done' : ''}"><b>${c.icon} ${c.client} · ${c.pay} lei</b><small>${Object.entries(c.need).map(([k, n]) => $t('{0} {1} {2} (ai {3})', SHOP_ITEMS[k].icon, n, SHOP_ITEMS[k].label.toLowerCase(), res(s, k))).join(' · ')}</small>${done ? `<small>${$t('✔ livrat săptămâna asta')}</small>` : `<button data-ctr="${c.idx}" ${has ? '' : 'disabled'}>${$t('🚚 Livrează')}</button>`}</li>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('📜 Contractele săptămânii')}</h3><p class="sub">${$t('Restaurantele și magazinele din oraș cumpără marfa voastră, livrată cu camionul{0}. Contracte noi în fiecare săptămână.', st(s, 'truck') ? '' : $t(' (laptopul → Vehicule → Camionul)'))}</p><ul class="goals give">${rows}</ul><div class="row2"><button data-back>${$t('⬅ Înapoi la magazin')}</button></div>`);
  m.querySelector('[data-back]')?.addEventListener('click', () => openShop(s)); // 1.17: inapoi la magazin
  m.querySelectorAll('[data-ctr]').forEach(b => b.addEventListener('click', () => {
    if (!st(s, 'truck')) { s.hud.toast($t('🚚 Vă trebuie camionul (laptopul → Vehicule)')); Sfx.play('bad'); return; }
    const c = contractsOf(s)[+(b as HTMLElement).dataset.ctr!];
    for (const [k, n] of Object.entries(c.need)) s.op({ k: 'res', res: k, delta: -n });
    s.op({ k: 'stat', key: `ctr-${week}-${c.idx}`, delta: 1 }); s.hud.closeModal();
    s.pendingPay = c.pay; s.pendingClient = c.client; s.playScene('truck', false);
  }));
}
export function truckDone(s: S) { const lei = s.pendingPay ?? 0; if (!lei) return; s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'contracts', delta: 1 }); s.log($t('Dudu a livrat marfa la {0} cu camionul: +{1} lei 🚚', s.pendingClient ?? $t('oraș'), lei)); s.hud.toast($t('🚚 Livrat! +{0} lei', lei)); s.pendingPay = 0; }
export function openFair(s: S) {
  if (s.chapter < SHOP_CHAPTER) { s.hud.toast($t('🎪 Târgul orașului: mai târziu în poveste')); return; }
  if (st(s, 'fairDone')) { s.hud.toast($t('🎪 Ați fost vedetele târgului! Mai e unul la anul 🙂')); return; }
  if (st(s, 'shopSold') < 30 || st(s, 'contracts') < 2) { s.hud.toast($t('🎪 Târgul vă primește când magazinul a vândut 30 de produse ({0}) și ați livrat 2 contracte ({1})', st(s, 'shopSold'), st(s, 'contracts'))); return; }
  s.playScene('fair', true);
}
export function fairDone(s: S) { if (st(s, 'fairDone')) return; s.op({ k: 'stat', key: 'fairDone', delta: 1 }); s.op({ k: 'money', delta: 300 }); s.log($t('Standul „Bubu & Dudu” a fost vedeta târgului orașului! +300 lei 🎪')); }
/** supermarketul cumpara produsele de la ferma. 1.17.1: alegi produsul si cate bucati (1 / 5 / 10 / tot), ca la magazinul vostru
 *  (raport 29.11: „la supermarket nu alegi ce poti sa vinzi, vinzi tot”) */
const FARM_CITY = ['egg', 'milk', 'cheese', 'honey', 'wool', 'grain', 'corn', 'sunseed'];
let cityQty = 5;
export function sellFarmCity(s: S) {
  if (!FARM_CITY.some(k => res(s, k))) { s.hud.toast($t('N-aveți produse de la fermă (ouă, lapte, brânză, miere, lână, grâne)')); Sfx.play('bad'); return; }
  const unit = (k: string) => Math.round(SHOP_ITEMS[k].price * 1.2);
  const items = FARM_CITY.map(k => { const it = SHOP_ITEMS[k], have = res(s, k);
    return `<button data-sellk="${k}" class="${have ? '' : 'poor'}"><span>${it.icon}</span><b>${it.label}</b><small>${$t('ai {0} · {1} lei bucata', have, unit(k))}</small></button>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('🛒 Supermarketul cumpără')}</h3><p class="sub">${$t('Alege produsul și câte bucăți vinzi.')}</p>
    <div class="tabs shopq"><span class="shopq-l">${$t('Câte:')}</span>${[1, 5, 10, 0].map(q => `<button data-q="${q}" class="${cityQty === q ? 'on' : ''}">${q || $t('Tot')}</button>`).join('')}</div>
    <div class="shop">${items}</div>`);
  m.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => { cityQty = +(b as HTMLElement).dataset.q!; Sfx.play('click'); sellFarmCity(s); }));
  m.querySelectorAll('[data-sellk]').forEach(b => b.addEventListener('click', () => {
    const k = (b as HTMLElement).dataset.sellk!, have = res(s, k), n = cityQty ? Math.min(cityQty, have) : have;
    if (!n) { s.hud.toast($t('Nu ai produsul ăsta')); Sfx.play('bad'); return; }
    const lei = n * unit(k);
    s.op({ k: 'res', res: k, delta: -n }); s.op({ k: 'money', delta: lei }); s.op({ k: 'stat', key: 'citySold', delta: n });
    Sfx.play('register'); s.hud.toast($t('🛒 Supermarketul a cumpărat {0} produse: +{1} lei', n, lei));
    if (FARM_CITY.some(q => res(s, q))) sellFarmCity(s); else s.hud.closeModal();
  }));
}

// ====================================================================== NUNTA (Capitolul 8)
export function buyRing(s: S) {
  if (s.chapter < WEDDING_CHAPTER) { s.hud.toast($t('💍 Bijuteriile… mai târziu în poveste 😉')); return; }
  if (st(s, 'ring')) { s.hud.toast($t('💍 Inelul e deja în buzunarul lui Dudu')); return; }
  if ((s.w.money ?? 0) < 800) { s.hud.toast($t('💍 Inelul de logodnă costă 800 de lei')); Sfx.play('bad'); return; }
  s.op({ k: 'money', delta: -800 }); s.op({ k: 'stat', key: 'ring', delta: 1 }); Sfx.play('chimes');
  s.hud.toast(s.myId === 'dudu' ? $t('💍 Ai cumpărat inelul! Acum alege locul: foișorul de la lac sau o bancă, cu Bubu lângă tine') : $t('💍 Ați cumpărat inelul… pentru Dudu 😉'));
}
/** poti face cererea aici? (Dudu are inelul, Bubu e langa) */
export function canPropose(s: S) { return s.chapter >= WEDDING_CHAPTER && st(s, 'ring') > 0 && !st(s, 'engaged') && s.partnerClose(4); }
export function proposed(s: S) { if (st(s, 'engaged')) return; s.op({ k: 'stat', key: 'engaged', delta: 1 }); s.log($t('Dudu a cerut-o de soție pe Bubu. Ea a spus DA! 💍💖')); }
export function weddingMissing(s: S) {
  const miss: string[] = []; const own = (id: 'bubu' | 'dudu', it: string) => (((s.w.chars[id] as any).owned ?? []) as string[]).includes(it);
  if (!st(s, 'engaged')) miss.push($t('cererea în căsătorie')); if (!own('bubu', 'mireasa')) miss.push($t('rochia de mireasă')); if (!own('dudu', 'mire')) miss.push($t('costumul de mire'));
  if (!st(s, 'weddingCake')) miss.push('tortul'); if (!st(s, 'weddingMusic')) miss.push($t('lăutarii')); if (st(s, 'invited') < 4) miss.push($t('invitații ({0}/4)', st(s, 'invited')));
  return miss;
}
export function openChurch(s: S) {
  if (s.chapter < WEDDING_CHAPTER || st(s, 'married')) { s.hud.toast(st(s, 'married') ? $t('💒 Aici v-ați cununat. Casă de piatră! 💕') : new Date().getDay() === 0 ? $t('⛪ E duminică: clopotele bat de sărbătoare 🔔') : $t('⛪ Biserica satului. Clopotele bat la 8, 12 și 18 🔔')); if (hasEvent(s, 'villwed')) villageWedding(s); return; }
  const miss = weddingMissing(s);
  if (miss.length) { s.hud.toast($t('💒 Pentru nuntă mai lipsesc: {0}', miss.join(', '))); return; }
  s.choice($t('💒 Nunta noastră'), $t('Totul e gata: rochia, costumul, tortul, lăutarii, invitații. Începem?'), [['💒', $t('Da! Începe nunta'), () => s.playScene('wedding', true)], ['✖', $t('Încă puțin'), () => {}]]);
}
export function weddingDone(s: S) {
  if (st(s, 'married')) return; s.op({ k: 'stat', key: 'married', delta: 1 }); s.log($t('Bubu și Dudu s-au căsătorit la biserica din sat! Casă de piatră! 💒💍💕'));
  // urmarea: Ina a prins buchetul, iar Rex o cere de nevasta. Nunta lor e peste 3 zile (o data, daca n-ati fost deja la ea)
  if (!st(s, 'mem-inawed') && !st(s, 'inaWedDay')) { s.op({ k: 'stat', key: 'inaWedDay', delta: s.w.day + 3 }); s.log($t('Ina a prins buchetul miresei… și Rex a cerut-o de soție! 💐🐶 Nunta lor e peste 3 zile')); }
}
export function hireMusic(s: S) { if (st(s, 'weddingMusic')) { s.hud.toast($t('🎻 Lăutarii sunt deja tocmiți')); return; } if ((s.w.money ?? 0) < 250) { s.hud.toast($t('🎻 Lăutarii cer 250 de lei')); Sfx.play('bad'); return; } s.op({ k: 'money', delta: -250 }); s.op({ k: 'stat', key: 'weddingMusic', delta: 1 }); Sfx.play('chimes'); s.hud.toast($t('🎻 Lăutarii vin la nuntă!')); }
export function buyCake(s: S) { if (st(s, 'weddingCake')) { s.hud.toast($t('🎂 Tortul e comandat')); return; } if ((s.w.money ?? 0) < 300) { s.hud.toast($t('🎂 Tortul de nuntă costă 300 de lei')); Sfx.play('bad'); return; } s.op({ k: 'money', delta: -300 }); s.op({ k: 'stat', key: 'weddingCake', delta: 1 }); Sfx.play('good'); s.hud.toast($t('🎂 Brutarul face cel mai frumos tort din sat!')); }
function villageWedding(s: S) { if (st(s, 'villwed-' + s.w.day)) return; s.op({ k: 'stat', key: 'villwed-' + s.w.day, delta: 1 }); for (const v of VILLAGERS) s.op({ k: 'stat', key: 'friend-' + v.id, delta: 1 }); s.hud.toast($t('💒 Ați fost la nunta Inei! Tot satul v-a îndrăgit (+1 prietenie cu toți)')); s.me.actor.play('dance_hop'); Sfx.play('bells'); }

// ====================================================================== PRIETENIILE PE 5 TREPTE
export const TIERS = [1, 4, 9, 15, 22];
export const TIER_NAMES: [string, string][] = [[$t('Cunoscut'), $t('Cunoscută')], [$t('Prieten'), $t('Prietenă')], [$t('Bun prieten'), $t('Bună prietenă')], [$t('Prieten apropiat'), $t('Prietenă apropiată')], [$t('Prieten de suflet'), $t('Prietenă de suflet')]];
const FEMALE = new Set(['leana', 'ina', 'rita', 'miti']);
export const tierOf = (s: S, vid: string) => TIERS.filter(t => st(s, 'friend-' + vid) >= t).length;
export const tierName = (vid: string, t: number) => t ? TIER_NAMES[t - 1][FEMALE.has(vid) ? 1 : 0] : FEMALE.has(vid) ? $t('Necunoscută') : $t('Necunoscut');
export const SECRETS: Record<string, string[]> = {
  leana: [$t('„Am crescut aici, pe vremea când satul era plin de copii.”'), $t('„Rețeta mea de plăcintă? Mult dor și puțină scorțișoară.”'), $t('„Bunicul vostru drag a construit primul pod. L-ați reparat ca el!”'), $t('„Mi-e dor de nepoți… voi îmi țineți de urât.”'), $t('„Vă las ceaunul meu fermecat: mămăliga iese mereu perfectă.”')],
  ina: [$t('„Visez să am o florărie ca a lui Bubu!”'), $t('„Mă plimb cu Rex seara pe lângă lac… nu spuneți nimănui! 🙈”'), $t('„Rex zice că ne luăm când prind eu un buchet de mireasă! 💐”'), $t('„Vreau ca voi să fiți nașii noștri… într-o zi.”'), $t('„Sunteți familia pe care mi-am dorit-o.”')],
  gogu: [$t('„Am fost tâmplar 40 de ani.”'), $t('„Gardul meu e strâmb de 10 ani. Rușine!”'), $t('„Am o rindea veche, de la tata. E cea mai bună.”'), $t('„Dudu, ai mâini de aur. Ca mine la tinerețe.”'), $t('„Rindeaua e a ta, Dudu. Fă lucruri frumoase cu ea.”')],
  miti: [$t('„Miau. Peștele e iubirea vieții mele.”'), $t('„Știu un loc secret la lac unde mușcă știuca.”'), $t('„Noaptea mă uit la stele de pe acoperișul Primăriei.”'), $t('„Voi sunteți singurii care nu-mi furați peștele.”'), $t('„Prr… v-am adus cel mai frumos pește al meu.”')],
  rita: [$t('„Croitoria e locul meu preferat.”'), $t('„Am cusut eu perdelele de la Primărie!”'), $t('„Vreau să plec la oraș… dar satul renaște, rămân!”'), $t('„Bubu, îți cos eu voalul de mireasă dacă vrei.”'), $t('„V-am cusut o pernuță cu B & D. Pentru casa voastră.”')],
  rex: [$t('„Ham! Știu fiecare uliță din sat.”'), $t('„Am găsit odată o scrisoare pierdută de 20 de ani.”'), $t('„Păzesc podul noaptea. Nimeni nu trece neobservat!”'), $t('„Voi doi sunteți cei mai buni vecini.”'), $t('„Ham! Vă păzesc casa cât timp sunteți la oraș.”')],
};
/** recompensa la fiecare treapta noua de prietenie */
export function checkFriend(s: S, vid: string) {
  const t = tierOf(s, vid), got = st(s, `ftier-${vid}`);
  if (t > got) { s.op({ k: 'stat', key: `ftier-${vid}`, delta: t - got }); const v = VILLAGERS.find(x => x.id === vid)!; s.op({ k: 'money', delta: 15 * t });
    s.hud.toast($t('💛 {0}: acum {1} ({2}/5)! +{3} lei. {4}', v.name, tierName(vid, t).toLowerCase(), t, 15 * t, SECRETS[vid]?.[t - 1] ?? '')); Sfx.play('levelup'); }
}
export function inviteVillager(s: S, vid: string) {
  if (s.chapter < WEDDING_CHAPTER || !st(s, 'engaged')) { s.hud.toast($t('💌 Invitațiile se dau după cererea în căsătorie')); return; }
  if (st(s, 'married')) { s.hud.toast($t('💒 V-ați cununat deja. Casă de piatră! 💕')); return; }
  if (st(s, 'invite-' + vid)) { s.hud.toast($t('💌 E deja invitat la nuntă')); return; }
  if (tierOf(s, vid) < 2) { s.hud.toast($t('💌 Invitați sătenii cu care sunteți măcar prieteni (treapta 2)')); return; }
  s.op({ k: 'stat', key: 'invite-' + vid, delta: 1 }); s.op({ k: 'stat', key: 'invited', delta: 1 }); Sfx.play('kiss'); s.hud.toast($t('💌 {0}: „Vin cu mare drag!”', VILLAGERS.find(v => v.id === vid)!.name));
}

// ====================================================================== ALBUMELE
export const FISH_TYPES = [{ id: 'caras', name: $t('Caras') }, { id: 'crap', name: $t('Crap') }, { id: 'stiuca', name: $t('Știucă') }, { id: 'pastrav', name: $t('Păstrăv') }, { id: 'somn', name: $t('Somn') }, { id: 'biban', name: $t('Biban') }];
interface AlbumDef { id: string; name: string; icon: string; items: { id: string; name: string; got: boolean }[] }
export function albums(s: S): AlbumDef[] {
  const owned = new Set([...(((s.w.chars.bubu as any).owned ?? []) as string[]), ...(((s.w.chars.dudu as any).owned ?? []) as string[])]);
  return [
    { id: 'fish', name: $t('Pești'), icon: '🐟', items: FISH_TYPES.map(f => ({ id: f.id, name: f.name, got: st(s, 'fish-' + f.id) > 0 })) },
    { id: 'flowers', name: $t('Flori'), icon: '🌸', items: [{ id: 'flower', name: $t('Flori de câmp'), got: st(s, 'flowerTotal') > 0 }, ...['tulip', 'rose', 'sunflower'].map(c => ({ id: c, name: { tulip: $t('Lalele'), rose: $t('Trandafiri'), sunflower: $t('Floarea-soarelui') }[c]!, got: st(s, 'harv-' + c) > 0 }))] },
    { id: 'recipes', name: $t('Rețete'), icon: '🍲', items: RECIPES.map(r => ({ id: r.id, name: r.name, got: st(s, 'cooked_' + r.id) > 0 })) },
    { id: 'clothes', name: $t('Haine'), icon: '👗', items: ITEMS.map(i => ({ id: i.id, name: i.label, got: owned.has(i.id) })) },
    { id: 'memories', name: $t('Amintiri de sărbători'), icon: '📸', items: Hol.MEMORIES.map(m => ({ id: m.id, name: m.name, got: st(s, 'mem-' + m.id) > 0 })) },
  ];
}
export function openAlbums(s: S) {
  const html = albums(s).map(a => { const n = a.items.filter(i => i.got).length, done = n === a.items.length, claimed = st(s, 'album-' + a.id) > 0;
    return `<h4>${a.icon} ${a.name} · ${n}/${a.items.length}${done ? (claimed ? ' ✅' : ` <button data-alb="${a.id}">${$t('🎁 Ia premiul')}</button>`) : ''}</h4><div class="album">${a.items.map(i => `<span class="${i.got ? 'got' : ''}">${i.got ? '✔' : '?'} ${i.got ? esc(i.name) : '???'}</span>`).join('')}</div>`; }).join('');
  const m = s.hud.modal(`<h3>${$t('📒 Albumele voastre')}</h3><p class="sub">${$t('Strângeți tot: fiecare album complet aduce 150 de lei.')}</p>${html}`);
  m.querySelectorAll('[data-alb]').forEach(b => b.addEventListener('click', () => { const id = (b as HTMLElement).dataset.alb!; if (st(s, 'album-' + id)) return; s.op({ k: 'stat', key: 'album-' + id, delta: 1 }); s.op({ k: 'money', delta: 150 }); Sfx.play('victory'); openAlbums(s); }));
}

// ====================================================================== ZIUA NOUA (dimineata, pe gazda) + PRIMARIA
export function daily(s: S) {
  if (!s.isHost) return;
  const day = s.w.day; if (st(s, 'storyDay') === day) return;
  const first = !st(s, 'storyDay'); s.op({ k: 'stat', key: 'storyDay', delta: day - st(s, 'storyDay') });
  if (first) return;
  const lines = staffDay(s);
  // vanzarile magazinului fara vanzator
  if (st(s, 'shopBuilt') && !staffOf(s).some(e => e.role === 'shop')) { const r = shopSell(s, 6 + st(s, 'vitrina') * 2); if (r) lines.push($t('🏪 Magazinul „Bubu & Dudu” a vândut {0} produse: +{1} lei', r.n, r.lei)); }
  // salvarile de dinainte de 1.12.0 (deja casatoriti, fara nunta Inei): nunta lor vine peste 2 zile
  if (st(s, 'married') && !st(s, 'inaWedDay') && !st(s, 'mem-inawed')) s.op({ k: 'stat', key: 'inaWedDay', delta: day + 2 });
  // evenimentele zilei
  const ev = eventsOf(day, s.w.stats);
  for (const e of ev) {
    // 1.11.0: sarbatorile se traiesc (bradul, petrecerea, colindatorii...): dimineata doar va spunem unde si cand
    if (e.id === 'paste') { s.op({ k: 'res', res: 'egg', delta: 6 }); s.op({ k: 'res', res: 'meals', delta: 2 }); }
    if (e.id === 'storm') s.op({ k: 'furn', key: 'roofBroken', value: true });
  }
  // 1.12.0: cartonasul de dimineata il vede si partenerul (inainte doar telefonul gazdei); fiecare il vede din partea lui
  s.op({ k: 'town', key: 'morningCard', value: { day, lines } });
  showMorning(s, day, lines);
}
/** cartonasul „Buna dimineata”: evenimentele zilei (din partea ta), raportul angajatilor, ce e de facut */
export function showMorning(s: S, day: number, lines: string[]) {
  if (morningShown === day) return;
  // nu peste o fereastra deschisa (ex. chemarea partenerului la o sarbatoare): vine cand o inchizi
  // 1.14.3: si nu cat dormi. Ziua noua incepe la miezul noptii, cand abia v-ati culcat: cartonasul venea seara, peste somn.
  // Acum il vezi dimineata, cand te dai jos din pat (sau dupa un pui de somn, daca ziua a trecut cat ai dormit)
  if (s.hud.modalOpen() || s.minigame || s.me.activity?.a.id === 'sleep') { pendingMorning = { day, lines }; return; }
  morningShown = day; pendingMorning = null;
  const se = seasonOf(day), ev = eventsOf(day, s.w.stats).filter(e => Hol.reachable(s, e.id));
  const card = [$t('{0} {1}, ziua {2}', se.icon, se.name, dayOfSeason(day)), ...ev.map(e => Hol.morning(s, e.id) ?? `${e.icon} ${e.name}: ${e.text}`), ...Hol.morningExtra(s), ...lines, ...todo(s)];
  card.push($t('📅 Detaliile zilei le vezi oricând: atinge „Ziua {0}” sus', day));
  s.hud.showLog(card, $t('☀️ Bună dimineața!'));
}
let morningShown = -1, pendingMorning: { day: number; lines: string[] } | null = null;
/** telefonul care nu e gazda: cartonasul vine prin lume (w.town.morningCard) */
function partnerMorning(s: S) {
  if (pendingMorning && pendingMorning.day === s.w.day) { showMorning(s, pendingMorning.day, pendingMorning.lines); return; }
  if (s.isHost) return;
  const mc = s.w.town?.morningCard as { day: number; lines: string[] } | undefined;
  if (mc && mc.day === s.w.day && morningShown !== mc.day && !s.minigame) showMorning(s, mc.day, mc.lines ?? []);
}
/** ce e de facut azi pentru fiecare (ca sa nu ramaneti fara treaba) */
export const todoLines = (s: S) => todo(s);
export const BRIDGE_CH = BRIDGE_CHAPTER;
function todo(s: S): string[] {
  const b: string[] = [], d: string[] = [];
  if (st(s, 'hens') && ready(s, 'hens')) b.push($t('strânge ouăle'));
  if (st(s, 'cows') && ready(s, 'cows')) b.push($t('mulge vaca'));
  if (st(s, 'florarie')) b.push($t('deschide florăria')); else if (!s.w.furn.standBroken) b.push($t('vinde la tarabă'));
  if (s.chapter >= 1) d.push($t('livrează comanda de la cherestea'));
  const fp = Object.values(parcelsOf(s)); if (fp.some(p => p.stage === 'ripe')) d.push($t('recoltează câmpul copt')); else if (fp.some(p => p.owned && p.stage !== 'sown')) d.push($t('lucrează parcelele'));
  if (s.w.furn.roofBroken) d.push($t('repară acoperișul după furtună'));
  if (s.chapter >= VILLAGE_CHAPTER && PROJECTS.some(p => !projectDone(s, p.id))) b.push($t('contribuie la un proiect al satului'));
  return [b.length ? $t('🐹 Bubu azi: {0}', b.slice(0, 3).join(', ')) : '', d.length ? $t('🐹 Dudu azi: {0}', d.slice(0, 3).join(', ')) : ''].filter(Boolean);
}
/** Primaria: afacerile (vechi), proiectele satului, oamenii de munca, nunta */
export function openHallMenu(s: S) {
  const opts: [string, string, () => void][] = [['🏛️', $t('Afacerile satului (florăria, tâmplăria)'), () => s.hud.openHall()]];
  if (s.chapter >= VILLAGE_CHAPTER) opts.push(['📋', $t('Proiectele satului ({0}/{1})', st(s, 'projectsDone'), PROJECTS.length), () => openProjects(s)]);
  opts.push(['🧑‍🌾', $t('Oameni de muncă ({0})', staffOf(s).length), () => openStaff(s)]);
  if (s.chapter >= WEDDING_CHAPTER) opts.push(['🎻', $t('Nunta: lăutarii (250 lei)'), () => hireMusic(s)]);
  s.choice($t('🏛️ Primăria'), $t('Ce faceți azi la Primărie?'), opts);
}
/** acoperisul stricat de furtuna (actiune la casa) */
export function fixRoof(s: S) {
  if (res(s, 'wood') < 5 || res(s, 'plank') < 2) { s.hud.toast($t('🔨 Pentru acoperiș: 5 lemne și 2 scânduri')); Sfx.play('bad'); return; }
  s.op({ k: 'res', res: 'wood', delta: -5 }); s.op({ k: 'res', res: 'plank', delta: -2 }); s.op({ k: 'furn', key: 'roofBroken', value: false });
  brief(s.me, 'act_scrub', 2); Sfx.play('hammer'); s.hud.toast($t('🔨 {0} acoperișul! Casa e din nou caldă', g(s.myId, $t('Ai reparat'), $t('Ai reparat'))));
}

// ====================================================================== PADUREA PE PARCELE (1.10.0)
// Partea voastra (din Capitolul 2) e ingradita cu un gardulet; alaturi sunt parcele de padure de cumparat. Cand cumparati
// una, gardul se muta mai departe si pe ea aveti copaci de taiat, bolovani, ciuperci si mure (si angajatii lucreaza acolo).
export interface ForestLot { id: string; name: string; x0: number; y0: number; x1: number; y1: number; price: number; sign: { x: number; y: number } }
export const FOREST_CORE = { x0: 8, y0: -37, x1: 30, y1: -8.6 };
export const FOREST_LOTS: ForestLot[] = [
  { id: 'west', name: $t('Pădurea de la apus'), ...FOREST_LOT_RECTS.west, price: 500, sign: { x: 8.6, y: -22 } },
  { id: 'east', name: $t('Pădurea de la răsărit'), ...FOREST_LOT_RECTS.east, price: 500, sign: { x: 28.6, y: -22 } },
  { id: 'north', name: $t('Pădurea de sus'), ...FOREST_LOT_RECTS.north, price: 700, sign: { x: 19, y: -36.4 } },
];
export const lotOwned = (s: S, id: string) => st(s, 'flot-' + id) > 0;
const ownedRects = (s: S) => [FOREST_CORE, ...FOREST_LOTS.filter(l => lotOwned(s, l.id))];
export const forestKey = (s: S) => FOREST_LOTS.filter(l => lotOwned(s, l.id)).map(l => l.id).join(',');
/** marginea padurii voastre: bucati de 1 dala (gard + zid nevazut), doar unde dincolo nu e tot al vostru */
function forestEdges(s: S): { x0: number; y0: number; x1: number; y1: number; vert: boolean }[] {
  const R = ownedRects(s), mine = (x: number, y: number) => R.some(r => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1), out: { x0: number; y0: number; x1: number; y1: number; vert: boolean }[] = [];
  for (const r of R) {
    for (let y = r.y0; y < r.y1 - 0.5; y++) { const y1 = Math.min(y + 1, r.y1); if (!mine(r.x0 - 0.5, y + 0.5)) out.push({ x0: r.x0 - 0.1, y0: y, x1: r.x0 + 0.1, y1, vert: true }); if (!mine(r.x1 + 0.5, y + 0.5)) out.push({ x0: r.x1 - 0.1, y0: y, x1: r.x1 + 0.1, y1, vert: true }); }
    for (let x = r.x0; x < r.x1; x++) if (!mine(x + 0.5, r.y0 - 0.5)) out.push({ x0: x, y0: r.y0 - 0.1, x1: x + 1, y1: r.y0 + 0.1, vert: false });
  }
  return out;
}
/** zidurile nevazute ale padurii (pentru navigare): se schimba cand cumparati o parcela */
export function forestBlocks(s: S) { return s.chapter >= 2 ? forestEdges(s).map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })) : []; }
const lotRnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** 1.10.1: ce creste pe fiecare parcela, ca in padurea voastra (aceeasi desime): copaci pe un caroiaj de 3 dale cu putin
 *  joc, deci intre oricare doua obiecte ramane mereu macar o dala libera si treci peste tot; locurile ramase goale sunt poieni.
 *  Acelasi aranjament se vede si peste gard inainte s-o cumparati (doar ca nu se poate taia). */
function lotLayout(l: ForestLot) {
  const R = lotRnd(l.id.length * 7919 + Math.abs(l.x0) * 31 + 7), pts: { x: number; y: number }[] = [];
  for (let y = Math.ceil(l.y0) + 1; y + 1 < l.y1 - 1; y += 3) for (let x = Math.ceil(l.x0) + 1; x + 1 < l.x1 - 1; x += 3) pts.push({ x: x + (R() < 0.5 ? 0 : 1), y: y + (R() < 0.5 ? 0 : 1) });
  for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
  const area = (l.x1 - l.x0) * (l.y1 - l.y0), n = (k: number) => Math.max(2, Math.round(k * area / 594)); // padurea voastra: 22 x 27 dale
  const out: { kind: string; x: number; y: number; i: number }[] = [];
  let k = 0; const take = (kind: string, c: number) => { for (let i = 0; i < c && k < pts.length; i++, k++) out.push({ kind, ...pts[k], i }); };
  take('rock', n(8)); take('berry', n(5)); take('mush', n(7));
  // copacii nu stau chiar in fata unui bolovan / tufe (pe ecran le-ar ascunde): locurile acelea raman poieni
  const small = out.slice(), rest = pts.slice(k);
  const hides = (q: { x: number; y: number }) => small.some(o => { const dz = (q.x + q.y) - (o.x + o.y), dd = Math.abs((q.x - q.y) - (o.x - o.y)); return dz > 0 && dz <= 6 && dd <= 2.5; });
  let t = 0; for (const q of rest) { if (t >= n(25)) break; if (hides(q)) continue; out.push({ kind: 'tree', ...q, i: t++ }); }
  return out;
}
function placeForest(s: S, push: (f: Furn) => void) {
  if (s.chapter < 2) return;
  forestEdges(s).forEach((e, i) => push({ id: 'st-fence' + i, type: 'fenceline' as any, gx: e.vert ? e.x0 + 0.05 : e.x0, gy: e.vert ? e.y0 : e.y0 + 0.05, w: e.vert ? 0.1 : 1, d: e.vert ? e.y1 - e.y0 : 0.1, solid: false }));
  const ACT: Record<string, { type: string; solid: boolean; act: { id: string; label: string; icon: string } }> = {
    tree: { type: 'pine', solid: true, act: { id: 'chop', label: $t('Taie lemne'), icon: '🪓' } },
    rock: { type: 'rock', solid: true, act: { id: 'mine', label: $t('Sparge piatra'), icon: '⛏️' } },
    berry: { type: 'berrybush', solid: true, act: { id: 'berries', label: $t('Culege mure'), icon: '🫐' } },
    mush: { type: 'mushroom', solid: false, act: { id: 'mushroom', label: $t('Culege ciuperci'), icon: '🍄' } },
  };
  for (const l of FOREST_LOTS) {
    const own = lotOwned(s, l.id);
    if (!own) push({ id: 'st-flot-' + l.id, type: 'lotsign' as any, ...({ price: l.price } as object), gx: l.sign.x - 0.5, gy: l.sign.y - 0.5, w: 1, d: 1, solid: false, action: { id: 'st-flot', label: $t('{0}: de vânzare ({1} lei)', l.name, l.price), icon: '🌲' } });
    for (const o of lotLayout(l)) {
      const a = ACT[o.kind];
      push({ id: `st-fl-${l.id}-${o.kind}${o.i}`, type: (o.kind === 'tree' && o.i % 3 === 0 ? 'tree' : a.type) as any, gx: o.x, gy: o.y, w: 1, d: 1, solid: a.solid, ...(own ? { action: a.act } : {}) });
    }
  }
}
export function openForestLot(s: S) {
  const near = FOREST_LOTS.filter(l => !lotOwned(s, l.id)).sort((a, b) => Math.hypot(a.sign.x - s.me.gx, a.sign.y - s.me.gy) - Math.hypot(b.sign.x - s.me.gx, b.sign.y - s.me.gy))[0];
  if (!near) return;
  const owned = FOREST_LOTS.filter(l => lotOwned(s, l.id)).length;
  s.choice(`🌲 ${near.name}`, $t('O parcelă de pădure lângă a voastră ({0}/{1} după ce o cumpărați). Gardul se mută mai departe și tot ce vedeți peste gard e al vostru: copaci de tăiat, bolovani, ciuperci și mure. Angajații lucrează și aici.', owned + 1, FOREST_LOTS.length + 1), [
    ['🌲', $t('Cumpără ({0} lei)', near.price), () => {
      if ((s.w.money ?? 0) < near.price) { s.hud.toast($t('💰 Parcela costă {0} lei', near.price)); Sfx.play('bad'); return; }
      s.op({ k: 'money', delta: -near.price }); s.op({ k: 'stat', key: 'flot-' + near.id, delta: 1 });
      s.syncPlaced(); Sfx.play('coin'); Sfx.play('good', { delay: 0.3 }); s.me.actor.play('dance_hop');
      s.hud.toast($t('🌲 {0} e a voastră! Gardul s-a mutat mai departe', near.name)); s.log($t('{0} a cumpărat {1} 🌲', s.me.actor.spec.name, near.name));
    }],
  ]);
}

// ====================================================================== OBIECTELE DIN LUME (ferma, parcelele, magazinul, standul de la targ)
export const FARM = { gate: { gx: 24, gy: 13 }, coop: { gx: 26, gy: 5 }, hens: { gx: 26, gy: 8 }, shed: { gx: 31, gy: 4 }, cow: { gx: 32, gy: 8 }, pen: { x0: 37, y0: 4, x1: 43, y1: 10 }, hives: { gx: 27, gy: 0 } };
export function place(s: S, push: (f: Furn) => void) {
  placeForest(s, push);
  if (s.chapter >= FARM_CHAPTER) {
    push({ id: 'st-farmgate', type: 'signpost' as any, gx: FARM.gate.gx, gy: FARM.gate.gy, w: 1, d: 1, solid: true, action: { id: 'st-farm', label: $t('Ferma voastră (animale)'), icon: '🐔' } });
    push({ id: 'st-fields', type: 'signpost' as any, gx: 16, gy: 27, w: 1, d: 1, solid: true, action: { id: 'st-fieldsign', label: $t('Câmpurile de vânzare'), icon: '🟫' } });
    if (st(s, 'hens')) { push({ id: 'st-coop', type: 'coop' as any, gx: FARM.coop.gx, gy: FARM.coop.gy, w: 3, d: 2, solid: true, action: { id: 'st-hens', label: $t('Strânge ouăle'), icon: '🥚' } }); push({ id: 'st-henyard', type: 'hens' as any, gx: FARM.hens.gx, gy: FARM.hens.gy, w: 3, d: 2, solid: false }); }
    if (st(s, 'cows')) { push({ id: 'st-shed', type: 'cowshed' as any, gx: FARM.shed.gx, gy: FARM.shed.gy, w: 4, d: 3, solid: true, action: { id: 'st-cheese', label: $t('Fă brânză (3 lapte)'), icon: '🧀' } }); for (let i = 0; i < Math.min(3, st(s, 'cows')); i++) push({ id: i ? 'st-cow' + i : 'st-cow', type: 'cow' as any, gx: FARM.cow.gx + i * 1.5, gy: FARM.cow.gy + (i % 2) * 0.8, w: 1, d: 1, solid: true, action: { id: 'st-cows', label: st(s, 'cows') > 1 ? $t('Mulge văcuțele ({0})', st(s, 'cows')) : $t('Mulge vaca'), icon: '🥛' } }); }
    if (st(s, 'sheep')) { const P = FARM.pen; push({ id: 'st-pen-n', type: 'fenceline' as any, gx: P.x0 - 0.5, gy: P.y0 - 0.55, w: P.x1 - P.x0 + 1, d: 0.1, solid: true }); push({ id: 'st-pen-s', type: 'fenceline' as any, gx: P.x0 - 0.5, gy: P.y1 - 0.45, w: P.x1 - P.x0 + 1, d: 0.1, solid: true });
      for (let i = 0; i < Math.min(12, st(s, 'sheep')); i++) push({ id: 'st-sheep' + i, type: 'sheep' as any, gx: P.x0 + 0.6 + (i % 4) * 1.4 + (Math.floor(i / 4) % 2) * 0.5, gy: P.y0 + 0.9 + Math.floor(i / 4) * 1.6, w: 1, d: 1, solid: false, ...(i === 0 ? { action: { id: 'st-sheep', label: $t('Tunde oile'), icon: '🧶' } } : {}) }); }
    // 1.10.2: animale fara limita; pe ferma se vad pana la 3 vaci, 12 oi, 8 stupi (restul dau produse la fel)
    for (let i = 0; i < Math.min(8, st(s, 'hives')); i++) push({ id: 'st-hive' + i, type: 'beehive' as any, gx: FARM.hives.gx + (i % 4) * 1.6, gy: FARM.hives.gy - Math.floor(i / 4) * 1.6, w: 1, d: 1, solid: true, action: { id: 'st-hives', label: $t('Strânge mierea'), icon: '🍯' } });
  }
  // furtuna: acoperisul de reparat
  if (s.w.furn.roofBroken) push({ id: 'st-roof', type: 'roofdamage' as any, gx: 8, gy: 12.4, w: 1, d: 1, solid: false, action: { id: 'st-roof', label: $t('Repară acoperișul (5 lemne, 2 scânduri)'), icon: '🔨' } });
  // magazinul din oras
  if (st(s, 'shopBuilt')) {
    if (!CITY_BUILDINGS.some(b => b.id === 'c-ourshop')) CITY_BUILDINGS.push({ id: 'c-ourshop', gx: 230, gy: 30, w: 8, d: 7, h: 96, floors: 3, front: 'y', wall: '#fff0f5', trim: '#ff7aa2', sign: $t('Bubu & Dudu'), signCol: '#ff4d8d', awning: '#ff9ab8', action: { id: 'st-shop', label: $t('Magazinul „Bubu & Dudu”'), icon: '🏪' } });
    push({ id: 'c-ourshop', type: 'cbuilding' as any, gx: 230, gy: 30, w: 8, d: 7, solid: true, action: { id: 'st-shop', label: $t('Magazinul „Bubu & Dudu”'), icon: '🏪' } });
  }
  // 1.11.0: targul orasului (standul) a devenit Targul de Craciun (iarna, in nordul orasului): vezi holidays.ts
}
/** cheia pentru imaginile gata desenate (cand se schimba, se redeseneaza) */
export function storyKey(s: S) { const p = parcelsOf(s); return `${s.w.furn.roofBroken ? 'R' : ''}${forestKey(s)}|${s.chapter}|${st(s, 'projectsDone')}|${Object.entries(p).map(([k, v]) => k + v.stage + Math.floor(v.prog * 4) + (v.crop ?? '')).join(',')}|${st(s, 'shopBuilt')}|${st(s, 'shopLot')}|${st(s, 'bridgeFixed')}`; }

/** actiunile noi (id-uri cu prefixul st-) */
export function action(s: S, id: string, f: Furn) {
  switch (id) {
    case 'st-bridge': openBridge(s); break;
    case 'st-farm': openFarmGate(s); break;
    case 'st-fieldsign': s.hud.toast(s.chapter >= FARM_CHAPTER ? $t('🟫 Atingeți o parcelă ca s-o cumpărați (300-500 lei). Utilajele: laptopul → Utilaje') : $t('🌾 Câmpurile vecinilor')); break;
    case 'st-parcel': openParcel(s, f.id); break;
    case 'st-hens': collect(s, 'hens'); break;
    case 'st-cows': collect(s, 'cows'); break;
    case 'st-sheep': collect(s, 'sheep'); break;
    case 'st-hives': collect(s, 'hives'); break;
    case 'st-cheese': makeCheese(s); break;
    case 'st-roof': fixRoof(s); break;
    case 'st-flot': openForestLot(s); break;
    case 'st-lot': openLot(s); break;
    case 'st-shop': openShop(s); break;
    case 'st-fair': openFair(s); break;
  }
}

// ====================================================================== bucla (o data pe secunda de joc)
let acc = 0, lastMin = -1;
export function tick(s: S, dt: number) {
  acc += dt; if (acc < 1) return; acc = 0;
  partnerMorning(s);
  const gm = s.w.gameMin ?? 0;
  if (lastMin >= 0 && s.isHost && gm > lastMin) growFields(s, Math.min(120, gm - lastMin));
  lastMin = gm;
  // a crescut prietenia cu un satean?
  for (const v of VILLAGERS) if (tierOf(s, v.id) > st(s, `ftier-${v.id}`)) { checkFriend(s, v.id); break; }
  (globalThis as any).__abandoned = abandonedHouses(s);
  (globalThis as any).__vclosed = new Set(PROJECTS.filter(p => !projectDone(s, p.id) && s.chapter <= VILLAGE_CHAPTER + 9).flatMap(p => p.opens));
  (globalThis as any).__parcels = parcelsOf(s);
  (globalThis as any).__season = seasonOf(s.w.day).id;
  (globalThis as any).__lights = projectDone(s, 'lights') || s.chapter < VILLAGE_CHAPTER;
}
export { catPick, CITY_CHAPTER };
