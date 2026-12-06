// Activitatile din casa: ce animatie, cat dureaza, ce nevoi reface.
import type { NeedKey } from './state';
import { $t } from '../i18n';

export interface Activity {
  id: string;
  anim: string;
  dur: number;                                  // secunde reale
  needs: Partial<Record<NeedKey, number>>;      // la final
  place?: 'bed' | 'tub' | 'toilet' | 'sofa' | 'stand' | 'ride' | 'bench' | 'piano';
  furnFlag?: [string, unknown, unknown];        // [cheie, la start, la final]
  text: string;                                 // mesaj la final
  minigame?: string;                            // id minijoc (daca exista)
}

export const ACTIVITIES: Record<string, Activity> = {
  sleep: { id: 'sleep', anim: 'act_sleepbed', dur: 99999, needs: { health: 6, love: 4 }, place: 'bed', text: $t('Somn dulce! 💤') },
  snack: { id: 'snack', anim: 'act_eat', dur: 3.5, needs: { hunger: 16, fun: 3 }, text: $t('Gustărică! 🍪') , minigame: 'fridge' },
  eat: { id: 'eat', anim: 'act_eat', dur: 5, needs: { hunger: 42, love: 3, energy: 4 }, text: $t('Ce bun a fost tortul! 🍰') },
  cook: { id: 'cook', anim: 'act_cook', dur: 7, needs: { hunger: 10, fun: 8 }, furnFlag: ['cooking', true, false], text: $t('Mâncare caldă gata! 🍲'), minigame: 'pancakes' },
  toilet: { id: 'toilet', anim: 'act_toilet', dur: 4, needs: { hygiene: 4, fun: 4 }, place: 'toilet', text: $t('Ușurare totală 😌') },
  unclog: { id: 'unclog', anim: 'act_plunge', dur: 6, needs: { hygiene: -6, fun: 6 }, text: $t('Toaleta e desfundată! 🪠✨'), minigame: 'plunger' },
  bath: { id: 'bath', anim: 'act_bath', dur: 8, needs: { hygiene: 55, fun: 10 }, place: 'tub', furnFlag: ['bathFoam', 1, 0.3], text: $t('Curat și pufos! 🫧') , minigame: 'bath' },
  teeth: { id: 'teeth', anim: 'act_brush', dur: 4, needs: { hygiene: 15 }, text: $t('Dinți strălucitori! ✨') , minigame: 'teeth' },
  laundry: { id: 'laundry', anim: 'act_scrub', dur: 5, needs: { hygiene: 10, fun: -3 }, text: $t('Rufe curate 🧺') , minigame: 'socks' },
  dishes: { id: 'dishes', anim: 'act_scrub', dur: 5, needs: { hygiene: 6, fun: -2 }, text: $t('Vase spălate 🍽️') , minigame: 'dishes' },
  tv: { id: 'tv', anim: 'act_tv', dur: 8, needs: { fun: 30 }, place: 'sofa', furnFlag: ['tvOn', true, false], text: $t('Ce film bun! 📺') },
  cuddle: { id: 'cuddle', anim: 'act_tv', dur: 8, needs: { fun: 18, love: 12 }, place: 'sofa', furnFlag: ['tvOn', true, false], text: $t('Leneveală pe canapea 🛋️') },
  read: { id: 'read', anim: 'act_read', dur: 6, needs: { fun: 15, energy: 1 }, text: $t('O carte frumoasă 📚') },
  water_plant: { id: 'water_plant', anim: 'act_water', dur: 3, needs: { fun: 6 }, text: $t('Floarea e fericită 🪴') },
  garden: { id: 'garden', anim: 'act_garden', dur: 6, needs: { fun: 12, hygiene: -8 }, text: $t('Grădina crește! 🌱') },
  bench: { id: 'bench', anim: 'act_sit', place: 'bench', dur: 6, needs: { fun: 8, love: 6, energy: 4 }, text: $t('Ce apus frumos 🌅') },
  pinch: { id: 'pinch', anim: 'act_plunge', dur: 1, needs: { fun: 10, energy: 4 }, text: $t('Liniște 🤫'), minigame: 'snore' },
  chop: { id: 'chop', anim: 'act_scrub', dur: 4, needs: { fun: 6, energy: -1 }, text: $t('Lemne! 🪵'), minigame: 'chop' },
  mine: { id: 'mine', anim: 'act_scrub', dur: 4, needs: { fun: 6, energy: -1 }, text: $t('Piatră! 🪨'), minigame: 'mine' },
  pick: { id: 'pick', anim: 'act_garden', dur: 2.5, needs: { fun: 4, love: 2 }, text: $t('Flori pentru iubire 🌸') },
  swing: { id: 'swing', anim: 'act_sit', dur: 7, needs: { fun: 22, love: 10 }, text: $t('Hușca-hușca! 🎠') },
  gazebo: { id: 'gazebo', anim: 'act_sit', place: 'bench', dur: 6, needs: { love: 20, fun: 6 }, text: $t('Momentul nostru în foișor 💞') }, // 1.17.1: stau pe banca foisorului (inainte: in picioare langa el)
  addwood: { id: 'addwood', anim: 'act_scrub', dur: 1.6, needs: { warmth: 4 }, text: $t('Trosc-pocnesc 🔥') },
  lightfire: { id: 'lightfire', anim: 'kiss', dur: 2, needs: { warmth: 6, fun: 4 }, text: $t('Ne e cald! 🔥'), minigame: 'fire' },
  mow: { id: 'mow', anim: 'act_scrub', dur: 5, needs: { fun: 6, energy: -2, hygiene: -6 }, text: $t('Miroase a iarbă tunsă 🌾'), minigame: 'mow' },
  stand: { id: 'stand', anim: 'wave', dur: 6, needs: { fun: 10, energy: -1.5 }, text: $t('Clienți mulțumiți 🧺'), minigame: 'merge' },
  cleanfridge: { id: 'cleanfridge', anim: 'act_scrub', dur: 4, needs: { hygiene: -4, fun: 6 }, text: $t('Frigider curat ✨'), minigame: 'fridgeclean' },
  scrubtub: { id: 'scrubtub', anim: 'act_scrub', dur: 4, needs: { hygiene: -6, fun: 4 }, text: $t('Cadă strălucitoare 🛁'), minigame: 'tubscrub' },
  fixtv: { id: 'fixtv', anim: 'act_scrub', dur: 4, needs: { fun: 10 }, text: $t('Televizorul merge! 📺'), minigame: 'tvfix' },
  drawwater: { id: 'drawwater', anim: 'act_scrub', dur: 2.2, needs: { energy: -0.5 }, text: $t('Găleata e plină 🪣') },
  waterplot: { id: 'waterplot', anim: 'act_water', dur: 1.4, needs: { fun: 2 }, text: $t('Glu-glu 💧') },
  fertilize: { id: 'fertilize', anim: 'act_garden', dur: 1.4, needs: { hygiene: -2 }, text: $t('Crește mai repede! ✨') },
  harvest: { id: 'harvest', anim: 'act_garden', dur: 1.4, needs: { fun: 5 }, text: $t('Recoltă! 🧺') },
  plant: { id: 'plant', anim: 'act_garden', dur: 1.4, needs: { fun: 3, hygiene: -2 }, text: $t('Plantat! 🌱') },
  fish: { id: 'fish', anim: 'act_sit', dur: 6, needs: { fun: 15, energy: -0.5 }, text: $t('Liniștea lacului 🎣'), minigame: 'fishing' },
  mushroom: { id: 'mushroom', anim: 'act_garden', dur: 2, needs: { fun: 4 }, text: $t('Ciupercuțe! 🍄') },
  berries: { id: 'berries', anim: 'act_garden', dur: 2, needs: { fun: 4, hunger: 3 }, text: $t('Mure dulci 🫐') },
  gohome: { id: 'gohome', anim: 'wave', dur: 0.5, needs: {}, text: '' },
  forest: { id: 'forest', anim: 'wave', dur: 0.5, needs: {}, text: '' },
  sellwood: { id: 'sellwood', anim: 'act_carry', dur: 2.4, needs: { fun: 4 }, text: $t('Lemne vândute! 💰') },
  repairstand: { id: 'repairstand', anim: 'act_scrub', dur: 3, needs: { fun: 6, energy: -1.5 }, text: $t('Bang-bang 🔨') },
  openstand: { id: 'openstand', anim: 'wave', dur: 0.8, needs: { fun: 2 }, text: $t('Deschis! 🧺') },
  carousel: { id: 'carousel', anim: 'act_sit', dur: 8, needs: { fun: 25, love: 3 }, place: 'ride', text: $t('Uiiii! 🎠') },
  // mobila din apartament (de la mall): activitati adevarate, cu animatie pe obiect
  piano: { id: 'piano', anim: 'act_piano', dur: 9, needs: { fun: 14, love: 2 }, place: 'piano', furnFlag: ['aptPiano', true, false], text: $t('Ce melodie frumoasă! 🎹') },
  aquarium: { id: 'aquarium', anim: 'act_fishwatch', dur: 7, needs: { fun: 10, love: 2, energy: 2 }, furnFlag: ['aptFish', true, false], text: $t('Peștișorii au mâncat 🐟') },
  coffee: { id: 'coffee', anim: 'act_coffee', dur: 7, needs: { energy: 18, fun: 4 }, furnFlag: ['aptCoffee', true, false], text: $t('Cafeluța e gata! ☕') },
  console: { id: 'console', anim: 'act_game', dur: 9, needs: { fun: 22, energy: -5 }, place: 'sofa', furnFlag: ['aptGame', true, false], text: $t('Ce meci! 🎮') },
  read_mail: { id: 'read_mail', anim: 'love', dur: 2.6, needs: { love: 8 }, text: $t('Un bilețel de dragoste 💌') },
};
