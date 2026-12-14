import { DEV } from '../game/dev';
import { setIconPlayer } from '../ui/icons';
import { Ads } from '../engine/ads';
import { drawDevOverlay } from '../ui/devpanel';
import { Bugs } from '../engine/bugs';
import { setNames, cleanName } from '../game/names';
import { autoCheck } from '../engine/autocheck';
import * as Town from './townctl';
import * as TownUI from '../ui/townui';
import { VILLAGERS, DECOR, HOURS, isOpen } from '../game/town';
import type { ShopConfig } from '../minigames/towngames';
import { makeCars, updateCars, drawCar, carPos, CITY_PATHS, TOWER_DOOR, type Car , drawAptBuilding } from '../world/city';
import { FloorChunks } from '../world/floor';
import { furnIn, onScreen, furnChanged } from '../world/cull';
import { chapterBlocks, houseSmoke } from '../world/country';
import { SpriteCache, cacheable, layered } from '../world/sprites';
import { worldMapImage, topMapImage } from '../ui/minimap';
import { WORLD, ORIGIN, REGION_BY_ID, regionAt, MAIN_ROAD, FOREST_TRACK, STOPS, polyLen, pointAt, projectOn, subLine, type Pt } from '../world/layout';
import { fillTextIcons } from '../ui/icons';
// Scena principala: casa izometrica, cei doi hamsteri, nevoi, activitati, multiplayer.
import { Actor } from '../char/actor';
import { ANIMS, ANIM_LIST } from '../char/anims';
import { Fx } from '../char/fx';
import { NPC_SPECS, drawCharacter, type CharId, type CharSpec } from '../char/draw';
import { Sfx } from '../engine/sfx';
import { Soundscape } from '../engine/soundscape';
import { ErrorLog } from '../engine/errors';
import pkg from '../../package.json';
const APP_VER = pkg.version;
import { RECIPE, RECIPES, canCook, consumeList, bestRecipe, bestDish, dishCount, dishKey, dishesOwned, READY_MEAL } from '../game/food';
import { g } from '../game/gender';
import type { Scene, Game } from '../engine/game';
import { iso, unIso, screenDirToGrid, isoBox, boxOf, TW, TH } from '../world/iso';
import { iconCanvas } from '../ui/icons';
import { FURNITURE, WALLS, MAP_W, MAP_H, YARD_H, YARD_GATE, BACK_GATE, type Furn, type Wall, resetAreas, currentArea, YARD_ITEMS, YARD_ORIG, YARD_REMOVABLE } from '../world/map';
import { drawFurn, drawWall, drawYardFence, drawYardGate, type FurnState } from '../world/furniture';
import { Nav } from '../world/nav';
import { CATALOG, RES_INFO, drawGhost, drawTallGrass, type BuildItem } from '../world/build';
import { GOALS, CHAPTERS, chapterOf, PRICE, INV_INFO } from '../game/economy';
import { orderableChains, itemValue, FLORIST_PAY, orderCost, orderSrc, orderShortfall, BUYABLE } from '../minigames/merge';
import { DESTS, DEST_BY_ID } from '../world/layout';
import { CITY_CHAPTER, BRIDGE_CHAPTER, WEDDING_CHAPTER } from '../game/economy';
import * as Story from './story';
import * as Hol from './holidays';
import { drawSeason } from '../world/season';
import { sawPrice, KEEP_WOOD, nWood, nPlanks } from '../minigames/sawmill';
import { drawItem, MAX_LVL } from '../world/items';
import { CROPS, WET_MIN, plotStage, catCount, catPick, seedKey, drawPlotSoil, drawCropPlant, type Plot } from '../world/garden';
import { ROAD_Y } from '../world/map';
import { HOUSE, floorAt, AREAS, setArea } from '../world/map';
import { irisWipe, drawScooterSide, drawTandemSide, drawStairsScene, drawBusSide, drawTaxiSide, drawTractorSide } from '../world/vehicles';
import { VILLAGE_PATHS } from '../world/village';
import { drawCritter, CRITTER_NAMES, type Critter, type CritterKind } from '../world/forest';
import { ACTIVITIES, type Activity } from '../game/activities';
import { newWorld, moodFrom, tickNeeds, applyOp, clockText, nightAmount, NEEDS, NEED_INFO, SICK_INFO, REQUESTS, type WorldState, type NeedKey } from '../game/state';
import type { NetAdapter, NetEvent, PlayerState, WorldOp } from '../net/types';
import { Hud } from '../ui/hud';
import { Settings } from '../game/settings';
import { MINIGAMES } from '../minigames/registry';
import { drawWorld } from './render';
import { $t } from '../i18n';

export const ACTOR_SCALE = 0.62;
const SPEED = 2.6; // dale / secunda

export interface Pawn {
  id: CharId;
  actor: Actor;
  gx: number; gy: number;
  path: { x: number; y: number }[];
  activity: { a: Activity; t: number; furn: Furn } | null;
  pendingInteract: Furn | null;
  control: 'me' | 'remote' | 'ai';
  remoteTarget?: { gx: number; gy: number; vx?: number; vy?: number; at?: number; age?: number };
  z: number; // inaltimea (cand sta pe obiecte)
  aiT: number;
  facingBack: boolean;
  fleeT?: number;
  lastFurn?: string;
  pendingCrop?: string;
  riding?: boolean;     // conduce un vehicul
  rideKind?: RideKind;
  /** lucrul pe camp cu utilajul (plug, semanatoare, cisterna, combina) */
  fieldOp?: string;
  passenger?: boolean;  // sta in spate pe scuterul celuilalt
  board?: boolean;      // sta pe vehiculul parcat, gata de plecare (asteapta partenerul sau porneste)
  callBoard?: boolean;  // (AI) a fost chemat sa urce in spate
  follow?: boolean;     // (AI) te insoteste peste tot ("Vino cu mine")
  miniObj?: any; miniScore?: number;
}

export type RideKind = 'scooter' | 'bike' | 'tractor' | 'bus' | 'taxi';
/** viteza pe drum (dale / secunda) */
// bicicleta e de 3 ori mai rapida decat mersul pe jos, scuterul de 5 ori (viziunea stabilita)
const RIDE_SPEED: Record<RideKind, number> = { bike: SPEED * 3, scooter: SPEED * 5, tractor: 4.5, bus: 11, taxi: 15 };
/** statisticile care schimba obiectele din lume (vehiculele cumparate, capitolul, podul, afacerile) */
const PLACED_STATS = new Set(['flot-west', 'flot-east', 'flot-north', 'bike', 'scooter', 'chapter', 'bridgeFixed', 'florarie', 'workshop', 'sawmillOpen']);
export interface Ride { kind: RideKind; path: Pt[]; len: number; s: number; v: number; dest: string; duo: boolean; t: number; from?: string; paused?: boolean }

/** un pas din munca unui angajat: mergi la (x,y) [carand], apoi lucreaza `dur` secunde cu animatia `anim`, cu fata spre `aim` */
/** un pas din munca unui angajat: merge la (x, y), face anim cat dur, apoi (pe gazda) Story.staffWork(fx, tid) da rezultatul real */
export interface StaffStep { x: number; y: number; anim?: string; dur?: number; aim?: Pt; haul?: string; done?: string; fx?: string; tid?: string; leave?: boolean; drive?: boolean }
export interface StaffJob { steps: StaffStep[]; i: number; route: Pt[] | null; t: number; at: boolean }
export interface Npc { id: string; kind: string; x: number; y: number; sx?: number; tx: number; state: 'come' | 'wait' | 'leave'; wants: string[]; pay: number; t: number; happy?: boolean; spec?: CharSpec; actor?: Actor }

export const PAIRS = [
  { id: 'hug', label: $t('Îmbrățișare'), icon: '🤗', aAnim: 'hugpose', bAnim: 'hugpose', delay: 0, needs: { love: 15, fun: 4 }, needsB: { love: 15, fun: 4 } },
  { id: 'kiss', label: $t('Pupic'), icon: '💋', aAnim: 'kisspose', bAnim: 'kisspose', delay: 0, needs: { love: 20 }, needsB: { love: 20 } },
  { id: 'slap', label: $t('Palmă la fund'), icon: '🍑', aAnim: 'slap', bAnim: 'slapped', delay: 0.48, needs: { fun: 12, love: 4 }, needsB: { love: 6, fun: 6 } },
  { id: 'bonk', label: $t('Tigaia în cap'), icon: '🍳', aAnim: 'pan', bAnim: 'dizzy', delay: 1.2, needs: { fun: 15 }, needsB: { fun: 4, health: -2 }, only: 'bubu' as CharId },
  { id: 'fartatk', label: $t('Atac cu pârț'), icon: '☁️', aAnim: 'fartback', bAnim: 'faint', delay: 1.0, needs: { fun: 18 }, needsB: { fun: -4, hygiene: -6 }, fart: 30 },
  { id: 'tickle', label: $t('Gâdilat'), icon: '🤭', aAnim: 'laugh', bAnim: 'laugh', delay: 0.2, needs: { fun: 12, love: 6 }, needsB: { fun: 14, love: 6 } },
  { id: 'steal', label: $t('Fură gustarea'), icon: '🍰', aAnim: 'shakebutt', bAnim: 'angry', delay: 0.3, needs: { fun: 14, hunger: 6 }, needsB: { fun: -3 } },
  { id: 'pinch', label: $t('Astupă-i nasul (sforăie!)'), icon: '😴', aAnim: 'wave', bAnim: 'act_sleepbed', delay: 0, needs: {}, needsB: {} },
  { id: 'care', label: $t('Îngrijește'), icon: '🩹', aAnim: 'love', bAnim: 'shy', delay: 0.3, needs: { love: 8 }, needsB: { health: 26, love: 12 }, sickOnly: true },
];

/** sub cata energie esti prea obosit(a) ca sa muncesti (mersul e deja mai incet sub 12) */
const TIRED = 15;
/** cat creste un puiet plantat pana devine copac (timp real) */
const SAPLING_MS = 30 * 60 * 1000;
/** ce poti face si obosit(a): sa mananci, sa te speli, sa dormi, sa te odihnesti, sa mergi cu vehiculele, focul din soba */
const REST_OK = new Set(['sleep', 'snack', 'eat', 'cook', 'toilet', 'bath', 'teeth', 'tv', 'cuddle', 'read', 'bench', 'swing', 'gazebo', 'aquarium', 'coffee', 'gohome', 'forest', 'addwood', 'lightfire', 'read_mail', 'piano', 'carousel']);
type AdNeed = 'energy' | 'hunger' | 'hygiene' | 'sick';

export class WorldScene implements Scene {
  fx = new Fx();
  nav = new Nav();
  floorChunks = new FloorChunks(2);
  /** imaginile obiectelor care nu se misca (desenate o data) */
  sprites = new SpriteCache();
  /** starea lumii "coapte" in podea (noaptea, ce ati cumparat, podul): cand se schimba, se reface */
  bakeKey = '';
  /** ce era taiat / epuizat cand s-a copt podeaua */
  bakedDep: Record<string, boolean> = {};
  /** ce era pus in lume (p-...) la ultima coacere a podelei: tip|pozitie (1.17.5) */
  bakedPlaced: Record<string, string> | null = null;
  /** starea casei cand s-a copt podeaua */
  homeKey = '';
  /** creste la fiecare schimbare a obiectelor adaugate (razoare, constructii, vehicule) */
  placedVersion = 0;
  w: WorldState = newWorld();
  me: Pawn; partner: Pawn;
  cam = { x: 0, y: 0, zoom: 1.4 };
  /** micsorarea de pe drum (vezi mai mult din lume cand mergi cu vehiculul) */
  zoomK = 1;
  get effZoom() { return this.cam.zoom * this.zoomK; }
  keys = new Set<string>();
  joy = { active: false, id: -1, sx: 0, sy: 0, x: 0, y: 0 };
  hud!: Hud;
  shake = 0;
  time = 0;
  saveT = 0; syncT = 0; stateT = 0;
  partnerOnline = false;
  sickT = 4;
  econT = 1;
  warned: Record<string, Record<string, boolean>> = {};
  cars: Car[] = [];
  joyRun = false;
  morningT = 0;
  /** regiunea in care esti (din pozitie): home, forest, village, city, lake, country... sau 'apartment' */
  area = 'home';
  /** harta incarcata: lumea mare sau un interior */
  space: 'world' | 'apartment' = 'world';
  /** drumul cu vehiculul (bicicleta, scuter, tractor, autobuz, taxi), in lume */
  ride: Ride | null = null;
  travel: { t: 0 | number; to: string; from?: string; switched?: boolean; vehicle?: 'tractor' | 'bike' | 'scooter' | 'bus' | 'door' | 'taxi'; withPartner?: boolean } | null = null;
  walkers: { a: Actor; x: number; y: number; tx: number; ty: number; t: number; greetT: number; vid?: string; name?: string; region: 'village' | 'city'; emp?: boolean; paths?: Pt[]; eid?: string; work?: string; working?: boolean; aims?: Pt[]; role?: string; job?: StaffJob; pend?: string[]; off?: boolean; tractor?: boolean }[] = [];
  critters: Critter[] = [];
  timeMult = 1;
  npcs: Npc[] = []; npcSpawnT = 6;
  build: { item: BuildItem | null; gx: number; gy: number; remove: boolean; moving?: Furn | null } | null = null;
  snoring = false; snoreT = 3;
  snd = new Soundscape(this);
  /** lucruri aruncate (moneda in fantana): zboara in arc, apoi cercuri pe apa */
  flings: { x0: number; y0: number; x1: number; y1: number; t: number; dur: number; z1: number }[] = [];
  private netTick = 0; private lastNpcKey = '';
  /** reteta aleasa la aragaz (o citeste minijocul bucatariei) */
  cookRecipe: string | null = null;
  miniInbox: unknown[] = [];
  minigame: { id: string; obj: any } | null = null;
  private listeners: [EventTarget, string, any][] = [];

  constructor(public game: Game, public net: NetAdapter, public myId: CharId) {
    { const m = Math.min(game.w, game.h); this.cam.zoom = m < 500 ? 0.95 : m < 800 ? 1.15 : 1.4; } // zoom potrivit ecranului (telefon / tableta / laptop)
    const other: CharId = myId === 'bubu' ? 'dudu' : 'bubu';
    this.me = this.makePawn(myId, 'me');
    this.partner = this.makePawn(other, 'ai');
  }

  private makePawn(id: CharId, control: Pawn['control']): Pawn {
    const actor = new Actor(id, this.fx);
    actor.scale = ACTOR_SCALE;
    const pawn: Pawn = { id, actor, gx: 6, gy: 10, path: [], activity: null, pendingInteract: null, control, z: 0, aiT: 2, facingBack: false };
    actor.audible = () => this.snd?.audible(pawn) ?? 1; // sunetele personajului: doar cand e langa tine
    // 1.11.2: norisorii, textele, inimioarele lui se vad doar cand e langa tine, pe aceeasi harta (nu unde l-ai vazut ultima oara)
    actor.fxOn = () => pawn === this.me || (this.sameArea() && !this.travel && Math.hypot(pawn.gx - this.me.gx, pawn.gy - this.me.gy) < 22);
    return pawn;
  }
  pawnOf(id: CharId) { return this.me.id === id ? this.me : this.partner; }
  /** (teste) mergi direct intr-o regiune a lumii (in joc nu exista teleportare: se merge pe drum) */
  debugGo(region: string, company?: 'solo' | 'duo') {
    const at: Record<string, { x: number; y: number }> = { home: { x: 5.5, y: 13.6 }, forest: { x: ORIGIN.forest.x + 4.5, y: ORIGIN.forest.y + 22.5 }, village: { x: 101.5, y: 25.2 }, city: { x: 209.5, y: 27.5 } };
    if (region === 'apartment') { this.goArea('apartment', company); return; }
    const p = at[region]; if (!p) return;
    if (this.space !== 'world') this.switchArea('world');
    this.stopActivity(this.me); this.me.path = []; this.me.gx = p.x; this.me.gy = p.y;
    if (company === 'duo' && this.partner.control !== 'remote') { this.aiArea = 'world'; this.stopActivity(this.partner); this.partner.path = []; this.partner.gx = p.x + 0.8; this.partner.gy = p.y + 0.3; }
    const c = iso(p.x, p.y, 30); this.cam.x = c.x; this.cam.y = c.y;
  }
  /** (teste) obiectele de pe harta incarcata */
  get furnList() { return FURNITURE; }

  async enter() {
    resetAreas(); // hartile pornesc curate (altfel obiectele casei se puteau lipi de oras dupa o iesire in meniu)
    worldMapImage(); topMapImage(); // hartile lumii se deseneaza acum, cat e incarcata lumea (nu apartamentul)
    setIconPlayer(this.myId); // fetele din iconite (emote-uri) sunt personajul tau
    this.hud = new Hud(this);
    this.net.onStatus = (s, msg) => this.hud.setNet(s, msg);
    await this.net.connect(Settings.get().net.room, this.myId);
    // 1.12.0: altcineva e deja Bubu (sau Dudu) in casa asta, pe alt telefon: nu intram peste el
    if ((this.net as { taken?: boolean }).taken) {
      try { sessionStorage.setItem('bd-menu-msg', $t('{0} e deja în casă pe alt telefon. Intră ca {1} sau așteaptă să iasă.', this.me.actor.spec.name, this.partner.actor.spec.name)); } catch { /* */ }
      setTimeout(() => this.game.go('menu'), 0); return;
    }
    // incarca salvarea
    let saved = await this.net.loadWorld();
    // si copia din cloud (dupa o reinstalare sau de pe alt telefon): o luam pe cea mai noua
    // joc nou: ignoram salvarile mai vechi decat resetarea (si pe cele din cloud)
    const resetAt = Settings.get().resetAt ?? 0;
    if (saved && saved.ts < resetAt) saved = null;
    if (saved) { try { const w = JSON.parse(saved.json) as WorldState; if (w.v === 1) this.w = { ...newWorld(), ...w }; } catch { /* corupt */ } }
    this.migrateWorld();
    this.migrateChapters();
    // Capitolul 0: casa veche, totul e de facut
    if (this.w.stats.chapter === undefined) {
      this.w.stats.chapter = 0;
      // lume noua: un telefon nou (fara salvare) ia lumea partenerului; un „Joc nou” ales din meniu e mai nou decat ea
      this.w.mod = resetAt || 0;
      Object.assign(this.w.furn, { standBroken: true, standOpen: false, clogged: true, fridgeDirty: true, tubDirty: true, dishesDirty: true, tvBroken: true, fire: 0 });
      this.w.res = { wood: 4, stone: 0, flower: 0, seeds: 3, veg: 2, meals: 0, flour: 2, lemon: 0, hay: 0, egg: 4, milk: 2, water: 2 };
      this.w.money = 10;
      for (const id of ['bubu', 'dudu'] as const) { const c = this.w.chars[id]; c.gx = 6.5 + (id === 'dudu' ? 0.8 : 0); c.gy = 9.5; }
      setTimeout(() => this.hud.showChapter(), 700);
    }
    // completeaza campurile noi in salvarile vechi
    const fresh = newWorld();
    this.w.money ??= fresh.money; this.w.grass ??= {}; this.w.res = { ...fresh.res, ...(this.w.res ?? {}) };
    if (this.w.furn.fire === undefined) this.w.furn.fire = 0;
    if (this.w.furn.standBroken === undefined) { this.w.furn.standBroken = !(this.w.stats.served > 0); this.w.furn.standOpen = false; }
    for (const id of ['bubu', 'dudu'] as const) this.w.chars[id].needs = { ...fresh.chars[id].needs, ...this.w.chars[id].needs };
    if (!this.w.plots) { this.w.plots = {}; for (let x = 9; x <= 11; x++) for (let y = 13; y <= 14; y++) this.w.plots[`${x},${y}`] = { crop: null, prog: 0, wetUntil: 0, fert: 0 }; }
    if ((this.w.res as any).seeds) { this.w.res![seedKey('carrot')] = (this.w.res![seedKey('carrot')] ?? 0) + (this.w.res as any).seeds; delete (this.w.res as any).seeds; }
    this.w.res![seedKey('carrot')] ??= 4; this.w.res![seedKey('tulip')] ??= 2; this.w.res!.water ??= 0;
    this.syncPlaced();
    setTimeout(() => this.hud.refreshGoal(), 50);
    // retea
    this.net.onState = s => this.onRemoteState(s);
    this.net.onStatus = (s, msg) => this.hud.setNet(s, msg);
    this.hud.setNet(this.net.status);
    // te intorci exact unde erai (in lume sau in apartament)
    this.restoreArea();
    this.spawnWalkers(); this.syncWalkers(); this.cars = makeCars(); this.spawnCritters();
    this.floorChunks.reset(this.chunkScale());
    // "cat ai lipsit"
    const last = Number(localStorage.getItem('bd-last-seen-' + this.myId) || 0);
    const news = this.w.log.filter(l => l.ts > last);
    if (news.length) setTimeout(() => this.hud.showLog(news.map(n => n.text)), 600);
    this.bindInput();
    // abia acum primim ce a trimis partenerul (s-a pastrat de la conectare: versiunea lui, sincronizarea lumii)
    this.net.onEvent = e => this.onRemoteEvent(e);
    this.net.onPresence = (_who, on) => this.setPartnerOnline(on);
    // 1.13.0: numele alese (al tau din meniu; in Offline si al partenerului). Merg in lume, deci partenerul il vede
    { const st = Settings.get(), mine = cleanName(st.myName);
      if (mine) this.w.chars[this.myId].name = mine;
      if (this.net.kind !== 'firebase' && cleanName(st.partnerName)) this.w.chars[this.partner.id].name = cleanName(st.partnerName);
      this.applyNames(); this.sendCharSync(); }
    // colectorul de erori: ce stie jocul in clipa raportului
    Bugs.ctx = () => ({ zona: this.area, pozitie: `${this.me.gx.toFixed(2)}, ${this.me.gy.toFixed(2)}`, capitol: this.chapter, zi: this.w.day, ora: `${Math.floor(this.w.minutes / 60)}:${String(Math.floor(this.w.minutes % 60)).padStart(2, '0')}`,
      eu: this.myId, mod: this.net.kind, partener: this.partner.control === 'remote' ? 'online' : 'AI', minijoc: this.minigame?.id ?? '', sarbatoare: this.minigame?.id === 'holiday' ? this.holidayId : '',
      activitate: this.me.activity?.a.id ?? '', vehicul: this.me.riding ? this.me.rideKind ?? '' : '', fps: Math.round(this.fpsAvg), bani: this.w.money });
    Bugs.crumb(`a intrat în joc (${this.net.kind}, ${this.area})`);
    this.ready = true;
  }

  exit() {
    setNames(null);
    this.snd.stop();
    this.save(true);
    resetAreas();
    this.net.disconnect();
    for (const [t, ev, fn] of this.listeners) t.removeEventListener(ev, fn);
    this.hud.destroy();
  }

  // ------------------------------------------------------------------ retea
  private offlineTimer: ReturnType<typeof setTimeout> | null = null;
  private partnerVer = ''; private verWarned = false;
  private joinedToastAt = 0;
  setPartnerOnline(on: boolean) {
    if (on) {
      // a revenit repede (o mica pierdere de semnal): nu mai anuntam nimic
      if (this.offlineTimer) { clearTimeout(this.offlineTimer); this.offlineTimer = null; }
      if (this.partnerOnline) return;
      this.partnerOnline = true; this.partner.control = 'remote'; this.hud.setPartner(true);
      if (Date.now() - this.joinedToastAt > 60000) { this.joinedToastAt = Date.now(); this.hud.toast($t('{0} a intrat în joc! 💞', this.partner.actor.spec.name)); }
      this.sendCharSync();
      // ii spunem ce versiune avem; daca el nu ne spune a lui in 12 s, are o versiune mai veche (fara asta)
      this.net.sendEvent({ t: 'ver', who: this.myId, ver: APP_VER });
      // comparam lumile: cine are lumea mai noua o trimite intreaga (altfel cel venit mai tarziu juca pe o lume veche)
      this.net.sendEvent({ t: 'sync', who: this.myId, mod: this.w.mod ?? 0 });
      setTimeout(() => { if (!this.partnerVer) this.net.sendEvent({ t: 'ver', who: this.myId, ver: APP_VER }); }, 6000);
      setTimeout(() => { if (this.partnerOnline && !this.partnerVer && !this.verWarned) { this.verWarned = true; this.hud.toast($t('⚠️ {0} are o versiune mai veche a jocului. Instalați amândoi ultima versiune ({1})', this.partner.actor.spec.name, APP_VER)); } }, 25000);
      return;
    }
    if (!this.partnerOnline || this.offlineTimer) return;
    // iesirea o anuntam doar daca nu revine in cateva secunde
    this.offlineTimer = setTimeout(() => {
      this.offlineTimer = null; if (!this.partnerOnline) return;
      this.partnerOnline = false; this.partner.control = 'ai'; this.hud.setPartner(false);
      this.hud.toast(g(this.partner.id, $t('{0} a ieșit. Îl joacă AI-ul 🤖', this.partner.actor.spec.name), $t('{0} a ieșit. O joacă AI-ul 🤖', this.partner.actor.spec.name)));
    }, 6000);
  }
  onRemoteState(s: PlayerState) {
    if (s.who !== this.partner.id) return;
    if (!this.partnerOnline) this.setPartnerOnline(true);
    // miscare lina chiar daca pachetele vin neregulat (tunel / date mobile): estimam viteza si o continuam putin
    const now = performance.now(), prev = this.partner.remoteTarget;
    let vx = 0, vy = 0;
    if (prev?.at && s.moving) { const dtS = Math.max(0.03, (now - prev.at) / 1000); vx = (s.gx - prev.gx) / dtS; vy = (s.gy - prev.gy) / dtS; const sp = Math.hypot(vx, vy); if (sp > 6) { vx *= 6 / sp; vy *= 6 / sp; } }
    this.partner.remoteTarget = { gx: s.gx, gy: s.gy, vx, vy, at: now, age: 0 };
    this.partner.actor.flip = s.flip; this.partner.facingBack = s.back;
    this.partner.actor.moving = s.moving;
    this.partner.riding = !!s.riding; this.partner.passenger = !!s.passenger; this.partner.board = !!s.board;
    // 1.17.5 (raport 08.12 „il vad acasa cand el e in apartament”): harta partenerului vine cu fiecare pozitie, nu doar
    // dintr-un eveniment la usa (evenimentele se pierd cand legatura sare); altfel il desenam in lume la coordonatele apartamentului
    if (s.sp) { const c = this.w.chars[this.partner.id] as any; if (s.sp === 'apartment') c.area = 'apartment'; else if (c.area === 'apartment') c.area = regionAt(s.gx, s.gy).id; }
    // ce vehicul are partenerul (inainte nu se trimitea si il vedeai pe scuter cand el era pe bicicleta)
    if (s.rideKind) this.partner.rideKind = s.rideKind; else if (s.riding && !this.partner.rideKind) this.partner.rideKind = (this.w.stats.scooter ?? 0) > 0 && !(this.w.stats.bike ?? 0) ? 'scooter' : 'bike';
  }
  private syncAsked = false;
  /** lumea mai noua venita de la partener: o luam intreaga (raman doar pozitia si zona ta) */
  adoptWorld(json: string, mod: number) {
    if (mod <= (this.w.mod ?? 0)) return;
    let w: WorldState; try { w = JSON.parse(json); } catch { return; }
    if (!w || w.v !== 1) return;
    const mine = this.w.chars[this.myId];
    w.chars[this.myId] = { ...w.chars[this.myId], gx: mine.gx, gy: mine.gy, area: (mine as any).area } as any;
    // 1.18.3: nici lumea venita de la partener nu da ceasul inapoi (lumea lui putea fi salvata de dinainte de reclama)
    if ((w.gameMin ?? 0) < (this.w.gameMin ?? 0)) w.gameMin = this.w.gameMin;
    const prevCh = this.chapter;
    this.w = { ...newWorld(), ...w, mod };
    this.syncPlaced(); this.hud.refreshGoal(); this.dirty = true;
    if (this.chapter !== prevCh) this.hud.toast($t('📖 V-ați sincronizat: {0}', CHAPTERS[Math.min(CHAPTERS.length - 1, this.chapter)].title));
  }
  onRemoteEvent(e: NetEvent) {
    switch (e.t) {
      case 'emote': this.pawnOf(e.who).actor.play(e.anim); if (e.anim === 'fartjump' && this.sameArea()) this.superFart(this.pawnOf(e.who)); break;
      case 'pair': this.runPair(e.who, e.pair, false); break;
      case 'op': {
        const prevCh = this.chapter;
        this.applyLocal(e.op);
        { const k = (e.op as any).k; if (k !== 'need' && k !== 'clock' && k !== 'npcs' && k !== 'char') this.w.mod = this.now(); }
        const ok = e.op as any;
        // 1.12.0: partenerul ti-a facut un martisor (singur, la masa din curte): il ai in piept si afli de el
        if (ok.k === 'stat' && ok.key === 'mpin-' + this.myId && ok.delta) this.gotMartisor();
        if (ok.k === 'stat' && typeof ok.key === 'string' && ok.key.startsWith('goal-')) { const g = GOALS.find(x => 'goal-' + x.id === ok.key); if (g) this.hud.toast($t('✅ Obiectiv: {0} {1}', g.icon, g.text)); this.hud.refreshGoal(); }
        if (this.chapter > prevCh) { this.syncPlaced(); Sfx.play('good'); this.me.actor.play('dance_hop'); setTimeout(() => this.hud.showChapter(CHAPTERS[prevCh].done), 900); }
        break;
      }
      case 'cotravel': {
        // partenerul porneste la drum cu tine: stai in spate / langa el in autobuz sau taxi si mergeti impreuna
        if (this.travel || this.ride || this.minigame || !this.sameArea()) break;
        if ((e.vehicle === 'bike' || e.vehicle === 'scooter') && !this.me.passenger) break; // n-ai urcat in spate: ramai aici
        this.stopActivity(this.me); this.me.path = []; this.me.passenger = true; this.passengerGrace = 3;
        this.hud.closeMenus(); this.hud.setRide('passenger');
        this.hud.toast($t('{0} Mergeți împreună!', ({ bike: '🚲', scooter: '🛵', bus: '🚌', taxi: '🚕', tractor: '🚜' } as Record<string, string>)[e.vehicle] ?? '🚗'));
        break;
      }
      case 'invite': this.onInvite(e); break;
      case 'sync': {
        if (!this.partnerOnline) this.setPartnerOnline(true);
        const mine = this.w.mod ?? 0;
        if (mine > e.mod + 500) { this.save(); this.net.sendEvent({ t: 'world', who: this.myId, mod: mine, json: JSON.stringify(this.w) }); }
        else if (e.mod > mine + 500 && !this.syncAsked) { this.syncAsked = true; this.net.sendEvent({ t: 'sync', who: this.myId, mod: mine }); }
        break;
      }
      case 'world': this.adoptWorld(e.json, e.mod); break;
      case 'ver': {
        // ii raspundem o data cu a noastra (daca mesajul nostru de la intrare s-a pierdut, asa tot o afla)
        if (!this.partnerVer) this.net.sendEvent({ t: 'ver', who: this.myId, ver: APP_VER });
        this.partnerVer = e.ver;
        if (e.ver !== APP_VER && !this.verWarned) { this.verWarned = true; this.hud.toast($t('⚠️ {0} are versiunea {1}, tu {2}. Instalați amândoi ultima versiune ca să meargă totul bine', this.partner.actor.spec.name, e.ver, APP_VER)); }
        break;
      }
      case 'holInvite': this.onHolInvite(e); break;
      case 'inviteReply': {
        if (this.pendingHol?.id === e.id) { this.holReply(e.ok, e.busy); break; }
        const pi = this.pendingInvite; if (!pi || pi.id !== e.id) break;
        clearTimeout(pi.timer); this.pendingInvite = null;
        if (e.ok) { this.hud.toast($t('💞 {0} vine cu tine!', this.partner.actor.spec.name)); pi.go(true); }
        else this.inviteDeclined(pi.go, $t('{0} nu poate acum', this.partner.actor.spec.name));
        break;
      }
      case 'ridecall': {
        const nm = this.partner.actor.spec.name;
        this.hud.toast((e.vehicle === 'bike' ? $t('🚲 {0} te așteaptă pe bicicletă! Atinge-o ca să urci în spate', nm) : $t('🛵 {0} te așteaptă pe scuter! Atinge-l ca să urci în spate', nm)));
        Sfx.play('kiss'); break;
      }
      case 'chat': this.hud.toast(`🐹 ${e.text}`); break;
      case 'mini': this.onMiniEvent(e.who, e.data); break;
      case 'act': {
        const p = this.pawnOf(e.who); if (p.control !== 'remote') break;
        if (e.act && ACTIVITIES[e.act]) {
          const f = FURNITURE.find(x => x.id === e.furn);
          if (f) this.startActivity(p, ACTIVITIES[e.act], f, true);
          // 1.17.5 (raport 08.12): mobila e pe cealalta harta (ea doarme in apartament, tu acasa): nu o gaseam si nu stiam
          // ca doarme, deci timpul nu trecea repede. Tinem minte activitatea (nu se deseneaza: partenerul e pe alta harta)
          else { p.activity = { a: ACTIVITIES[e.act], t: 0, furn: { id: e.furn ?? '', type: e.act, gx: p.gx, gy: p.gy, w: 1, d: 1 } as any }; }
        }
        else if (!e.act && p.activity) { p.activity = null; p.actor.stop(); p.z = 0; p.facingBack = false; }
        break;
      }
    }
  }
  /** aplica local si trimite partenerului */
  op(o: WorldOp) { this.applyLocal(o); this.net.sendEvent({ t: 'op', op: o }); if (o.k !== 'need' && o.k !== 'clock' && o.k !== 'npcs') { this.dirty = true; this.w.mod = this.now(); } }
  /** numele de pe ecran = cele din lume (al partenerului vine cand intra el) */
  private namesKey = '';
  applyNames() {
    // numele tau vine mereu de pe telefonul tau (dupa o sincronizare, lumea partenerului avea copia lui veche)
    const mine = cleanName(Settings.get().myName); if (mine && this.w.chars[this.myId] && this.w.chars[this.myId].name !== mine) { this.w.chars[this.myId].name = mine; this.lastCharSync = ''; }
    const b = this.w.chars.bubu?.name ?? '', d = this.w.chars.dudu?.name ?? '', k = b + '|' + d; if (k === this.namesKey) return; this.namesKey = k; setNames({ bubu: b, dudu: d }); this.hud?.renameCards?.(); }
  /** ora lumii (1.12.0: online = ora serverului; ceasul gresit al unui telefon nu mai face ca lumea lui veche sa para „mai noua”) */
  now() { return this.net.now?.() ?? Date.now(); }
  applyLocal(o: WorldOp) {
    // ceasul gazdei a sarit inainte (de ex. noaptea, cand dormiti, merge de 30 de ori mai repede la ea): orele sarite
    // trec si pentru nevoile personajului tau, altfel te trezeai obosit/obosita desi ai dormit toata noaptea
    if (o.k === 'clock' && !o.force) {
      const jump = (o.gameMin ?? 0) - (this.w.gameMin ?? 0);
      if (jump > 2 && jump < 16 * 60) {
        if (this.minigame?.id === 'bedtime' && this.me.activity?.a.id === 'sleep') this.minigame.obj.abort?.(); // noaptea merge mai departe la gazda: nu mai astepti in rutina
        const p = this.me, asleep = p.activity?.a.id === 'sleep';
        tickNeeds(this.w.chars[p.id], jump / 60, asleep, asleep ? 3 : 0, 0.8);
      }
    }
    if (o.k === 'npcs') { this.mergeNpcs((o.list ?? []) as Npc[]); return; } // lista goala nu ajunge prin Firebase (vine fara camp)
    if (o.k === 'npcServe') { const n = this.npcs.find(x => x.id === o.id); if (n) { n.state = 'leave'; n.happy = true; n.actor?.play('love'); } return; }
    if (o.k === 'char') { if (o.who !== this.myId) Object.assign(this.w.chars[o.who], o.state as object); return; }
    applyOp(this.w, o);
    // vehiculul mutat de partener: il vezi si tu la noul loc. La fel cand partenerul CUMPARA bicicleta / scuterul
    // (inainte se vedea abia cand urca pe ea) sau cand se schimba capitolul / podul (tractorul, gramada de lemne)
    if (o.k === 'place' || o.k === 'unplace' || o.k === 'yard' || o.k === 'veh' || (o.k === 'stat' && PLACED_STATS.has(o.key)) || (o.k === 'furn' && o.key === 'roofBroken')) this.syncPlaced(); // acoperisul reparat dispare pe loc (si la partener)
    if (o.k === 'jar' && o.from !== this.myId) this.hud.toast($t('💌 Ai primit un bilețel în Borcanul cu iubire!'));
  }
  private lastStateKey = ''; private lastStateAt = 0; private lastCharSync = ''; private lastCharAt = 0;
  /** trimite starea personajului (nevoi, haine...); periodic doar daca s-a schimbat ceva */
  sendCharSync(always = true) {
    const c = this.w.chars[this.myId]; c.gx = this.me.gx; c.gy = this.me.gy;
    if (!always) {
      const n = c.needs, key = JSON.stringify({ ...c, gx: 0, gy: 0, needs: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, Math.round(v as number / 3)])) });
      if (key === this.lastCharSync && Date.now() - this.lastCharAt < 30000) return;
      this.lastCharSync = key; this.lastCharAt = Date.now();
    }
    this.net.sendEvent({ t: 'op', op: { k: 'char', who: this.myId, state: c } });
  }
  /** unde e parcat vehiculul: 'home', 'village' (bicicleta, scuterul) sau 'forest' (tractorul) */
  vehAt(kind: string) { return this.w.veh?.[kind] ?? 'home'; }
  /** locul de parcare al fiecarui vehicul */
  parkSpot(kind: string, at: string): { gx: number; gy: number; w: number } {
    const Fo = ORIGIN.forest;
    if (kind === 'tractor') return at === 'forest' ? { gx: Fo.x + 4, gy: Fo.y + 24, w: 2 } : { gx: 19, gy: -4, w: 2 };
    if (at === 'village') return kind === 'bike' ? { gx: 99, gy: 27, w: 1 } : { gx: 100.5, gy: 27, w: 1 }; // la intrarea in sat, in parcarea de la sud de drum
    const d = DEST_BY_ID[at]; if (d && at !== 'home') return { gx: d.park.gx + (kind === 'scooter' ? 1.5 : 0), gy: d.park.gy, w: 1 }; // la cherestea, la lac, la oras
    return kind === 'bike' ? { gx: 4, gy: 23, w: 1 } : { gx: 2, gy: 23, w: 1 };
  }
  /** reconstruieste obiectele adaugate in lume (vehicule, razoare, constructii) + navigarea */
  syncPlaced() {
    if (this.space !== 'world' || currentArea() !== 'world') return;
    const dyn = (id: string) => id === 'h-wood' || /-(bike|scooter|tractor)$/.test(id) || id.startsWith('p-') || id.startsWith('plot:') || id.startsWith('st-') || id === 'c-ourshop';
    for (let i = FURNITURE.length - 1; i >= 0; i--) if (dyn(FURNITURE[i].id)) FURNITURE.splice(i, 1);
    // vehiculele stau unde le-ati lasat: acasa (la indicator) sau in sat (la intrare); tractorul la poarta din spate sau in padure
    // (cat timp cineva merge cu el, vehiculul parcat doar nu se deseneaza; vezi draw)
    for (const k of ['bike', 'scooter'] as const) {
      if (!((this.w.stats[k] ?? 0) > 0)) continue;
      const at = this.vehAt(k), sp = this.parkSpot(k, at), v = at !== 'home';
      FURNITURE.push({ id: (at === 'home' ? 'h-' : at === 'village' ? 'v-' : at + '-') + k, type: (k === 'bike' ? 'parkedbike' : 'parkedscooter') as any, gx: sp.gx, gy: sp.gy, w: 1, d: 1, solid: false, action: { id: k === 'bike' ? 'tripbike' : 'tripscooter', label: k === 'bike' ? $t('Urcă pe bicicletă') : $t('Urcă pe scuter'), icon: k === 'bike' ? '🚲' : '🛵' } }); void v;
    }
    if (this.chapter >= 2) {
      { const at = this.vehAt('tractor'), sp = this.parkSpot('tractor', at); FURNITURE.push({ id: at === 'forest' ? 'f-tractor' : 'h-tractor', type: 'tractor' as any, gx: sp.gx, gy: sp.gy, w: 2, d: 1, solid: true, action: at === 'forest' ? { id: 'gohome', label: $t('Înapoi acasă cu tractorașul'), icon: '🚜' } : { id: 'forest', label: $t('Spre pădure cu tractorașul'), icon: '🚜' } }); }
    }
    // curtea aranjata de voi: copacii, pietrele, tufele, florile, banca, fantana... mutate sau scoase (w.yard)
    { const yard = this.w.yard ?? {};
      for (const f of YARD_ITEMS) { const i = FURNITURE.indexOf(f); if (i >= 0) FURNITURE.splice(i, 1); }
      for (const f of YARD_ITEMS) { const at = yard[f.id]; if (at === 0) continue; const o = YARD_ORIG.get(f.id)!; f.gx = at ? at.gx : o.gx; f.gy = at ? at.gy : o.gy; FURNITURE.push(f); } }
    Story.place(this, f => FURNITURE.push(f));
    // 1.17: indicatorul „Teren de vanzare” dispare dupa ce ati cumparat terenul (raport 26.11)
    if ((this.w.stats.shopLot ?? 0) > 0 || (this.w.stats.shopBuilt ?? 0) > 0) { const i = FURNITURE.findIndex(f => f.id === 'c-lot'); if (i >= 0) FURNITURE.splice(i, 1); }
    Hol.place(this, f => FURNITURE.push(f)); this.holKeyNow = Hol.holKey(this);
    for (const key of Object.keys(this.w.plots ?? {})) { const [x, y] = key.split(',').map(Number); FURNITURE.push({ id: 'plot:' + key, type: 'soilplot', gx: x, gy: y, w: 1, d: 1, solid: false, action: { id: 'plot', label: $t('Răzor'), icon: '🌱' } }); }
    let growNext = Infinity;
    this.fixPlaced();
    for (const p of this.w.placed ?? []) {
      const it = CATALOG.find(c => c.type === p.type); if (!it) continue;
      let type: string = it.type, action = it.action;
      // 1.15.3: puietul creste intai (nu se mai taie pe loc, devenind ciot: raport 25.11); dupa SAPLING_MS e copac adevarat
      if (it.type === 'sapling') {
        const born = parseInt(p.uid.slice(0, -4), 36), age = Date.now() - (Number.isFinite(born) ? born : 0);
        if (age >= SAPLING_MS) type = 'tree';
        else { action = { id: 'sapgrow', label: $t('🌱 Puietul crește… {0}%', Math.floor(age / SAPLING_MS * 100)), icon: '🌱' }; growNext = Math.min(growNext, SAPLING_MS - age); }
      }
      FURNITURE.push({ id: 'p-' + p.uid, type: type as any, gx: p.gx, gy: p.gy, w: it.w, d: it.d, solid: it.solid, action });
    }
    if (growNext < Infinity) { if (this.growTimer) clearTimeout(this.growTimer); this.growTimer = setTimeout(() => { this.growTimer = null; this.syncPlaced(); }, Math.min(growNext + 500, 60000)); }
    furnChanged(); this.placedVersion++;
    if (this.walkers.some(v => v.emp)) this.syncWalkers();
    // 1.17: fasia ingusta dintre perete si pat (inchisa de garderoba) e o fundatura: cand te ridicai din pat, locul liber
    // cel mai apropiat era acolo si ramaneai blocat (raport 26.11). O inchidem, ca sa nu mai poata fi aleasa.
    const bedGap = FURNITURE.find(f => f.id === 'bed' && f.gx === 3 && f.gy === 2) ? [{ x0: 2, y0: 2, x1: 3, y1: 5 }] : [];
    this.nav = new Nav([...this.doorBlocks(), ...this.worldBlocks(), ...bedGap]);
    this.worldNav = this.nav; // angajatii o folosesc si cand sunteti in apartament
    this.navKey = this.blockKey();
  }
  /** 1.17.5: constructiile puse din greseala peste mobila casei (din apartament) sau de mai multe ori pe aceeasi dala:
   *  le strangem si dam materialele inapoi (doar gazda, o singura data; partenerul primeste aceleasi operatii) */
  private placedFixed = false;
  fixPlaced() {
    if (this.placedFixed || !this.isHost || !this.w.placed?.length) return;
    this.placedFixed = true;
    const fixed = FURNITURE.filter(f => f.solid && !YARD_ITEMS.includes(f) && !/^(p-|plot:|st-|c-ourshop)/.test(f.id) && !/^(h|v|f)-/.test(f.id)); // doar mobila fixa (nu curtea mutabila, sarbatorile, vehiculele)
    const taken = new Set<string>(), bad: { uid: string; type: string }[] = [];
    for (const p of this.w.placed) {
      const it = CATALOG.find(c => c.type === p.type); if (!it) continue;
      let ok = true;
      for (let x = p.gx; x < p.gx + it.w && ok; x++) for (let y = p.gy; y < p.gy + it.d && ok; y++) {
        if (taken.has(x + ',' + y) || fixed.some(f => x >= f.gx && x < f.gx + f.w && y >= f.gy && y < f.gy + f.d)) ok = false;
      }
      if (!ok) { bad.push({ uid: p.uid, type: p.type }); continue; }
      for (let x = p.gx; x < p.gx + it.w; x++) for (let y = p.gy; y < p.gy + it.d; y++) taken.add(x + ',' + y);
    }
    if (!bad.length) return;
    const back: Record<string, number> = {};
    for (const b of bad) {
      const it = CATALOG.find(c => c.type === b.type)!;
      for (const [r, n] of Object.entries(it.cost)) back[r] = (back[r] ?? 0) + (n ?? 0);
      // fara syncPlaced recursiv: scoatem direct din lume si trimitem partenerului
      this.w.placed = this.w.placed.filter(q => q.uid !== b.uid); this.net.sendEvent({ t: 'op', op: { k: 'unplace', uid: b.uid } });
    }
    for (const [r, n] of Object.entries(back)) this.op({ k: 'res', res: r, delta: n });
    this.dirty = true; this.w.mod = this.now();
    setTimeout(() => this.hud.toast($t('🧹 Am strâns {0} construcții puse una peste alta (materialele s-au întors)', bad.length)), 1500);
  }
  /** cheia obstacolelor care depind de capitol (cand se schimba, refacem navigarea) */
  navKey = '';
  blockKey() { return `${this.chapter}|${this.bridgeFixed()}|${Story.forestKey(this)}`; }
  /** rezolutia bucatilor de podea si a imaginilor (pasi de 0,25, ca pixelii sa se potriveasca exact) */
  chunkScale() { const d = (globalThis as any).__perfOld ? this.game.dpr : this.game.baseDpr; return Math.round(Math.max(1, Math.min(2, d * Math.max(1, this.cam.zoom))) * 4) / 4; } // 1.17: la rezolutia completa (o schimbare de calitate nu mai reface podeaua)
  depleted(id: string) { return (this.w.nodes?.[id] ?? 0) > Date.now(); }
  isDecor(f: Furn) { return !f.solid && ['soilplot', 'rug', 'plot', 'doormat', 'flowers', 'stonepath', 'heartstone', 'flowerbed', 'wildflower', 'lilypad', 'bridgegap'].includes(f.type as string); }

  // ------------------------------------------------------------------ constructie
  startBuild(item: BuildItem | null, remove = false) {
    // 1.17.5 (rapoarte 07-08.12: garduri peste aragaz, 4 garduri pe aceeasi dala): in apartament constructia ajungea in
    // curtea casei, la aceleasi coordonate (alta harta). Construiti doar in lume: acasa si, pentru puieti, in padure.
    if (this.space !== 'world') { this.hud.toast($t('🔨 Construiți acasă, în curte (în apartament nu se poate)')); Sfx.play('bad'); return; }
    const g = { x: Math.round(this.me.gx + 1), y: Math.round(this.me.gy + 1) };
    this.build = { item, gx: g.x, gy: g.y, remove };
    this.hud.setBuild(this.build);
  }
  endBuild() { this.build = null; this.hud.setBuild(null); }
  canAfford(it: BuildItem) { return Object.entries(it.cost).every(([r, n]) => (this.w.res?.[r] ?? 0) >= (n ?? 0)); }
  canPlace(it: BuildItem, gx: number, gy: number) {
    for (let x = gx; x < gx + it.w; x++) for (let y = gy; y < gy + it.d; y++) {
      // 1.17.1: puietii se pot planta si in padure (raport 29.11 „nu pot pune copacii in padure”); restul doar acasa
      // 1.17.5: doar acasa si in padure (raport 08.12 „pot planta in sat”)
      const home = x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
      if (it.type === 'sapling' ? !(home || (x >= WORLD.x0 && y >= WORLD.y0 && x < WORLD.x1 && y < WORLD.y1 && regionAt(x + 0.5, y + 0.5).id === 'forest')) : !home) return false;
      if (this.nav.isBlocked(x, y)) return false;
      if (FURNITURE.some(f => x >= f.gx && x < f.gx + f.w && y >= f.gy && y < f.gy + f.d)) return false;
      for (const p of [this.me, this.partner]) if (Math.floor(p.gx) === x && Math.floor(p.gy) === y) return false;
    }
    return true;
  }
  buildTap(gx: number, gy: number) {
    const b = this.build!; const tx = Math.floor(gx), ty = Math.floor(gy);
    if (b.remove) {
      // al doilea pas al mutarii: locul nou
      if (b.moving) { this.moveTo(b.moving, tx, ty); return; }
      const f = FURNITURE.find(f => (f.id.startsWith('p-') || YARD_ITEMS.includes(f)) && tx >= f.gx && tx < f.gx + f.w && ty >= f.gy && ty < f.gy + f.d);
      if (!f) { this.hud.toast($t('Atinge un obiect din curte sau construit de voi')); return; }
      const built = f.id.startsWith('p-'), it = built ? CATALOG.find(c => c.type === f.type) : null;
      const gone = !built && YARD_REMOVABLE.has(f.type as string);
      const loot = f.type === 'tree' ? { res: 'wood', n: 4, txt: '+4 🪵' } : f.type === 'rock' ? { res: 'stone', n: 3, txt: '+3 🪨' } : null;
      const opts: [string, string, () => void][] = [['✋', $t('Mută'), () => { b.moving = f; this.hud.setBuild(b); this.hud.toast($t('✋ Atinge locul nou')); }]];
      if (built) opts.push(['🧹', $t('Strânge (primești ½ înapoi)'), () => { if (it) for (const [r, n] of Object.entries(it.cost)) this.op({ k: 'res', res: r, delta: Math.floor((n ?? 0) / 2) }); this.op({ k: 'unplace', uid: f.id.slice(2) }); Sfx.play('wood_drop'); }]);
      else if (gone) opts.push(['🗑️', $t('Scoate') + (loot ? ` (${loot.txt})` : ''), () => {
        if (loot) this.op({ k: 'res', res: loot.res, delta: loot.n });
        this.op({ k: 'yard', id: f.id, at: 0 }); Sfx.play(f.type === 'rock' ? 'mine' : f.type === 'tree' ? 'chop' : 'leaves');
        const p = iso(f.gx + 0.5, f.gy + 0.5, 40); this.fx.burst('puff', p.x, p.y, 8, 6.28, 60, { max: 0.7 }); if (loot) this.fx.text(p.x, p.y - 20, loot.txt, '#2ec4b6', 0.9);
      }]);
      this.choice(`${f.action?.icon ?? '🌿'} ${f.action?.label ?? (f.type === 'bush' ? $t('Tufa') : $t('Florile'))}`, $t('Ce faci cu el?'), opts);
      return;
    }
    if (!b.item) return;
    if (tx !== b.gx || ty !== b.gy) { b.gx = tx; b.gy = ty; Sfx.play('click'); return; }
    this.confirmBuild();
  }
  /** muta un obiect din curte (sau o constructie de-a voastra) pe dala aleasa */
  moveTo(f: Furn, tx: number, ty: number) {
    const b = this.build!;
    const inHouse = (x: number, y: number) => x >= 2 && x <= 13 && y >= 2 && y <= 11;
    for (let x = tx; x < tx + f.w; x++) for (let y = ty; y < ty + f.d; y++) {
      const bad = x < 0 || y < 0 || x >= MAP_W || y >= YARD_H || inHouse(x, y)
        || FURNITURE.some(o => o !== f && (o.solid || o.type === 'soilplot' || o.type === ('flowers' as any) || o.type === ('wildflower' as any)) && x >= o.gx && x < o.gx + o.w && y >= o.gy && y < o.gy + o.d)
        || Object.keys(this.w.plots ?? {}).includes(`${x},${y}`)
        || [this.me, this.partner].some(p => Math.floor(p.gx) === x && Math.floor(p.gy) === y);
      if (bad) { this.hud.toast($t('Nu încape aici ✖ (doar în curte, pe un loc liber)')); Sfx.play('bad'); return; }
    }
    if (f.id.startsWith('p-')) { const uid = f.id.slice(2); this.op({ k: 'unplace', uid }); this.op({ k: 'place', uid, type: f.type, gx: tx, gy: ty }); }
    else this.op({ k: 'yard', id: f.id, at: { gx: tx, gy: ty } });
    b.moving = null; this.hud.setBuild(b);
    const p = iso(tx + f.w / 2, ty + f.d / 2, 30); this.fx.burst('star', p.x, p.y, 8, 6.28, 100, { max: 0.7 }); Sfx.play('pop');
  }
  confirmBuild() {
    const b = this.build; if (!b?.item) return;
    const it = b.item;
    if (!this.canAfford(it)) {
      // 1.16: spune exact ce lipseste si de unde il iei (la rezor scria lemne / pietre / flori, desi trebuie pamant de la magazin)
      const where: Record<string, string> = { wood: $t('taie copaci'), stone: $t('sparge pietre'), flower: $t('culege flori'), soil: $t('cumpără un sac de pământ de la magazinul satului') };
      const miss = Object.entries(it.cost).filter(([r, n]) => (this.w.res?.[r] ?? 0) < (n ?? 0))
        .map(([r, n]) => `${RES_INFO[r as keyof typeof RES_INFO]?.icon ?? ''} ${RES_INFO[r as keyof typeof RES_INFO]?.label ?? r} ${(this.w.res?.[r] ?? 0)}/${n}: ${where[r] ?? ''}`);
      this.hud.toast($t('Îți lipsește: {0}', miss.join(' · '))); Sfx.play('bad'); return;
    }
    if (!this.canPlace(it, b.gx, b.gy)) { this.hud.toast($t('Nu încape aici ✖')); Sfx.play('bad'); return; }
    for (const [r, n] of Object.entries(it.cost)) this.op({ k: 'res', res: r, delta: -(n ?? 0) });
    if (it.type === 'soilplot') { this.op({ k: 'plot', key: `${b.gx},${b.gy}`, plot: { crop: null, prog: 0, wetUntil: 0, fert: 0 } }); this.syncPlaced(); Sfx.play('dig'); Sfx.play('good', { delay: 0.4, vol: 0.6 }); return; }
    const uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.op({ k: 'place', uid, type: it.type, gx: b.gx, gy: b.gy });
    const p = iso(b.gx + it.w / 2, b.gy + it.d / 2, 40);
    this.fx.burst('star', p.x, p.y, 10, 6.28, 120, { max: 0.8 }); this.fx.text(p.x, p.y - 20, $t('{0} Construit!', it.icon), '#ff9f1c', 0.9);
    Sfx.play('hammer'); Sfx.play('hammer', { delay: 0.25 }); Sfx.play('saw', { delay: 0.5, vol: 0.5 }); Sfx.play('good', { delay: 0.9, vol: 0.7 });
    this.op({ k: 'need', who: this.myId, need: 'fun', delta: 5 });
    this.me.actor.play(this.myId === 'dudu' ? 'flex' : 'love'); this.net.sendEvent({ t: 'emote', who: this.myId, anim: this.myId === 'dudu' ? 'flex' : 'love' });
    if (it.coop) this.log($t('{0} a construit {1} {2} pentru voi!', this.me.actor.spec.name, it.label, it.icon));
  }

  log(text: string) { this.op({ k: 'log', text, ts: Date.now() }); }
  dirty = false;
  /** salveaza pe telefon (mereu) si in cloud (cel mult o data la 30 s, sau imediat cand iesi din joc) */
  save(force = false) {
    if (!this.ready || !this.w || !this.me) return;
    for (const p of [this.me, this.partner]) { this.w.chars[p.id].gx = p.gx; this.w.chars[p.id].gy = p.gy; }
    (this.w.chars[this.myId] as any).area = this.area;
    if (this.partner.control !== 'remote') (this.w.chars[this.partner.id] as any).area = this.aiArea;
    // salvarea poarta ora ultimei schimbari reale (nu ora de acum): un telefon care doar a stat nu mai suprascrie progresul celuilalt
    this.w.mod ??= this.w.ts ?? Date.now(); this.w.ts = this.w.mod;
    const json = JSON.stringify(this.w);
    this.net.saveWorld(json, this.w.ts, force);
    this.dirty = false;
    try { localStorage.setItem('bd-last-seen-' + this.myId, String(Date.now())); } catch { /* */ }
  }

  // ------------------------------------------------------------------ input
  private on(t: EventTarget, ev: string, fn: any, opt?: any) { t.addEventListener(ev, fn, opt); this.listeners.push([t, ev, fn]); }
  bindInput() {
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      this.keys.add(e.key.toLowerCase());
      if (this.minigame && e.repeat) return; // tinutul apasat nu mai conteaza ca apasari multiple
      if (this.minigame) { if (e.key === 'Escape') { this.minigame.obj.abort?.(); return; } this.minigame.obj.key?.(e.key.toLowerCase(), true); return; }
      const k = e.key.toLowerCase();
      if (k === 'e' || k === ' ') { e.preventDefault(); this.doAction(); }
      if (k === 'f') this.fartJump();
      if (k === 'q') this.hud.toggleEmotes();
      if (k === 'r') this.hud.togglePairs();
      if (k === 'b') this.build ? this.endBuild() : this.hud.openBuild();
      if (k === 'enter' && this.build) this.confirmBuild();
      const n = parseInt(k); if (n >= 1 && n <= 9) { const list = ANIM_LIST.filter(a => a.kind === 'emote' || a.kind === 'dance'); if (list[n - 1]) this.emote(list[n - 1].id); }
    });
    this.on(window, 'keyup', (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); this.minigame?.obj.key?.(e.key.toLowerCase(), false); });
    // cand inchizi / minimizezi aplicatia: salvam imediat (si in cloud)
    this.on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') this.save(true); });
    this.on(window, 'pagehide', () => this.save(true));
    this.on(window, 'beforeunload', () => this.save(true));
    const cv = this.game.canvas;
    this.on(cv, 'pointerdown', (ev: PointerEvent) => {
      const q = this.game.pt(ev); const e = { clientX: q.x, clientY: q.y, pointerId: ev.pointerId, pointerType: ev.pointerType };
      Sfx.unlock();
      if (this.minigame) {
        const mk = this.miniScale(); e.clientX /= mk; e.clientY /= mk;
        const b = this.minigame.obj.box;
        if (b && e.clientX > b.x + b.w - 64 && e.clientX < b.x + b.w + 6 && e.clientY > b.y - 6 && e.clientY < b.y + 60) { this.minigame.obj.abort?.(); return; } // X-ul: zona mare (degetul pe tableta)
        if (this.minigame.obj.ended) { this.minigame.obj.skipEnd?.(); return; }
        this.minigame.obj.pointer?.('down', e.clientX, e.clientY); return;
      }
      this.hud.closeMenus(); // atingi jocul: se inchid meniurile deschise (emote-uri / impreuna)
      if (e.clientX < this.game.w * 0.45 && e.clientY > this.game.h * 0.45 && e.pointerType !== 'mouse') {
        this.joy = { active: true, id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY };
        return;
      }
      this.tapAt(e.clientX, e.clientY);
    });
    this.on(cv, 'pointermove', (ev: PointerEvent) => {
      const q = this.game.pt(ev); const e = { clientX: q.x, clientY: q.y, pointerId: ev.pointerId, pointerType: ev.pointerType };
      if (this.minigame) { const mk = this.miniScale(); this.minigame.obj.pointer?.('move', e.clientX / mk, e.clientY / mk); return; }
      if (this.joy.active && e.pointerId === this.joy.id) { this.joy.x = e.clientX; this.joy.y = e.clientY; }
      else if (this.build?.item && e.pointerType === 'mouse') { const g = this.screenToGrid(e.clientX, e.clientY); this.build.gx = Math.floor(g.x); this.build.gy = Math.floor(g.y); }
    });
    const up = (ev: PointerEvent) => {
      const q = this.game.pt(ev); const e = { clientX: q.x, clientY: q.y, pointerId: ev.pointerId, pointerType: ev.pointerType };
      if (this.minigame) { const mk = this.miniScale(); this.minigame.obj.pointer?.('up', e.clientX / mk, e.clientY / mk); return; }
      if (e.pointerId === this.joy.id) this.joy.active = false;
    };
    this.on(cv, 'pointerup', up); this.on(cv, 'pointercancel', up);
    this.on(cv, 'wheel', (e: WheelEvent) => { this.cam.zoom = Math.max(0.7, Math.min(2.6, this.cam.zoom * (e.deltaY > 0 ? 0.9 : 1.1))); }, { passive: true });
  }

  screenToGrid(sx: number, sy: number) {
    const wx = (sx - this.game.w / 2) / this.effZoom + this.cam.x;
    const wy = (sy - this.game.h / 2) / this.effZoom + this.cam.y;
    return unIso(wx, wy);
  }

  tapAt(sx: number, sy: number) {
    const g = this.screenToGrid(sx, sy);
    if (this.build) { this.buildTap(g.x, g.y); return; }
    // a atins partenerul?
    const pd = Math.hypot(g.x - this.partner.gx, g.y - this.partner.gy);
    if (pd < 0.9) { this.walkTo(this.partner.gx + 0.7, this.partner.gy + 0.2); this.hud.togglePairs(true); return; }
    // a atins un obiect? (verificam si "inaltimea" obiectului, apasand putin mai jos)
    for (const lift of [0, 0.5, 1.0]) {
      const gg = { x: g.x + lift, y: g.y + lift };
      const f = furnIn(gg.x - 1, gg.y - 1, gg.x + 1, gg.y + 1).find(f => f.action && gg.x >= f.gx && gg.x <= f.gx + f.w && gg.y >= f.gy && gg.y <= f.gy + f.d);
      if (f) { this.goInteract(this.me, f); return; }
    }
    this.walkTo(g.x, g.y);
  }

  walkTo(gx: number, gy: number, pawn = this.me) {
    this.stopActivity(pawn);
    const p = this.nav.path(pawn.gx, pawn.gy, gx, gy);
    if (p) { pawn.path = p; pawn.pendingInteract = null; }
    else if (pawn === this.me) this.fx.text(iso(gx, gy).x, iso(gx, gy).y - 20, '✖', '#999', 0.6);
  }

  goInteract(pawn: Pawn, f: Furn) {
    this.stopActivity(pawn);
    const spot = this.nav.standSpot(f.gx, f.gy, f.w, f.d, pawn.gx, pawn.gy);
    if (!spot) return;
    const p = this.nav.path(pawn.gx, pawn.gy, spot.x, spot.y);
    if (!p) return;
    pawn.path = p; pawn.pendingInteract = f;
    if (!p.length) this.interact(pawn, f);
  }

  // ------------------------------------------------------------------ actiuni
  nearestFurn(pawn: Pawn): Furn | null {
    let best: Furn | null = null, bd = 1.0;
    for (const f of furnIn(pawn.gx - 6, pawn.gy - 6, pawn.gx + 2, pawn.gy + 2)) {
      if (!f.action) continue;
      const cx = Math.max(f.gx, Math.min(pawn.gx, f.gx + f.w)), cy = Math.max(f.gy, Math.min(pawn.gy, f.gy + f.d));
      const d = Math.hypot(pawn.gx - cx, pawn.gy - cy);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }
  nearPartner() { return this.sameArea() && Math.hypot(this.me.gx - this.partner.gx, this.me.gy - this.partner.gy) < 1.7; }

  /** cel mai apropiat satean cu care poti vorbi */
  nearVillager() { if (this.area !== 'village') return null; let best: typeof this.walkers[0] | null = null, bd = 1.5; for (const v of this.walkers) { if (!v.vid) continue; const d = Math.hypot(v.x - this.me.gx, v.y - this.me.gy); if (d < bd) { bd = d; best = v; } } return best; }
  doAction() {
    if (this.me.activity) { this.stopActivity(this.me); return; }
    const vl = this.nearVillager(); if (vl && !this.nearestFurn(this.me)) { vl.t = 4; vl.tx = vl.x; vl.ty = vl.y; vl.a.play('wave'); TownUI.openVillager(this, vl.vid!); return; }
    // intai obiectul de langa tine (copacul, piatra...), ca in eticheta butonului; animalul doar daca nu e nimic altceva
    const f = this.nearestFurn(this.me);
    if (f) { this.interact(this.me, f); return; }
    const cr = this.nearCritter(); if (cr) { this.petCritter(cr); return; }
    if (this.nearPartner()) this.hud.togglePairs(true);
  }

  /** ce actiune se face cu un obiect (depinde de stare) */
  actionFor(f: Furn): { id: string; label: string; icon: string } | null {
    if (!f.action) return null;
    // vehiculul cu care partenerul e pe drum: nu e aici de fapt (se vede doar dupa ce il parcheaza)
    // podul: dupa ce e reparat nu mai are actiune (inainte scria „Podul e rupt” si dupa reparare)
    if (f.id === 'w-bridge-gap') return this.bridgeFixed() ? null : { id: 'st-bridge', label: this.chapter >= BRIDGE_CHAPTER ? $t('Ajută la Podul Mare') : $t('Podul e rupt'), icon: '🌉' };
    // cererea in casatorie: pe banca sau la foisor, cu inelul si cu partenerul langa tine
    if (f.action.id === 'bench' && Story.canPropose(this)) return { id: 'st-propose', label: this.myId === 'dudu' ? $t('Cere-o de soție 💍') : $t('Dudu are o surpriză… 💍'), icon: '💍' };
    { const k = /-bike$/.test(f.id) ? 'bike' : /-scooter$/.test(f.id) ? 'scooter' : /-tractor$/.test(f.id) ? 'tractor' : '';
      if (k && ((this.partner.riding && this.partner.rideKind === k && !this.partner.board && this.sameArea()) || (this.ride && this.ride.kind === k))) return null; }
    if (f.id === 'v-bus' && !this.cityOpen()) return { id: 'v-bus', label: $t('Autobuzul nu circulă (drum închis)'), icon: '🚧' };
    if (f.id === 'toilet' && this.w.furn.clogged) return { id: 'unclog', label: $t('Desfundă toaleta!'), icon: '🪠' };
    if (f.id === 'stand') {
      if (this.w.furn.standBroken) return { id: 'repairstand', label: $t('Repară taraba (6 🪵)'), icon: '🔨' };
      if (!this.w.furn.standOpen) return { id: 'openstand', label: $t('Deschide taraba'), icon: '🧺' };
    }
    if (f.type === 'soilplot') {
      const p = this.w.plots?.[f.id.slice(5)]; if (!p) return null;
      const st = plotStage(p);
      if (st < 0) return { id: 'plant', label: $t('Plantează'), icon: '🌱' };
      if (st === 3) return { id: 'harvest', label: $t('Culege {0}', CROPS[p.crop!].name.toLowerCase()), icon: '🧺' };
      if (p.wetUntil <= (this.w.gameMin ?? 0)) return { id: 'waterplot', label: $t('Udă planta'), icon: '💧' };
      if (!p.fert && (this.w.res?.fert ?? 0) > 0) return { id: 'fertilize', label: $t('Pune îngrășământ'), icon: '✨' };
      return { id: 'growing', label: $t('Crește… {0}%', Math.round(p.prog * 100)), icon: '⏳' };
    }
    if (f.id === 'fridge' && this.w.furn.fridgeDirty) return { id: 'cleanfridge', label: $t('Curăță frigiderul'), icon: '🧽' };
    if (f.id === 'tub' && this.w.furn.tubDirty) return { id: 'scrubtub', label: $t('Spală cada'), icon: '🧽' };
    if (f.id === 'tv' && this.w.furn.tvBroken && this.space !== 'apartment') return { id: 'fixtv', label: $t('Repară televizorul'), icon: '🔧' };
    if (f.id === 'fireplace') return ((this.w.furn.fire as number) ?? 0) > 0 ? { id: 'addwood', label: $t('Pune lemne pe foc'), icon: '🪵' } : { id: 'lightfire', label: $t('Aprinde focul!'), icon: '🔥' };
    if (f.id === 'ns1') return { id: 'lamp', label: this.w.furn.lampOn ? $t('Stinge lampa') : $t('Aprinde lampa'), icon: '💡' };
    if (f.id === 'mail') return { id: 'mail', label: $t('Borcanul cu iubire'), icon: '💌' };
    return f.action;
  }

  interact(pawn: Pawn, f: Furn) {
    if (pawn === this.me) Bugs.crumb(`atinge ${f.action?.label ?? f.type} (${f.id})`);
    if (pawn === this.me && this.ride) return; // pe drum nu faci altceva
    if (pawn.riding && !['village', 'v-home', 'forest', 'gohome', 'ridebike', 'ridescooter', 'tripbike', 'tripscooter'].includes(this.actionFor(f)?.id ?? '')) { pawn.riding = false; if (this.partner.passenger && pawn === this.me) { this.partner.passenger = false; this.partner.gx = pawn.gx + 0.6; this.partner.gy = pawn.gy + 0.3; } }
    const act = this.actionFor(f); if (!act) return;
    pawn.path = []; pawn.pendingInteract = null;
    if (act.id === 'sapgrow') { if (pawn === this.me) { const born = parseInt(f.id.slice(2, -4), 36), left = Math.max(1, Math.ceil((SAPLING_MS - (Date.now() - born)) / 60000)); this.hud.toast($t('{0} · devine copac în ~{1} min', act.label, left)); Sfx.play('pop'); } return; }
    if (act.id === 'lamp') { this.op({ k: 'furn', key: 'lampOn', value: !this.w.furn.lampOn }); Sfx.play('click'); return; }
    if (act.id === 'mail') { if (pawn === this.me) this.hud.openJar(); return; }
    if (act.id === 'dress') { if (pawn === this.me) this.hud.openWardrobe(); return; }
    if (act.id === 'toilet' && this.w.furn.clogged) return;
    if (act.id === 'tripbike' || act.id === 'tripscooter') { if (pawn === this.me) this.boardVehicle(act.id === 'tripbike' ? 'bike' : 'scooter', f); return; }
    if (act.id === 'village') { if (pawn === this.me) this.boardBest(); return; }
    if (act.id === 'bridgeinfo') { if (pawn === this.me) this.hud.toast(this.bridgeFixed() ? $t('🌉 Podul Mare') : $t('🌉 Podul Mare e rupt: lipsesc scânduri. Satul e dincolo de el…')); return; }
    // cheresteaua: tu intri in curtea ei (cantarul, comenzile, gaterul); partenerul AI duce lemnele la cantar
    if (act.id === 'sawmill' && pawn === this.me && this.tired(pawn.id)) { this.tiredOffer(); return; }
    if (act.id === 'sawmill') { if (pawn === this.me) { if (!this.closed('w-sawmill')) this.startCustom('sawmill'); } else if ((this.w.res?.wood ?? 0) > 5 + 2) this.startActivity(pawn, ACTIVITIES.sellwood, f); return; }
    if (act.id === 'woodpile') { if (pawn === this.me) this.hud.toast($t('🪵 Stiva voastră: {0}{1}. Le vindeți la Cheresteaua lui Nea Vasile, pe drum spre lac (azi {2} lei lemnul)', nWood(this.w.res?.wood ?? 0), (this.w.res?.plank ?? 0) ? $t(' și {0}', nPlanks(this.w.res?.plank ?? 0)) : '', sawPrice(this.w.day, this.myId))); return; }
    if (act.id === 'roadblock') { if (pawn === this.me) this.hud.toast(this.cityOpen() ? $t('🏙️ Drumul spre oraș e deschis') : $t('🚧 Drumul spre oraș e închis (lucrări). Se deschide în Capitolul 6')); return; }
    if (act.id === 'mill') { if (pawn === this.me) Story.openMill(this); return; }
    if (act.id === 'forestgate') { if (pawn === this.me) this.hud.toast(this.chapter >= 2 ? $t('🌲 Poarta pădurii e deschisă') : $t('🔒 Pădurea se deschide în Capitolul 2')); return; }
    // casele satenilor: bati la usa si vorbesti cu ei (acasa), chiar daca nu sunt pe strada
    if (act.id === 'st-propose') { if (pawn === this.me) this.playScene('propose', true); return; }
    if (act.id.startsWith('st-h-')) { if (pawn === this.me) Hol.action(this, act.id, f); return; }
    if (act.id.startsWith('st-')) { if (pawn === this.me) Story.action(this, act.id, f); return; }
    if (act.id.startsWith('v-visit-') && pawn === this.me) { const vid = act.id.slice(8); this.me.actor.play('wave'); Sfx.play('doorbell', { vol: 0.6 }); TownUI.openVillager(this, vid); return; }
    if (act.id.startsWith('v-') && pawn === this.me) { this.villageAction(act.id, f); return; }
    if ((act.id.startsWith('c-') || act.id.startsWith('a-')) && pawn === this.me) { this.cityAction(act.id, f); return; }
    if (act.id === 'growing') return;
    if (act.id === 'plant' && !pawn.pendingCrop) {
      const seeds = Object.keys(CROPS).filter(c => (this.w.res?.[seedKey(c)] ?? 0) > 0);
      if (!seeds.length) { if (pawn === this.me) { this.hud.toast($t('N-ai semințe 🌰 — cumpără de la laptop (online) sau din sat')); Sfx.play('bad'); } return; }
      if (pawn === this.me) { this.hud.openSeeds(seeds, crop => { pawn.pendingCrop = crop; this.interact(pawn, f); }); return; }
      pawn.pendingCrop = seeds[Math.floor(Math.random() * seeds.length)];
    }
    if (act.id === 'online') { if (pawn === this.me) this.hud.openVillage('online'); return; }
    if (act.id === 'cook' && pawn === this.me && !this.missing('cook')) { this.hud.openKitchen(rc => { this.cookRecipe = rc; this.startMinigame(RECIPE[rc].method === 'pancakes' ? 'pancakes' : 'cook', ACTIVITIES.cook, f); }); return; }
    if (act.id === 'eat' && !this.missing('eat')) {
      const eat = (key: string) => { const d = dishesOwned(this.w.res ?? {}).find(x => x.key === key); const rc = d?.rc ?? READY_MEAL; this.startActivity(pawn, { ...ACTIVITIES.eat, needs: { ...rc.needs, love: (rc.needs.love ?? 0) + 3 }, text: rc.text, dish: key, fart: rc.fart ?? 10 } as any, f); };
      if (pawn === this.me) { const list = dishesOwned(this.w.res ?? {}); if (list.length === 1) eat(list[0].key); else this.hud.openTable(eat); }
      else eat(bestDish(this.w.res ?? {})?.key ?? 'meals');
      return;
    }
    if (act.id === 'coffee' && pawn === this.me && (this.w.stats[`coffee-${pawn.id}-${this.w.day}`] ?? 0) > 0) { this.hud.toast($t('☕ Ai băut deja cafeaua de azi. Mâine încă una!')); return; }
    if (act.id === 'console' && pawn === this.me && this.w.chars[pawn.id].needs.energy < 10) { this.hud.toast((pawn.id === 'bubu' ? $t('😴 Prea obosită pentru jocuri') : $t('😴 Prea obosit pentru jocuri'))); return; }
    const a = ACTIVITIES[act.id]; if (!a) return;
    // 1.15.0: obosit(a) nu mai muncesti; poti doar sa mergi (si cu bicicleta), sa te speli, sa mananci si sa dormi
    if (pawn === this.me && !REST_OK.has(act.id) && this.tired(pawn.id)) { this.tiredOffer(); return; }
    if (act.id === 'sleep') { const why = this.canSleep(pawn.id); if (why) { if (pawn === this.me) { this.hud.toast(why); Sfx.play('bad'); } return; } (this.w.chars[pawn.id] as any).napStart = (this.w.minutes / 60 >= 6 && this.w.minutes / 60 < 20) ? (this.w.gameMin ?? 0) : null; }
    const need = this.missing(act.id);
    if (need) { if (pawn === this.me) { this.hud.toast(need); Sfx.play('bad'); pawn.actor.play('puppy'); } return; }
    if (act.id === 'forest' || act.id === 'gohome') { if (pawn === this.me) this.tractorRide(act.id === 'forest' ? 'forest' : 'home'); return; }
    if (['chop', 'mine', 'pick', 'mushroom', 'berries'].includes(act.id) && this.depleted(f.id)) { if (pawn === this.me) this.hud.toast($t('Crește la loc curând… 🌱')); return; }
    if (act.id === 'pinch' && pawn === this.me) { this.startMinigame('snore', a, f); return; }
    // minijoc pentru jucator (daca exista)
    if (pawn === this.me && a.minigame && MINIGAMES[a.minigame]) { this.startMinigame(a.minigame, a, f); return; }
    this.startActivity(pawn, a, f);
  }

  /** ce lipseste ca sa poti face activitatea (null = poti) */
  /** noaptea curenta (ziua in care a inceput) */
  nightKey() { const h = this.w.minutes / 60; return h < 12 ? this.w.day - 1 : this.w.day; }
  /** null = te poti culca; altfel motivul */
  canSleep(id: CharId): string | null {
    const h = this.w.minutes / 60;
    if (h >= 20 || h < 6) return null;                       // noaptea: oricand
    const e = this.w.chars[id].needs.energy;
    if (e < 30) return null;                                  // ziua: pui de somn doar cand esti obosit
    return $t('Nu ți-e somn acum (energie {0}%). Te culci seara după 20:00 sau când ești obosit(ă) (sub 30%)', Math.round(e));
  }
  get isHost() { return this.myId === 'bubu' || !this.partnerOnline; }
  missing(id: string): string | null {
    const r = this.w.res ?? {};
    const fuel = (this.w.furn.fire as number) ?? 0;
    switch (id) {
      case 'addwood': return (r.wood ?? 0) < 1 ? $t('N-ai lemne! 🪵 Taie un copac din curte (sau cumpără din sat)') : fuel > 90 ? $t('Soba e plină 🔥') : null;
      case 'lightfire': return (r.wood ?? 0) < 1 ? $t('Ai nevoie de un lemn ca să aprinzi focul 🪵') : null;
      case 'snack': return dishCount(r) + catCount(r, 'veg') < 1 ? $t('Frigiderul e gol! 🧊 Gătește, culege din grădină sau cumpără din sat') : null;
      case 'eat': return dishCount(r) < 1 ? $t('Nu e nimic gătit 🍽️ Gătește la aragaz (ai rețete noi!) sau cumpără mâncare') : null;
      case 'cook': return RECIPES.some(rc => canCook(r, rc)) || catCount(r, 'veg') + (r.fish ?? 0) > 0 ? null : $t('Nu ai ingrediente 🥕🥚 Culege din grădină, pescuiește sau cumpără din sat (ouă, lapte, brânză, carne…)');
      case 'repairstand': return (r.wood ?? 0) < 6 ? $t('Ai nevoie de 6 lemne 🪵 ca să repari taraba (taie copacii din curte)') : null;
      case 'openstand': { const h = this.w.minutes / 60; return h >= 20 || h < 7 ? $t('🌙 E noapte — taraba se deschide dimineața (7:00 - 20:00)') : null; }
      case 'sellwood': return (r.wood ?? 0) <= 5 ? $t('Păstrează măcar 5 lemne pentru sobă 🔥 — mai taie la pădure!') : null;
      case 'drawwater': return (r.water ?? 0) >= 9 ? $t('Ai deja 9 găleți de apă 🪣') : null;
      case 'waterplot': return (r.water ?? 0) < 1 ? $t('N-ai apă! 🪣 Scoate apă din fântână') : null;
      case 'fertilize': return (r.fert ?? 0) < 1 ? $t('N-ai îngrășământ ✨ (se cumpără din sat)') : null;
      case 'mow': return Story.seasonOf(this.w.day).id === 'winter' ? $t('❄️ E zăpadă: iarna iarba nu crește') : Object.keys(this.w.grass ?? {}).length < 3 ? $t('Iarba e încă scurtă 🌱') : null;
    }
    return null;
  }

  economyOnComplete(pawn: Pawn, a: Activity) {
    const r = this.w.res ?? {};
    const mini = pawn.miniObj;
    const P = iso(pawn.gx, pawn.gy, 96);
    const say = (t: string) => this.fx.text(P.x, P.y, t, '#2ec4b6', 0.8);
    switch (a.id) {
      case 'addwood': this.op({ k: 'res', res: 'wood', delta: -1 }); this.op({ k: 'furn', key: 'fire', value: Math.min(100, ((this.w.furn.fire as number) ?? 0) + 25) }); say('-1 🪵  +🔥'); break;
      case 'lightfire': this.op({ k: 'res', res: 'wood', delta: -1 }); this.op({ k: 'furn', key: 'fire', value: 30 }); this.op({ k: 'stat', key: 'fireLit', delta: 1 }); say($t('Focul arde! 🔥')); this.log($t('{0} a aprins focul în sobă 🔥', pawn.actor.spec.name)); break;
      case 'snack': { if ((r.meals ?? 0) > 0) { this.op({ k: 'res', res: 'meals', delta: -1 }); break; } const k = catPick(r, 'veg'); if (k) { this.op({ k: 'res', res: k, delta: -1 }); break; } const d = dishesOwned(r).sort((x, y) => (x.rc.needs.hunger ?? 0) - (y.rc.needs.hunger ?? 0))[0]; if (d) this.op({ k: 'res', res: d.key, delta: -1 }); break; }
      case 'eat': { const key = (a as any).dish ?? bestDish(r)?.key ?? 'meals'; if ((r[key] ?? 0) > 0) this.op({ k: 'res', res: key, delta: -1 }); this.op({ k: 'stat', key: 'mealsEaten', delta: 1 }); break; }
      case 'cook': {
        const rid = pawn === this.me ? (mini?.recipe ?? this.cookRecipe) : null;
        const rc = (rid && RECIPE[rid] && canCook(r, RECIPE[rid]) ? RECIPE[rid] : null) ?? bestRecipe(r);
        if (!rc) { const k = (r.fish ?? 0) > 0 && Math.random() < 0.5 ? 'fish' : catPick(r, 'veg') ?? 'fish'; this.op({ k: 'res', res: k, delta: -1 }); this.op({ k: 'res', res: 'meals', delta: 3 }); this.op({ k: 'stat', key: 'cooked', delta: 1 }); say('+3 🍲'); break; }
        for (const [k, n] of consumeList(r, rc)) this.op({ k: 'res', res: k, delta: -n });
        const q = mini?.rc ? mini.quality : mini?.quality != null ? mini.quality / 3 : 0.6;
        const n = rc.portions + (q > 0.8 ? 1 : 0);
        this.op({ k: 'res', res: dishKey(rc.id), delta: n }); this.op({ k: 'stat', key: 'cooked', delta: 1 }); this.op({ k: 'stat', key: 'cooked_' + rc.id, delta: 1 });
        say(`+${n} ${rc.icon}`); this.log($t('{0} a gătit {1} {2} ({3} porții)', pawn.actor.spec.name, rc.name.toLowerCase(), rc.icon, n));
        this.cookRecipe = null; break;
      }
      case 'repairstand': this.op({ k: 'res', res: 'wood', delta: -6 }); this.op({ k: 'furn', key: 'standBroken', value: false }); this.op({ k: 'stat', key: 'standRepaired', delta: 1 }); this.hud.toast($t('🔨 Taraba e ca nouă! Acum deschide-o ca să vină clienții')); this.log($t('{0} a reparat taraba 🔨🧺', pawn.actor.spec.name)); break;
      case 'openstand': this.op({ k: 'furn', key: 'standOpen', value: true }); this.op({ k: 'stat', key: 'standOpened', delta: 1 }); this.hud.toast($t('🧺 Taraba e deschisă! Vin clienți pe drum')); this.npcSpawnT = Math.min(this.npcSpawnT, 4); break;
      case 'drawwater': this.op({ k: 'res', res: 'water', delta: Math.min(3, 9 - (r.water ?? 0)) }); this.op({ k: 'stat', key: 'waterDrawn', delta: 1 }); say('+3 💧'); break;
      case 'waterplot': case 'fertilize': case 'harvest': case 'plant': this.plotDone(pawn, a.id); break;
      case 'chop': this.op({ k: 'stat', key: 'woodTotal', delta: pawn.id === 'dudu' ? 3 : 2 }); break;
      case 'pick': this.op({ k: 'stat', key: 'flowerTotal', delta: 2 }); break;
      case 'cleanfridge': this.op({ k: 'furn', key: 'fridgeDirty', value: false }); break;
      case 'scrubtub': this.op({ k: 'furn', key: 'tubDirty', value: false }); break;
      case 'fixtv': this.op({ k: 'furn', key: 'tvBroken', value: false }); break;
      case 'dishes': this.op({ k: 'furn', key: 'dishesDirty', value: false }); break;
      case 'unclog': this.op({ k: 'stat', key: 'unclogged', delta: 1 }); break;
      case 'mow': { const hay = mini?.hay ?? 3; this.op({ k: 'grassAll' }); this.op({ k: 'res', res: 'hay', delta: hay }); this.op({ k: 'stat', key: 'mowed', delta: 1 }); say($t('Curte tunsă! +{0} 🌾', hay)); this.log($t('{0} a tuns iarba din curte ✂️', pawn.actor.spec.name)); break; }
    }
  }

  get chapter() { return this.w.stats.chapter ?? 0; }
  /** usile incuiate in Capitolul 0 */
  doorBlocks() {
    if (this.chapter > 0) return [];
    return [{ x0: 5, y0: 11.9, x1: 6, y1: 12.1 }, { x0: 13.9, y0: 9, x1: 14.1, y1: 10 }];
  }
  checkGoals() {
    if (!this.isHost) return; // in multiplayer doar gazda (Bubu) decide obiectivele, ca sa nu se dubleze recompensele
    const ch = chapterOf(this.w);
    for (const g of ch.goals) if (!g.cost && !this.w.stats['goal-' + g.id] && g.done(this.w)) this.completeGoal(g.id);
    if (ch.goals.every(g => this.w.stats['goal-' + g.id]) && this.chapter < CHAPTERS.length - 1) this.advanceChapter();
  }
  /** PROVIZORIU (pentru test): sari la capitolul urmator */
  /** test (doar pe acest telefon): bani si materiale care nu se termina */
  infinite = (() => { try { return DEV && localStorage.getItem('bd-infinite') === '1'; } catch { return false; } })();
  /** 1.12.0: uneltele dezvoltatorului merg doar in lumea de test / 2 tab-uri: casele online (si partenerul) nu se ating */
  get devWorld() { return DEV && this.net.kind !== 'firebase'; }
  devSpeed = 1; devOverlay = false; fpsAvg = 30; private autoT = 0;
  private infT = 0;
  setInfinite(on: boolean) { this.infinite = on; try { localStorage.setItem('bd-infinite', on ? '1' : '0'); } catch { /* fara stocare */ } if (on) this.topUp(); }
  /** umple banii, materialele, ingredientele, semintele si soba (doar ce a scazut, ca sa nu trimitem mereu) */
  topUp() {
    const w = this.w, r = w.res ?? {};
    if ((w.money ?? 0) < 50000) this.op({ k: 'money', delta: 99999 - (w.money ?? 0) });
    const keys = new Set([...Object.keys(RES_INFO), ...Object.keys(INV_INFO), ...Object.keys(CROPS).map(seedKey), ...Object.keys(CROPS), 'hay', 'flour', 'egg', 'milk', 'cheese', 'meat', 'cornmeal', 'rice', 'lemon', 'veg', 'tulip', 'rose', 'sunflower', ...Object.keys(r)]);
    for (const k of keys) { if (k.startsWith('dish_') || k.startsWith('prod_') || k === 'meals') continue; const v = r[k] ?? 0; if (v < 500) this.op({ k: 'res', res: k, delta: 999 - v }); }
    if (((w.furn.fire as number) ?? 0) < 60) this.op({ k: 'furn', key: 'fire', value: 100 });
  }
  devSkipChapter() {
    if (this.chapter >= CHAPTERS.length - 1) { this.hud.toast($t('Ești deja la ultimul capitol făcut')); return; }
    const ch = chapterOf(this.w);
    for (const g of ch.goals) if (!this.w.stats['goal-' + g.id]) this.op({ k: 'stat', key: 'goal-' + g.id, delta: 1 });
    if (this.chapter === 0) { for (const k of ['clogged', 'fridgeDirty', 'tubDirty', 'dishesDirty', 'tvBroken']) if (this.w.furn[k]) this.op({ k: 'furn', key: k, value: false }); if (((this.w.furn.fire as number) ?? 0) < 40) this.op({ k: 'furn', key: 'fire', value: 40 }); }
    this.op({ k: 'res', res: 'wood', delta: 15 }); this.op({ k: 'money', delta: 60 });
    this.advanceChapter();
  }
  advanceChapter() {
    const old = chapterOf(this.w);
    this.op({ k: 'stat', key: 'chapter', delta: 1 });
    this.syncPlaced();
    this.log(old.done);
    Sfx.play('victory'); Sfx.play('applause', { delay: 0.5, vol: 0.6 });
    for (const p of [this.me, this.partner]) p.actor.play('dance_hop');
    const c = iso(this.me.gx, this.me.gy, 90); for (let i = 0; i < 4; i++) setTimeout(() => this.fx.hearts(c.x + (Math.random() - 0.5) * 120, c.y, 8), i * 300);
    setTimeout(() => this.hud.showChapter(old.done), 900);
  }
  completeGoal(id: string) {
    const g = GOALS.find(x => x.id === id); if (!g || this.w.stats['goal-' + id]) return;
    this.op({ k: 'stat', key: 'goal-' + id, delta: 1 });
    if (g.reward.money) this.op({ k: 'money', delta: g.reward.money });
    this.hud.toast($t('✅ Obiectiv: {0} {1}{2}', g.icon, g.text, g.reward.money ? ' · +' + g.reward.money + ' lei' : ''));
    this.log($t('Obiectiv îndeplinit: {0} {1}', g.icon, g.text));
    Sfx.play('good'); this.me.actor.play('dance_hop');
    this.hud.refreshGoal();
  }

  // ------------------------------------------------------------------ clientii (NPC) de la taraba
  mergeNpcs(list: Npc[]) {
    if (this.isHost) return;
    const old = new Map(this.npcs.map(n => [n.id, n]));
    this.npcs = list.map(n => { const o = old.get(n.id); return o ? Object.assign(o, { ...n, x: o.x, y: o.y, actor: o.actor, spec: o.spec, tx: n.x }) : { ...n, tx: n.x }; });
  }
  npcPublic() { return this.npcs.map(({ actor, spec, ...n }) => n); }
  /** clientii florariei (alta lume decat cei de la taraba de acasa) */
  florNpcs: Npc[] = [];
  /** clientii magazinului deschis acum: florarie sau taraba */
  shopNpcs() { return this.storeMode === 'florarie' ? this.florNpcs : this.npcs; }
  spawnNpc(florist = false) {
    const served = this.w.stats.served ?? 0;
    const chains = orderableChains(this.w.res ?? {}, this.w.stats, florist);
    // la taraba vin sateni in haine de zi cu zi; la florarie, cumparatori eleganti (alte personaje, alte haine)
    const kinds = florist ? ['cat', 'fox', 'bunny'] : ['granny', 'pig', 'dog', 'bunny'];
    const n = served > 8 && Math.random() < 0.3 ? 2 : 1;
    const wants: string[] = [];
    for (let i = 0; i < n; i++) {
      const ch = Math.random() < 0.5 ? chains[chains.length - 1] : chains[Math.floor(Math.random() * chains.length)];
      const maxL = Math.min(MAX_LVL[ch], Math.floor(served / 4) + 1);
      const l = Math.floor(Math.random() ** 1.6 * (maxL + 1));
      wants.push(`${ch}:${Math.min(maxL, florist ? Math.max(1, l) : l)}`); // la florarie se cer buchete, nu fire
    }
    (florist ? this.florNpcs : this.npcs).push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind: kinds[Math.floor(Math.random() * kinds.length)], x: florist ? -1 : -12, sx: florist ? -1 : -12, y: ROAD_Y, tx: 0, state: 'come', wants, pay: florist ? FLORIST_PAY(wants.reduce((s, c) => s + itemValue(c), 1)) : wants.reduce((s, c) => s + itemValue(c), 1), t: 0 });
  }
  updateNpcs(dt: number) {
    const host = this.isHost;
    const h = this.w.minutes / 60;
    if (host) {
      this.npcSpawnT -= dt;
      const waiting = this.npcs.filter(n => n.state !== 'leave').length;
      const open = !!this.w.furn.standOpen && !this.w.furn.standBroken;
      if (open && h >= 20) { this.op({ k: 'furn', key: 'standOpen', value: false }); this.hud.toast($t('🌙 Taraba s-a închis pentru noapte')); for (const n of this.npcs) if (n.state !== 'leave') { n.state = 'leave'; n.happy = false; } }
      if (open && this.npcSpawnT <= 0 && h >= 7 && h < 20 && waiting < 3) { this.npcSpawnT = 25 + Math.random() * 25; this.spawnNpc(false); }
      this.stallStaff(dt, h);
    }
    // florăria (doar cât e deschisă, pe telefonul celui care vinde)
    const flor = this.storeMode === 'florarie' && this.minigame?.id === 'merge';
    if (flor) {
      this.florSpawnT -= dt;
      if (this.florSpawnT <= 0 && this.florNpcs.filter(n => n.state !== 'leave').length < 3) { this.florSpawnT = 9 + Math.random() * 9; this.spawnNpc(true); }
      this.stepNpcs(this.florNpcs, dt, true);
      this.florNpcs = this.florNpcs.filter(n => n.x < 24);
    } else if (this.florNpcs.length) this.florNpcs = [];
    this.stepNpcs(this.npcs, dt, host);
    if (host) this.npcs = this.npcs.filter(n => n.x < 34); // pleaca pe drum, spre est
  }
  florSpawnT = 3;
  stallServeT = 0; stallAskT = -999;
  /** vanzatorul de la taraba: vine dimineata, deschide taraba cand ajunge la ea si serveste clientii (8 - 18)
   *  din marfa voastra (inventarul); banii intra pe loc, toti (el are salariul lui) */
  private stallStaff(dt: number, h: number) {
    const e = Story.staffOf(this).find(x => x.role === 'stall'); if (!e || h < 8 || h >= 18 || this.w.furn.standBroken) return;
    if ((e.unpaid ?? 0) > 0 && (this.w.money ?? 0) <= 0) return;
    const v = this.walkers.find(x => x.eid === e.id);
    // e la taraba (nu pe drum): abia acum o deschide. Cand esti departe (apartament, oras, alta parte a hartii) nu-l
    // vezi oricum: e deja la taraba, ca sa nu ramana taraba inchisa toata ziua
    const away = this.space !== 'world' || Math.hypot(this.me.gx - 8, this.me.gy - 23) > 40;
    if (v && away && Math.hypot(v.x - 8.0, v.y - 22.45) > 0.3) { v.x = 8.0; v.y = 22.45; if (v.job) { v.job.at = true; v.job.route = null; } }
    if (v && Math.hypot(v.x - 8.0, v.y - 22.45) > 0.3) return;
    if (!this.w.furn.standOpen) { this.op({ k: 'furn', key: 'standOpen', value: true }); this.npcSpawnT = Math.min(this.npcSpawnT, 3); if (v) { v.a.play('wave'); this.staffSay(v, $t('🧺 Am deschis taraba!')); } if (this.space === 'world' && Math.hypot(this.me.gx - 8, this.me.gy - 23) < 25) this.hud.toast($t('🧺 {0} a deschis taraba', e.name)); }
    // tu servesti chiar acum la taraba: te lasa pe tine
    if (this.minigame?.id === 'merge' && this.storeMode !== 'florarie') return;
    this.stallServeT -= dt;
    const n = this.npcs.find(x => x.state === 'wait');
    if (!n) { this.stallServeT = Math.max(this.stallServeT, 2.5); return; }
    if (this.stallServeT > 0) return;
    this.stallServeT = 7 - Math.min(5, e.skill) * 0.8; // cu cat e mai priceput, cu atat serveste mai repede
    let cost = orderCost(this.w.res ?? {}, n.wants);
    if (!cost) {
      // lipseste faina / lamaile: le cumpara el cu banii vostri (cat la magazin) si serveste clientul
      const sh = orderShortfall(this.w.res ?? {}, n.wants), lei = (sh ?? []).reduce((a, [k, q]) => a + BUYABLE[k] * q, 0);
      if (sh && sh.length && lei < n.pay && (this.w.money ?? 0) >= lei) { // doar daca tot iese castig
        this.op({ k: 'money', delta: -lei }); for (const [k, q] of sh) this.op({ k: 'res', res: k, delta: q });
        const what = sh.map(([k, q]) => `${q} ${k === 'flour' ? $t('făină') : $t('lămâi')}`).join(', ');
        Story.staffNote(this, e, 'cumparat', $t('🧺 {0}: am cumpărat {1} cu {2} lei ca să servesc clienții (marfa se termina)', e.name, what, lei));
        cost = orderCost(this.w.res ?? {}, n.wants);
      }
    }
    if (!cost) {
      // n-aveti marfa pentru ce cere: clientul pleaca, vanzatorul va spune ce lipseste
      const src = n.wants.map(orderSrc).find(Boolean);
      n.state = 'leave'; n.happy = false; if (n.actor) n.actor.mood = 'sulky';
      const msg = src ? $t('n-avem {0} ({1})', src.srcLabel.toLowerCase(), src.where) : $t('n-avem marfă');
      if (v) this.staffSay(v, '😕 ' + msg);
      // il vezi de fiecare data (cel mult o data la 2 minute), nu doar o data pe zi
      if (this.time - this.stallAskT > 120) { this.stallAskT = this.time; const t = $t('🧺 {0} de la tarabă: „Un client a plecat, {1}. Aduceți-mi marfă!”', e.name, msg); this.hud.toast(t); this.log(t); }
      return;
    }
    for (const [k, q] of cost) this.op({ k: 'res', res: k, delta: -q });
    const lei = n.pay;
    this.serveNpc(n.id, lei);
    Story.staffGot(this, e, 'lei', lei); Story.staffGot(this, e, 'served', 1);
    if (v) { v.a.play('wave'); this.staffSay(v, $t('+{0} lei 🧺', lei)); }
  }
  /** misca clientii spre tejghea, ii asaza la rand, pleaca dupa ce sunt serviti */
  private stepNpcs(list: Npc[], dt: number, host: boolean) {
    const slots = [9.6, 8.3, 7.0];
    let si = 0;
    for (const n of list) {
      if (!n.spec) {
        n.spec = NPC_SPECS[n.kind]; n.actor = new Actor('bubu', this.fx, n.spec); n.actor.scale = ACTOR_SCALE * 0.92;
        const fl = list === this.florNpcs, hsh = n.id.charCodeAt(n.id.length - 1);
        n.actor.outfit = fl ? { head: ['joben', 'palarie', 'none'][hsh % 3], face: 'none', neck: hsh % 2 ? 'bowtie' : 'none', body: n.kind === 'fox' ? 'costum' : 'rochie' } as any
          : n.kind === 'granny' ? { head: 'batic', face: 'none', neck: 'scarf', body: 'ie' } as any : { head: ['palarie', 'cap', 'none'][hsh % 3], face: 'none', neck: 'none', body: ['salopeta', 'vesta', 'tricou'][hsh % 3] } as any;
      }
      const a = n.actor!;
      if (host) {
        if (n.state === 'come') { const tx = slots[Math.min(2, si)]; n.x += Math.sign(tx - n.x) * Math.min(Math.abs(tx - n.x), 1.4 * dt); if (Math.abs(tx - n.x) < 0.02) { n.state = 'wait'; a.play('wave'); } }
        else if (n.state === 'wait') { n.t += dt; const tx = slots[Math.min(2, si)]; n.x += Math.sign(tx - n.x) * Math.min(Math.abs(tx - n.x), 1.4 * dt); if (n.t > 120) { n.state = 'leave'; n.happy = false; a.play('angry'); this.hud.toast($t('😤 {0} a plecat supărat(ă) — a așteptat prea mult', n.spec!.name).replace($t('supărat(ă)'), ['bunny', 'granny', 'cat', 'fox'].includes(n.kind) ? $t('supărată') : $t('supărat'))); } }
        else n.x += 1.6 * dt;
      } else { n.x += (n.tx - n.x) * Math.min(1, dt * 4); }
      if (n.state !== 'leave') si++;
      const moving = n.state !== 'wait';
      a.moving = moving && !a.busy; a.flip = 1;
      const s = iso(n.x, n.y); a.x = s.x; a.y = s.y; a.update(dt);
      if (n.state === 'wait' && !a.busy) a.mood = n.t > 80 ? 'sulky' : 'happy';
    }
  }
  serveNpc(id: string, pay: number) {
    const fn = this.florNpcs.find(x => x.id === id);
    if (fn) { fn.state = 'leave'; fn.happy = true; fn.actor?.play('love'); } else this.op({ k: 'npcServe', id });
    this.op({ k: 'money', delta: pay }); this.op({ k: 'stat', key: 'served', delta: 1 });
    const served = this.w.stats.served ?? 0;
    if (served % 5 === 0) this.hud.toast($t('🧺 {0} clienți mulțumiți! Clienții vor cere produse tot mai mari ✨', served));
  }

  plotDone(pawn: Pawn, id: string) {
    const key = (pawn.lastFurn ?? '').replace('plot:', ''); const p = this.w.plots?.[key]; if (!p) return;
    const now = this.w.gameMin ?? 0; const P = iso(pawn.gx, pawn.gy, 96);
    const say = (t: string) => this.fx.text(P.x, P.y, t, '#2ec4b6', 0.8);
    if (id === 'plant' && pawn.pendingCrop && !p.crop) {
      const c = pawn.pendingCrop; pawn.pendingCrop = undefined;
      this.op({ k: 'res', res: seedKey(c), delta: -1 }); this.op({ k: 'plot', key, plot: { crop: c, prog: 0, wetUntil: 0, fert: 0 } });
      this.op({ k: 'stat', key: 'planted', delta: 1 }); say(`🌱 ${CROPS[c].name}`);
    } else if (id === 'waterplot') {
      this.op({ k: 'res', res: 'water', delta: -1 }); this.op({ k: 'plot', key, plot: { ...p, wetUntil: now + WET_MIN } }); say($t('💧 Udat'));
    } else if (id === 'fertilize') {
      this.op({ k: 'res', res: 'fert', delta: -1 }); this.op({ k: 'plot', key, plot: { ...p, fert: 1 } }); say($t('✨ Îngrășat'));
    } else if (id === 'harvest' && p.crop && p.prog >= 1) {
      const c = CROPS[p.crop]; const n = c.yield + (p.fert ? 1 : 0);
      this.op({ k: 'res', res: c.id, delta: n }); this.op({ k: 'plot', key, plot: { crop: null, prog: 0, wetUntil: 0, fert: 0 } });
      this.op({ k: 'stat', key: 'harvested', delta: 1 }); this.op({ k: 'stat', key: c.cat === 'veg' ? 'vegTotal' : 'flowerTotal', delta: n }); this.op({ k: 'stat', key: 'harv-' + c.id, delta: n });
      say(`+${n} ${c.name}`); this.fx.hearts(P.x, P.y, 3);
    }
  }
  /** cresterea plantelor (in minute de joc; merge si cand noaptea trece repede) */
  growPlots() {
    const now = this.w.gameMin ?? 0;
    const last = this.lastGrow ?? now; this.lastGrow = now;
    const dMin = Math.max(0, Math.min(600, now - last)); if (!dMin) return;
    for (const [key, p] of Object.entries(this.w.plots ?? {})) {
      if (!p.crop || p.prog >= 1) continue;
      const wetMin = Math.max(0, Math.min(dMin, p.wetUntil - (now - dMin)));
      const before = plotStage(p);
      p.prog = Math.min(1, p.prog + (wetMin + (dMin - wetMin) * 0.1) * (p.fert ? 1.6 : 1) / CROPS[p.crop].grow);
      if (plotStage(p) !== before && this.isHost) this.op({ k: 'plot', key, plot: { ...p } });
    }
  }
  lastGrow?: number;

  // ------------------------------------------------------------------ lumea: regiuni, interioare, drumuri
  /** harta pe care e AI-ul ('world' sau 'apartment') */
  aiArea = 'world';
  /** unde e partenerul: regiunea (din pozitie) sau 'apartment' */
  partnerArea() {
    const sp = this.partnerSpace();
    return sp === 'apartment' ? 'apartment' : regionAt(this.partner.gx, this.partner.gy).id;
  }
  /** harta partenerului: 'world' sau 'apartment' */
  partnerSpace(): 'world' | 'apartment' {
    if (this.partner.control === 'remote') { const a = (this.w.chars[this.partner.id] as any).area; return a === 'apartment' ? 'apartment' : 'world'; }
    return this.aiArea === 'apartment' ? 'apartment' : 'world';
  }
  /** suntem pe aceeasi harta (amandoi in lume sau amandoi in apartament)? */
  sameArea() { return this.partnerSpace() === this.space; }
  /** usa blocului (scara): intri / iesi din apartament */
  goArea(name: string, company?: 'solo' | 'duo') {
    if (this.travel || this.ride) return;
    const to = name === 'apartment' ? 'apartment' : 'world';
    if (to === this.space) return;
    this.stopActivity(this.me); this.me.path = []; this.hud.closeMenus();
    this.me.riding = false; this.partner.passenger = false; this.hud.setRide(null);
    const withPartner = this.partner.control !== 'remote' ? (company ? company === 'duo' : this.sameArea() && Math.hypot(this.partner.gx - this.me.gx, this.partner.gy - this.me.gy) < (this.partner.follow ? 8 : 4)) : false;
    this.travel = { t: 0, to, from: this.space, vehicle: 'door', withPartner };
    this.hud.setMinigame(true);
  }
  switchArea(name: string) {
    this.game.settle(6000); // 1.17: incarcarea zonei nu inseamna ca aparatul e slab (nu scadem calitatea)
    const from = this.space;
    setArea(name); this.space = name === 'apartment' ? 'apartment' : 'world'; furnChanged();
    this.me.board = false; this.me.riding = false; this.me.passenger = false;
    if (this.partner.control !== 'remote') { this.partner.passenger = false; this.partner.riding = false; this.partner.callBoard = false; }
    if (this.space === 'world') this.syncPlaced(); else { this.syncDecor(); }
    // 1.17.5: partenerul facea ceva pe harta pe care abia ai intrat (doarme in pat): acum gasim mobila adevarata
    { const pa = this.partner, act = pa.activity; if (pa.control === 'remote' && act) { const f = FURNITURE.find(x => x.id === act.furn.id); if (f && f !== act.furn) { pa.activity = null; this.startActivity(pa, act.a, f, true); } } }
    this.floorChunks.reset(); this.sprites.clear();
    // din apartament iesi pe usa blocului, in oras
    const sp = this.space === 'apartment' ? AREAS.apartment.spawn : from === 'apartment' ? { x: TOWER_DOOR.x + 0.6, y: TOWER_DOOR.y + 0.5 } : AREAS.world.spawn;
    this.me.gx = sp.x; this.me.gy = sp.y; this.me.z = 0;
    this.area = this.space === 'apartment' ? 'apartment' : regionAt(sp.x, sp.y).id;
    (this.w.chars[this.myId] as any).area = this.area; this.sendCharSync();
    if (this.travel?.withPartner) { this.aiArea = this.space; this.stopActivity(this.partner); this.partner.path = []; this.partner.gx = sp.x + 0.8; this.partner.gy = sp.y + 0.3; this.partner.z = 0; }
    if (this.space === 'apartment') this.op({ k: 'stat', key: 'aptVisits', delta: 1 });
    const c = iso(this.me.gx, this.me.gy, 30); this.cam.x = c.x; this.cam.y = c.y;
  }
  /**
   * Salvarile de dinainte de lumea mare tineau pozitia in coordonatele zonei (padure / sat / oras);
   * acum toate sunt in coordonatele lumii. O singura data: mutam pozitiile la locul lor din lume.
   */
  /**
   * v1.7: capitolele urmeaza viziunea (9): Casa, Curtea, Padurea, PODUL, Satul renaste, FERMA, Drumul spre oras,
   * Afacerea din oras, Nunta. Salvarile vechi se muta fara sa piarda nimic: vechiul Sat (3) devine 4, vechiul Oras (4) devine 6;
   * cine ajunsese in sat are podul reparat si proiectele satului care existau deja (brutaria, scoala, piata, parcul).
   */
  migrateChapters() {
    const st = this.w.stats;
    if (st.chapV === 2 || st.chapter === undefined) { st.chapV = 2; return; }
    const old = st.chapter;
    if (old >= 3) {
      st.chapter = old === 3 ? 4 : old >= 4 ? 6 : old;
      st.bridgeFixed = 1;
      for (const p of ['bakery', 'school', 'market', 'park']) st['proj-' + p] = 1;
      st.projectsDone = Math.max(st.projectsDone ?? 0, 4);
      for (const g of ['brwood', 'brplank', 'brstone', 'brmeal', 'brmoney', 'brfix']) st['goal-' + g] = 1;
      if (old >= 4) for (const g of ['parcel1', 'plow', 'sow', 'harvestF', 'hens', 'eggs', 'cow', 'cheese', 'bees', 'hire1']) st['goal-' + g] = 1;
    } else if ((st.bridgeFixed ?? 0) > 0) { /* podul reparat inainte (vechiul final de padure): ramane */ }
    st.chapV = 2;
  }
  migrateWorld() {
    const w = this.w as WorldState & { worldV?: number };
    if (w.worldV === 2) return;
    let away = false;
    for (const id of ['bubu', 'dudu'] as const) {
      const c = w.chars[id] as any; const a = c.area as string | undefined;
      if (a === 'forest' || a === 'village' || a === 'city') { const o = ORIGIN[a]; c.gx += o.x; c.gy += o.y; if (a !== 'forest') away = true; }
    }
    // vehiculele: unde le-ati lasat (inainte erau si acasa, si in sat)
    w.veh ??= {};
    for (const k of ['bike', 'scooter']) w.veh[k] ??= 'home';
    w.veh.tractor ??= 'home';
    if (away) { const k = (w.stats.scooter ?? 0) > 0 ? 'scooter' : 'bike'; w.veh[k] = 'village'; }
    w.worldV = 2;
  }
  /** dupa incarcare: aceeasi harta si acelasi loc ca la ultima salvare */
  restoreArea() {
    const mine = (this.w.chars[this.myId] as any).area as string | undefined;
    const ai = (this.w.chars[this.partner.id] as any).area as string | undefined;
    this.aiArea = ai === 'apartment' ? 'apartment' : 'world';
    const inApt = mine === 'apartment' && !!this.w.stats.apartment;
    if (inApt) { setArea('apartment'); this.space = 'apartment'; furnChanged(); this.syncDecor(); }
    const home = { x: 6.5, y: 9.4 };
    for (const p of [this.me, this.partner]) {
      const c = this.w.chars[p.id];
      const sameMap = p === this.me ? true : (this.aiArea === 'apartment') === inApt;
      p.gx = c.gx; p.gy = c.gy;
      if (sameMap && this.nav.hits(p.gx, p.gy)) {
        const sp = inApt ? AREAS.apartment.spawn : home;
        p.gx = sp.x + (p.id === 'dudu' ? 0.8 : 0); p.gy = sp.y;
      }
    }
    this.area = this.space === 'apartment' ? 'apartment' : regionAt(this.me.gx, this.me.gy).id;
    this.lastRegion = this.area;
    const c = iso(this.me.gx, this.me.gy, 30); this.cam.x = c.x; this.cam.y = c.y;
  }
  lastRegion = 'home';
  /** ai intrat intr-o regiune noua (pe jos sau cu vehiculul) */
  onRegion(id: string, prev: string) {
    Bugs.crumb(`intră în ${id}`);
    if (id === 'village') this.op({ k: 'stat', key: 'villageTrips', delta: 1 });
    if (id === 'city') this.op({ k: 'stat', key: 'cityTrips', delta: 1 });
    if (id === 'forest' && prev !== 'forest') this.op({ k: 'stat', key: 'forestTrips', delta: 1 });
    const r = REGION_BY_ID[id];
    if (r && id !== 'country') this.hud.regionBanner(r.icon, r.name);
  }
  /** cum sunt blocate drumurile acum (poarta padurii, podul, bariera spre oras) */
  bridgeFixed() { return this.chapter > BRIDGE_CHAPTER || (this.w.stats.bridgeFixed ?? 0) > 0; }
  worldBlocks() { return this.space === 'world' ? [...chapterBlocks(this.chapter, this.bridgeFixed()), ...Story.forestBlocks(this)] : []; }
  spawnCritters() {
    const kinds: CritterKind[] = ['deer', 'squirrel', 'hedgehog', 'bird', 'squirrel', 'deer', 'hedgehog'];
    this.critters = [];
    kinds.forEach((kind, i) => {
      for (let k = 0; k < 20; k++) { const x = ORIGIN.forest.x + 1 + Math.random() * 19, y = ORIGIN.forest.y + 1 + Math.random() * 20; if (!this.nav.hits(x, y, 0.3)) { this.critters.push({ id: i, kind, x, y, tx: x, ty: y, t: Math.random() * 3, flip: 1, friend: (this.w.stats['friend-' + kind + i] ?? 0) / 3, flee: 0 }); break; } }
    });
  }
  updateCritters(dt: number) {
    if (this.space !== 'world' || this.area !== 'forest') return;
    for (const c of this.critters) {
      c.t -= dt; c.flee = Math.max(0, c.flee - dt);
      const d = Math.hypot(this.me.gx - c.x, this.me.gy - c.y);
      if (d < 1.8 && this.me.actor.moving && c.friend < 1 && c.flee <= 0 && Math.random() < dt * 2) {
        const ax = c.x - this.me.gx, ay = c.y - this.me.gy, l = Math.hypot(ax, ay) || 1;
        const tx = c.x + ax / l * 2.5, ty = c.y + ay / l * 2.5;
        if (!this.nav.hits(tx, ty, 0.3)) { c.tx = tx; c.ty = ty; c.flee = 1.5; }
      } else if (c.t <= 0) {
        c.t = 2 + Math.random() * 4;
        // prietenii te urmeaza de la cativa pasi (cel mult 2), nu se lipesc de tine si te lasa sa lucrezi
        const followers = this.critters.filter(o => o.friend >= 1).sort((a, b) => Math.hypot(this.me.gx - a.x, this.me.gy - a.y) - Math.hypot(this.me.gx - b.x, this.me.gy - b.y)).slice(0, 2);
        if (c.friend >= 1 && d < 7 && followers.includes(c) && !this.me.activity && d > 2.2) { const side = followers.indexOf(c) ? 1 : -1, a = Math.random() * Math.PI; const tx = this.me.gx + side * (1.8 + Math.random() * 0.6), ty = this.me.gy + 1.2 + Math.sin(a) * 0.6; if (!this.nav.hits(tx, ty, 0.3)) { c.tx = tx; c.ty = ty; } }
        else { const tx = c.x + (Math.random() - 0.5) * 3, ty = c.y + (Math.random() - 0.5) * 3; if (!this.nav.hits(tx, ty, 0.3)) { c.tx = tx; c.ty = ty; } }
      }
      const dx = c.tx - c.x, dy = c.ty - c.y, dd = Math.hypot(dx, dy);
      if (dd > 0.05) { const sp = (c.flee > 0 ? 2.2 : 0.9) * dt; c.x += dx / dd * Math.min(sp, dd); c.y += dy / dd * Math.min(sp, dd); const s = iso(dx, dy); if (Math.abs(s.x) > 0.01) c.flip = s.x > 0 ? 1 : -1; }
    }
  }
  nearCritter() { if (this.area !== 'forest') return null; let best: Critter | null = null, bd = 1.4; for (const c of this.critters) { const d = Math.hypot(this.me.gx - c.x, this.me.gy - c.y); if (d < bd) { bd = d; best = c; } } return best; }
  petCritter(c: Critter) {
    const was = c.friend >= 1;
    c.friend = Math.min(1, c.friend + 0.34); c.t = 3; c.tx = c.x; c.ty = c.y;
    this.op({ k: 'stat', key: 'friend-' + c.kind + c.id, delta: 1 });
    this.me.actor.play('love'); this.net.sendEvent({ t: 'emote', who: this.myId, anim: 'love' });
    const p = iso(c.x, c.y, 30); this.fx.hearts(p.x, p.y, 5); Sfx.play('kiss');
    this.op({ k: 'need', who: this.myId, need: 'fun', delta: 6 }); this.op({ k: 'need', who: this.myId, need: 'love', delta: 3 });
    if (!was && c.friend >= 1) { this.op({ k: 'stat', key: 'petFriends', delta: 1 }); this.hud.toast($t('💕 {0} e prietenul tău acum! Te urmează prin pădure', CRITTER_NAMES[c.kind])); this.log($t('{0} s-a împrietenit cu {1} din pădure 🌲💕', this.me.actor.spec.name, CRITTER_NAMES[c.kind].toLowerCase())); }
    else this.fx.text(p.x, p.y - 30, `${CRITTER_NAMES[c.kind]} ${c.friend >= 1 ? '💕' : $t('se apropie…')}`, '#ff4d6d', 0.8);
  }


  // ------------------------------------------------------------------ satul
  /** satenii si orasenii care se plimba (o data, la intrarea in joc: traiesc in lume tot timpul) */
  spawnWalkers() {
    const kinds = Object.keys(NPC_SPECS);
    this.walkers = [];
    for (const region of ['village', 'city'] as const) {
      const PATHS = region === 'city' ? CITY_PATHS : VILLAGE_PATHS;
      for (let i = 0; i < (region === 'city' ? 12 : 8); i++) {
        const p = PATHS[i % PATHS.length];
        const a = new Actor('bubu', this.fx, NPC_SPECS[kinds[i % kinds.length]]); a.scale = ACTOR_SCALE * 0.92;
        if (kinds[i % kinds.length] === 'granny') a.outfit = { head: 'batic', face: 'none', neck: 'none', body: 'ie' };
        else if (region === 'city') a.outfit = { head: ['none', 'joben', 'none', 'palarie'][i % 4], face: 'none', neck: 'none', body: ['costum', 'rochie', 'tricou', 'pulover', 'costum'][i % 5] };
        else if (i % 3 === 0) a.outfit = { head: i % 2 ? 'palarie' : 'none', face: 'none', neck: 'none', body: ['vesta', 'salopeta', 'tricou', 'rochita'][i % 4] };
        const wk = { a, x: p.x + (Math.random() - 0.5), y: p.y + (Math.random() - 0.5) * 0.6, tx: p.x, ty: p.y, t: Math.random() * 3, greetT: 0, region } as WorldScene['walkers'][number];
        // in sat: satenii cu nume (vorbesti cu ei, au cereri, va imprieteniti)
        if (region === 'village' && i < VILLAGERS.length) { const v = VILLAGERS[i]; wk.vid = v.id; wk.name = v.name; a.spec = NPC_SPECS[v.spec]; if (v.spec === 'granny') a.outfit = { head: 'batic', face: 'none', neck: 'none', body: 'ie' }; }
        this.walkers.push(wk);
      }
    }
  }
  updateWalkers(dt: number) {
    // 1.12.0: angajatii muncesc oriunde ati fi (si cand sunteti in apartament), pe harta lumii
    if (this.space !== 'world') { for (const v of this.walkers) if (v.emp && v.job) this.updateStaff(v, dt); return; }
    const gatherNow = Hol.gather(this);
    const GREET = [$t('Bună ziua! 🌸'), $t('Ce zi frumoasă! ☀️'), $t('Să trăiți! 😊'), $t('Ați fost la piață? 🧺'), $t('Ce haine faine! 👗'), $t('Vă stă bine împreună! 💕')];
    for (const v of this.walkers) {
      const md = Math.hypot(this.me.gx - v.x, this.me.gy - v.y);
      // angajatii lucreaza si cand nu-i vezi (merg in padure, cara, servesc); ceilalti, departe de tine, stau (bateria)
      if (v.emp && v.job) { this.updateStaff(v, dt); if (v.off) continue; if (md < 1.4 && v.greetT <= 0 && !this.ride && !v.a.busy) { v.greetT = 20; const q0 = iso(v.x, v.y, 96); this.fx.text(q0.x, q0.y, $t('Bună ziua! Muncim 💪'), '#7a5a4a', 0.75); } v.greetT -= dt; const q = iso(v.x, v.y); v.a.x = q.x; v.a.y = q.y; if (md < 45) v.a.update(dt); continue; }
      // departe de tine nu se misca (nu se vede oricum): economisim bateria
      if (md > 45) continue;
      const PATHS = v.paths ?? (v.region === 'city' ? CITY_PATHS : VILLAGE_PATHS);
      v.t -= dt; v.greetT -= dt;
      // sarbatorile: satenii se aduna (petrecerea din piata, nunta Inei, bradul de Craciun) si danseaza
      const gat = v.vid && v.region === 'village' ? gatherNow : null;
      if (gat && v.t <= 0 && Math.hypot(v.tx - v.x, v.ty - v.y) < 0.1) {
        const i = VILLAGERS.findIndex(x => x.id === v.vid), a = (i / VILLAGERS.length) * Math.PI * 2 + this.time * 0.02;
        const far = Math.hypot(v.x - gat.x, v.y - gat.y) > gat.r + 1.5;
        if (far) { const pth = this.nav.path(v.x, v.y, gat.x + Math.cos(a) * gat.r, gat.y + Math.sin(a) * gat.r * 0.7); const nx = pth?.[Math.min(1, (pth?.length ?? 1) - 1)]; if (nx) { v.tx = nx.x; v.ty = nx.y; } v.t = 0; }
        else { v.t = 1.5 + Math.random() * 2.5; const tx = gat.x + Math.cos(a + Math.random() * 0.6) * gat.r * (0.7 + Math.random() * 0.3), ty = gat.y + Math.sin(a) * gat.r * 0.7; if (!this.nav.hits(tx, ty)) { v.tx = tx; v.ty = ty; } if (gat.dance && !v.a.busy) v.a.play(['dance_hop', 'dance_wave', 'dance_disco', 'love'][Math.floor(Math.random() * 4)]); }
      }
      if (!gat && v.t <= 0 && Math.hypot(v.tx - v.x, v.ty - v.y) < 0.1) { v.t = 2 + Math.random() * 5; const p = PATHS[Math.floor(Math.random() * PATHS.length)]; const tx = p.x + (Math.random() - 0.5) * 1.2, ty = p.y + (Math.random() - 0.5) * 0.8; if (!this.nav.hits(tx, ty)) { v.tx = tx; v.ty = ty; } }
      const dx = v.tx - v.x, dy = v.ty - v.y, d = Math.hypot(dx, dy);
      if (d > 0.05 && v.t <= 0) { const sp = 1.1 * dt; const nx = v.x + dx / d * Math.min(sp, d), ny = v.y + dy / d * Math.min(sp, d); if (!this.nav.hits(nx, ny, 0.18)) { v.x = nx; v.y = ny; } else { v.tx = v.x; v.ty = v.y; } const s = iso(dx, dy); if (Math.abs(s.x) > 0.01) v.a.flip = s.x > 0 ? 1 : -1; v.a.moving = true; }
      else v.a.moving = false;
      if (md < 1.4 && v.greetT <= 0 && !this.ride) { v.greetT = 12; v.a.play('wave'); const q = iso(v.x, v.y, 96); this.fx.text(q.x, q.y, GREET[Math.floor(Math.random() * GREET.length)], '#7a5a4a', 0.75); }
      const q = iso(v.x, v.y); v.a.x = q.x; v.a.y = q.y; v.a.update(dt);
    }
  }
  /** institutia e inchisa la ora asta? (afiseaza programul) */
  closed(id: string) {
    const h = this.w.minutes / 60; const H = HOURS[id];
    if (!H || isOpen(id, h)) return false;
    this.hud.toast($t('🌙 E închis acum. Program: {0}:00 – {1}:00', H[0], H[1] === 24 ? '24' : H[1])); Sfx.play('bad'); return true;
  }
  villageAction(id: string, f: Furn) {
    const st = this.w.stats;
    if (this.closed(id)) return;
    // satul renaste: cladirile inchise pana la proiectul lor de la Primarie
    { const cl = Story.villageClosed(this, id); if (cl) { this.hud.toast((cl.id === 'school' || cl.id === 'market' ? $t('🔒 {0} {1} e închisă de ani de zile. O redeschideți prin proiectul de la Primărie', cl.icon, cl.name) : $t('🔒 {0} {1} e închis de ani de zile. Îl redeschideți prin proiectul de la Primărie', cl.icon, cl.name))); Sfx.play('bad'); return; } }
    switch (id) {
      case 'v-grocery': Town.villageGrocery(this); break;
      case 'v-post': TownUI.openJob(this, 'post'); break;
      case 'v-bakery': this.choice($t('🥖 Brutăria'), $t('Cumperi pâine sau lucrezi o tură?'), [['🛒', $t('Cumpără pâine'), () => Town.villageBakeryShop(this)], ['👩‍🍳', (this.myId === 'bubu' ? $t('Lucrează ca brutăriță') : $t('Lucrează ca brutar')), () => TownUI.openJob(this, 'bakery')], ...(this.chapter >= WEDDING_CHAPTER ? [['🎂', $t('Tortul de nuntă (300 lei)'), () => Story.buyCake(this)] as [string, string, () => void]] : [])]); break;
      case 'v-clinic': this.choice($t('🩺 Dispensarul satului'), $t('Doctorița Rita vă îngrijește și vă dă medicamente.'), [['🩺', $t('Consult (vindecă boala) · {0} lei', PRICE.consultVillage), () => { const e = Town.cure(this, PRICE.consultVillage); this.hud.toast(e ?? $t('🩺 Gata, sănătoși! Să nu mai răciți 💕')); Sfx.play(e ? 'bad' : 'good'); }], ['💊', $t('Farmacia'), () => Town.pharmacy(this, false)]]); break;
      case 'v-board': TownUI.openBoard(this); break;
      case 'v-clothes': this.hud.openClothes('sat'); break;
      case 'v-market': Town.villageMarket(this); break;
      case 'v-hall': Story.openHallMenu(this); break;
      case 'v-home': this.boardBest(); break;
      case 'v-bus': {
        // autobuzul merge spre oras doar dupa ce s-a deschis drumul (Capitolul 6)
        if (!this.cityOpen()) { this.hud.toast($t('🚧 Drumul spre oraș e închis (lucrări): autobuzul nu circulă încă. Se deschide în Capitolul 6')); Sfx.play('bad'); return; }
        this.askCompany('bus', $t('Autobuzul spre oraș'), '🚌', duo => {
          const cost = PRICE.bus * (duo ? 2 : 1);
          if ((this.w.money ?? 0) < cost) { this.hud.toast($t('🚌 Biletul de autobuz costă {0} lei de persoană ({1} lei)', PRICE.bus, cost)); Sfx.play('bad'); return; }
          this.op({ k: 'money', delta: -cost }); this.hud.toast($t('🎫 {0} ({1} lei) — {2} în autobuz!', duo ? $t('Două bilete') : $t('Un bilet'), cost, duo ? $t('urcați') : $t('urcă'))); this.startRide('bus', 'city', duo);
        }); break;
      }
      case 'v-church': Story.openChurch(this); break;
      case 'v-fountain':
        if ((this.w.money ?? 0) < 1) { this.hud.toast($t('N-ai nicio monedă 🙂')); return; }
        this.op({ k: 'money', delta: -1 }); this.op({ k: 'need', who: this.myId, need: 'love', delta: 6 }); Sfx.play('coin'); Sfx.play('splash', { delay: 0.6, vol: 0.4, rate: 1.6 });
        this.flings.push({ x0: this.me.gx, y0: this.me.gy, x1: f.gx + f.w / 2 + (Math.random() - 0.5) * 0.3, y1: f.gy + f.d / 2 + (Math.random() - 0.5) * 0.3, t: 0, dur: 0.6, z1: (f.type as string) === 'cfountain' ? 26 : 22 }); this.me.actor.play('wave');
        { const p = iso(f.gx + 0.5, f.gy + 0.5, 50); this.fx.text(p.x, p.y, $t('🪙 Ți-ai pus o dorință… 💕'), '#ff4d6d', 0.9); this.fx.hearts(p.x, p.y, 5); }
        this.me.actor.play('love'); break;
      case 'v-carousel':
        if ((this.w.money ?? 0) < PRICE.carousel) { this.hud.toast($t('Călușeii costă {0} lei 🎠', PRICE.carousel)); return; }
        this.op({ k: 'money', delta: -PRICE.carousel }); this.op({ k: 'stat', key: 'carousel', delta: 1 });
        // te urci pe un calut si faci cateva ture (cu muzica)
        this.startActivity(this.me, ACTIVITIES.carousel, f); Sfx.play('chimes'); Sfx.play('good', { delay: 0.4, vol: 0.5 }); break;
      case 'v-ferris':
        this.askCompany('ferris', $t('Roata mare'), '🎡', duo => {
          const cost = duo ? PRICE.ferris : Math.ceil(PRICE.ferris / 2);
          if ((this.w.money ?? 0) < cost) { this.hud.toast($t('Roata mare costă {0} lei 🎡', cost)); return; }
          this.op({ k: 'money', delta: -cost }); this.duo = duo; this.startCustom('ferris');
        }); break;
      case 'v-school': this.startCustom('quiz'); break;
      case 'v-florarie':
        if (!st.florarie) { this.hud.toast($t('💐 Florăria e de vânzare — o cumpărați de la Primărie')); return; }
        this.storeMode = 'florarie'; this.startCustom('merge'); break;
      case 'v-workshop':
        if (!st.workshop) { this.hud.toast($t('🪚 Tâmplăria e de vânzare — o cumpărați de la Primărie')); return; }
        this.hud.openWorkshop(); break;
    }
  }
  cityAction(id: string, f: Furn) {
    const st = this.w.stats, money = this.w.money ?? 0;
    if (this.closed(id)) return;
    const pay = (n: number, what: string) => { if (money < n) { this.hud.toast($t('Nu ajung banii: {0} costă {1} lei 💰', what, n)); Sfx.play('bad'); return false; } this.op({ k: 'money', delta: -n }); Sfx.play('coin'); return true; };
    const h = this.w.minutes / 60;
    switch (id) {
      case 'c-bus': this.askCompany('cbus', $t('Autobuzul spre sat'), '🚌', duo => {
        const cost = PRICE.bus * (duo ? 2 : 1);
        if (!pay(cost, duo ? $t('Două bilete de autobuz') : $t('Biletul de autobuz'))) return;
        this.startRide('bus', 'village', duo);
      }); break;
      case 'c-taxi': {
        this.askCompany('taxi', $t('Taxi până acasă'), '🚕', duo => {
          if (!pay(PRICE.taxi, $t('Taxiul până acasă'))) return;
          this.startRide('taxi', 'home', duo);
        }); break;
      }
      case 'c-boutique': this.hud.openClothes('oras'); break;
      case 'c-super': this.choice($t('🛒 Supermarketul'), $t('Cumpărați sau vindeți produsele de la fermă?'), [['🛒', $t('Cumpără'), () => Town.citySuper(this)], ['🧺', $t('Vinde produsele de la fermă'), () => Story.sellFarmCity(this)]]); break;
      case 'c-cafe': TownUI.openJob(this, 'cafe'); break;
      case 'c-office': TownUI.openJob(this, 'office'); break;
      case 'c-bank': TownUI.openBank(this); break;
      case 'c-uni': TownUI.openUni(this); break;
      case 'c-mall': if (this.chapter >= WEDDING_CHAPTER) this.choice($t('🛍️ Mall-ul'), $t('Mobilă pentru apartament sau bijuterii?'), [['🛋️', $t('Mobilă'), () => Town.cityMall(this)], ['💍', $t('Bijuterii: inelul de logodnă (800 lei)'), () => Story.buyRing(this)]]); else Town.cityMall(this); break;
      case 'c-gara': this.hud.toast($t('🚂 Gara orașului: trenurile spre alte orașe pornesc mai târziu în poveste')); break;
      case 'c-hospital': this.choice($t('🏥 Spitalul orașului'), $t('Doctori, farmacie și locuri de muncă.'), [['🩺', $t('Consult (vindecă boala) · {0} lei', PRICE.consultCity), () => { const e = Town.cure(this, PRICE.consultCity); this.hud.toast(e ?? $t('🩺 Sănătoși tun! 💪')); Sfx.play(e ? 'bad' : 'good'); }], ['💊', $t('Farmacia'), () => Town.pharmacy(this, true)], ['🩹', $t('Lucrează la spital'), () => TownUI.openJob(this, 'nurse')]]); break;
      case 'a-aquarium': this.decorUse('aquarium'); break;
      case 'a-piano': this.decorUse('piano'); break;
      case 'a-console': this.decorUse('console'); break;
      case 'a-coffee': this.decorUse('coffee'); break;
      case 'c-cinema': this.askCompany('cinema', $t('Film la cinema'), '🎬', duo => { if (pay(duo ? PRICE.cinema : Math.ceil(PRICE.cinema / 2), duo ? $t('Două bilete la film') : $t('Biletul la film'))) { this.duo = duo; this.startCustom('cinema'); } }); break;
      case 'c-resto': if (h < 11) { this.hud.toast($t('🍽️ Restaurantul se deschide la 11:00')); return; } this.askCompany('resto', $t('Cină la restaurant'), '🕯️', duo => { if (pay(duo ? PRICE.resto : Math.ceil(PRICE.resto / 2), duo ? $t('Cina pentru doi') : $t('Cina'))) { this.duo = duo; this.startCustom('resto'); } }); break;
      case 'c-ice':
        if (!pay(PRICE.ice, $t('Înghețata (două cornete)'))) return;
        this.op({ k: 'need', who: this.myId, need: 'fun', delta: 15 }); this.op({ k: 'need', who: this.myId, need: 'hunger', delta: 8 }); this.op({ k: 'stat', key: 'icecream', delta: 1 });
        if (this.partner.control !== 'remote' && this.sameArea()) this.op({ k: 'need', who: this.partner.id, need: 'fun', delta: 15 });
        this.me.actor.play('dance_hop'); { const p = iso(f.gx + 0.5, f.gy + 0.5, 70); this.fx.text(p.x, p.y, $t('Mmm, înghețată! 🍦'), '#ff4d6d', 0.9); } break;
      case 'c-tower':
        if (!st.apartment) { TownUI.openBank(this); this.hud.toast($t('🏙️ Apartamentele se cumpără de la bancă (pe loc sau cu credit)')); return; }
        this.goArea('apartment'); break;
      case 'a-exit': this.goArea('world'); break;
    }
    void f;
  }
  // ---- sat / oras: joburi, cursuri, magazine
  jobCtx: { id: string } | null = null;
  courseId: string | null = null;
  shopCfg: ShopConfig | null = null;
  finishJob(perf: number, detail: string) { return Town.finishJob(this, perf, detail); }
  finishCourse(id: string, pass: boolean, good: number) { return Town.finishCourse(this, id, pass, good); }
  /** minijocul curent se joaca in doi (true) sau singur (false) — il citesc cinema, restaurant, roata mare */
  duo = false;
  private pendingInvite: { id: string; go: (duo: boolean) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  /** partenerul e langa tine (aceeasi zona, cativa pasi) */
  partnerClose(r = 6) { return this.sameArea() && !this.travel && Math.hypot(this.partner.gx - this.me.gx, this.partner.gy - this.me.gy) < r; }
  /**
   * Singur sau impreuna? Daca partenerul e langa tine alegi; partenerul real primeste o invitatie
   * si decide el (nu mai e tras dupa tine). Daca nu e langa tine, mergi singur.
   */
  askCompany(what: string, label: string, icon: string, go: (duo: boolean) => void) {
    const p = this.partner, nm = p.actor.spec.name;
    if (!this.partnerClose()) { go(false); return; }
    this.choice(`${icon} ${label}`, $t('Mergi {0} sau cu {1}?', g(this.myId, $t('singur'), $t('singură')), nm), [
      ['🧍', g(this.myId, $t('Singur'), $t('Singură')), () => go(false)],
      ['💞', $t('Cu {0}', nm), () => {
        if (p.control !== 'remote') { go(true); return; }
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        this.net.sendEvent({ t: 'invite', who: this.myId, id, what, label, icon });
        this.hud.toast($t('💌 {0}… așteaptă răspunsul', g(p.id, $t('L-ai invitat pe {0}', nm), $t('Ai invitat-o pe {0}', nm))));
        if (this.pendingInvite) clearTimeout(this.pendingInvite.timer);
        const timer = setTimeout(() => { if (this.pendingInvite?.id === id) { this.pendingInvite = null; this.inviteDeclined(go, $t('{0} nu a răspuns', nm)); } }, 25000);
        this.pendingInvite = { id, go, timer };
      }],
    ]);
  }
  private inviteDeclined(go: (duo: boolean) => void, why: string) {
    Sfx.play('bad', { vol: 0.5 });
    this.choice('💌 ' + why, $t('Mergi {0}?', g(this.myId, $t('singur'), $t('singură'))), [['🧍', g(this.myId, $t('Da, merg singur'), $t('Da, merg singură')), () => go(false)], ['↩️', $t('Renunț'), () => {}]]);
  }
  /** ai primit o invitatie de la partener */
  private onInvite(e: { who: CharId; id: string; what: string; label: string; icon: string }) {
    const nm = this.partner.actor.spec.name;
    const reply = (ok: boolean) => this.net.sendEvent({ t: 'inviteReply', who: this.myId, id: e.id, ok });
    if (this.minigame || this.travel || !this.sameArea()) { reply(false); return; }
    Sfx.play('doorbell', { vol: 0.5 });
    this.choice($t('💌 {0} te invită', nm), $t('{0} {1} — mergeți împreună?', e.icon, e.label), [
      ['💞', $t('Vin!'), () => {
        reply(true);
        // la minijocuri (cinema, restaurant, roata) intri si tu; la drumuri (autobuz, taxi) te ia el cu el
        if (['cinema', 'resto', 'ferris'].includes(e.what)) { this.me.gx = this.partner.gx + 0.6; this.me.gy = this.partner.gy + 0.3; this.duo = true; this.startCustom(e.what); }
      }],
      ['🙅', $t('Nu acum'), () => reply(false)],
    ]);
  }
  // ------------------------------------------------------------------ reclamele (1.15.0): totul se poate si fara ele
  /** prea obosit(a) ca sa muncesti (energia sub TIRED) */
  tired(id: CharId) { return this.w.chars[id].needs.energy < TIRED && !(Hol.partyNight(this)); }
  /** ai incercat sa muncesti obosit(a): odihna, sau o reclama scurta pentru +30 energie */
  tiredOffer() {
    const msg = g(this.myId, $t('Ești prea obosit ca să mai muncești. Poți să mergi (și cu bicicleta), să te speli, să mănânci și să dormi.'), $t('Ești prea obosită ca să mai muncești. Poți să mergi (și cu bicicleta), să te speli, să mănânci și să dormi.'));
    Sfx.play('bad'); this.me.actor.play('sleepy');
    if (!Ads.can()) { this.hud.toast('😴 ' + msg); return; }
    this.choice(g(this.myId, $t('😴 Prea obosit'), $t('😴 Prea obosită')), msg, [['📺', $t('Reclamă scurtă: +30 energie'), () => void this.adNeed('energy')], ['🛏️', $t('Mă odihnesc'), () => {}]]);
  }
  /** butoanele 📺 de sus: ce nevoie iti poate rezolva o reclama acum (null = nimic) */
  adOffers(): { k: AdNeed; icon: string; label: string }[] {
    if (!Ads.can() || this.minigame || this.ride || this.hud.modalOpen() || Ads.showing) return [];
    const c = this.w.chars[this.myId], n = c.needs, out: { k: AdNeed; icon: string; label: string }[] = [];
    if (this.me.activity?.a.id === 'sleep') return out;
    if (c.sick) out.push({ k: 'sick', icon: '🩺', label: $t('Vindecă-te') });
    if (n.energy < 20) out.push({ k: 'energy', icon: '⚡', label: $t('+30 energie') });
    if (n.hunger < 30) out.push({ k: 'hunger', icon: '🍽️', label: $t('Sătul(ă)') });
    if (n.hygiene < 22) out.push({ k: 'hygiene', icon: '🛁', label: $t('Curat(ă)') });
    return out;
  }
  /** reclama cu recompensa pentru o nevoie: doar daca reclama s-a vazut pana la capat */
  async adNeed(k: AdNeed) {
    if (!(await Ads.rewarded(t => this.hud.toast(t)))) return;
    const me = this.myId, n = this.w.chars[me].needs, up = (need: string, to: number, add = 0) => this.op({ k: 'need', who: me, need, delta: add || Math.max(0, to - (n as any)[need]) });
    if (k === 'energy') { up('energy', 0, 30); this.hud.toast($t('⚡ +30 energie! Gata de treabă')); this.me.actor.play('flex'); }
    if (k === 'hunger') { up('hunger', 85); this.hud.toast($t('🍽️ Burtica e plină!')); this.me.actor.play('happy'); }
    if (k === 'hygiene') { up('hygiene', 85); this.hud.toast($t('🛁 Curat și pufos!')); this.me.actor.play('happy'); }
    if (k === 'sick') { this.op({ k: 'sick', who: me, value: null }); up('health', 80); this.hud.toast($t('🩺 Te-ai vindecat! Sănătate multă 💪')); this.me.actor.play('happy'); }
    Sfx.play('good'); this.sendCharSync();
  }
  /** taraba s-a inchis: o reclama si incasarile cresc cu jumatate (o data pe zi) */
  stallBonus(earned: number) {
    const key = 'stallAd-' + this.w.day; if (!Ads.can() || (this.w.stats[key] ?? 0) > 0 || earned <= 0) return;
    const bonus = Math.max(1, Math.round(earned / 2));
    this.choice($t('🧺 Taraba s-a închis'), $t('Ai câștigat {0} lei. Vezi o reclamă scurtă și mai primești {1} lei (o dată pe zi).', earned, bonus), [
      ['📺', $t('+{0} lei', bonus), async () => { if (!(await Ads.rewarded(t => this.hud.toast(t)))) return; this.op({ k: 'stat', key, delta: 1 }); this.op({ k: 'money', delta: bonus }); Sfx.play('register'); this.hud.toast($t('💰 +{0} lei din reclamă', bonus)); this.log($t('{0} a dublat încasările tarabei: +{1} lei 📺', this.me.actor.spec.name, bonus)); }],
      ['👋', $t('Nu, mulțumesc'), () => {}],
    ]);
  }
  /** ce ramane de facut dupa ce se inchide minijocul (ex. bonusul tarabei) */
  afterMini: (() => void) | null = null;
  private growTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepAd = false; private sleepFastT = 0;

  /** fereastra mica cu cateva optiuni (ex. Brutaria: cumpar / lucrez) */
  choice(title: string, sub: string, opts: [string, string, () => void][]) {
    const m = this.hud.modal(`<h3>${title}</h3><p class="sub">${sub}</p><div class="shop">${opts.map(([ic, lb], i) => `<button data-ch="${i}"><span>${ic}</span><b>${lb}</b></button>`).join('')}</div>`);
    m.querySelectorAll('[data-ch]').forEach(b => b.addEventListener('click', () => { m.classList.add('hidden'); opts[+(b as HTMLElement).dataset.ch!][2](); }));
  }
  /** mobila cumparata de la mall, in apartament */
  decorUse(id: string) {
    const me = this.myId, near = this.sameArea() && Math.hypot(this.partner.gx - this.me.gx, this.partner.gy - this.me.gy) < 3;
    const op = (need: string, d: number, who = me) => this.op({ k: 'need', who, need, delta: d });
    if (id === 'aquarium') { op('fun', 10); op('love', 2); this.me.actor.play('love'); this.hud.toast($t('🐟 Peștișorii înoată liniștiți… ce relaxant')); }
    if (id === 'piano') { op('fun', 14); this.me.actor.play('dance_wave'); Sfx.play('good'); if (near) { op('love', 12); op('love', 12, this.partner.id); this.hud.toast($t('🎹 Un cântec pentru doi 💕')); } else this.hud.toast($t('🎹 Cânți o melodie frumoasă')); this.op({ k: 'stat', key: 'pianoPlays', delta: 1 }); }
    if (id === 'console') { if (this.w.chars[me].needs.energy < 10) { this.hud.toast((me === 'bubu' ? $t('😴 Prea obosită pentru jocuri') : $t('😴 Prea obosit pentru jocuri'))); return; } op('fun', 22); op('energy', -5); if (near) { op('fun', 22, this.partner.id); op('love', 5); } this.me.actor.play('laugh'); this.hud.toast(near ? $t('🎮 Meci în doi! Cine câștigă? 😄') : $t('🎮 Ce joc bun!')); }
    if (id === 'coffee') { if ((this.w.stats[`coffee-${me}-${this.w.day}`] ?? 0) > 0) { this.hud.toast($t('☕ Ai băut deja cafeaua de azi')); return; } this.op({ k: 'stat', key: `coffee-${me}-${this.w.day}`, delta: 1 }); op('energy', 18); this.me.actor.play('boba'); this.hud.toast($t('☕ Cafeluța de dimineață: +energie!')); }
  }
  /** pune mobila cumparata in apartament */
  syncDecor() {
    if (this.space !== 'apartment' || currentArea() !== 'apartment') return;
    for (let i = FURNITURE.length - 1; i >= 0; i--) if (FURNITURE[i].id.startsWith('d-')) FURNITURE.splice(i, 1);
    const owned = (this.w.town?.decor as string[] | undefined) ?? [];
    for (const d of DECOR) if (owned.includes(d.id)) FURNITURE.push({ id: 'd-' + d.id, type: d.type as any, gx: d.gx, gy: d.gy, w: d.w, d: d.d, solid: d.type !== 'painting', action: d.action });
    this.nav = new Nav([{ x0: 3, y0: 3, x1: 4, y1: 6 }]); // 1.17: fundatura dintre perete si pat (vezi casa)
  }
  /** scara la care desenam minijocurile (1 pe ecrane normale, <1 pe ecrane scunde) */
  miniScale() { return Math.min(1, this.game.h / 470); }
  /** cate cadre pe secunda ne trebuie: 60 cand se misca ceva, 30 cand stati (modul eco economiseste bateria) */
  wantFps() {
    // 1.17: minijocurile si drumul (scena de calatorie) la 60; mersul la 30, sau la 60 cu setarea „Fluiditate maxima”;
    // stand pe loc 30. Masurat pe laptop (Intel UHD), la mers: 60/s = placa video 46%, 30/s = 26%
    if (this.minigame || this.travel || this.shake > 0.5) return 60;
    // 1.18: cu o fereastra deschisa (magazin, inventar, garderoba...) lumea se vede doar estompat in spate: 15 cadre ajung
    // (masurat pe S10: jumatate din procesor fata de 30)
    if (this.hud?.modalOpen()) return 15;
    const moving = !!this.build || this.joy.active || this.me.actor.moving || this.me.path.length > 0;
    return moving && Settings.get().fluid ? 60 : 30;
  }
  storeMode: '' | 'florarie' = '';
  /** porneste un minijoc fara activitate legata de un obiect */
  startCustom(mini: string) {
    Bugs.crumb(`pornește ${mini === 'holiday' ? 'sărbătoarea ' + this.holidayId : mini === 'cutscene' ? 'scena ' + this.sceneId : mini}`);
    const M = MINIGAMES[mini]; if (!M) return;
    this.stopActivity(this.me); this.me.path = [];
    const obj: any = new M(this, (score: number) => {
      this.minigame = null; this.hud.setMinigame(false); this.storeMode = '';
    });
    this.minigame = { id: mini, obj };
    this.hud.setMinigame(true, mini === 'cutscene' || mini === 'holiday'); // in scenele mari (si la sarbatori) nu apar mesaje peste ele
  }

  /** urci pe vehiculul parcat: de aici alegi Porneste singur / Cheama partenerul / Coboara */
  boardVehicle(kind: 'bike' | 'scooter', f: Furn) {
    if (this.space !== 'world' || this.ride) return;
    if (!((this.w.stats[kind] ?? 0) > 0)) { this.hud.toast(kind === 'bike' ? $t('🚲 Nu aveți bicicletă încă (laptopul → Vehicule)') : $t('🛵 Nu aveți scuter încă (laptopul → Vehicule)')); Sfx.play('bad'); return; }
    const pa = this.partner;
    // partenerul (de pe celalalt telefon) e deja la volan: urci in spate
    if (pa.control === 'remote' && this.sameArea() && pa.board && pa.riding && pa.rideKind === kind) {
      this.stopActivity(this.me); this.me.path = []; this.me.passenger = true; this.passengerGrace = 3; Sfx.play('pop');
      this.hud.toast($t('💕 Ai urcat în spate! Așteaptă să pornească {0}', pa.actor.spec.name)); this.hud.setRide('passenger'); return;
    }
    if (this.me.board) return;
    // 1.15.3: aveti un singur vehicul de fiecare fel. Daca partenerul a plecat deja cu el, nu mai apare inca unul (raport 25.11: „2 biciclete?!”)
    if (pa.riding && pa.rideKind === kind && !pa.passenger) { this.hud.toast(kind === 'bike' ? $t('🚲 {0} e deja pe bicicletă. {1} să te ia în spate', pa.actor.spec.name, g(pa.id, $t('Cheamă-l'), $t('Cheam-o'))) : $t('🛵 {0} e deja pe scuter. {1} să te ia în spate', pa.actor.spec.name, g(pa.id, $t('Cheamă-l'), $t('Cheam-o')))); Sfx.play('bad'); return; }
    // cu podul rupt poti merge totusi pana la cherestea sau la lac (destinatiile de dincoace de pod)
    this.stopActivity(this.me); this.me.path = [];
    this.me.gx = f.gx + 0.5; this.me.gy = f.gy + 0.55; this.me.z = 0;
    this.me.riding = true; this.me.rideKind = kind; this.me.board = true;
    this.me.actor.flip = f.id.startsWith('h-') ? 1 : -1;
    Sfx.play(kind === 'scooter' ? 'car_start' : 'bike_bell', { vol: 0.6, rate: kind === 'scooter' ? 1.3 : 1 });
    this.hud.setRide('driver');
  }
  /** vehiculul (bicicleta / scuterul) parcat in apropiere, cel mai bun primul */
  nearVehicle(r = 14): Furn | null {
    const list = FURNITURE.filter(f => (f.type as string) === 'parkedscooter' || (f.type as string) === 'parkedbike');
    list.sort((a, b) => ((b.type as string) === 'parkedscooter' ? 1 : 0) - ((a.type as string) === 'parkedscooter' ? 1 : 0));
    return list.find(f => Math.hypot(f.gx + 0.5 - this.me.gx, f.gy + 0.5 - this.me.gy) < r) ?? null;
  }
  /** indicatorul "Spre sat" (acasa) / "Inapoi acasa" (in sat): urci pe vehiculul de aici sau afli pe unde e drumul */
  boardBest() {
    const f = this.nearVehicle();
    if (f) { this.boardVehicle((f.type as string) === 'parkedscooter' ? 'scooter' : 'bike', f); return; }
    const toVillage = this.area !== 'village';
    if (!this.bridgeFixed()) { this.hud.toast($t('🌉 Drumul spre sat trece peste Podul Mare, care e rupt… încă nu se poate trece')); Sfx.play('bad'); return; }
    const owned = (['scooter', 'bike'] as const).filter(k => (this.w.stats[k] ?? 0) > 0);
    const where = owned.length ? (owned[0] === 'bike' ? (this.vehAt(owned[0]) === 'village' ? $t(' (bicicleta e în sat)') : $t(' (bicicleta e acasă)')) : (this.vehAt(owned[0]) === 'village' ? $t(' (scuterul e în sat)') : $t(' (scuterul e acasă)'))) : '';
    this.hud.toast(toVillage ? $t('🚶 Satul e la vreun minut de mers pe drum, spre dreapta, peste Podul Mare{0}', where) : $t('🚶 Casa e la vreun minut de mers pe drum, spre stânga, peste Podul Mare{0}', where));
  }
  rideStart() {
    if (!this.me.board || !this.me.rideKind) return;
    const kind = this.me.rideKind;
    this.rideTo(this.vehAt(kind) === 'home' ? 'village' : 'home');
  }
  /** orasul e deschis (bariera de pe podet s-a ridicat)? */
  cityOpen() { return this.chapter >= CITY_CHAPTER; }
  /** se poate ajunge acolo pe drum? (podul rupt, bariera spre oras) */
  canReach(dest: string) {
    const d = DEST_BY_ID[dest]; if (!d) return false;
    if (d.x > 64 && !this.bridgeFixed()) return false;
    if (d.x > 150 && !this.cityOpen()) return false;
    return true;
  }
  /** de ce nu se poate ajunge (sau null) */
  reachWhy(dest: string) { const d = DEST_BY_ID[dest]; if (!d) return $t('Nu știu drumul'); if (d.x > 64 && !this.bridgeFixed()) return $t('🌉 Podul Mare e rupt'); if (d.x > 150 && !this.cityOpen()) return $t('🚧 Drumul spre oraș e închis'); return null; }
  /** pornesti cu bicicleta / scuterul spre o destinatie de pe drum */
  rideTo(dest: string) {
    if (!this.me.board || !this.me.rideKind || this.ride) return;
    const why = this.reachWhy(dest); if (why) { this.hud.toast(why); Sfx.play('bad'); return; }
    this.startRide(this.me.rideKind, dest, !!this.partner.passenger);
  }
  /** destinatia aleasa pe harta mare: cu vehiculul (daca esti pe el sau e langa tine) sau pe jos */
  mapGo(dest: string) {
    const why = this.reachWhy(dest); if (why) { this.hud.toast(why); Sfx.play('bad'); return; }
    if (this.ride) { if (this.ride.kind === 'bike' || this.ride.kind === 'scooter') this.rideStopAt(dest); return; }
    if (this.me.board) { this.rideTo(dest); return; }
    const f = this.nearVehicle(5);
    if (f) { this.boardVehicle((f.type as string) === 'parkedscooter' ? 'scooter' : 'bike', f); if (this.me.board) this.rideTo(dest); return; }
    const d = DEST_BY_ID[dest], path = this.nav.path(this.me.gx, this.me.gy, d.x, d.y + 0.6, 120000);
    if (!path) { this.hud.toast($t('🚶 Nu găsesc drumul pe jos de aici')); return; }
    this.stopActivity(this.me); this.me.path = path; this.me.pendingInteract = null;
    this.hud.toast($t('🚶 Pe jos spre {0} {1}{2}', d.icon, d.name, (this.w.stats.bike ?? 0) || (this.w.stats.scooter ?? 0) ? $t(' (cu bicicleta sau scuterul e mai repede)') : ''));
  }
  /** pe jos pana la un loc de pe harta („Unde e?”) */
  /** de ce nu poti ajunge (inca) pe jos intr-un loc de pe harta */
  reachWhyAt(x: number, y: number) { if (x > 64 && !this.bridgeFixed()) return $t('🌉 Podul Mare e rupt: întâi îl reparați'); if (x > 150 && !this.cityOpen()) return $t('🚧 Drumul spre oraș e încă închis'); if (y < -9 && this.chapter < 2) return $t('🌲 Pădurea se deschide din Capitolul 2'); return null; }
  /** „Du-mă” de pe harta mare: mergi pe jos pana in fata cladirii */
  walkToFurn(id: string, name: string) {
    const f = this.furnList.find(x => x.id === id); if (!f) return;
    const why = this.reachWhyAt(f.gx + f.w / 2, f.gy + f.d / 2); if (why) { this.hud.toast(why); Sfx.play('bad'); return; }
    const spot = this.nav.standSpot(f.gx, f.gy, f.w, f.d, f.gx + f.w / 2, f.gy + f.d + 1.5); if (!spot) { this.hud.toast($t('🚶 Nu găsesc drumul pe jos de aici')); return; }
    this.walkToPlace(spot.x, spot.y, name);
    if (this.me.path.length && Math.hypot(spot.x - this.me.gx, spot.y - this.me.gy) > 70) setTimeout(() => this.hud.toast($t('💡 E departe pe jos: mai repede cu bicicleta, scuterul sau autobuzul')), 1600);
  }
  walkToPlace(x: number, y: number, name: string) {
    if (this.ride) { this.hud.toast($t('Coboară întâi de pe vehicul')); return; }
    const path = this.nav.path(this.me.gx, this.me.gy, x, y, 120000);
    if (!path) { this.hud.toast($t('🚶 Nu găsesc drumul pe jos de aici')); return; }
    this.stopActivity(this.me); this.me.path = path; this.me.pendingInteract = null;
    this.hud.toast($t('🚶 Pe jos spre {0}', name));
  }
  /** ⏸ / ▶ pe drum */
  ridePause() { const r = this.ride; if (!r) return; r.paused = !r.paused; Sfx.play(r.paused ? 'click' : (r.kind === 'bike' ? 'bike_bell' : 'car_start'), { vol: 0.5, rate: r.kind === 'scooter' ? 1.3 : 1 }); }
  /** ↩ intoarce: inapoi de unde ai plecat */
  rideBack() {
    const r = this.ride; if (!r || !r.from || r.kind === 'bus' || r.kind === 'taxi') return;
    this.rideRetarget(r.from, r.dest);
  }
  /** opresti la alta destinatie de pe drum (cea pe langa care treci) */
  rideStopAt(dest: string) { const r = this.ride; if (!r) return; this.rideRetarget(dest, r.from); }
  private rideRetarget(dest: string, from?: string) {
    const r = this.ride!, me = this.me, line = r.kind === 'tractor' ? FOREST_TRACK : MAIN_ROAD;
    const d = DEST_BY_ID[dest]; if (!d && r.kind !== 'tractor') return;
    const stop = r.kind === 'tractor' ? (dest === 'forest' ? STOPS.forestTractor : STOPS.homeTractor) : { x: d.x, y: d.y };
    const park = this.parkSpot(r.kind, dest), end = { x: park.gx + park.w / 2, y: park.gy + 0.55 };
    const s0 = projectOn(line, { x: me.gx, y: me.gy }), s1 = projectOn(line, stop);
    r.path = [{ x: me.gx, y: me.gy }, ...subLine(line, s0, s1), end]; r.len = polyLen(r.path); r.s = 0; r.v = Math.min(r.v, 2); r.dest = dest; r.from = from; r.paused = false;
    Sfx.play('whoosh', { vol: 0.4 });
  }
  /** destinatia urmatoare pe langa care treci (pentru „Oprește la…”) */
  rideNextStop(): string | null {
    const r = this.ride; if (!r || (r.kind !== 'bike' && r.kind !== 'scooter')) return null;
    const me = { x: this.me.gx, y: this.me.gy }, sMe = projectOn(MAIN_ROAD, me), sEnd = projectOn(MAIN_ROAD, DEST_BY_ID[r.dest] ?? me);
    let best: string | null = null, bd = 1e9;
    for (const d of DESTS) { if (d.id === r.dest || !this.canReach(d.id)) continue; const s = projectOn(MAIN_ROAD, d); const ahead = sEnd > sMe ? s - sMe : sMe - s; const before = sEnd > sMe ? s < sEnd : s > sEnd; if (ahead > 1 && ahead < 16 && before && ahead < bd) { bd = ahead; best = d.id; } }
    return best;
  }
  rideCall() {
    const pa = this.partner, kind = this.me.rideKind ?? 'bike';
    if (!this.me.board) return;
    if (!this.partnerClose(10)) { this.hud.toast((this.me.id === 'bubu' ? $t('{0} nu e aici 🙂 Poți porni singură', pa.actor.spec.name) : $t('{0} nu e aici 🙂 Poți porni singur', pa.actor.spec.name))); return; }
    if (pa.control === 'remote') { this.net.sendEvent({ t: 'ridecall', who: this.myId, vehicle: kind }); this.hud.toast($t('📣 L-ai chemat pe {0}. Când urcă, apasă Pornim!', pa.actor.spec.name).replace($t('L-ai chemat pe'), pa.id === 'bubu' ? $t('Ai chemat-o pe') : $t('L-ai chemat pe'))); }
    else { pa.callBoard = true; pa.path = []; this.hud.toast($t('📣 {0} vine să urce în spate…', pa.actor.spec.name)); }
    this.me.actor.play('wave'); this.net.sendEvent({ t: 'emote', who: this.myId, anim: 'wave' });
  }
  /** daca personajul a ajuns intr-un obstacol (coborat de pe vehicul langa un zid / gard / masina), il mutam pe cea mai apropiata dala libera */
  unstickNow(p: Pawn) { if (p.control === 'remote' || !this.nav.hits(p.gx, p.gy, 0.12)) return; const f = this.nav.freeSpot(p.gx, p.gy, 10); if (f) { p.gx = f.x; p.gy = f.y; p.path = []; } }
  rideOff() {
    if (this.me.passenger) { this.me.passenger = false; this.me.gx += 0.6; this.me.gy += 0.4; this.unstickNow(this.me); this.hud.setRide(null); return; }
    if (!this.me.board) return;
    this.me.board = false; this.me.riding = false;
    if (this.partner.passenger && this.partner.control !== 'remote') { this.partner.passenger = false; this.partner.gx = this.me.gx + 0.6; this.partner.gy = this.me.gy + 0.4; }
    this.partner.callBoard = false;
    this.me.gy += 0.5; this.unstickNow(this.me); this.unstickNow(this.partner);
    Sfx.play('pop'); this.hud.setRide(null);
  }
  passengerGrace = 0;
  /** butonul 🛵: mergi la vehiculul parcat aici (si urci), sau afli unde l-ai lasat */
  toggleScooter() {
    if (this.ride) return;
    if (this.me.passenger) { this.rideOff(); return; }
    if (this.me.board) { this.rideOff(); return; }
    const owned = (['scooter', 'bike'] as const).filter(k => (this.w.stats[k] ?? 0) > 0);
    if (!owned.length) { this.hud.toast($t('N-aveți încă vehicul — laptopul din casă → Vehicule (bicicletă {0}, scuter {1} lei)', PRICE.bike, PRICE.scooter)); return; }
    const f = this.nearVehicle(40);
    if (f) { this.goInteract(this.me, f); return; }
    const k = owned[0];
    this.hud.toast((k === 'bike' ? $t('🚲 Bicicleta e parcată {0}', this.vehAt(k) === 'village' ? $t('în sat, la intrare') : $t('acasă, la indicatorul de lângă drum')) : $t('🛵 Scuterul e parcat {0}', this.vehAt(k) === 'village' ? $t('în sat, la intrare') : $t('acasă, la indicatorul de lângă drum'))));
  }

  /** tractorasul: de la poarta din spate pana in padure (si inapoi), cu partenerul AI daca e langa tine */
  tractorRide(dest: 'forest' | 'home') {
    if (this.ride) return;
    const duo = this.partnerClose(4) && this.partner.control !== 'remote';
    this.startRide('tractor', dest, duo);
  }
  // ------------------------------------------------------------------ vehiculele pe drum
  /**
   * Pornesti la drum: vehiculul merge singur pe drum (nu e GTA), cu camera dupa el, prin lumea adevarata.
   * dest: 'village' / 'home' (bicicleta, scuterul, taxiul), 'forest' / 'home' (tractorul), 'city' / 'village' (autobuzul).
   */
  startRide(kind: RideKind, dest: string, duo: boolean) {
    if (this.ride || this.travel) return;
    const me = this.me, from = { x: me.gx, y: me.gy };
    const line = kind === 'tractor' ? FOREST_TRACK : MAIN_ROAD;
    const stop = kind === 'tractor' ? (dest === 'forest' ? STOPS.forestTractor : STOPS.homeTractor)
      : kind === 'bus' ? (dest === 'city' ? STOPS.cityBus : STOPS.villageBus)
      : kind === 'taxi' ? STOPS.home
      : DEST_BY_ID[dest] ? { x: DEST_BY_ID[dest].x, y: DEST_BY_ID[dest].y } : dest === 'village' ? STOPS.village : STOPS.home;
    const fromDest = kind === 'bike' || kind === 'scooter' ? this.vehAt(kind) : kind === 'tractor' ? (dest === 'forest' ? 'home' : 'forest') : undefined;
    const s0 = projectOn(line, from), s1 = projectOn(line, stop);
    const park = kind === 'bike' || kind === 'scooter' || kind === 'tractor' ? this.parkSpot(kind, dest) : null;
    const end = park ? { x: park.gx + park.w / 2, y: park.gy + 0.55 } : stop;
    const path = [from, ...subLine(line, s0, s1), end];
    this.stopActivity(me); me.path = []; me.board = false; me.riding = true; me.rideKind = kind; me.passenger = false;
    this.ride = { kind, path, len: polyLen(path), s: 0, v: 0, dest, duo, t: 0, from: fromDest };
    this.hud.closeMenus(); this.hud.setRide('riding');
    const pa = this.partner;
    if (kind === 'tractor') duo = false; // tractorul e de un singur loc
    if (!duo && kind !== 'tractor' && pa.control !== 'remote' && pa.follow && this.sameArea() && Math.hypot(pa.gx - me.gx, pa.gy - me.gy) < 6) { duo = true; this.ride.duo = true; }
    if (duo && pa.control !== 'remote') { pa.passenger = true; this.stopActivity(pa); pa.path = []; pa.callBoard = false; }
    else if (duo && pa.control === 'remote') this.net.sendEvent({ t: 'cotravel', who: this.myId, to: dest, vehicle: kind });
    if (kind === 'bike' || kind === 'scooter' || kind === 'tractor') this.syncPlaced(); // vehiculul pleaca din parcare
    Sfx.play(kind === 'bus' ? 'bus_doors' : kind === 'taxi' ? 'car_door' : kind === 'bike' ? 'bike_bell' : 'car_start', { vol: 0.6, rate: kind === 'scooter' ? 1.3 : kind === 'tractor' ? 0.8 : 1 });
    if (kind === 'scooter') this.op({ k: 'stat', key: 'scooterRides', delta: 1 });
    if (kind === 'tractor' && dest === 'forest') this.log($t('{0} a plecat cu tractorașul la pădure 🚜🌲', me.actor.spec.name));
  }
  updateRide(dt: number) {
    const r = this.ride; if (!r) return;
    const me = this.me, vmax = RIDE_SPEED[r.kind];
    r.t += dt;
    // porneste usor, franeaza la capat
    const left = r.len - r.s;
    if (r.paused) { r.v = Math.max(0, r.v - vmax * dt * 1.5); } // ⏸ franeaza si sta pe loc
    else r.v = Math.min(vmax, r.v + vmax * dt / 1.4, Math.max(1.2, Math.sqrt(2 * (vmax / 1.6) * Math.max(0, left))));
    r.s = Math.min(r.len, r.s + r.v * dt);
    const p = pointAt(r.path, r.s);
    me.gx = p.x; me.gy = p.y; me.z = 0;
    const sd = iso(p.dx, p.dy);
    if (Math.abs(sd.x) > 0.05) me.actor.flip = sd.x > 0 ? 1 : -1;
    me.facingBack = false; me.actor.moving = r.v > 0.3;
    if (r.s >= r.len - 1e-3) this.endRide();
  }
  endRide() {
    const r = this.ride; if (!r) return;
    this.ride = null;
    const me = this.me, pa = this.partner;
    if (r.dest === 'field') { me.riding = false; me.board = false; me.fieldOp = undefined; me.actor.moving = false; this.hud.setRide(null); this.unstickNow(me); const d = this.fieldDone; /* 1.14.2: la capatul randului ramanea in mijlocul parcelei (zona plina) si nu mai putea pleca */ this.fieldDone = null; d?.(); this.sendCharSync(); return; }
    me.riding = false; me.board = false; me.actor.moving = false;
    if (r.kind === 'bike' || r.kind === 'scooter' || r.kind === 'tractor') this.op({ k: 'veh', kind: r.kind, at: r.dest });
    this.syncPlaced();
    // cobori langa vehicul (sau la statie)
    const near = FURNITURE.find(f => (/-(bike|scooter|tractor)$/.test(f.id) || ['v-bus', 'c-bus'].includes(f.id)) && Math.hypot(f.gx + f.w / 2 - me.gx, f.gy + f.d / 2 - me.gy) < 3);
    const spot = near ? this.nav.standSpot(near.gx, near.gy, near.w, near.d, me.gx, me.gy + 1) : null;
    if (spot) { me.gx = spot.x; me.gy = spot.y; } else if (this.nav.hits(me.gx, me.gy)) { me.gy += 0.8; }
    if (pa.passenger && pa.control !== 'remote') { pa.passenger = false; const q = this.nav.standSpot(Math.floor(me.gx), Math.floor(me.gy), 1, 1, me.gx + 1, me.gy); pa.gx = q?.x ?? me.gx + 0.6; pa.gy = q?.y ?? me.gy + 0.3; pa.z = 0; }
    this.unstickNow(me); this.unstickNow(pa);
    this.hud.setRide(null);
    Sfx.play(r.kind === 'bus' ? 'bus_doors' : r.kind === 'taxi' ? 'car_door' : 'pop', { vol: 0.5 });
    this.sendCharSync();
  }
  /** ajutor (debug / AI): mergi la obiectul cu id-ul dat si interactioneaza */
  goTo(id: string, who: 'me' | 'partner' = 'me') { const f = FURNITURE.find(x => x.id === id); if (f) this.goInteract(who === 'me' ? this.me : this.partner, f); }

  startActivity(pawn: Pawn, a: Activity, f: Furn, fromNet = false) {
    if (a.place === 'sofa') f = FURNITURE.find(x => x.id === 'sofa')!;
    pawn.activity = { a, t: 0, furn: f }; pawn.lastFurn = f.id;
    // pozitionare pe obiect
    const slot = pawn.id === 'bubu' ? 0 : 1;
    pawn.z = 0;
    if (a.place === 'bed') { pawn.gx = f.gx + 0.53 + slot * 0.94; pawn.gy = f.gy + 0.575; pawn.z = 30; } // 1.17.1: centrul capului pe centrul pernei lui (raport 29.11)
    else if (a.place === 'tub') { pawn.gx = f.gx + 0.6 + slot * 0.8; pawn.gy = f.gy + 0.5; pawn.z = 24; }
    else if (a.place === 'toilet') { pawn.gx = f.gx + 0.5; pawn.gy = f.gy + 0.6; pawn.z = 12; }
    else if (a.place === 'sofa') { pawn.gx = f.gx + 0.45; pawn.gy = f.gy + 0.64 + slot * 0.72; pawn.z = 10; }
    else if (a.place === 'piano') { const other = pawn === this.me ? this.partner : this.me; const duo = other.activity?.a.id === 'piano'; pawn.gx = f.gx + (duo ? 0.45 + slot * 1.1 : 1); pawn.gy = f.gy + 1.42; pawn.z = 18; if (duo) other.gx = f.gx + 0.45 + (1 - slot) * 1.1; }
    else if (a.id === 'aquarium') { pawn.gx = f.gx + 1.35; pawn.gy = f.gy + 0.3 + slot * 0.45; }
    else if (a.id === 'coffee') { pawn.gx = f.gx + 0.5; pawn.gy = f.gy + 1.4; }
    else if (a.place === 'bench') {
      // pe sezut, unul langa altul (pe foisor: pe banca din fata lui)
      const gz = (f.type as string) === 'gazebo';
      pawn.gx = f.gx + (f.w >= 2 ? 0.4 + slot * (f.w - 0.8) : 0.5); pawn.gy = gz ? f.gy + f.d - 0.3 : f.gy + 0.5; pawn.z = gz ? 6 : 13;
    }
    else if (a.id === 'swing') { // 1.17.1: pe scaunul leaganului, intre lanturi (inainte statea in picioare langa el)
      const other = pawn === this.me ? this.partner : this.me, both = other.activity?.a.id === 'swing' && other.activity.furn === f;
      pawn.gx = f.gx + (both ? 0.5 + slot * 1.0 : 1); pawn.gy = f.gy + 0.5; pawn.z = 14;
      if (both) other.gx = f.gx + 0.5 + (1 - slot) * 1.0;
    }
    else if (a.id === 'eat' && f.type === 'table') { pawn.gx = f.w >= 2 ? (slot ? f.gx + f.w - 0.3 : f.gx + 0.3) : f.gx + 0.5; pawn.gy = f.gy - 0.25; pawn.z = 0; pawn.actor.flip = slot ? -1 : 1; pawn.facingBack = false; }
    else { // in picioare, cu fata spre obiect
      const cx = f.gx + f.w / 2, cy = f.gy + f.d / 2;
      const s = iso(cx - pawn.gx, cy - pawn.gy);
      pawn.actor.flip = s.x >= 0 ? 1 : -1; pawn.facingBack = s.y < 0;
    }
    if (a.place === 'sofa') { pawn.actor.flip = -1; pawn.facingBack = true; }
    if (a.place === 'piano') { pawn.actor.flip = 1; pawn.facingBack = true; }
    if (a.id === 'aquarium') { pawn.actor.flip = -1; pawn.facingBack = true; }
    if (a.id === 'coffee') { pawn.actor.flip = -1; pawn.facingBack = false; }
    if (a.place === 'bench') { const other = pawn === this.me ? this.partner : this.me; const both = other.activity?.a.place === 'bench' && other.activity.furn === f; pawn.actor.flip = both ? (slot ? -1 : 1) : -1; pawn.facingBack = false; if (both && other.actor.flip !== (slot ? 1 : -1)) other.actor.flip = slot ? 1 : -1; }
    if (a.place === 'bed' || a.place === 'tub' || a.place === 'toilet') { pawn.facingBack = false; pawn.actor.flip = 1; }
    if (a.id === 'swing') { pawn.facingBack = false; pawn.actor.flip = slot ? -1 : 1; }
    pawn.actor.play(a.anim);
    this.snd.actStart(pawn, a.id);
    if (fromNet) return;
    if (a.furnFlag) this.op({ k: 'furn', key: this.flagKey(pawn, a.furnFlag[0]), value: a.furnFlag[1] });
    this.net.sendEvent({ t: 'act', who: pawn.id, act: a.id, furn: f.id });
    // partenerul (AI) vine si el: la pian cantati in doi, la consola jucati in doi, la acvariu va uitati amandoi
    if (pawn === this.me && this.partner.control !== 'remote' && !this.partner.activity && this.sameArea() && ['piano', 'console'].includes(a.id)) { const fid = a.place === 'sofa' ? f.id : f.id; setTimeout(() => { if (this.me.activity?.a.id === a.id && !this.partner.activity) this.goTo(a.id === 'console' ? (FURNITURE.find(x => x.type === ('console' as any))?.id ?? fid) : fid, 'partner'); }, 600); }
  }

  /** televizorul din apartament nu e cel de acasa: are steagul lui */
  flagKey(pawn: Pawn, key: string) {
    const sp = pawn === this.me ? this.space : this.partnerSpace();
    return key === 'tvOn' && sp === 'apartment' ? 'aptTvOn' : key;
  }
  stopActivity(pawn: Pawn, completed = false) {
    const act = pawn.activity; if (!act) return;
    pawn.activity = null; pawn.actor.stop();
    if (pawn.control !== 'remote') this.net.sendEvent({ t: 'act', who: pawn.id, act: null });
    if (act.a.furnFlag) { const k = this.flagKey(pawn, act.a.furnFlag[0]), other = pawn === this.me ? this.partner : this.me; if (!(other.activity?.a.furnFlag?.[0] === act.a.furnFlag[0] && this.flagKey(other, act.a.furnFlag[0]) === k)) this.op({ k: 'furn', key: k, value: act.a.furnFlag[2] }); }
    // coboara de pe obiect
    if (act.furn && (pawn.z > 0 || this.nav.hits(pawn.gx, pawn.gy))) {
      const s = this.nav.standSpot(act.furn.gx, act.furn.gy, act.furn.w, act.furn.d, pawn.gx + 0.5, pawn.gy + 1);
      if (s) { pawn.gx = s.x; pawn.gy = s.y; }
      pawn.z = 0;
    }
    pawn.facingBack = false;
    if (completed) this.completeActivity(pawn, act.a);
  }

  completeActivity(pawn: Pawn, a: Activity) {
    const ctrl = pawn.control !== 'remote';
    if (ctrl) for (const [k, v] of Object.entries(a.needs)) this.op({ k: 'need', who: pawn.id, need: k, delta: v! });
    this.snd.actEnd(pawn, a.id);
    const pos = iso(pawn.gx, pawn.gy, 70);
    this.fx.text(pos.x, pos.y, a.text, '#ff4d6d', 0.6);
    if (pawn === this.me) { Sfx.play('good'); }
    if (ctrl) this.economyOnComplete(pawn, a);
    if (ctrl && a.id === 'coffee') this.op({ k: 'stat', key: `coffee-${pawn.id}-${this.w.day}`, delta: 1 });
    if (ctrl && a.id === 'piano') this.op({ k: 'stat', key: 'pianoPlays', delta: 1 });
    if (pawn === this.me && (a.id === 'piano' || a.id === 'console' || a.id === 'aquarium')) {
      const other = this.partner, together = this.sameArea() && Math.hypot(other.gx - pawn.gx, other.gy - pawn.gy) < 3.5;
      if (together) {
        const love = a.id === 'piano' ? 12 : 5;
        this.op({ k: 'need', who: pawn.id, need: 'love', delta: love }); if (other.control !== 'remote') this.op({ k: 'need', who: other.id, need: 'love', delta: love });
        this.hud.toast(a.id === 'piano' ? $t('🎹 Un cântec pentru doi 💕') : a.id === 'console' ? $t('🎮 Meci în doi! Ce distracție 😄') : $t('🐟 V-ați uitat amândoi la peștișori 💕'));
      }
    }
    // urmari amuzante
    if (a.id === 'toilet' && ctrl) {
      const chance = pawn.id === 'dudu' ? 0.55 : 0.2;
      if (Math.random() < chance) {
        this.op({ k: 'furn', key: 'clogged', value: true });
        const who = pawn.actor.spec.name;
        this.hud.toast($t('🚽💩 {0} a înfundat toaleta! Cine o desfundă?', who));
        this.log($t('{0} a înfundat toaleta 🚽 (te așteaptă o pompă 🪠)', who));
        pawn.actor.play('shy');
      }
    }
    if (a.id === 'unclog') {
      this.op({ k: 'furn', key: 'clogged', value: false });
      this.log($t('{0} a desfundat toaleta 🪠✨ {1}!', pawn.actor.spec.name, g(pawn.id, $t('Erou'), $t('Eroină'))));
    }
    if (a.id === 'garden' && ctrl) {
      const crops = [...(this.w.furn.crops as number[])];
      const i = crops.findIndex(c => c < 3); if (i >= 0) crops[i]++;
      this.op({ k: 'furn', key: 'crops', value: crops });
    }
    if (ctrl && (a.id === 'mushroom' || a.id === 'berries')) {
      const res = a.id === 'mushroom' ? 'mushroom' : 'berry', n = a.id === 'mushroom' ? 3 : 4;
      this.op({ k: 'res', res, delta: n }); this.op({ k: 'stat', key: res + 'Total', delta: n });
      const f = pawn.lastFurn; if (f) this.op({ k: 'node', id: f, until: Date.now() + 150 * 1000 });
      const p = iso(pawn.gx, pawn.gy, 80); this.fx.text(p.x, p.y - 14, `+${n} ${a.id === 'mushroom' ? '🍄' : '🫐'}`, '#2ec4b6', 1);
    }
    if (ctrl && a.id === 'chop' && this.area === 'forest') this.op({ k: 'stat', key: 'forestWood', delta: pawn.id === 'dudu' ? 3 : 2 });
    if (ctrl && a.id === 'sellwood') {
      const dayKey = 'woodSold-' + this.w.day, left = (this.w.stats['sawUnl-' + this.w.day] ?? 0) > 0 ? 9999 : Math.max(0, PRICE.sawmillDay - (this.w.stats[dayKey] ?? 0));
      const per = sawPrice(this.w.day, pawn.id), n = Math.min(left, 6, Math.max(0, (this.w.res?.wood ?? 0) - KEEP_WOOD)), lei = n * per;
      if (!n && !left) this.hud.toast($t('🪵 Cheresteaua a cumpărat azi destule lemne ({0}). Mai vino mâine!', PRICE.sawmillDay));
      if (n) { this.op({ k: 'res', res: 'wood', delta: -n }); this.op({ k: 'money', delta: lei }); this.op({ k: 'stat', key: 'woodSold', delta: n }); this.op({ k: 'stat', key: dayKey, delta: n }); if (pawn === this.me) this.hud.toast($t('🪵 Ai vândut {0} lemne la cherestea: +{1} lei ({2} lei bucata{3}; cel mult {4} pe zi)', n, lei, per, pawn.id === 'dudu' ? $t(', Dudu știe să negocieze 😎') : '', PRICE.sawmillDay)); this.log($t('{0} a vândut {1} lemne la cherestea: +{2} lei 💰', pawn.actor.spec.name, n, lei)); }
    }
    if (ctrl && (a.id === 'chop' || a.id === 'mine' || a.id === 'pick')) {
      const res = a.id === 'chop' ? 'wood' : a.id === 'mine' ? 'stone' : 'flower';
      const n = a.id === 'pick' ? 2 : (pawn.id === 'dudu' ? 3 : 2);
      this.op({ k: 'res', res, delta: n });
      const f = pawn.lastFurn; if (f) this.op({ k: 'node', id: f, until: Date.now() + (a.id === 'pick' ? 60 : a.id === 'chop' ? 240 : 150) * 1000 });
      const p = iso(pawn.gx, pawn.gy, 80); this.fx.text(p.x, p.y - 14, `+${n} ${res === 'wood' ? '🪵' : res === 'stone' ? '🪨' : '🌸'}`, '#2ec4b6', 1);
    }
    if (a.id === 'snack' || a.id === 'eat') { if (ctrl) this.op({ k: 'need', who: pawn.id, need: 'fart', delta: (a as any).fart ?? 15 }); }
  }

  emote(id: string) {
    if (this.me.activity) this.stopActivity(this.me);
    this.me.path = [];
    this.me.actor.play(id);
    this.net.sendEvent({ t: 'emote', who: this.myId, anim: id });
    const a = ANIMS[id];
    if (a?.kind === 'dance') this.op({ k: 'need', who: this.myId, need: 'fun', delta: 6 });
    if (id === 'fart') { this.op({ k: 'need', who: this.myId, need: 'fart', delta: -20 }); }
    this.hud.closeMenus();
  }

  /** ceata verde ramasa dupa super-basina + reactia celuilalt daca e aproape */
  fogs: { x: number; y: number; t: number }[] = [];
  superFart(who: Pawn) {
    setTimeout(() => this.fogs.push({ x: who.gx, y: who.gy, t: 0 }), 780);
    const other = who === this.me ? this.partner : this.me;
    if (!this.sameArea() || Math.hypot(other.gx - who.gx, other.gy - who.gy) > 3.5) return;
    setTimeout(() => {
      if (other.activity || other.riding) return;
      other.actor.play(Math.random() < 0.5 ? 'faint' : 'dizzy');
      const q = iso(other.gx, other.gy, 110); this.fx.text(q.x, q.y, Math.random() < 0.5 ? $t('Pfuuu! 🤢') : $t('Aer! Aer! 😵'), '#5a9a2a', 1);
    }, 1100);
  }
  fartJump() {
    if (this.ride || this.me.passenger || this.me.board) { this.hud.toast($t('🛣️ Ești pe drum: întâi coboară 🙂')); return; }
    const c = this.w.chars[this.myId];
    if (c.fart < 25) { this.hud.toast($t('💨 Nu ai destule gaze... mănâncă ceva! 🫘')); this.me.actor.play('puppy'); return; }
    this.op({ k: 'need', who: this.myId, need: 'fart', delta: -25 });
    this.op({ k: 'need', who: this.myId, need: 'fun', delta: 8 });
    if (this.me.activity) this.stopActivity(this.me);
    this.me.path = [];
    this.me.actor.play('fartjump');
    this.net.sendEvent({ t: 'emote', who: this.myId, anim: 'fartjump' });
    this.superFart(this.me);
    // salt in directia privirii, trecand peste obstacole joase
    const dir = screenDirToGrid(this.me.actor.flip * 1, this.me.facingBack ? -0.5 : 0.5);
    const start = { x: this.me.gx, y: this.me.gy };
    let tgt = { x: start.x + dir.x * 2.6, y: start.y + dir.y * 2.6 };
    if (this.nav.hits(tgt.x, tgt.y)) tgt = start;
    this.jump = { from: start, to: tgt, t: 0 };
  }
  jump: { from: { x: number; y: number }; to: { x: number; y: number }; t: number } | null = null;

  pairAction(id: string) {
    if (id === 'follow') { this.toggleFollow(); return; }
    if (this.ride || this.me.passenger) { this.hud.toast($t('🛣️ Ești pe drum: întâi ajungeți 🙂')); this.hud.closeMenus(); return; }
    const pr = PAIRS.find(p => p.id === id)!;
    if (pr.only && pr.only !== this.myId) return;
    if (id === 'pinch') {
      if (this.partner.activity?.a.id !== 'sleep') { this.hud.toast($t('{0} nu doarme acum 🙂', this.partner.actor.spec.name)); return; }
      if (Math.hypot(this.me.gx - this.partner.gx, this.me.gy - this.partner.gy) > 2.5) { this.hud.toast($t('Apropie-te de pat 😴')); return; }
      this.hud.closeMenus(); this.startCustom('snore'); return;
    }
    if (!this.nearPartner()) { this.hud.toast($t('Apropie-te de partener 💞')); return; }
    if (pr.fart && this.w.chars[this.myId].fart < pr.fart) { this.hud.toast($t('💨 Nu ai destule gaze!')); return; }
    // bolnav = are o boala SAU sanatatea e asa de jos incat arata bolnav (moodFrom da 'sick' sub 25); 1.17.1: inainte doar boala
    if (pr.sickOnly && !this.w.chars[this.partner.id].sick && this.w.chars[this.partner.id].needs.health >= 45) { this.hud.toast($t('{0} nu e {1} 🙂', this.partner.actor.spec.name, g(this.partner.id, $t('bolnav'), $t('bolnavă')))); return; }
    if (id === 'care') {
      const req = this.w.chars[this.partner.id].request ?? 'kiss';
      const mini = REQUESTS[req]?.mini;
      this.hud.closeMenus();
      if (mini && MINIGAMES[mini]) { this.startCare(mini); return; }
    }
    this.net.sendEvent({ t: 'pair', who: this.myId, pair: id });
    this.runPair(this.myId, id, true);
    this.hud.closeMenus();
  }

  startBedtime() {
    const M = MINIGAMES.bedtime;
    for (const p of [this.me, this.partner]) if (p.activity) p.activity.t = -9999;
    this.minigame = { id: 'bedtime', obj: new M(this, (score: number) => {
      this.minigame = null; this.hud.setMinigame(false);
      for (const p of [this.me, this.partner]) if (p.activity) p.activity.t = 0;
      // inimile si jurnalul sunt comune: le da un singur telefon (gazda), altfel se numarau de doua ori
      if (this.isHost) { this.log($t('Ați adormit îmbrățișați 🌙💕')); }
      for (const p of [this.me, this.partner]) if (p.control !== 'remote') { this.op({ k: 'need', who: p.id, need: 'love', delta: 25 }); this.op({ k: 'need', who: p.id, need: 'fun', delta: 10 }); }
    }) };
    this.hud.setMinigame(true);
  }

  /** minijoc de ingrijire; la succes -> actiunea 'care' pentru partener */
  startCare(mini: string) {
    const M = MINIGAMES[mini];
    this.stopActivity(this.me); this.me.path = [];
    this.minigame = { id: mini, obj: new M(this, (score: number) => {
      this.minigame = null; this.hud.setMinigame(false);
      if (score > 0) {
        this.net.sendEvent({ t: 'pair', who: this.myId, pair: 'care' });
        this.runPair(this.myId, 'care', true);
        this.log($t('{0} a avut grijă de {1} 🩹💕', this.me.actor.spec.name, this.partner.actor.spec.name));
      }
    }) };
    this.hud.setMinigame(true);
  }

  runPair(initiator: CharId, id: string, local: boolean) {
    const pr = PAIRS.find(p => p.id === id); if (!pr) return;
    const A = this.pawnOf(initiator), B = A === this.me ? this.partner : this.me;
    this.stopActivity(A); this.stopActivity(B); A.path = []; B.path = [];
    // aliniere: A langa B, fata in fata
    const side = iso(A.gx - B.gx, A.gy - B.gy).x >= 0 ? 1 : -1;
    const gap = id === 'hug' ? 0.55 : id === 'kiss' ? 0.65 : 0.85;
    const off = screenDirToGrid(side, 0);
    const tx = B.gx + off.x * gap, ty = B.gy + off.y * gap;
    if (!this.nav.hits(tx, ty) && (A.control !== 'remote')) { A.gx = tx; A.gy = ty; }
    A.actor.flip = side > 0 ? -1 : 1; B.actor.flip = side > 0 ? 1 : -1;
    A.facingBack = false; B.facingBack = false;
    A.actor.play(pr.aAnim);
    setTimeout(() => {
      B.actor.play(pr.bAnim);
      if (id === 'hug' || id === 'kiss') { const p = iso((A.gx + B.gx) / 2, (A.gy + B.gy) / 2, 80); this.fx.hearts(p.x, p.y, 8); }
    }, pr.delay * 1000);
    // efectele asupra nevoilor: fiecare client aplica pentru personajele pe care le controleaza
    const ctrlA = A.control !== 'remote', ctrlB = B.control !== 'remote';
    if (ctrlA) for (const [k, v] of Object.entries(pr.needs)) this.op({ k: 'need', who: A.id, need: k, delta: v });
    if (ctrlB) for (const [k, v] of Object.entries(pr.needsB)) this.op({ k: 'need', who: B.id, need: k, delta: v });
    if (ctrlA && pr.fart) this.op({ k: 'need', who: A.id, need: 'fart', delta: -pr.fart });
    if (id === 'care' && ctrlB) {
      this.w.chars[B.id].request = null;
      if (this.w.chars[B.id].sick && this.w.chars[B.id].needs.health > 68) {
        this.op({ k: 'sick', who: B.id, value: null });
        setTimeout(() => { B.actor.play('dance_hop'); this.hud.toast($t('🎉 {0} s-a vindecat! Mulțumită lui {1} 💕', B.actor.spec.name, A.actor.spec.name)); }, 2600);
        this.log($t('{0} s-a vindecat datorită lui {1} 🎉', B.actor.spec.name, A.actor.spec.name));
      }
      this.sendCharSync();
    }
    if (id === 'ride') {
      if (!A.riding) { if (A === this.me) this.hud.toast($t('Întâi urcă tu pe scuter (butonul 🛵)')); }
      else if (A.rideKind === 'tractor') { if (A === this.me) this.hud.toast($t('🚜 Tractorul are un singur loc')); }
      else if (B.control !== 'remote') { B.passenger = true; this.stopActivity(B); B.path = []; this.hud.toast($t('🛵 {0} a urcat în spate!', B.actor.spec.name)); }
    }
    if (id === 'steal') {
      const p = iso(A.gx, A.gy, 90); this.fx.text(p.x, p.y, $t('Hihihi! 🍰'), '#c77dff', 0.9);
      if (A.control === 'ai') { A.fleeT = 12; }
      if (B === this.me) this.hud.toast($t('{0} ți-a furat prăjitura! {1}! 🏃', A.actor.spec.name, g(A.id, $t('Prinde-l'), $t('Prinde-o'))));
    }
    void local;
  }

  // ------------------------------------------------------------------ minijocuri
  startMinigame(id: string, a: Activity, f: Furn) {
    Bugs.crumb(`minijocul ${id}`);
    const M = MINIGAMES[id];
    this.startActivity(this.me, a, f);
    this.me.activity!.t = -9999; // nu se termina singura
    const obj: any = new M(this, (score: number) => {
      this.minigame = null; this.hud.setMinigame(false);
      this.me.miniObj = obj; this.me.miniScore = score;
      if (score > 0) {
        this.stopActivity(this.me, true);
        if (id === 'fridge' && obj.bonusFart) this.op({ k: 'need', who: this.myId, need: 'fart', delta: obj.bonusFart });
      }
      else this.stopActivity(this.me, false);
      this.me.miniObj = undefined;
    });
    this.minigame = { id, obj };
    this.hud.setMinigame(true);
  }
  onMiniEvent(_who: CharId, data: unknown) {
    // scenele mari pornite de partener: le vezi si tu, in acelasi timp (lumea se schimba la el si vine prin op-uri)
    const hd = data as { holiday?: string; arg?: any } | null;
    if (hd?.holiday) { this.joinHoliday(hd.holiday, hd.arg, _who); return; }
    const sc = (data as { scene?: string } | null)?.scene;
    // scena mare (podul, nunta...): daca esti in alt minijoc, o vezi cand termini (nu-ti mai stricam ce faceai)
    if (sc) { if (this.minigame) { this.pendingScene = sc; return; } this.sceneId = sc; this.sceneRemote = true; this.startCustom('cutscene'); return; }
    if (this.minigame?.obj.net) this.minigame.obj.net(data);
    else { this.miniInbox.push(data); if (this.miniInbox.length > 20) this.miniInbox.shift(); }
  }

  /** bolnavul suna din clopotel */
  ringBell() {
    const c = this.w.chars[this.myId]; if (!c.sick) return;
    const r = REQUESTS[c.request ?? 'kiss'];
    const text = $t('🔔 {0} te cheamă: vrea {1} {2}!', this.me.actor.spec.name, r.icon, r.label);
    this.net.sendEvent({ t: 'chat', who: this.myId, text });
    this.me.actor.play('puppy'); this.net.sendEvent({ t: 'emote', who: this.myId, anim: 'puppy' });
    this.hud.toast($t('🔔 Ai sunat din clopoțel...'));
    Sfx.play('coin');
  }

  // ------------------------------------------------------------------ update
  /** lumea s-a incarcat (salvarea citita): pana atunci nu salvam nimic, ca sa nu stricam progresul */
  ready = false;
  update(dt: number) {
    if (!this.ready) return;
    this.time += dt;
    if (this.minigame) { this.minigame.obj.update(dt); }
    // timp de joc: 1 secunda reala = 1 minut de joc (o zi = 24 min)
    // ceasul jocului (al nostru): o zi = dayMinutes minute reale; noaptea trece repede cand dormiti
    const dayLen = Settings.get().dayMinutes * 60;
    const speed = 1440 / dayLen * (this.devWorld ? this.devSpeed : 1); // minute de joc pe secunda reala (×n doar in lumea de test)
    if (dt > 0) this.fpsAvg += (1 / dt - this.fpsAvg) * 0.05;
    this.w.gameMin ??= 8 * 60;
    const paused = this.minigame?.id === 'bedtime';
    const pawns = [this.me, this.partner];
    // AI-ul care e departe (alta harta sau alta parte a lumii) nu tine noaptea in loc
    const aiAway = (p: Pawn) => p === this.partner && p.control !== 'remote' && (!this.sameArea() || Math.hypot(p.gx - this.me.gx, p.gy - this.me.gy) > 30);
    const allAsleep = pawns.every(p => aiAway(p) || (p.activity?.a.id === 'sleep' && (p.activity.t ?? 0) >= 0));
    const mult = paused ? 0 : allAsleep ? 30 : 1;
    this.timeMult = mult;
    // 1.15.0: reclama pe tot ecranul vine DOAR in somn, cand timpul trece repede (o data la fiecare somn)
    // (abia dupa 2 s de timp grabit: intai rutina de seara in doi, apoi reclama, niciodata peste ea)
    if (this.me.activity?.a.id !== 'sleep') { this.sleepAd = false; this.sleepFastT = 0; }
    else if (mult > 1 && !this.minigame) { this.sleepFastT += dt; if (!this.sleepAd && this.sleepFastT > 2) { this.sleepAd = true; void Ads.interstitial(); } }
    else this.sleepFastT = 0;
    if (this.afterMini && !this.minigame) { const f = this.afterMini; this.afterMini = null; setTimeout(f, 400); }
    this.w.gameMin += dt * speed * mult;
    this.w.minutes = this.w.gameMin % 1440; this.w.day = Math.floor(this.w.gameMin / 1440) + 1;
    const hours = dt * speed * mult / 60;
    // dimineata: va treziti
    const hr = this.w.minutes / 60;
    for (const p of pawns) if (p.activity?.a.id === 'sleep' && p.control !== 'remote' && p.activity.t >= 0) {
      const nap = (this.w.chars[p.id] as any).napStart;
      const napDone = nap != null && ((this.w.gameMin ?? 0) - nap > 180 || this.w.chars[p.id].needs.energy >= 85);
      const morning = nap == null && hr >= 7 && hr < 12;
      if (napDone || morning) {
        this.stopActivity(p, true); p.actor.play('wave');
        if (p === this.me) { if (morning) { this.morningT = 3; if (this.area === 'apartment') this.op({ k: 'stat', key: 'aptNights', delta: 1 }); } else this.hud.toast($t('😊 Te-ai odihnit! Energie: {0}%', Math.round(this.w.chars[p.id].needs.energy))); }
      }
    }

    const night = nightAmount(this.w.minutes);
    const fuel = (this.w.furn.fire as number) ?? 0;
    (globalThis as any).__fireFuel = fuel;
    this.econT -= dt;
    if (this.econT <= 0) {
      this.econT = 1;
      const h1 = (1440 / dayLen) / 60; // ore de joc intr-o secunda
      if (this.isHost) {
        if (fuel > 0) { const nf = Math.max(0, fuel - 7 * h1); this.w.furn.fire = nf; if (nf === 0) { this.op({ k: 'furn', key: 'fire', value: 0 }); this.hud.toast($t('🥶 S-a stins focul! Puneți lemne în sobă')); this.log($t('Focul din sobă s-a stins 🥶')); } else if (Math.random() < 0.1) this.op({ k: 'furn', key: 'fire', value: nf }); }
        // iarba creste (1.17.5: nu si iarna, sub zapada; raport 08.12)
        if (Story.seasonOf(this.w.day).id !== 'winter' && Math.random() < h1 * 1.6) {
          for (let i = 0; i < 8; i++) {
            const x = Math.floor(Math.random() * MAP_W), y = Math.floor(Math.random() * YARD_H), key = x + ',' + y;
            if (floorAt(x, y) !== 'grass' || this.nav.isBlocked(x, y) || furnIn(x, y, x + 0.99, y + 0.99).some(f => x >= f.gx && x < f.gx + f.w && y >= f.gy && y < f.gy + f.d)) continue;
            const cur = this.w.grass?.[key] ?? 0; if (cur >= 3) continue;
            this.op({ k: 'grass', key, value: cur + 1 }); break;
          }
        }
      }
      this.checkGoals();
      this.hud.setAdChips(this.adOffers());
      if ((this.autoT = (this.autoT + 1) % 3) === 0) try { autoCheck(this, this.fpsAvg); } catch (e) { console.warn(e); } // modul tester: probleme vizuale
      Town.dailyTick(this);
      Story.daily(this);
      Story.staffHour(this);
      // sarbatorile: lucrurile zilei apar / dispar la ora lor; seara de Revelion nu va e somn
      if (Hol.holKey(this) !== this.holKeyNow) this.syncPlaced();
      Hol.revelionPerk(this);
      if (this.holInvite && !this.minigame) this.checkHolInvite();
      if (this.pendingScene && !this.minigame) { this.sceneId = this.pendingScene; this.pendingScene = ''; this.sceneRemote = true; this.startCustom('cutscene'); }
      this.growPlots();
      if (this.partnerOnline) this.netTick = (this.netTick + 1) % 6;
      // 1.18.3: ceasul il trimitem amandoi (la 6 s): cine ramane in urma il ia pe al celuilalt
      if (this.partnerOnline && this.netTick === 0) this.net.sendEvent({ t: 'op', op: { k: 'clock', gameMin: this.w.gameMin ?? 0 } });
      if (this.isHost && this.partnerOnline) {
        // clientii tarabei: la 2 s si doar daca s-au schimbat
        if (this.netTick % 2 === 0) { const L = this.npcPublic(), k = JSON.stringify(L.map(n => [n.id, n.state, Math.round(n.x * 2), n.wants])); if (k !== this.lastNpcKey) { this.lastNpcKey = k; this.net.sendEvent({ t: 'op', op: { k: 'npcs', list: L } }); } }
      }
    }
    const inside = (p: Pawn) => (p === this.me ? this.area : this.partnerArea()) === 'home' && p.gx >= HOUSE.x0 && p.gx <= HOUSE.x1 + 1 && p.gy >= HOUSE.y0 && p.gy <= HOUSE.y1 + 1;
    // nevoi (doar pentru personajele controlate local)
    for (const p of [this.me, this.partner]) {
      if (p.control === 'remote') continue;
      const asleep = p.activity?.a.id === 'sleep';
      // apartamentul din oras are calorifere (caldura centrala): nu ingheti acolo, nici fara soba de acasa
      const apt = (p === this.me ? this.area : this.partnerArea()) === 'apartment';
      const cold = (0.7 + night * 1.1) * (apt ? 0.3 : inside(p) ? 0.6 : 1.1);
      const gain = (fuel > 0 && inside(p) ? 11 : 0) + (apt ? 12 : 0) + (asleep ? 3 : 0) + (p.activity?.a.id === 'bath' ? 6 : 0);
      const en0 = this.w.chars[p.id].needs.energy;
      const ev = tickNeeds(this.w.chars[p.id], hours, asleep, gain, cold);
      if (Hol.partyNight(this) && this.w.chars[p.id].needs.energy < en0) this.w.chars[p.id].needs.energy = en0; // Revelionul: nu va e somn
      // atentionari cand ti-e foame / somn (o data, pana iti revii)
      { const nd = this.w.chars[p.id].needs, wk = (this.warned[p.id] ??= {}), nm = p.actor.spec.name;
        const warn = (key: string, low: boolean, high: boolean, msg: string, bubble: string) => {
          if (low && !wk[key]) { wk[key] = true; if (p === this.me) this.hud.toast(msg); else if (this.sameArea()) { const q = iso(p.gx, p.gy, 110); this.fx.text(q.x, q.y, bubble, '#c0573e', 0.8); } }
          else if (high) wk[key] = false;
        };
        warn('hunger', nd.hunger < 30, nd.hunger > 50, $t('🍽️ {0}, ți-e foame! Mănâncă ceva (frigider, aragaz sau masa)', nm), $t('Mi-e foame… 🍽️'));
        warn('hunger2', nd.hunger < 12, nd.hunger > 30, p.id === 'bubu' ? $t('⚠️ {0} e lihnită de foame: merge mai încet și se poate îmbolnăvi!', nm) : $t('⚠️ {0} e lihnit de foame: merge mai încet și se poate îmbolnăvi!', nm), p.id === 'bubu' ? $t('Lihnită! 😩') : $t('Lihnit! 😩'));
        warn('energy', nd.energy < 20 && !asleep, nd.energy > 40, $t('😴 {0}, ești {1}. Seara te culci (după 20:00) sau tragi un pui de somn', nm, p.id === 'bubu' ? $t('obosită') : $t('obosit')), $t('Mi-e somn… 😴'));
        warn('hygiene', nd.hygiene < 22, nd.hygiene > 45, $t('🛁 {0}, e timpul pentru o baie!', nm), $t('Miros a… 🙈'));
      }
      if (ev.includes('sick')) {
        const s = this.w.chars[p.id].sick!;
        this.hud.toast($t('{0} {1} s-a îmbolnăvit ({2})! Are nevoie de îngrijire 🩹', SICK_INFO[s].icon, p.actor.spec.name, SICK_INFO[s].label));
        this.log($t('{0} s-a îmbolnăvit: {1} {2}', p.actor.spec.name, SICK_INFO[s].label, SICK_INFO[s].icon));
        this.sendCharSync();
      }
    }
    this.applyNames();
    for (const p of [this.me, this.partner]) { p.actor.mood = moodFrom(this.w.chars[p.id]); p.actor.outfit = Hol.withPin(this, p.id, this.w.chars[p.id].outfit); }
    this.sickT -= dt;
    if (this.sickT <= 0) {
      this.sickT = 7 + Math.random() * 6;
      for (const p of [this.me, this.partner]) {
        const c = this.w.chars[p.id];
        if (p.control === 'remote' || !c.sick) continue;
        if (!c.request) { const keys = Object.keys(REQUESTS); c.request = keys[Math.floor(Math.random() * keys.length)]; this.sendCharSync(); }
        if (!p.activity && !p.actor.busy) {
          const sym = c.sick === 'cold' ? 'sneeze' : c.sick === 'tummy' ? 'fart' : 'sick';
          p.actor.play(sym); this.net.sendEvent({ t: 'emote', who: p.id, anim: sym });
        }
      }
    }

    // rutina de seara: amandoi in pat, o data pe zi de joc
    if (!this.minigame && this.me.activity?.a.id === 'sleep' && this.partner.activity?.a.id === 'sleep') {
      const key = 'bed-' + this.nightKey();
      if (!this.w.stats[key]) { this.w.stats[key] = 1; this.startBedtime(); }
    }
    // sforaitul (cand partenerul doarme si tu esti treaz/treaza)
    this.snoreT -= dt;
    if (this.snoreT <= 0) {
      this.snoreT = 2.6;
      const sl = [this.me, this.partner].find(p => p.activity?.a.id === 'sleep' && (p.id === 'dudu' || Math.random() < 0.4));
      this.snoring = !!sl && !(this.me.activity?.a.id === 'sleep' && this.partner.activity?.a.id === 'sleep');
      if (sl) this.snd.snore(sl);
      if (sl && this.snoring) {
        const pp = iso(sl.gx, sl.gy, sl.z + 40);
        this.fx.text(pp.x + 20, pp.y - 20, Math.random() < 0.5 ? $t('HRRRR…') : $t('PSHHH…'), '#6a4c93', 0.7);
        if (sl !== this.me) this.shake = Math.max(this.shake, 3);
      }
    }
    if (this.travel) { this.travel.t += dt; if (!this.travel.switched && this.travel.t >= 1.5) { this.travel.switched = true; this.switchArea(this.travel.to); } if (this.travel.t >= 3.1) { this.travel = null; this.hud.setMinigame(false); } }
    // in ce regiune esti (din pozitie): banner cu numele ei cand intri, statisticile capitolelor
    if (this.space === 'world') {
      const r = regionAt(this.me.gx, this.me.gy).id;
      if (r !== this.area) { const prev = this.area; this.area = r; this.onRegion(r, prev); }
      if (this.blockKey() !== this.navKey) this.syncPlaced(); // s-a deschis poarta padurii / podul / drumul spre oras
    }
    (globalThis as any).__bridgeFixed = this.bridgeFixed(); (globalThis as any).__forestOpen = this.chapter >= 2; (globalThis as any).__cityOpen = this.cityOpen();
    this.updateRide(dt);
    if (this.space === 'world') updateCars(this.cars, dt, this.time, [{ x: this.me.gx, y: this.me.gy }, ...(this.sameArea() ? [{ x: this.partner.gx, y: this.partner.gy }] : []), ...this.walkers.map(v => ({ x: v.x, y: v.y }))]);
    this.updateCritters(dt);
    this.updateWalkers(dt);
    Story.tick(this, dt);
    (globalThis as any).__stand = { broken: !!this.w.furn.standBroken, open: !!this.w.furn.standOpen };
    (globalThis as any).__hour = this.w.minutes / 60;
    (globalThis as any).__villageOwned = { florarie: !!this.w.stats.florarie, workshop: !!this.w.stats.workshop, apartment: !!this.w.stats.apartment };
    (globalThis as any).__trailerLogs = Math.min(6, Math.floor((this.w.res?.wood ?? 0) / 3));
    this.morningT = Math.max(0, this.morningT - dt);
    this.updateNpcs(dt);
    this.updateMe(dt);
    this.updatePartner(dt);
    this.unstick(dt);
    if (this.infinite && this.devWorld) { this.infT -= dt; if (this.infT <= 0) { this.infT = 3; this.topUp(); } }
    for (const p of [this.me, this.partner]) this.updateActivity(p, dt);
    this.snd.update(dt);

    for (const p of [this.me, this.partner]) {
      const s = iso(p.gx, p.gy, p.z);
      p.actor.x = s.x; p.actor.y = s.y;
      p.actor.update(dt);
      // vazut din spate cand merge "in sus"
      if (p.actor.anim.id === 'walk' || p.actor.anim.id === 'idle') p.actor.pose.back = p.facingBack;
      if (p.actor.shakeReq) { this.shake = Math.max(this.shake, p.actor.shakeReq); p.actor.shakeReq = 0; }
    }
    this.fx.update(dt);
    for (const fl of this.flings) fl.t += dt; this.flings = this.flings.filter(fl => fl.t < fl.dur + 1.4);
    for (const fg of this.fogs) fg.t += dt; this.fogs = this.fogs.filter(fg => fg.t < 4);
    this.shake *= Math.pow(0.02, dt);

    // camera urmareste jucatorul; pe drum se uita putin inainte si se departeaza, ca sa vezi lumea
    const r = this.ride, look = r ? pointAt(r.path, Math.min(r.len, r.s + 2.5 + r.v * 0.4)) : null;
    const camAt = (globalThis as any).__camAt as { x: number; y: number } | undefined; // doar la filmarea trailerului
    const target = camAt ? iso(camAt.x, camAt.y, 30) : look ? iso(look.x, look.y, 30) : iso(this.me.gx, this.me.gy, 30);
    const ck = Math.min(1, dt * (r ? 5 : 4));
    this.cam.x += (target.x - this.cam.x) * ck;
    this.cam.y += (target.y - this.cam.y) * ck;
    this.zoomK += ((r ? 0.8 : 1) - this.zoomK) * Math.min(1, dt * 1.5);

    // retea + salvare
    this.stateT -= dt; this.syncT -= dt; this.saveT -= dt;
    if (this.stateT <= 0) {
      const st = { who: this.myId, gx: this.me.gx, gy: this.me.gy, flip: this.me.actor.flip, back: this.me.facingBack, moving: this.me.actor.moving, mood: this.me.actor.mood, ts: Date.now(), riding: !!this.me.riding, ...(this.me.riding && this.me.rideKind ? { rideKind: this.me.rideKind } : {}), passenger: !!this.me.passenger, board: !!this.me.board, sp: this.space }; // Firebase nu accepta valori undefined
      const key = `${st.gx.toFixed(2)},${st.gy.toFixed(2)},${st.flip},${st.back},${st.moving},${st.mood},${st.riding},${st.rideKind},${st.passenger},${st.board},${st.sp}`;
      // cand te misti: de ~10 ori pe secunda; cand stai: doar un semn de viata la 2 s (bateria si datele mobile)
      if (key !== this.lastStateKey || Date.now() - this.lastStateAt > 2000) { this.lastStateKey = key; this.lastStateAt = Date.now(); this.net.sendState(st); }
      this.stateT = this.partnerOnline ? 0.1 : 0.5;
    }
    if (this.syncT <= 0) { this.syncT = 5; this.sendCharSync(false); }
    if (this.dirty && this.saveT > 2) this.saveT = 2; // o schimbare importanta -> salvam in 2 s
    if (this.saveT <= 0) { this.saveT = 10; this.save(); }
    this.hud.update();
  }

  private moveBy(p: Pawn, vx: number, vy: number, dt: number) {
    const nx = p.gx + vx * dt, ny = p.gy + vy * dt;
    // prins intr-un obstacol (dupa pat, intr-un perete...): il lasam sa iasa, altfel ar ramane blocat
    const stuck = this.nav.hits(p.gx, p.gy, 0.12);
    if (stuck || !this.nav.hits(nx, p.gy)) p.gx = nx;
    if (stuck || !this.nav.hits(p.gx, ny)) p.gy = ny;
    const s = iso(vx, vy);
    if (Math.abs(s.x) > 0.01) p.actor.flip = s.x > 0 ? 1 : -1;
    p.facingBack = s.y < -0.01;
  }

  private followPath(p: Pawn, dt: number) {
    if (!p.path.length) return false;
    const t = p.path[0];
    const dx = t.x - p.gx, dy = t.y - p.gy, d = Math.hypot(dx, dy);
    const sp = SPEED * (this.w.chars[p.id].sick ? 0.6 : 1) * (p.id === 'dudu' ? 1.08 : 1);
    if (d < 0.08) { p.path.shift(); if (!p.path.length && p.pendingInteract) { const f = p.pendingInteract; p.pendingInteract = null; this.interact(p, f); } return true; }
    this.moveBy(p, dx / d * sp, dy / d * sp, Math.min(dt, d / sp));
    return true;
  }

  updateMe(dt: number) {
    const p = this.me;
    if (p.passenger) {
      const d = this.partner; this.passengerGrace -= dt;
      if ((!d.riding && this.passengerGrace <= 0) || !this.sameArea()) {
        // soferul a oprit: cobori langa el
        p.passenger = false; this.hud.setRide(null);
        // langa locul unde a coborat soferul (pozitia lui adevarata, nu cea inca in miscare pe ecran)
        const T = d.control === 'remote' && d.remoteTarget ? { x: d.remoteTarget.gx, y: d.remoteTarget.gy } : { x: d.gx, y: d.gy };
        const q = this.nav.standSpot(Math.floor(T.x), Math.floor(T.y), 1, 1, T.x + 1, T.y + 0.5);
        if (q && this.sameArea()) { p.gx = q.x; p.gy = q.y; }
        this.unstickNow(p);
      } else { p.gx = d.gx; p.gy = d.gy; p.actor.flip = d.actor.flip; p.actor.moving = false; return; }
    }
    if (this.travel || this.ride) { if (!this.ride) p.actor.moving = false; return; }
    if (p.board) { p.actor.moving = false; if (p.activity) this.stopActivity(p); return; } // stai pe vehicul: nu te misti
    if (this.jump) {
      this.jump.t += dt / 3.0; // la fel de lung ca animatia super-basinii
      const q = Math.min(1, Math.max(0, (this.jump.t - 0.26) / 0.46));
      p.gx = this.jump.from.x + (this.jump.to.x - this.jump.from.x) * q;
      p.gy = this.jump.from.y + (this.jump.to.y - this.jump.from.y) * q;
      if (this.jump.t >= 1) this.jump = null;
      p.actor.moving = false;
      return;
    }
    let ix = 0, iy = 0;
    const k = this.keys;
    if (!this.minigame) {
      if (k.has('a') || k.has('arrowleft')) ix -= 1;
      if (k.has('d') || k.has('arrowright')) ix += 1;
      if (k.has('w') || k.has('arrowup')) iy -= 1;
      if (k.has('s') || k.has('arrowdown')) iy += 1;
      if (this.joy.active) {
        const jx = this.joy.x - this.joy.sx, jy = this.joy.y - this.joy.sy;
        const l = Math.hypot(jx, jy);
        if (l > 8) { ix = jx / Math.max(l, 50); iy = jy / Math.max(l, 50); }
        this.joyRun = l > 62;
      }
    }
    if (ix || iy) {
      if (p.activity) this.stopActivity(p);
      if (p.actor.busy && p.actor.anim.kind !== 'base') p.actor.stop();
      p.path = []; p.pendingInteract = null;
      const mag = Math.min(1, Math.hypot(ix, iy));
      const g = screenDirToGrid(ix, iy * 2); // compensare izometrica: "sus" pe ecran
      const run = !p.riding && (k.has('shift') || this.joyRun) && this.w.chars[p.id].needs.energy > 8;
      p.actor.running = run;
      if (run) this.w.chars[p.id].needs.energy = Math.max(0, this.w.chars[p.id].needs.energy - dt * 0.06); // fuga oboseste putin
      const nd = this.w.chars[p.id].needs; const weak = (nd.hunger < 15 ? 0.82 : 1) * (nd.energy < 12 ? 0.8 : 1);
      const sp = SPEED * mag * weak * (run ? 1.75 : 1) * (this.w.chars[p.id].sick ? 0.6 : 1) * (p.riding ? (p.rideKind === 'bike' ? 1.6 : 2.2) : 1);
      this.moveBy(p, g.x * sp, g.y * sp, dt);
      p.actor.moving = true;
    } else {
      p.actor.moving = this.followPath(p, dt);
    }
  }

  private stuckT: Record<string, number> = {};
  private aiAnimT = 0;
  /** cine a ramas prins intr-un obstacol (dupa pat, intre mobile...) e scos singur pe cea mai apropiata dala libera */
  private unstick(dt: number) {
    for (const p of [this.me, this.partner]) {
      if (p.control === 'remote' || (p === this.partner && !this.sameArea())) continue;
      const busy = p.activity || p.riding || p.passenger || p.board || p.z > 0 || (p === this.me && (this.ride || this.travel || this.jump));
      if (busy || !this.nav.hits(p.gx, p.gy, 0.12)) { this.stuckT[p.id] = 0; continue; }
      this.stuckT[p.id] = (this.stuckT[p.id] ?? 0) + dt;
      if (this.stuckT[p.id] < 0.8) continue;
      this.stuckT[p.id] = 0;
      const q = this.nav.freeSpot(p.gx, p.gy);
      // modul tester: a ajuns intr-un obiect (perete, mobila, gard) — de aici vin „trecutul prin obiecte” si locurile proaste de coborat
      Bugs.add({ kind: 'auto', cat: 'Prin obiecte', title: `${p.actor.spec.name} a ajuns în interiorul unui obiect la ${p.gx.toFixed(1)}, ${p.gy.toFixed(1)} (${this.area}); jocul l-a scos`, key: `inobj-${p.id}-${Math.round(p.gx)},${Math.round(p.gy)}` });
      if (q) { p.gx = q.x; p.gy = q.y; p.path = []; if (p === this.me) this.sendCharSync(); }
    }
  }
  updatePartner(dt: number) {
    const p = this.partner;
    if (p.passenger && p.control !== 'remote') { if (!this.me.riding) p.passenger = false; else { p.gx = this.me.gx; p.gy = this.me.gy; p.actor.flip = this.me.actor.flip; p.actor.moving = false; return; } }
    if (!this.sameArea()) { p.actor.moving = false; p.path = []; return; }
    if (p.control === 'remote') {
      if (p.remoteTarget && !p.activity) {
        const T = p.remoteTarget; T.age = (T.age ?? 0) + dt;
        if (T.age < 0.35 && (T.vx || T.vy)) { T.gx += (T.vx ?? 0) * dt; T.gy += (T.vy ?? 0) * dt; } // extrapolare scurta
        const dx = T.gx - p.gx, dy = T.gy - p.gy, d = Math.hypot(dx, dy);
        if (d > 4) { p.gx = T.gx; p.gy = T.gy; }
        else { const k = Math.min(1, dt * 8); p.gx += dx * k; p.gy += dy * k; }
      }
      return;
    }
    // chemat sa urce in spate pe bicicleta / scuter
    if (p.callBoard) {
      if (!this.me.board) p.callBoard = false;
      else {
        const d = Math.hypot(p.gx - this.me.gx, p.gy - this.me.gy);
        if (d < 1.0) { p.callBoard = false; p.path = []; p.passenger = true; p.actor.moving = false; Sfx.play('pop'); this.hud.toast($t('💕 {0} a urcat în spate!', p.actor.spec.name)); this.me.actor.play('love'); return; }
        if (p.activity) this.stopActivity(p);
        if (!p.path.length) { const q = this.nav.path(p.gx, p.gy, this.me.gx + 0.3, this.me.gy + 0.5) ?? this.nav.path(p.gx, p.gy, this.me.gx - 0.5, this.me.gy); if (q && q.length) p.path = q; else { p.gx = this.me.gx + 0.4; p.gy = this.me.gy + 0.4; } }
        if (this.followPath(p, dt)) { p.actor.moving = true; return; }
        return;
      }
    }
    // ---- AI simplu: ce nevoie e cea mai mica -> mergi la obiectul potrivit
    if (p.fleeT && p.fleeT > 0 && !p.activity) { this.aiFlee(p, dt); return; }
    // o bucurie (dans, ras...) care se repeta la nesfarsit nu trebuie sa-l tina pe loc: dupa cateva secunde se opreste
    if (!p.activity && p.actor.busy && p.actor.anim.kind !== 'base') {
      this.aiAnimT += dt;
      if (this.aiAnimT > 4 && p.actor.anim.loop) { p.actor.stop(); this.aiAnimT = 0; } else { p.actor.moving = false; return; }
    } else this.aiAnimT = 0;
    if (p.activity) { p.actor.moving = false; return; }
    if (this.followPath(p, dt)) { p.actor.moving = true; return; }
    p.actor.moving = false;
    p.aiT -= dt;
    if (p.aiT > 0) return;
    p.aiT = 3 + Math.random() * 5;
    const c = this.w.chars[p.id];
    // AI-ul vine si el in pat cand te culci
    if (this.me.activity?.a.id === 'sleep' && !p.activity && this.canSleep(p.id) === null) { this.goTo('bed', 'partner'); p.aiT = 4; return; }
    // AI-ul are grija de tine cand esti bolnav(a)
    if (this.w.chars[this.me.id].sick && !c.sick) {
      if (this.nearPartnerAI()) { this.runPair(p.id, 'care', true); this.hud.toast($t('{0} are grijă de tine 🩹💕', p.actor.spec.name)); p.aiT = 12; }
      else { const path = this.nav.path(p.gx, p.gy, this.me.gx + 0.6, this.me.gy + 0.3) ?? this.nav.path(p.gx, p.gy, this.me.gx - 0.6, this.me.gy); if (path) p.path = path; p.aiT = 1.5; }
      return;
    }
    const low = (Object.entries(c.needs) as [NeedKey, number][]).filter(([k]) => k !== 'health').sort((a, b) => a[1] - b[1])[0];
    // AI-ul cauta lucruri doar in jurul lui (lumea e mare: nu traverseaza harta dupa un copac)
    const around = (pred: (f: Furn) => boolean) => furnIn(p.gx - 26, p.gy - 26, p.gx + 26, p.gy + 26).filter(f => f.action && pred(f)).sort((a, b) => Math.hypot(a.gx - p.gx, a.gy - p.gy) - Math.hypot(b.gx - p.gx, b.gy - p.gy))[0];
    const pick = (ids: string[]) => around(f => ids.includes(f.action!.id));
    let target: Furn | undefined;
    // supravietuire: focul, lemnele, mancarea, iarba
    const R = this.w.res ?? {}; const fuel = (this.w.furn.fire as number) ?? 0;
    const tree = () => around(f => f.action!.id === 'chop' && !this.depleted(f.id));
    const aiHome = regionAt(p.gx, p.gy).id === 'home' && this.space === 'world';
    if (p.follow) { this.aiFollow(p); return; }
    // ramas departe (in sat, la padure, la oras) cand tu esti acasa: se intoarce si el acasa, pe drum
    if (this.aiTrekHome(p)) return;
    if (fuel < 30 && (R.wood ?? 0) >= 1 && aiHome) target = FURNITURE.find(f => f.id === 'fireplace');
    else if ((R.wood ?? 0) < 3 && Math.random() < 0.6) target = tree();
    else if (c.needs.hunger < 50 && dishCount(R) > 0) target = pick(['eat']);
    else if (c.needs.hunger < 55 && RECIPES.some(rc => canCook(R, rc)) && aiHome) target = pick(['cook']);
    else if (c.needs.hunger < 50 && catCount(R, 'veg') > 0) target = pick(['snack']);
    else if (Math.random() < 0.5) {
      const now = this.w.gameMin ?? 0;
      const plots = (aiHome ? FURNITURE.filter(f => f.type === 'soilplot') : []).filter(f => { const p = this.w.plots?.[f.id.slice(5)]; if (!p) return false; const st = plotStage(p); return st === 3 || (st >= 0 && p.wetUntil <= now && (R.water ?? 0) > 0) || (st < 0 && Object.keys(CROPS).some(cc => (R[seedKey(cc)] ?? 0) > 0)); });
      if (plots.length) target = plots[0];
      else if ((R.water ?? 0) < 2 && aiHome && Object.values(this.w.plots ?? {}).some(p => p.crop)) target = FURNITURE.find(f => f.id === 'well');
    }
    else if (p.id === 'dudu' && aiHome && Story.seasonOf(this.w.day).id !== 'winter' && Object.keys(this.w.grass ?? {}).length > 10 && Math.random() < 0.5) target = pick(['mow']);
    else if (p.id === 'dudu' && aiHome && (R.wood ?? 0) >= 14 && ((this.w.stats['woodSold-' + this.w.day] ?? 0) < PRICE.sawmillDay || (this.w.stats['sawUnl-' + this.w.day] ?? 0) > 0) && Math.random() < 0.5) target = FURNITURE.find(f => f.id === 'w-sawmill');
    if (target) { this.goInteract(p, target); return; }
    if (low[1] < 55) {
      if (low[0] === 'hunger') target = pick(['snack', 'eat']);
      else if (low[0] === 'energy') target = pick(['sleep']);
      else if (low[0] === 'hygiene') target = pick(['bath', 'teeth']);
      else if (low[0] === 'fun') target = pick(Math.random() < 0.5 ? ['tv'] : ['read', 'garden']);
      else if (low[0] === 'love' && Math.hypot(this.me.gx - p.gx, this.me.gy - p.gy) < 24) { // vine dupa tine pentru o imbratisare
        const sp = this.nav.standSpot(Math.floor(this.me.gx), Math.floor(this.me.gy), 1, 1, p.gx, p.gy);
        if (sp) { const path = this.nav.path(p.gx, p.gy, sp.x, sp.y); if (path) { p.path = path; p.aiT = 6; } }
        if (this.nearPartnerAI()) { this.runPair(p.id, Math.random() < 0.5 ? 'hug' : 'kiss', true); }
        return;
      }
    }
    if (!target && Math.random() < 0.15 && this.w.chars[p.id].needs.hygiene > 30) target = pick(['toilet']);
    if (!target && Math.random() < 0.25 && this.chapter > 0) { const opts = furnIn(p.gx - 14, p.gy - 14, p.gx + 14, p.gy + 14).filter(f => f.action && ['chop', 'mine', 'pick'].includes(f.action.id) && !this.depleted(f.id)); if (opts.length) target = opts[Math.floor(Math.random() * opts.length)]; }
    if (!target && p.id === 'dudu' && Math.random() < 0.08 && this.nearPartnerAI()) { this.runPair(p.id, 'steal', true); return; }
    if (target) { this.goInteract(p, target); return; }
    // altfel: plimbare sau un emote
    const r = Math.random();
    if (r < 0.35) {
      const list = ANIM_LIST.filter(a => (a.kind === 'emote' || a.kind === 'dance' || (a.kind === 'special' && a.who === p.id)) && !['fartjump'].includes(a.id));
      p.actor.play(list[Math.floor(Math.random() * list.length)].id);
    } else {
      // plimbare: acasa prin curte si pe langa ea, altundeva in jurul locului unde e
      for (let i = 0; i < 10; i++) {
        const tx = aiHome ? 1 + Math.random() * (MAP_W - 2) : p.gx + (Math.random() - 0.5) * 14, ty = aiHome ? 1 + Math.random() * (MAP_H - 2) : p.gy + (Math.random() - 0.5) * 14;
        if (!this.nav.hits(tx, ty)) { const path = this.nav.path(p.gx, p.gy, tx, ty, 3000); if (path) { p.path = path; break; } }
      }
    }
  }
  aiFlee(p: Pawn, dt: number) {
    // a furat gustarea: fuge de tine pana il/o prinzi
    {
      p.fleeT = (p.fleeT ?? 0) - dt;
      if (p.fleeT < 10.3 && Math.hypot(this.me.gx - p.gx, this.me.gy - p.gy) < 0.75) {
        p.fleeT = 0; p.path = []; p.actor.play('puppy'); this.hud.toast($t('{0}! {1} îți dă prăjitura înapoi 🥺🍰', g(p.id, $t('Prins'), $t('Prinsă')), p.actor.spec.name));
        this.op({ k: 'need', who: this.me.id, need: 'fun', delta: 15 }); this.op({ k: 'need', who: this.me.id, need: 'hunger', delta: 10 });
        return;
      }
      if (!p.path.length) {
        let best: { x: number; y: number } | null = null, bd = -1;
        for (let i = 0; i < 14; i++) { const tx = p.gx + (Math.random() - 0.5) * 18, ty = p.gy + (Math.random() - 0.5) * 18; if (this.nav.hits(tx, ty)) continue; const d = Math.hypot(tx - this.me.gx, ty - this.me.gy); if (d > bd) { bd = d; best = { x: tx, y: ty }; } }
        if (best) { const path = this.nav.path(p.gx, p.gy, best.x, best.y); if (path) p.path = path; }
      }
      p.actor.moving = this.followPath(p, dt * 0.85);
      if (Math.random() < dt * 0.6) { const pp = iso(p.gx, p.gy, 80); this.fx.text(pp.x, pp.y, $t('Hihi! 🍰'), '#c77dff', 0.6); }
      return;
    }
  }
  aiAwayT = 0;
  aiTrekHome(p: Pawn) {
    const mine = regionAt(this.me.gx, this.me.gy).id, his = regionAt(p.gx, p.gy).id;
    if (this.space !== 'world' || this.partnerSpace() !== 'world' || mine !== 'home' || his === 'home' || Math.hypot(this.me.gx - p.gx, this.me.gy - p.gy) < 40) { this.aiAwayT = 0; return false; }
    this.aiAwayT += 5; // AI-ul se gandeste cam la 5 s
    if (this.aiAwayT < 30) return false;
    this.aiAwayT = 0;
    // pana la drum, pe drum pana la poarta casei, apoi in curte
    const onTrack = his === 'forest';
    const line = onTrack ? FOREST_TRACK : MAIN_ROAD, s0 = projectOn(line, { x: p.gx, y: p.gy }), entry = pointAt(line, s0);
    const toRoad = this.nav.path(p.gx, p.gy, entry.x, entry.y + (onTrack ? 0 : 0.3), 8000);
    if (!toRoad) return false;
    const road = subLine(line, s0, projectOn(line, onTrack ? STOPS.homeTractor : STOPS.home));
    const last = road[road.length - 1];
    const inYard = this.nav.path(last.x, last.y, 6.5, 13.5, 4000) ?? [];
    p.path = [...toRoad, ...road.map(q => ({ x: q.x, y: q.y + (onTrack ? 0.6 : 0.25) })), ...inYard];
    p.aiT = 12;
    return true;
  }
  /** AI-ul te insoteste ("Vino cu mine"): merge dupa tine, la cativa pasi */
  aiFollow(p: Pawn) {
    p.aiT = 0.7;
    const d = Math.hypot(this.me.gx - p.gx, this.me.gy - p.gy);
    if (d > 40) { p.follow = false; return; }
    if (d < 2.2) return;
    const side = p.id === 'bubu' ? -1 : 1;
    for (const [ox, oy] of [[0.9 * side, 0.6], [-0.9 * side, 0.6], [0.8, -0.8], [0, 1.2]]) {
      const tx = this.me.gx + ox, ty = this.me.gy + oy;
      if (this.nav.hits(tx, ty)) continue;
      const path = this.nav.path(p.gx, p.gy, tx, ty, 6000); if (path) { p.path = path; return; }
    }
  }
  toggleFollow() {
    const p = this.partner;
    if (p.control === 'remote') return;
    p.follow = !p.follow; p.path = [];
    if (p.follow) { this.stopActivity(p); p.aiT = 0; this.hud.toast($t('💞 {0} vine cu tine', p.actor.spec.name)); p.actor.play('love'); }
    else this.hud.toast($t('🙂 {0} rămâne aici', p.actor.spec.name));
    this.hud.closeMenus();
  }
  nearPartnerAI() { return Math.hypot(this.me.gx - this.partner.gx, this.me.gy - this.partner.gy) < 1.3; }

  updateActivity(p: Pawn, dt: number) {
    if (!p.activity) return;
    p.activity.t += dt;
    if (p.activity.a.place === 'ride' && p.activity.furn) {
      const f = p.activity.furn, a = p.activity.t * 1.5 + (p === this.me ? 0 : Math.PI), cx = f.gx + f.w / 2, cy = f.gy + f.d / 2;
      p.gx = cx + Math.cos(a) * 0.72; p.gy = cy + Math.sin(a) * 0.72; p.z = 6 + Math.sin(p.activity.t * 3.2) * 4;
      const tg = iso(-Math.sin(a), Math.cos(a)); p.actor.flip = tg.x >= 0 ? 1 : -1; p.facingBack = tg.y < 0;
      if (Math.floor(p.activity.t * 2) !== Math.floor((p.activity.t - dt) * 2) && Math.random() < 0.25) { const q = iso(p.gx, p.gy, p.z + 70); this.fx.emit('note', q.x, q.y, { vy: -30, max: 1 }); }
    }
    if (p.activity.a.id === 'gazebo' && Math.floor(p.activity.t / 1.4) !== Math.floor((p.activity.t - dt) / 1.4)) { const q = iso(p.gx, p.gy, p.z + 80); this.fx.hearts(q.x, q.y, 1); } // momentul vostru: inimioare
    if (p.activity.a.id === 'swing' && p.activity.furn) { // se leagana odata cu scaunul (acelasi ritm ca desenul din build.ts)
      const f = p.activity.furn; p.gy = f.gy + 0.5 + Math.sin(this.time * 2) * 0.3; p.z = 14 + Math.abs(Math.sin(this.time * 2)) * 6;
    }
    if (p.control === 'remote') return;
    if (p.activity.t >= p.activity.a.dur) this.stopActivity(p, true);
  }

  // ------------------------------------------------------------------ desen (in render.ts)
  draw(ctx: CanvasRenderingContext2D) { this.drawAll(ctx); if (this.devOverlay && this.devWorld) drawDevOverlay(this, ctx, this.fpsAvg); }
  private drawAll(ctx: CanvasRenderingContext2D) { drawWorld(this, ctx); if (this.space === 'world' && !this.minigame) drawSeason(ctx, this.game.w, this.game.h, this.time, Story.seasonOf(this.w.day).id, this.w.minutes, Story.hasEvent(this, 'revelion'), Story.stormLevel(this)); }
  // ------------------------------------------------------------------ scenele mari (podul, cererea, nunta, targul, camionul)
  sceneId = ''; sceneRemote = false; pendingPay = 0; pendingClient = '';
  // ------------------------------------------------------------------ sarbatorile (1.11.0)
  holidayId = ''; holidayArg: any = null; holidayRemote = false; holKeyNow = ''; holInvite: { id: string; arg: any; from: CharId } | null = null;
  /** porneste o sarbatoare pe tot ecranul; both = si la partener (daca e in alt minijoc, il intreaba cand termina) */
  playHoliday(id: string, both = true, arg: any = null) {
    if (this.minigame) return;
    // 1.12.0: partenerul de pe celalalt telefon nu mai e tras in sarbatoare: il chemi si decide el (ca la bicicleta)
    if (both && this.partner.control === 'remote' && this.partnerOnline) { this.inviteHoliday(id, arg); return; }
    this.startHoliday(id, arg, false, false);
  }
  /** porneste scena sarbatorii pe telefonul tau; solo = partenerul (real) n-a venit: nu apare si nu joaca */
  startHoliday(id: string, arg: any, remote: boolean, solo: boolean) {
    if (this.minigame) return;
    this.stopActivity(this.me); this.me.path = [];
    this.holidayId = id; this.holidayArg = arg; this.holidayRemote = remote; this.holSolo = solo; this.startCustom('holiday');
  }
  /** sarbatorile care au sens si fara partener (daca nu vine); restul se fac doar impreuna */
  static SOLO_HOL = new Set(['martisor', 'loz', 'fishcontest', 'skate', 'carusel']);
  holSolo = false; pendingScene = '';
  pendingHol: { id: string; hol: string; arg: any; timer: ReturnType<typeof setTimeout> } | null = null;
  inviteHoliday(hol: string, arg: any) {
    const nm = this.partner.actor.spec.name;
    if (this.pendingHol) { this.hud.toast($t('💌 {0} {1} să răspundă', g(this.partner.id, $t('Îl aștepți deja pe'), $t('O aștepți deja pe')), nm)); return; }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    this.net.sendEvent({ t: 'holInvite', who: this.myId, id, hol, arg });
    this.hud.toast($t('💌 {0} la {1}… așteaptă răspunsul', g(this.partner.id, $t('L-ai chemat pe {0}', nm), $t('Ai chemat-o pe {0}', nm)), Hol.showName(hol)));
    this.pendingHol = { id, hol, arg, timer: setTimeout(() => this.holReply(false, false, true), 25000) };
  }
  /** raspunsul partenerului la sarbatoare */
  private holReply(ok: boolean, busy?: boolean, timeout = false) {
    const p = this.pendingHol; if (!p) return; clearTimeout(p.timer); this.pendingHol = null;
    const nm = this.partner.actor.spec.name, what = Hol.showName(p.hol);
    if (ok) { this.hud.toast($t('💞 {0} vine!', nm)); this.startHoliday(p.hol, p.arg, false, false); return; }
    Sfx.play('bad', { vol: 0.5 });
    const why = timeout ? $t('{0} nu a răspuns', nm) : busy ? $t('{0} e {1} acum', nm, g(this.partner.id, $t('ocupat'), $t('ocupată'))) : $t('{0} nu poate acum', nm);
    if (WorldScene.SOLO_HOL.has(p.hol)) this.choice('💌 ' + why, $t('Faci {0} {1}?', what, g(this.myId, $t('singur'), $t('singură'))), [['🧍', g(this.myId, $t('Da, singur'), $t('Da, singură')), () => this.startHoliday(p.hol, p.arg, false, true)], ['⏳', $t('Altă dată'), () => {}]]);
    else this.choice('💌 ' + why, $t('{0} se face în doi. Chemați-vă din nou când {1} (sărbătoarea ține toată ziua).', what[0].toUpperCase() + what.slice(1), g(this.partner.id, $t('e liber'), $t('e liberă'))), [['👍', $t('Bine'), () => {}]]);
  }
  /** te cheama partenerul la o sarbatoare */
  private onHolInvite(e: { who: CharId; id: string; hol: string; arg: unknown }) {
    const reply = (ok: boolean, busy = false) => this.net.sendEvent({ t: 'inviteReply', who: this.myId, id: e.id, ok, busy });
    if (this.minigame || this.travel || this.ride) { reply(false, true); return; }
    const at = Date.now(), nm = this.partner.actor.spec.name;
    Sfx.play('doorbell', { vol: 0.5 });
    this.choice($t('🎉 {0} te cheamă', nm), $t('A început {0}. Vii?', Hol.showName(e.hol)), [
      ['🎉', $t('Vin!'), () => { if (Date.now() - at > 24000) { this.hud.toast($t('⌛ Invitația a expirat. {0} tu acum!', g(this.partner.id, $t('Cheamă-l'), $t('Cheam-o')))); return; } reply(true); this.startHoliday(e.hol, e.arg, true, false); }],
      ['🙅', $t('Nu acum'), () => reply(false)],
    ]);
  }
  /** ai primit martisorul facut de partener (el l-a facut singur, la masa din curte) */
  gotMartisor() {
    const nm = this.partner.actor.spec.name;
    setTimeout(() => {
      if (!this.me.activity && !this.me.riding) this.me.actor.play('shy');
      const q = iso(this.me.gx, this.me.gy, 110); this.fx.text(q.x, q.y, $t('🎀 Un mărțișor pentru tine!'), '#e63946', 1.1); this.fx.hearts(q.x, q.y + 20, 8);
      Sfx.play('chimes', { vol: 0.5 });
      this.hud.toast($t('🎀 {0} ți-a făcut un mărțișor! Îl porți în piept toată primăvara 💕', nm));
    }, 600);
  }
  /** partenerul a pornit o sarbatoare: intri si tu (sau te intreaba, daca esti ocupat) */
  joinHoliday(id: string, arg: any, from: CharId) {
    if (this.minigame && this.minigame.id !== 'holiday') { this.holInvite = { id, arg, from }; return; }
    if (this.minigame) return;
    this.stopActivity(this.me); this.me.path = [];
    this.holidayId = id; this.holidayArg = arg; this.holidayRemote = true; this.startCustom('holiday');
  }
  /** invitatia ramasa (erai intr-un minijoc): te intreaba dupa ce termini */
  checkHolInvite() {
    const v = this.holInvite; if (!v || this.minigame) return; this.holInvite = null;
    const nm = this.partner.actor.spec.name;
    this.choice($t('🎉 Sărbătoare!'), $t('{0} te cheamă: a început {1}. Vii?', nm, Hol.showName(v.id)), [['🎉', $t('Vin!'), () => { this.holidayId = v.id; this.holidayArg = v.arg; this.holidayRemote = true; this.startCustom('holiday'); }], ['⏳', $t('Mai târziu'), () => { /* */ }]]);
  }
  /** porneste o scena animata; both = o vede si partenerul (pe telefonul lui) in acelasi timp */
  playScene(id: string, both: boolean) {
    if (this.minigame) return;
    this.sceneId = id; this.startCustom('cutscene');
    if (both && this.partnerOnline) this.net.sendEvent({ t: 'mini', who: this.myId, data: { scene: id } });
  }
  /** cand se termina scena (pe telefonul care a pornit-o): ce se schimba in lume */
  sceneDone(id: string) {
    if (id === 'bridge') Story.bridgeDone(this);
    if (id === 'propose') Story.proposed(this);
    if (id === 'wedding') Story.weddingDone(this);
    if (id === 'shopbuilt') Story.shopBuiltDone(this);
    if (id === 'fair') Story.fairDone(this);
    if (id === 'truck') Story.truckDone(this);
    this.syncPlaced(); this.hud.refreshGoal();
  }
  /** lucrul pe camp: tractorul cu utilajul merge singur pe randuri, peste toata parcela */
  fieldDone: (() => void) | null = null;
  startFieldRide(P: { x0: number; y0: number; x1: number; y1: number }, mach: string, done: () => void) {
    if (this.ride || this.travel) return;
    const path: Pt[] = [{ x: this.me.gx, y: this.me.gy }];
    for (let y = P.y0 + 0.5, i = 0; y < P.y1; y += 1.5, i++) { path.push({ x: i % 2 ? P.x1 - 0.5 : P.x0 + 0.5, y }); path.push({ x: i % 2 ? P.x0 + 0.5 : P.x1 - 0.5, y }); }
    this.stopActivity(this.me); this.me.path = []; this.me.board = false; this.me.riding = true; this.me.rideKind = 'tractor'; this.me.fieldOp = mach;
    this.ride = { kind: 'tractor', path, len: polyLen(path), s: 0, v: 0, dest: 'field', duo: false, t: 0 };
    this.fieldDone = done; this.hud.closeMenus(); this.hud.setRide('riding'); Sfx.play('car_start', { vol: 0.6, rate: 0.8 });
  }
  /** ce a produs un angajat: un text care urca deasupra lui. Cei care taie / sparg / culeg il arata cand termina copacul / piatra / floarea */
  staffFx(eid: string, text: string) {
    const v = this.walkers.find(x => x.eid === eid); if (!v) return;
    this.staffSay(v, text);
  }
  private staffSay(v: WorldScene['walkers'][number], text: string) {
    if (this.space !== 'world' || Math.hypot(v.x - this.me.gx, v.y - this.me.gy) > 30) return;
    const q = iso(v.x, v.y, 96); this.fx.text(q.x, q.y, text, '#2ec4b6', 0.9);
  }
  /** locurile de munca ale angajatilor */
  static STAFF_SPOTS: Record<string, Pt[]> = { garden: [{ x: 10, y: 15 }, { x: 12, y: 13.5 }], animals: [{ x: 27, y: 10 }, { x: 33, y: 11 }], stall: [{ x: 8.0, y: 22.45 }], florist: [{ x: 124.5, y: 29 }, { x: 124.5, y: 31 }], wood: [{ x: 15, y: 16 }, { x: 18, y: 17 }], tractor: [{ x: 18, y: -2 }, { x: 20, y: 28 }], shop: [{ x: 233, y: 38.5 }, { x: 236, y: 38.5 }], stone: [{ x: 16.5, y: -22.5 }, { x: 21, y: -24 }], carter: [{ x: 20, y: 19 }, { x: 25, y: 22 }], joiner: [{ x: 123.5, y: 33 }, { x: 123.5, y: 35 }], picker: [{ x: 11, y: 17 }, { x: 13, y: 18.5 }] };
  /** stiva de acasa: aici aduc tăietorul și spărgătorul ce au strâns, de aici ia căruțașul lemnele */
  static STAFF_HOME: Pt = { x: 15.6, y: 14.6 };
  /** angajatii se vad pe la locul lor de munca (acasa, in padure, la ferma, la taraba) */
  syncWalkers() {
    // cei care lucreaza deja raman unde sunt (cu munca lor); doar cei noi apar, cei plecati dispar
    const had = new Map(this.walkers.filter(v => v.emp && v.eid).map(v => [v.eid!, v]));
    this.walkers = this.walkers.filter(v => !v.emp);
    Story.staffOf(this).forEach((e, i) => {
      const old = had.get(e.id); if (old && old.role === e.role) { old.job!.route = null; this.walkers.push(old); return; }
      // 1.14.2: infatisarea si hainele dupa cum e angajatul (baiat / fata); inainte „Radu” putea iesi iepuroaica in rochita
      const kinds = e.f ? ['bunny', 'cat', 'fox'] : ['pig', 'dog'];
      const P = WorldScene.STAFF_SPOTS[e.role] ?? WorldScene.STAFF_SPOTS.garden, a = new Actor('bubu', this.fx, NPC_SPECS[kinds[(i * 3 + e.name.length) % kinds.length]]); a.scale = ACTOR_SCALE * 0.92;
      const seller = e.role === 'shop' || e.role === 'florist' || e.role === 'picker' || e.role === 'stall';
      a.outfit = { head: e.role === 'tractor' || e.role === 'garden' ? 'palarie' : 'none', face: 'none', neck: 'none', body: seller ? (e.f ? 'rochita' : 'vesta') : e.f && e.role !== 'tractor' ? 'sort' : 'salopeta' } as any;
      a.audible = () => this.space === 'world' ? Math.max(0, 1 - Math.hypot(v.x - this.me.gx, v.y - this.me.gy) / 9) * 0.3 : 0;
      const v = { a, x: P[0].x, y: P[0].y, tx: P[0].x, ty: P[0].y, t: 0, greetT: 0, region: 'village', name: e.name, emp: true, eid: e.id, role: e.role } as WorldScene['walkers'][number];
      v.job = { steps: this.staffPlan(v, i), i: 0, route: null, t: 0, at: false };
      // pornesc de la primul loc de munca (nu toti din acelasi punct)
      const s0 = v.job.steps[0]; if (s0) { v.x = v.tx = s0.x; v.y = v.ty = s0.y; }
      if (!this.staffHours()) { const L = this.staffLeave(e.role); v.x = v.tx = L.x; v.y = v.ty = L.y; v.off = true; v.job.steps = []; }
      this.walkers.push(v);
    });
  }
  /** ce face un angajat in urmatoarele minute (pasii lui) */
  staffPlan(v: WorldScene['walkers'][number], seed = 0): StaffStep[] {
    const role = v.role ?? '', h = this.w.minutes / 60, P = WorldScene.STAFF_SPOTS[role] ?? WorldScene.STAFF_SPOTS.garden;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const free = (q: Pt) => !this.wNav().hits(q.x, q.y, 0.2) && !this.wNav().isBlocked(Math.floor(q.x), Math.floor(q.y));
    // 1.12.0: dupa program (18 - 8) pleaca acasa, in sat (pe drum, ii vezi plecand) si vin a doua zi dimineata
    if (h < 8 || h >= 18) {
      if (v.off) return [{ x: v.x, y: v.y, dur: 30 }];
      const L = this.staffLeave(role);
      return [{ x: v.x, y: v.y, anim: 'wave', dur: 1.4, done: $t('👋 Gata pe azi! Pe mâine') }, { x: L.x, y: L.y, dur: 0.2, leave: true }];
    }
    void P;
    const forest = this.chapter >= 2;
    const inYard = (f: Furn) => f.gx >= 0 && f.gx < MAP_W && f.gy >= 0 && f.gy < YARD_H;
    const inForest = (f: Furn) => f.id.startsWith('f-') || f.id.startsWith('st-fl-'); // si parcelele de padure cumparate
    /** langa un obiect: o parte libera (din fata, ca sa-l vedem lucrand) */
    const beside = (f: Furn): Pt | null => {
      for (const q of [{ x: f.gx + f.w + 0.45, y: f.gy + f.d / 2 + 0.2 }, { x: f.gx + f.w / 2 + 0.2, y: f.gy + f.d + 0.45 }, { x: f.gx - 0.45, y: f.gy + f.d / 2 + 0.2 }, { x: f.gx + f.w / 2, y: f.gy - 0.45 }]) if (free(q)) return q;
      return null;
    };
    // 1.11.2: copacii / pietrele / florile pe care le-au ales deja ceilalti angajati nu le mai alegi si tu (mergeau toti la acelasi copac)
    const taken = new Set<string>(); for (const o of this.walkers) if (o !== v && o.emp && o.job) for (const st2 of o.job.steps.slice(o.job.i)) if (st2.tid) taken.add(st2.tid);
    /** 3 obiecte apropiate unul de altul, alese la intamplare */
    const three = (all: Furn[]) => {
      const list = all.filter(f => !taken.has(f.id));
      if (!list.length) return [];
      const f0 = list[Math.floor(Math.random() * list.length)];
      return [...list].sort((a, b) => Math.hypot(a.gx - f0.gx, a.gy - f0.gy) - Math.hypot(b.gx - f0.gx, b.gy - f0.gy)).slice(0, 3);
    };
    const work = (objs: Furn[], anim: string, d0: number, d1: number, fxk: string): StaffStep[] => objs.map(f => { const q = beside(f); return q ? { x: q.x, y: q.y, anim, dur: rnd(d0, d1), aim: { x: f.gx + f.w / 2, y: f.gy + f.d / 2 }, fx: fxk, tid: f.id } : null; }).filter(Boolean) as StaffStep[];
    const H = WorldScene.STAFF_HOME;
    const F = this.wFurn();
    const e = Story.staffOf(this).find(x => x.id === v.eid), k = Math.min(5, e?.skill ?? 1);
    const fast = (d: number) => d * (1.15 - k * 0.07); // cu cat e mai priceput, cu atat lucreaza mai repede
    // 1.14.2: locul lui de asteptare poate fi ocupat de ce ati pus voi (banca, flori): sta langa, nu in ele
    const spot = (q: Pt): Pt => free(q) ? q : this.wNav().freeSpot(q.x, q.y, 5) ?? q;
    const idle = (anim?: string): StaffStep[] => P.map(spot).map(q => ({ x: q.x, y: q.y, anim, dur: rnd(6, 10) }));
    /** nu e nimic de facut acum: se odihneste la locul lui (fara sa mimeze munca) si spune de ce */
    const waiting = (why: string): StaffStep[] => P.slice(0, 2).map(spot).map((q, i) => ({ x: q.x, y: q.y, dur: rnd(8, 12), done: i === 0 ? why : undefined }));
    const nearest = <X extends { x: number; y: number }>(list: X[], n: number) => { const out: X[] = []; let at = { x: v.x, y: v.y }; const left = [...list]; while (out.length < n && left.length) { left.sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y)); const q = left.shift()!; out.push(q); at = q; } return out; };
    switch (role) {
      case 'wood': {
        // in padure (din Capitolul 2) sau in curte: copac dupa copac, de dimineata pana seara; fiecare copac da lemne pe loc
        // 1.14.2: daca in padure nu gaseste (taiati sau fara loc liber langa ei), taie si din curte; „toti sunt taiati” doar cand chiar asa e
        const trees = (where: (f: Furn) => boolean) => F.filter(f => f.action?.id === 'chop' && !this.depleted(f.id) && where(f));
        let st = work(three(trees(forest ? inForest : inYard)), 'act_chop', fast(8), fast(10), 'chop');
        if (!st.length && forest) st = work(three(trees(inYard)), 'act_chop', fast(8), fast(10), 'chop');
        return st.length ? st : waiting($t('🌱 toți copacii sunt tăiați, aștept să crească'));
      }
      case 'stone': {
        const rocks = F.filter(f => (f.type as string) === 'rock' && !this.depleted(f.id) && (forest ? inForest(f) && f.action?.id === 'mine' : inYard(f)));
        const st = work(three(rocks), 'act_mine', fast(8), fast(10), 'mine');
        return st.length ? st : waiting($t('🪨 n-au mai rămas bolovani, aștept să apară alții'));
      }
      case 'picker': {
        const fl = F.filter(f => f.action?.id === 'pick' && !this.depleted(f.id) && (inYard(f) || inForest(f)));
        const st = work(three(fl), 'act_garden', fast(5), fast(7), 'pick');
        return st.length ? st : waiting($t('🌸 am cules toate florile, aștept să crească'));
      }
      case 'garden': {
        // ce e de facut in gradina, acum: culege ce e copt, planteaza unde e gol (din semintele voastre), uda ce e uscat
        const plots = this.w.plots ?? {}, t = this.w.gameMin ?? 0;
        const seeds = Object.keys(CROPS).some(c => (this.w.res?.[seedKey(c)] ?? 0) > 0);
        const tasks: (Pt & { fx: string; tid: string; anim: string })[] = [];
        let emptyNoSeed: string | null = null;
        for (const [key, p] of Object.entries(plots)) {
          const [gx, gy] = key.split(',').map(Number), q = [{ x: gx + 0.5, y: gy + 1.4 }, { x: gx + 1.45, y: gy + 0.6 }, { x: gx - 0.45, y: gy + 0.6 }, { x: gx + 0.5, y: gy - 0.45 }].find(free) ?? this.wNav().freeSpot(gx + 0.5, gy + 0.5, 3);
          if (!q) continue;
          if (p.crop && p.prog >= 1) tasks.push({ ...q, fx: 'harvest', tid: key, anim: 'act_garden' });
          else if (!p.crop) { if (seeds) tasks.push({ ...q, fx: 'plant', tid: key, anim: 'act_garden' }); else emptyNoSeed ??= key; }
          else if (p.wetUntil <= t + 20) tasks.push({ ...q, fx: 'water', tid: key, anim: 'act_water' });
        }
        const pick = nearest(tasks, 4);
        if (pick.length) {
          const well = F.find(f => f.id === 'well'), steps: StaffStep[] = [];
          if (well && pick.some(q => q.fx === 'water' || q.fx === 'plant')) steps.push({ x: well.gx + 0.5, y: well.gy + 1.4, anim: 'act_garden', dur: 1.8, aim: { x: well.gx + 0.5, y: well.gy + 0.5 }, done: '🪣' });
          for (const q of pick) { const [gx, gy] = q.tid.split(',').map(Number); steps.push({ x: q.x, y: q.y, anim: q.anim, dur: fast(q.fx === 'water' ? 3 : 4.5), aim: { x: gx + 0.5, y: gy + 0.5 }, fx: q.fx, tid: q.tid }); }
          return steps;
        }
        if (emptyNoSeed) { const [gx, gy] = emptyNoSeed.split(',').map(Number), q = this.wNav().freeSpot(gx + 0.5, gy + 1.4, 3) ?? P[0]; return [{ x: q.x, y: q.y, dur: 8, fx: 'noseed' }, ...idle()]; }
        return idle('act_water');
      }
      case 'animals': {
        // pe la animalele care au dat ceva azi
        const at: Record<string, Pt | null> = {
          hens: (() => { const f = F.find(x => x.id === 'st-coop'); return f ? beside(f) : null; })(),
          cows: (() => { const f = F.find(x => x.id === 'st-cow'); return f ? beside(f) : null; })(),
          sheep: { x: Story.FARM.pen.x0 - 1, y: (Story.FARM.pen.y0 + Story.FARM.pen.y1) / 2 },
          hives: (() => { const f = F.find(x => x.id === 'st-hive0'); return f ? beside(f) : null; })(),
        };
        const st: StaffStep[] = Object.keys(Story.ANIMALS).filter(a => Story.ready(this, a) > 0 && at[a]).map(a => ({ x: at[a]!.x, y: at[a]!.y, anim: a === 'cows' ? 'act_milk' : 'act_collect', dur: fast(5), fx: 'collect', tid: a }));
        return st.length ? st : idle('act_garden');
      }
      case 'stall': return [{ x: P[0].x, y: P[0].y, dur: 20 }]; // vine la taraba, o deschide si serveste clientii (stallStaff)
      case 'carter': {
        // ia lemne de la stiva de acasa si le vinde la cherestea, apoi se intoarce
        const saw = F.find(f => f.id === 'w-sawmill'), at = saw ? this.wNav().freeSpot(saw.gx - 0.6, saw.gy + saw.d / 2, 4) ?? P[1] : P[1];
        return [{ x: H.x, y: H.y, anim: 'act_garden', dur: 2.5 }, { x: at.x, y: at.y, haul: 'logs', anim: 'act_garden', dur: 2.5, fx: 'sellwood' }, { x: at.x, y: at.y, dur: rnd(8, 14) }];
      }
      // 1.12.0: lucreaza la vedere (taie si slefuieste, aranjeaza flori, pune marfa pe raft), apoi vinde si saluta clientul
      case 'joiner': return P.flatMap(q => [{ x: q.x, y: q.y, anim: 'act_chop', dur: fast(9) }, { x: q.x, y: q.y, anim: 'act_scrub', dur: fast(8) }, { x: q.x, y: q.y, anim: 'act_carry', dur: fast(5), fx: 'joiner' }]);
      case 'florist': return P.flatMap(q => [{ x: q.x, y: q.y, anim: 'act_garden', dur: fast(8) }, { x: q.x, y: q.y, anim: 'act_collect', dur: fast(6) }, { x: q.x, y: q.y, anim: 'wave', dur: fast(4), fx: 'florist' }]);
      case 'shop': return P.flatMap(q => [{ x: q.x, y: q.y, anim: 'act_carry', dur: fast(6) }, { x: q.x, y: q.y, anim: 'act_collect', dur: fast(6) }, { x: q.x, y: q.y, anim: 'wave', dur: fast(4), fx: 'shop' }]);
      case 'tractor': {
        // 1.12.0: urca pe tractor si merge pe randuri peste parcela (inainte statea la marginea campului si „freca”)
        const own = Story.PARCELS.filter(p => Story.parcelsOf(this)[p.id]?.owned);
        const p = own[Math.floor(Math.random() * own.length)];
        if (!p) return idle();
        const q0 = this.wNav().freeSpot(p.x0 + 0.5, p.y0 + 0.5, 4) ?? { x: p.x0 + 0.5, y: p.y0 + 0.5 };
        const st: StaffStep[] = [{ x: q0.x, y: q0.y, dur: 0.6, drive: Math.hypot(q0.x - v.x, q0.y - v.y) < 8 }]; // deja pe camp: ramane pe tractor
        for (let y = p.y0 + 0.5, i = 0; y < p.y1; y += 1.5, i++) for (const x of i % 2 ? [p.x1 - 0.5, p.x0 + 0.5] : [p.x0 + 0.5, p.x1 - 0.5]) st.push({ x, y, drive: true, dur: 0 });
        st[st.length - 1] = { ...st[st.length - 1], dur: fast(2), fx: 'field', tid: p.id };
        return st;
      }
      default: return idle('wave');
    }
  }
  /** pasul angajatului: merge pe drum (ocolind obiectele), lucreaza, trece la urmatorul */
  /** harta lumii (si cand sunteti in apartament: atunci e tinuta deoparte) */
  worldNav: Nav | null = null;
  wNav(): Nav { return this.space === 'world' || !this.worldNav ? this.nav : this.worldNav; }
  wFurn(): Furn[] { return this.space === 'world' ? FURNITURE : (AREAS.world.furniture as Furn[]); }
  /** programul angajatilor: 8 - 18 */
  staffHours() { const h = this.w.minutes / 60; return h >= 8 && h < 18; }
  /** pe unde vin si pleaca angajatii: cei de acasa pe drumul spre sat, cei din sat si din oras pe la casele lor */
  staffLeave(role: string): Pt {
    const want = role === 'florist' || role === 'joiner' ? { x: 112, y: 13.5 } : role === 'shop' ? { x: 243, y: 31 } : { x: 45, y: 31 };
    return this.wNav().freeSpot(want.x, want.y, 6) ?? want;
  }
  private updateStaff(v: WorldScene['walkers'][number], dt: number) {
    const J = v.job!;
    // acasa (noaptea): nu se vede; dimineata la 8 porneste de acasa spre locul de munca
    if (v.off) { if (!this.staffHours()) return; v.off = false; const L = this.staffLeave(v.role ?? ''); v.x = v.tx = L.x; v.y = v.ty = L.y; J.steps = []; J.i = 0; J.route = null; J.at = false; }
    let S = J.steps[J.i];
    if (!S) { J.steps = this.staffPlan(v); J.i = 0; J.route = null; J.at = false; S = J.steps[0]; if (!S) return; }
    if (!J.at) {
      if (!J.route) {
        const far = Math.hypot(S.x - v.x, S.y - v.y);
        J.route = far < 0.15 ? [] : S.drive ? [{ x: S.x, y: S.y }] : this.wNav().path(v.x, v.y, S.x, S.y, 40000) ?? null;
        v.tractor = !!S.drive || (v.tractor && J.i > 0 && !!J.steps[J.i - 1]?.drive && !S.anim);
        if (!J.route) { // nu are drum (ex. inchis): sare acolo doar daca nu-l vezi
          if (Math.hypot(v.x - this.me.gx, v.y - this.me.gy) > 14 && Math.hypot(S.x - this.me.gx, S.y - this.me.gy) > 14) { v.x = S.x; v.y = S.y; J.route = []; }
          else { J.i++; return; }
        }
      }
      const R = J.route;
      if (R.length) {
        const q = R[0], dx = q.x - v.x, dy = q.y - v.y, d = Math.hypot(dx, dy), sp = (v.tractor ? 2.4 : 1.25) * dt;
        if (d <= sp) { v.x = q.x; v.y = q.y; R.shift(); } else { v.x += dx / d * sp; v.y += dy / d * sp; }
        const sc = iso(dx, dy); if (Math.abs(sc.x) > 0.01) v.a.flip = sc.x > 0 ? 1 : -1;
        if (S.haul) { if (v.a.anim.id !== 'act_haul_' + S.haul) v.a.play('act_haul_' + S.haul); v.a.moving = false; } else v.a.moving = true;
        return;
      }
      if (S.tid && (S.fx === 'chop' || S.fx === 'mine' || S.fx === 'pick') && this.depleted(S.tid)) { J.steps = J.steps.slice(0, J.i); J.i = J.steps.length; J.route = null; return; } // taiat intre timp: alt plan
      if (S.leave) { v.off = true; v.tractor = false; J.i++; J.route = null; return; } // a ajuns acasa
      if (!S.drive) v.tractor = false;
      J.at = true; v.a.moving = false; v.a.stop(); J.t = S.dur ?? 0;
      if (S.anim) v.a.play(S.anim);
      if (S.aim) { const d = iso(S.aim.x - v.x, S.aim.y - v.y); v.a.flip = d.x >= 0 ? 1 : -1; }
    }
    J.t -= dt;
    if (J.t > 0) return;
    if (S.anim) v.a.stop();
    if (S.fx && v.eid) { const t = Story.staffWork(this, v.eid, S.fx, S.tid); if (t) this.staffSay(v, t); }
    if (S.done) this.staffSay(v, S.done);
    J.i++; J.at = false; J.route = null;
  }
}

export { NEEDS, NEED_INFO, TW, TH };
