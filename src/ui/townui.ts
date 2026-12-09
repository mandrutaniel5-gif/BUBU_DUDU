// Ferestrele pentru sat si oras: job (cariera), universitate, banca, avizierul satului, discutia cu un satean.
import * as Story from '../scenes/story';
import type { WorldScene } from '../scenes/world';
import { Sfx } from '../engine/sfx';
import { drawCharacter, NPC_SPECS } from '../char/draw';
import { basePose } from '../char/pose';
import { JOBS, COURSES, VILLAGERS, LEVEL_NAMES, LEVEL_NEED, LEVEL_MULT, jobLevel, jobXp, jobKey, hasDiploma, reputation, repLevel, REP_LEVELS, bankOf, isMarketDay, APT_PRICE, APT_DOWN, LOAN_RATE, LOAN_DAYS, APT_BILLS } from '../game/town';
import { startJob, startCourse, questsToday, deliverQuest, questHave, questText, setBank, buyApartment } from '../scenes/townctl';
import { $t } from '../i18n';

const portraits: Record<string, string> = {};
function portrait(spec: string) {
  if (portraits[spec]) return portraits[spec];
  const cv = document.createElement('canvas'); cv.width = cv.height = 140; const c = cv.getContext('2d', { willReadFrequently: !(globalThis as any).__gpuCaches })!;
  const P = basePose(); P.eyes = 'happy'; P.mouth = 'open'; P.blush = 1.1;
  drawCharacter(c, NPC_SPECS[spec], P, 70, 146, 1.25, 1, 0);
  return (portraits[spec] = cv.toDataURL());
}
const hearts = (n: number, max = 5) => '💗'.repeat(Math.min(max, n)) + '🤍'.repeat(Math.max(0, max - n));

export function openJob(s: WorldScene, id: string) {
  const job = JOBS[id], who = s.myId, fem = who === 'bubu', w = s.w;
  const lvl = jobLevel(w, id, who), xp = jobXp(w, id, who);
  const need = job.requires && !hasDiploma(w, job.requires, who);
  const done = (w.stats[jobKey(id, who, 'day')] ?? 0) === w.day;
  const pay0 = Math.round(job.base * LEVEL_MULT[lvl] * 0.6), pay1 = Math.round(job.base * LEVEL_MULT[lvl] * 1.2);
  const m = s.hud.modal(`<h3>${job.icon} ${job.name[fem ? 1 : 0]}</h3><p class="sub">${job.desc}</p>
    <ul class="goals inv">
      <li><b>${$t('⏰ Program')}</b><i>${job.open[0]}:00 – ${job.open[1]}:00</i></li>
      <li><b>${$t('⭐ Nivelul tău')}</b><i>${LEVEL_NAMES[lvl][fem ? 1 : 0]}</i></li>
      <li><b>${$t('📈 Promovare')}</b><i>${lvl >= 3 ? $t('nivel maxim') : $t('{0}/{1} ture bune', xp, LEVEL_NEED[lvl])}</i></li>
      <li><b>${$t('💰 Plata pe tură')}</b><i>${$t('{0}–{1} lei', pay0, pay1)}</i></li>
      <li><b>${$t('😴 Energie')}</b><i>-${job.energy}%</i></li>
      ${job.requires ? `<li><b>🎓 ${COURSES[job.requires].name}</b><i>${need ? $t('lipsește') : $t('✔ ai diploma')}</i></li>` : ''}
    </ul>
    <p class="sub">${$t('O tură pe zi. Cu cât lucrezi mai bine, cu atât câștigi mai mult. După câteva ture bune ești {0}.', fem ? $t('promovată') : $t('promovat'))}</p>
    <div class="shop"><button data-go class="${need || done ? 'poor' : ''}"><span>${job.icon}</span><b>${done ? $t('Ai lucrat azi ✔') : need ? $t('Întâi diploma 🎓') : $t('Începe tura')}</b></button></div>`);
  m.querySelector('[data-go]')!.addEventListener('click', () => { m.classList.add('hidden'); startJob(s, id); });
}

export function openUni(s: WorldScene) {
  const who = s.myId;
  const m = s.hud.modal(`<h3>${$t('🎓 Universitatea')}</h3><p class="sub">${$t('Cursurile îți deschid joburi mai bune și fac afacerile din sat mai profitabile. Plătești o dată; dacă pici examenul, îl reiei gratuit.')}</p>
    <div class="shop">${Object.values(COURSES).map(c => { const has = hasDiploma(s.w, c.id, who), paid = (s.w.stats[`paid-${c.id}-${who}`] ?? 0) > 0; return `<button data-c="${c.id}" class="${has ? 'on' : !paid && (s.w.money ?? 0) < c.price ? 'poor' : ''}"><span>${c.icon}</span><b>${c.name}</b><small>${has ? $t('✔ diplomă') : paid ? $t('reia examenul') : '💰 ' + c.price + ' lei'}</small><small>${c.desc}</small></button>`; }).join('')}</div>`);
  m.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => { m.classList.add('hidden'); startCourse(s, (b as HTMLElement).dataset.c!); }));
}

export function openBank(s: WorldScene) {
  const b = bankOf(s.w), money = s.w.money ?? 0, apt = (s.w.stats.apartment ?? 0) > 0;
  const m = s.hud.modal(`<h3>${$t('🏦 Banca orașului')}</h3><p class="sub">${$t('Ai 💰 {0} lei în buzunar · 🐷 {1} lei economii (+2% pe zi)', money, b.savings)}</p>
    <h4>${$t('🐷 Economii')}</h4><div class="shop">
      <button data-dep="50" class="${money < 50 ? 'poor' : ''}"><span>⬇</span><b>${$t('Depune 50')}</b></button>
      <button data-dep="all" class="${money < 1 ? 'poor' : ''}"><span>⬇</span><b>${$t('Depune tot')}</b></button>
      <button data-wd="50" class="${b.savings < 50 ? 'poor' : ''}"><span>⬆</span><b>${$t('Retrage 50')}</b></button>
      <button data-wd="all" class="${b.savings < 1 ? 'poor' : ''}"><span>⬆</span><b>${$t('Retrage tot')}</b></button></div>
    <h4>${$t('🏙️ Apartamentul din Blocul Lalelelor')}</h4>
    ${apt ? `<p class="sub">${$t('✔ E al vostru.{0} Facturi: {1} lei/zi.', b.loanLeft > 0 ? ` ${$t('Credit rămas:')} <b>${$t('{0} lei', b.loanLeft)}</b> ${$t('(rata {0} lei/zi{1}).', LOAN_RATE, b.late ? $t(', ⚠️ {0} rate întârziate', b.late) : '')}` : $t(' Plătit integral 🎉'), APT_BILLS)}</p>` : `
      <p class="sub">${$t('Preț:')} <b>${$t('{0} lei', APT_PRICE)}</b> ${$t('pe loc, sau cu credit:')} <b>${$t('{0} lei avans', APT_DOWN)}</b> ${$t('+ {0} rate de {1} lei, luate în fiecare dimineață.', LOAN_DAYS, LOAN_RATE)}</p>
      <div class="shop"><button data-apt="cash" class="${money < APT_PRICE ? 'poor' : ''}"><span>🔑</span><b>${$t('Cumpără pe loc')}</b><small>${$t('{0} lei', APT_PRICE)}</small></button>
      <button data-apt="loan" class="${money < APT_DOWN ? 'poor' : ''}"><span>🏦</span><b>${$t('Cu credit')}</b><small>${$t('avans {0} lei', APT_DOWN)}</small></button></div>`}
    ${b.loanLeft > 0 ? `<div class="shop"><button data-pay class="${money < Math.min(b.loanLeft, LOAN_RATE * 5) ? 'poor' : ''}"><span>💰</span><b>${$t('Plătește 5 rate acum')}</b><small>${$t('{0} lei', Math.min(b.loanLeft, LOAN_RATE * 5))}</small></button></div>` : ''}`);
  const re = () => openBank(s);
  m.querySelectorAll('[data-dep]').forEach(el => el.addEventListener('click', () => { const v = (el as HTMLElement).dataset.dep === 'all' ? s.w.money ?? 0 : Math.min(50, s.w.money ?? 0); if (v < 1) return; s.op({ k: 'money', delta: -v }); setBank(s, { ...bankOf(s.w), savings: bankOf(s.w).savings + v }); Sfx.play('coin'); re(); }));
  m.querySelectorAll('[data-wd]').forEach(el => el.addEventListener('click', () => { const B = bankOf(s.w); const v = (el as HTMLElement).dataset.wd === 'all' ? B.savings : Math.min(50, B.savings); if (v < 1) return; setBank(s, { ...B, savings: B.savings - v }); s.op({ k: 'money', delta: v }); Sfx.play('coin'); re(); }));
  m.querySelectorAll('[data-apt]').forEach(el => el.addEventListener('click', () => { const err = buyApartment(s, (el as HTMLElement).dataset.apt as 'cash' | 'loan'); if (err) { s.hud.toast(err); Sfx.play('bad'); return; } m.classList.add('hidden'); s.hud.toast($t('🔑 Apartamentul e al vostru! Intrați din Blocul Lalelelor')); }));
  m.querySelector('[data-pay]')?.addEventListener('click', () => { const B = bankOf(s.w); const v = Math.min(B.loanLeft, LOAN_RATE * 5); if ((s.w.money ?? 0) < v) { s.hud.toast($t('Nu ajung banii 💰')); return; } s.op({ k: 'money', delta: -v }); setBank(s, { ...B, loanLeft: B.loanLeft - v }); Sfx.play('coin'); re(); });
}

export function openBoard(s: WorldScene) {
  const qs = questsToday(s), rep = reputation(s.w), L = repLevel(s.w); const next = REP_LEVELS.find(l => l.at > rep);
  const m = s.hud.modal(`<h3>${$t('📜 Avizierul satului · ziua {0}', s.w.day)}</h3>
    <p class="sub">${$t('Reputația voastră:')} <b>${L.name}</b> (${rep}${next ? $t(' / {0} pentru „{1}”', next.at, next.name) : ''}) · ${L.bonus ? $t('reducere {0}% la magazinele din sat și prețuri mai bune la piață', Math.round(L.bonus * 100)) : $t('ajutați sătenii ca să primiți reduceri')}${isMarketDay(s.w) ? $t(' · 🎪 azi e târg!') : ''}</p>
    <div class="shop">${qs.map(q => { const v = VILLAGERS.find(v => v.id === q.who)!; const have = questHave(s, q); return `<button data-q="${q.id}" class="${q.done ? 'on' : have < q.qty ? 'poor' : ''}"><span><img class="prev" src="${portrait(v.spec)}" alt=""></span><b>${v.name}</b><small>vrea ${questText(q)}</small><small>${q.done ? $t('✔ gata') : $t('ai {0} · 💰 {1} lei', have, q.pay)}</small></button>`; }).join('')}</div>
    <p class="sub">${$t('Cererile se schimbă în fiecare dimineață. Poți vorbi și direct cu sătenii pe stradă.')}</p>`);
  m.querySelectorAll('[data-q]').forEach(el => el.addEventListener('click', () => { const q = questsToday(s).find(x => x.id === (el as HTMLElement).dataset.q)!; const err = deliverQuest(s, q); if (err) { s.hud.toast(err); Sfx.play('bad'); return; } s.hud.toast($t('💕 Mulțumesc! +{0} lei', q.pay)); openBoard(s); }));
}

export function openVillager(s: WorldScene, vid: string) {
  const v = VILLAGERS.find(x => x.id === vid); if (!v) return;
  const fr = s.w.stats['friend-' + vid] ?? 0, lvl = Story.tierOf(s, vid), nextAt = Story.TIERS[lvl];
  const secret = lvl ? Story.SECRETS[vid]?.[lvl - 1] : '';
  const canInvite = s.chapter >= 8 && (s.w.stats.engaged ?? 0) > 0 && !(s.w.stats.married ?? 0) && !(s.w.stats['invite-' + vid] ?? 0); // 1.17.5: nu si dupa nunta (raport 07.12)
  const q = questsToday(s).find(x => x.who === vid);
  const have = q ? questHave(s, q) : 0;
  const hello = v.hello[Math.floor(Math.random() * v.hello.length)];
  const giftOk = (s.w.res?.flower ?? 0) > 0 && (s.w.stats[`gift-${vid}-${s.w.day}`] ?? 0) < 1;
  const m = s.hud.modal(`<div class="villager"><img src="${portrait(v.spec)}" alt=""><div><h3>${v.name}</h3><p class="sub">${hearts(lvl)} ${Story.tierName(vid, lvl)} (${lvl}/5)${nextAt ? $t(' · mai {0} până la treapta următoare', nextAt - fr) : ''}</p>${secret ? `<p class="sub">🤫 ${secret}</p>` : ''}<p class="say">„${hello}”</p></div></div>
    ${q ? `<p class="sub">${q.done ? $t('✔ Mi-ați adus azi ce aveam nevoie, mulțumesc!') : `${$t('Aș avea nevoie de')} <b>${questText(q)}</b>${$t('. Vă dau')} <b>${$t('{0} lei', q.pay)}</b>${$t('! (aveți {0})', have)}`}</p>` : `<p class="sub">${$t('Azi n-am nevoie de nimic, dar mă bucur să vă văd! 😊')}</p>`}
    <div class="shop">${q && !q.done ? `<button data-deliver class="${have < q.qty ? 'poor' : ''}"><span>🤝</span><b>${$t('Dă-i')}</b><small>${$t('+{0} lei · +prietenie', q.pay)}</small></button>` : ''}
      <button data-gift class="${giftOk ? '' : 'poor'}"><span>🌸</span><b>${$t('Dăruiește o floare')}</b><small>${$t('o dată pe zi · +prietenie')}</small></button>${canInvite ? `<button data-invite class="${lvl >= 2 ? '' : 'poor'}"><span>💌</span><b>${$t('Invită la nuntă')}</b><small>${lvl >= 2 ? $t('vine cu drag') : $t('mai întâi prieteni (treapta 2)')}</small></button>` : ''}</div>`);
  m.querySelector('[data-invite]')?.addEventListener('click', () => { Story.inviteVillager(s, vid); openVillager(s, vid); });
  m.querySelector('[data-deliver]')?.addEventListener('click', () => { const err = deliverQuest(s, q!); if (err) { s.hud.toast(err); Sfx.play('bad'); return; } s.hud.toast($t('💕 {0}: „Mulțumesc din suflet!” +{1} lei', v.name, q!.pay)); openVillager(s, vid); });
  m.querySelector('[data-gift]')?.addEventListener('click', () => {
    if (!giftOk) { s.hud.toast((s.w.res?.flower ?? 0) < 1 ? $t('N-ai flori 🌸 (culege din curte)') : $t('I-ai dăruit deja azi 🙂')); return; }
    s.op({ k: 'res', res: 'flower', delta: -1 }); s.op({ k: 'stat', key: 'friend-' + vid, delta: 1 }); s.op({ k: 'stat', key: `gift-${vid}-${s.w.day}`, delta: 1 });
    Sfx.play('kiss'); s.me.actor.play('love'); s.hud.toast($t('🌸 {0} a roșit: „Ce drăguț!”', v.name)); openVillager(s, vid);
  });
}
