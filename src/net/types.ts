import type { CharId } from '../char/draw';

/** Starea transmisa des (pozitie). sp (1.17.5): pe ce harta e (lume / apartament), ca sa nu depinda de un singur eveniment care se poate pierde */
export interface PlayerState { who: CharId; gx: number; gy: number; flip: 1 | -1; back: boolean; moving: boolean; mood: string; ts: number; riding?: boolean; rideKind?: 'bike' | 'scooter' | 'tractor' | 'bus' | 'taxi'; passenger?: boolean; board?: boolean; sp?: 'world' | 'apartment' }

/** Evenimente discrete. */
export type NetEvent =
  | { t: 'emote'; who: CharId; anim: string }
  | { t: 'pair'; who: CharId; pair: string }
  | { t: 'op'; op: WorldOp }
  | { t: 'chat'; who: CharId; text: string }
  | { t: 'mini'; who: CharId; data: unknown }
  | { t: 'act'; who: CharId; act: string | null; furn?: string }
  | { t: 'cotravel'; who: CharId; to: string; vehicle: string }
  | { t: 'ridecall'; who: CharId; vehicle: string }
  // invitatie: mergem impreuna (autobuz, cinema, restaurant, roata mare...)? celalalt alege
  | { t: 'invite'; who: CharId; id: string; what: string; label: string; icon: string }
  | { t: 'inviteReply'; who: CharId; id: string; ok: boolean; busy?: boolean }
  // 1.12.0: sarbatoarea in doi se face doar daca vrea si celalalt (nu mai esti tras in ea)
  | { t: 'holInvite'; who: CharId; id: string; hol: string; arg: unknown }
  // ce versiune are celalalt (ca sa va spunem daca nu e aceeasi)
  | { t: 'ver'; who: CharId; ver: string }
  // sincronizarea lumii: fiecare spune cand s-a schimbat ultima oara lumea lui; cel cu lumea mai noua o trimite intreaga
  | { t: 'sync'; who: CharId; mod: number }
  | { t: 'world'; who: CharId; mod: number; json: string };

export type WorldOp =
  | { k: 'furn'; key: string; value: unknown }
  | { k: 'need'; who: CharId; need: string; delta: number }
  | { k: 'hearts'; delta: number }
  | { k: 'sick'; who: CharId; value: string | null }
  | { k: 'jar'; from: CharId; text: string; ts: number }
  | { k: 'log'; text: string; ts: number }
  | { k: 'char'; who: CharId; state: unknown }
  | { k: 'res'; res: string; delta: number }
  | { k: 'place'; uid: string; type: string; gx: number; gy: number }
  | { k: 'unplace'; uid: string }
  | { k: 'yard'; id: string; at: { gx: number; gy: number } | 0 }
  | { k: 'node'; id: string; until: number }
  | { k: 'money'; delta: number }
  | { k: 'stat'; key: string; delta: number }
  | { k: 'grass'; key: string; value: number }
  | { k: 'grassAll' }
  | { k: 'npcs'; list: unknown[] }
  | { k: 'npcServe'; id: string }
  | { k: 'clock'; gameMin: number; force?: boolean }
  | { k: 'plot'; key: string; plot: unknown }
  | { k: 'plots'; all: unknown }
  | { k: 'town'; key: string; value: unknown }
  // tejgheaua tarabei / florariei, comuna (celulele codate intr-un text, ca Firebase sa nu piarda golurile)
  | { k: 'board'; which: 'stall' | 'florist'; enc: string }
  | { k: 'veh'; kind: string; at: string };

export type NetStatus = 'offline' | 'connecting' | 'online' | 'error';

export interface NetAdapter {
  readonly kind: string;
  status: NetStatus;
  connect(room: string, me: CharId): Promise<void>;
  disconnect(): void;
  sendState(s: PlayerState): void;
  sendEvent(e: NetEvent): void;
  /** salvare in cloud (snapshot complet al lumii) */
  /** salveaza lumea; force = trimite imediat si in cloud (la inchidere / minimizare) */
  saveWorld(json: string, ts: number, force?: boolean): Promise<void>;
  /** ora comuna (la Firebase: ora serverului), ca sa stim care lume e mai noua chiar daca ceasurile telefoanelor difera */
  now?(): number;
  loadWorld(): Promise<{ json: string; ts: number } | null>;
  onState?: (s: PlayerState) => void;
  onEvent?: (e: NetEvent) => void;
  onPresence?: (who: CharId, online: boolean) => void;
  onStatus?: (s: NetStatus, msg?: string) => void;
}

export interface NetConfig {
  mode: 'solo' | 'local' | 'firebase';
  room: string;          // camera: la casele noi „h…” (din cod + parola), la cele vechi un nume (ex. „casuta-noastra”)
  code?: string;         // codul casei (ex. „LALEA-7K3P”), il spuneti partenerului impreuna cu parola
  firebase: { apiKey: string; authDomain: string; databaseURL: string; projectId: string; appId: string };
}
