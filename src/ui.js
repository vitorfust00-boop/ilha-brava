(() => {
'use strict';
const { RES, COST, G, S } = Engine, $ = q => document.querySelector(q), app = $('#app');
const COLORS = ['#d4213d', '#2b6be0', '#fffaf0', '#8c3bb5'], LAND = ['#4c8a5a', '#cf6a40', '#a9cb67', '#eebf47', '#9aa0ae', '#dcc79a'];
const CARDS = {
  knight: ['Cavaleiro', 'Mova o ladrão e roube uma carta. Conta para o maior exército.'],
  roads: ['Duas estradas', 'Construa 2 estradas de graça.'],
  plenty: ['Fartura', 'Pegue 2 recursos do banco.'],
  mono: ['Monopólio', 'Tome um tipo de recurso de todo mundo.'],
  vp: ['Ponto de vitória', 'Vale 1 ponto. Fica em segredo até o fim.']
};
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const store = { get(k) { try { return JSON.parse(localStorage.getItem('ilhabrava.' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('ilhabrava.' + k) : localStorage.setItem('ilhabrava.' + k, JSON.stringify(v)); } catch {} } };
const ico = (id, st = '') => `<svg class="i" style="${st}" aria-hidden="true"><use href="#${id}"/></svg>`;
const zero = () => [0, 0, 0, 0, 0];
const cleanName = n => String(n ?? '').trim().slice(0, 14) || 'Visitante';
let token = store.get('token'); if (!token) { token = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); store.set('token', token); }

// ---------- estado da tela ----------
let mode = null;            // 'host' | 'guest' | 'local'
let screen = 'home';        // home | hostLobby | guestWait | game
let state = null;           // só anfitrião ou local
let V = null;               // visão de quem está olhando
let place = null, sheet = null, pickA = zero(), pickB = zero(), pend = null, net = '', cover = false, seen = null, gains = null, fresh = {}, newDice = false, askLeave = false;
let online = [];
const hashCode = () => (location.hash.match(/sala=([A-Z0-9]{4})/i) || [])[1]?.toUpperCase();

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('s'); clearTimeout(toast.k); toast.k = setTimeout(() => t.classList.remove('s'), 2200); }

function gotView(v) {
  if (V && screen === 'game' && V.me === v.me && v.seq < V.seq) return;
  if (V && V.me === v.me && v.seq > V.seq) {
    const g = v.players[v.me].res.map((n, i) => n - V.players[v.me].res[i]);
    if (g.some(n => n > 0)) { gains = g; clearTimeout(gotView.k); gotView.k = setTimeout(() => { gains = null; render(); }, 2600); }
    fresh = {}; v.players.forEach((p, i) => { const o = V.players[i]; p.roads.forEach(e => o.roads.includes(e) || (fresh['e' + e] = 1)); [...p.setts, ...p.cities].forEach(x => o.setts.includes(x) && p.setts.includes(x) || o.cities.includes(x) || (fresh['v' + x] = 1)); });
    newDice = v.dice && (!V.dice || v.dice.join() !== V.dice.join() || (v.rolled && !V.rolled));
  } else fresh = {};
  if (!V || v.turn !== V.turn || v.phase !== V.phase || v.me !== V.me) { place = null; pend = null; if (sheet !== 'log' && sheet !== 'help') sheet = null; pickA = zero(); pickB = zero(); }
  V = v; screen = 'game'; render(); newDice = false; fresh = {};
}

// ---------- rede ----------
let peer = null, conn = null, seats = [], links = new Map(), code = null, target = 10, retry = null, lastPong = 0, gen = 0;
const PEER_OPTS = window.ILHA_PEER || {};
const pid = c => 'ilha-brava-br-' + c.toLowerCase();
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
function closeNet() { gen++; clearTimeout(retry); try { peer?.destroy(); } catch {} peer = conn = null; links.clear(); }

function openHost() {
  closeNet(); const my = gen; net = 'Abrindo a sala…'; render();
  peer = new Peer(pid(code), PEER_OPTS);
  peer.on('open', () => { if (my !== gen) return; net = ''; render(); });
  peer.on('connection', c => {
    c.on('data', m => my === gen && fromGuest(c, m));
    c.on('close', () => dropGuest(c)); c.on('error', () => dropGuest(c));
  });
  peer.on('disconnected', () => { if (my !== gen) return; net = 'Sem conexão. Tentando de novo…'; render(); again(() => { try { peer.reconnect(); } catch { openHost(); } }); });
  peer.on('error', e => {
    if (my !== gen) return;
    if (e.type === 'unavailable-id') { if (state || seats.length > 1) { net = 'Reabrindo a sala…'; render(); again(openHost); } else { code = newCode(); saveHost(); openHost(); } }
    else if (e.type === 'peer-unavailable' || e.type === 'webrtc') return;
    else { net = 'Sem conexão. Tentando de novo…'; render(); if (peer?.destroyed) again(openHost); }
  });
}
function again(f, ms = 3000) { clearTimeout(retry); const my = gen; retry = setTimeout(() => my === gen && f(), ms); }
function saveHost() { store.set('host', { code, seats, state, target }); }
function dropGuest(c) { for (const [i, l] of links) if (l.c === c) { links.delete(i); sync(); } }
function fromGuest(c, m) {
  if (!m || typeof m !== 'object') return;
  if (m.k === 'join') {
    if (typeof m.token !== 'string' || m.token.length > 60) return;
    let i = seats.findIndex(s => s.token === m.token);
    if (i === 0) return;
    if (i < 0) {
      if (state) return c.send({ k: 'no', m: 'Essa partida já começou.' });
      if (seats.length >= 4) return c.send({ k: 'no', m: 'A sala está cheia.' });
      i = seats.push({ token: m.token }) - 1;
    }
    if (!state) { let n = cleanName(m.name); while (seats.some((s, j) => j !== i && s.name === n)) n = n.slice(0, 12) + ' 2'; seats[i].name = n; }
    const old = links.get(i); links.set(i, { c, t: Date.now() }); if (old && old.c !== c) try { old.c.close(); } catch {}
    saveHost(); sync(); return;
  }
  const i = [...links].find(([, l]) => l.c === c)?.[0]; if (i == null) return;
  links.get(i).t = Date.now();
  if (m.k === 'ping') return c.send({ k: 'pong' });
  if (m.k === 'act' && state) try { state = Engine.apply(state, i, m.a); saveHost(); sync(); } catch (e) { c.send({ k: 'err', m: e.message }); }
}
function sync() {
  if (mode !== 'host') return;
  const on = seats.map((_, i) => i === 0 || links.has(i));
  for (const [i, l] of links) try { l.c.send(state ? { k: 'view', v: Engine.view(state, i), on } : { k: 'lobby', names: seats.map(s => s.name), you: i }); } catch {}
  online = on; if (state) gotView(Engine.view(state, 0)); else render();
}
function openGuest() {
  closeNet(); const my = gen; if (screen !== 'game') screen = 'guestWait'; net = 'Conectando…'; render();
  const lost = m => { if (my !== gen) return; net = m || 'Conexão caiu. Voltando…'; render(); again(openGuest); };
  peer = new Peer(PEER_OPTS);
  peer.on('open', () => {
    if (my !== gen) return;
    conn = peer.connect(pid(code), { reliable: true });
    conn.on('open', () => { lastPong = Date.now(); conn.send({ k: 'join', token, name: store.get('name') }); });
    conn.on('data', m => {
      if (my !== gen) return; lastPong = Date.now();
      if (m.k === 'no') { closeNet(); store.set('guest', null); mode = null; screen = 'home'; net = ''; render(); toast(m.m); }
      if (m.k === 'lobby') { net = ''; seats = m.names.map(name => ({ name })); render(); }
      if (m.k === 'view') { net = ''; online = m.on; if (V && screen === 'game' && m.v.seq < V.seq) V = null; gotView(m.v); }
      if (m.k === 'err') toast(m.m);
    });
    conn.on('close', () => lost()); conn.on('error', () => lost());
    retry = setTimeout(() => { if (my === gen && !conn?.open) lost('Ainda não achei a sala. Tentando…'); }, 12000);
  });
  peer.on('error', e => lost(e.type === 'peer-unavailable' ? 'Sala não encontrada. Confira o código; vou continuar tentando.' : 'Sem conexão. Tentando de novo…'));
}
setInterval(() => {
  if (mode === 'guest' && conn?.open) { try { conn.send({ k: 'ping' }); } catch {} if (Date.now() - lastPong > 13000) openGuest(); }
  if (mode === 'host') for (const [i, l] of links) if (Date.now() - l.t > 15000) { try { l.c.close(); } catch {} links.delete(i); sync(); }
}, 4000);
let lock; const awake = async () => { try { if (screen === 'game' && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return; awake();
  if (mode === 'host' && peer?.disconnected && !peer.destroyed) try { peer.reconnect(); } catch { openHost(); }
  if (mode === 'guest' && !conn?.open) openGuest();
});

// ---------- jogar ----------
function act(a) {
  if (mode === 'guest') { if (!conn?.open) return toast('Sem conexão. Espere voltar.'); conn.send({ k: 'act', a }); return; }
  try { state = Engine.apply(state, V.me, a); } catch (e) { toast(e.message); return; }
  if (mode === 'host') { saveHost(); sync(); } else { store.set('local', state); showLocal(); }
}
// No mesmo celular: quem precisa agir agora?
function actor() {
  if (state.phase === 'discard') return +Object.keys(state.discard)[0];
  if (state.offer) return state.players.findIndex((_, i) => i !== state.turn && !state.offer.no.includes(i));
  return state.turn;
}
function showLocal() { const w = actor(); if (state.phase !== 'over' && V && V.me !== w) cover = true; online = state.players.map(() => true); gotView(Engine.view(state, w)); }

// ---------- desenho ----------
const steps = (which, arr, max, lbl) => `<div class="steps">${RES.map((n, i) => `<div class="st"><div class="c r${i}">${ico('r' + i)}<b class="slab">${arr[i]}</b><small>${lbl ? lbl(i) : n}</small></div>
<button data-a="step" data-w="${which}" data-i="${i}" data-d="1" ${arr[i] >= max(i) ? 'disabled' : ''} aria-label="Mais ${n}">+</button><button data-a="step" data-w="${which}" data-i="${i}" data-d="-1" ${arr[i] ? '' : 'disabled'} aria-label="Menos ${n}">−</button></div>`).join('')}</div>`;
const lot = r => `<div class="lot">${r.map((n, i) => n ? `<span class="rc r${i}">${ico('r' + i)}<b class="slab">${n}</b></span>` : '').join('')}</div>`;
const nameOf = i => i === V.me && mode !== 'local' ? 'Você' : esc(V.players[i].name);
const dieSvg = n => { const P = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n]; return `<svg class="die ${newDice ? 'new' : ''}" viewBox="0 0 24 24" role="img" aria-label="${n}">${P.map(k => `<circle cx="${4 + (k % 3) * 8}" cy="${4 + Math.floor(k / 3) * 8}" r="2.700"/>`).join('')}</svg>`; };

function targets() {
  if (V.turn !== V.me || V.phase === 'over') return {};
  if (V.phase === 'setup') return V.step === 'sett' ? { v: Engine.legalSetts(V, V.me), t: 'sett' } : { e: Engine.legalRoads(V, V.me) };
  if (V.phase === 'robber') return { h: G.hexes.map((_, i) => i).filter(i => i !== V.robber) };
  if (V.free || place === 'road') return { e: Engine.legalRoads(V, V.me) };
  if (place === 'sett') return { v: Engine.legalSetts(V, V.me), t: 'sett' };
  if (place === 'city') return { v: Engine.legalCities(V, V.me), t: 'city' };
  return {};
}
function board() {
  const T = targets(), out = [], pt = i => G.verts[i];
  const hexPts = (h, k = 1) => h.v.map(v => `${(h.x + (pt(v).x - h.x) * k).toFixed(1)},${(h.y + (pt(v).y - h.y) * k).toFixed(1)}`).join(' ');
  G.hexes.forEach(h => out.push(`<polygon points="${hexPts(h, 1.14)}" fill="#ecd9a8" stroke="#ecd9a8" stroke-width="6" stroke-linejoin="round"/>`));
  V.ports.forEach(o => {
    const e = G.edges[o.e], a = pt(e.a), b = pt(e.b), h = G.hexes[e.h[0]], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(mx - h.x, my - h.y), x = mx + (mx - h.x) / d * 31, y = my + (my - h.y) / d * 31;
    out.push(`<path d="M${a.x} ${a.y}L${x} ${y}L${b.x} ${b.y}" stroke="#1d1712" stroke-width="5" fill="none"/><path d="M${a.x} ${a.y}L${x} ${y}L${b.x} ${b.y}" stroke="#a26c3f" stroke-width="2.500" fill="none"/>
    <circle cx="${x}" cy="${y}" r="19" fill="${o.t === 5 ? '#f4e9d2' : LAND[o.t]}" stroke="#1d1712" stroke-width="2.500"/>` +
    (o.t === 5 ? `<text x="${x}" y="${y + 5.500}" class="slab" font-size="15" text-anchor="middle">3:1</text>` : `<use href="#r${o.t}" x="${x - 9}" y="${y - 17}" width="18" height="18"/><text x="${x}" y="${y + 13}" class="slab" font-size="12" text-anchor="middle">2:1</text>`));
  });
  G.hexes.forEach((h, i) => {
    const c = V.hexes[i], hot = c.n === 6 || c.n === 8, hit = V.dice && V.rolled && c.n === V.dice[0] + V.dice[1] && V.robber !== i;
    out.push(`<polygon points="${hexPts(h, .975)}" fill="${LAND[c.t]}" stroke="#1d1712" stroke-width="2.500" stroke-linejoin="round"/><g transform="translate(${h.x} ${h.y - (c.t === 5 ? 0 : 23)}) scale(${c.t === 5 ? 1 : .82})"><use href="#t${c.t}"/></g>`);
    if (c.n) out.push(`<circle cx="${h.x}" cy="${h.y + 20}" r="18" fill="${hit ? '#e9b53a' : '#f4e9d2'}" stroke="#1d1712" stroke-width="${hit ? 4 : 2}"/><text x="${h.x}" y="${h.y + 24}" class="slab" font-size="19" text-anchor="middle" fill="${hot ? '#b5301f' : '#1d1712'}">${c.n}</text>` +
      Array.from({ length: 6 - Math.abs(7 - c.n) }, (_, k, m = 6 - Math.abs(7 - c.n)) => `<circle cx="${h.x + (k - (m - 1) / 2) * 5}" cy="${h.y + 31}" r="1.700" fill="${hot ? '#b5301f' : '#1d1712'}"/>`).join(''));
  });
  const road = (e, col, w = 8, cls = '') => { const a = pt(G.edges[e].a), b = pt(G.edges[e].b), k = .15, p = [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, b.x + (a.x - b.x) * k, b.y + (a.y - b.y) * k]; return `<g class="${cls}"><path d="M${p[0]} ${p[1]}L${p[2]} ${p[3]}" stroke="#1d1712" stroke-width="${w + 5}" stroke-linecap="round"/><path d="M${p[0]} ${p[1]}L${p[2]} ${p[3]}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/></g>`; };
  V.players.forEach((p, i) => p.roads.forEach(e => out.push(road(e, COLORS[i], 8, fresh['e' + e] ? 'fresh' : ''))));
  V.players.forEach((p, i) => {
    p.setts.forEach(v => out.push(`<g transform="translate(${pt(v).x} ${pt(v).y})"><path class="${fresh['v' + v] ? 'fresh' : ''}" d="M-11 11V-3L0-14 11-3v14z" fill="${COLORS[i]}" stroke="#1d1712" stroke-width="3" stroke-linejoin="round"/></g>`));
    p.cities.forEach(v => out.push(`<g transform="translate(${pt(v).x} ${pt(v).y})"><g class="${fresh['v' + v] ? 'fresh' : ''}"><path d="M-17 13V-12l8-9 8 9v7h18v18z" fill="${COLORS[i]}" stroke="#1d1712" stroke-width="3" stroke-linejoin="round"/><path d="M-9-9v6M5 13V4h6v9" stroke="#1d1712" stroke-width="2.500" fill="none"/></g></g>`));
  });
  const rh = G.hexes[V.robber];
  out.push(`<g transform="translate(${rh.x + (V.hexes[V.robber].n ? 26 : 0)} ${rh.y + 18})" aria-label="Ladrão"><path d="M-12 14q0-20 7-23a8 8 0 1 1 10 0q7 3 7 23z" fill="#1d1712" stroke="#f4e9d2" stroke-width="2"/><path d="M-5-15H5" stroke="#f4e9d2" stroke-width="2.500"/></g>`);
  const hl = 'fill="#fff" stroke="#1d1712"';
  T.h?.forEach(i => { const h = G.hexes[i]; out.push(`<polygon class="hit" data-a="hex" data-i="${i}" points="${hexPts(h, .9)}" fill="#fff" fill-opacity="${pend === i ? .55 : .12}" stroke="#fff" stroke-width="4" stroke-dasharray="9 7"/>`); });
  T.e?.forEach(e => { const a = pt(G.edges[e].a), b = pt(G.edges[e].b), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; out.push(road(e, '#fff', 6, 'spot'), `<circle class="hit" data-a="edge" data-i="${e}" cx="${x}" cy="${y}" r="27" fill="transparent"/>`); });
  T.v?.forEach(v => out.push(`<circle class="spot" cx="${pt(v).x}" cy="${pt(v).y}" r="${T.t === 'city' ? 24 : 12}" ${T.t === 'city' ? 'fill="none" stroke="#fff" stroke-width="5"' : hl + ' stroke-width="4"'}/><circle class="hit" data-a="vert" data-t="${T.t}" data-i="${v}" cx="${pt(v).x}" cy="${pt(v).y}" r="29" fill="transparent"/>`));
  return `<svg class="map" viewBox="-318 -293 636 586" role="img" aria-label="Tabuleiro da ilha">${out.join('')}</svg>`;
}

function headline() {
  const me = V.turn === V.me, who = esc(V.players[V.turn].name);
  if (V.phase === 'over') return `${nameOf(V.winner)} venceu!`;
  if (V.phase === 'discard') return V.discard[V.me] ? 'Descarte metade das cartas' : 'Esperando o descarte';
  if (!me) return `Vez de ${who}`;
  if (V.phase === 'setup') return V.step === 'sett' ? `Coloque sua ${V.setupN < V.players.length ? '1ª' : '2ª'} aldeia` : 'Agora a estrada, ao lado dela';
  if (V.phase === 'robber') return 'Escolha onde pôr o ladrão';
  if (V.free) return `Estradas grátis: faltam ${V.free}`;
  if (place) return { road: 'Toque onde quer a estrada', sett: 'Toque onde quer a aldeia', city: 'Toque na aldeia que vira cidade' }[place];
  return V.phase === 'roll' ? 'Sua vez: role os dados' : 'Construa, troque ou passe';
}
function dock() {
  const P = V.players[V.me], mine = V.turn === V.me, main = mine && V.phase === 'main' && !V.free, b = (k, label, cost, ok) =>
    `<button data-a="build" data-k="${k}" class="${place === k ? 'on' : ''}" ${main && ok ? '' : 'disabled'}>${label}<span class="cost">${cost.map((n, i) => `<i class="dot r${i}"></i>`.repeat(n)).join('')}</span></button>`;
  const hand = `<div class="hand">${P.res.map((n, i) => `<div class="rc r${i} ${n ? '' : 'z'}" aria-label="${n} ${RES[i]}">${ico('r' + i)}<b class="slab">${n}</b>${gains?.[i] > 0 ? `<i>+${gains[i]}</i>` : ''}</div>`).join('')}</div>`;
  if (V.phase === 'over') return hand + `<button class="wide go" data-a="${mode === 'guest' ? 'leave' : 'rematch'}">${mode === 'guest' ? 'Sair da partida' : 'Jogar de novo'}</button>${mode === 'guest' ? '' : '<button class="wide" data-a="leave">Sair</button>'}`;
  const n = P.dev.length + P.fresh.length;
  return hand + `<div class="acts">${b('road', 'Estrada', COST.road, Engine.has(P, COST.road) && Engine.legalRoads(V.phase === 'setup' ? { ...V, phase: 'x' } : V, V.me).length)}${b('sett', 'Aldeia', COST.sett, Engine.has(P, COST.sett) && main && Engine.legalSetts(V, V.me).length)}${b('city', 'Cidade', COST.city, Engine.has(P, COST.city) && Engine.legalCities(V, V.me).length)}
  ${b('dev', 'Comprar carta', COST.dev, Engine.has(P, COST.dev) && V.deckN)}<button data-a="open" data-s="cards" ${n ? '' : 'disabled'}>Suas cartas${n ? ` (${n})` : ''}</button><button data-a="open" data-s="trade" ${main ? '' : 'disabled'}>Trocar</button></div>` +
    (mine && V.phase === 'roll' ? `<button class="wide go" data-a="roll" ${V.free ? 'disabled' : ''}>Rolar os dados</button>` : `<button class="wide ${main ? 'go' : ''}" data-a="end" ${main ? '' : 'disabled'}>${mine ? 'Passar a vez' : `Vez de ${esc(V.players[V.turn].name)}`}</button>`);
}
function sheets() {
  const P = V.players[V.me], mine = V.turn === V.me, wrap = (h, body, close = true) => `<div class="veil" ${close ? 'data-a="veil"' : ''}><section class="sheet" role="dialog" aria-label="${h.replace(/<[^>]+>/g, '')}"><h2>${h}</h2>${body}${close ? '<button data-a="close">Fechar</button>' : ''}</section></div>`;
  if (V.phase === 'discard' && V.discard[V.me]) { const need = V.discard[V.me], k = Engine.sum(pickA); return wrap(`Saiu 7: descarte ${need}`, `<p>Quem tem mais de 7 cartas perde metade. Escolhidas: ${k} de ${need}.</p>${steps('A', pickA, i => k >= need ? 0 : P.res[i], i => `tem ${P.res[i]}`)}<button class="go" data-a="discard" ${k === need ? '' : 'disabled'}>Descartar</button>`, false); }
  if (V.phase === 'robber' && mine && pend != null) return wrap('Roubar de quem?', Engine.victims(V, V.me, pend).map(i => `<button data-a="steal" data-i="${i}">${esc(V.players[i].name)} (${V.players[i].resN} cartas)</button>`).join('') + '<button data-a="unpend">Escolher outro terreno</button>', false);
  const o = V.offer;
  if (o && !mine && !o.no.includes(V.me)) return wrap(`${esc(V.players[V.turn].name)} propõe uma troca`, `<p>Você recebe</p>${lot(o.give)}<p>Você dá</p>${lot(o.want)}<div class="btns"><button data-a="decline">Recusar</button><button class="go" data-a="accept" ${Engine.has(P, o.want) ? '' : 'disabled'}>Aceitar</button></div>${Engine.has(P, o.want) ? '' : '<p>Você não tem esses recursos.</p>'}`, false);
  if (o && mine) return wrap('Esperando a resposta', `<p>Você dá</p>${lot(o.give)}<p>Você recebe</p>${lot(o.want)}<button data-a="cancel">Cancelar proposta</button>`, false);
  if (sheet === 'trade') {
    const r = Engine.rates(V, V.me), bank = Engine.bankOk(V, V.me, pickA, pickB) && Engine.has(P, pickA), off = Engine.sum(pickA) && Engine.sum(pickB) && Engine.has(P, pickA) && !pickA.some((n, i) => n && pickB[i]);
    return wrap('Trocar', `<p>Você dá</p>${steps('A', pickA, i => P.res[i], i => `tem ${P.res[i]}`)}<p>Você recebe</p>${steps('B', pickB, () => 19)}<p>No banco, por 1 carta, você paga: ${RES.map((n, i) => `${r[i]} ${n}`).join(', ')}.</p><div class="btns"><button data-a="bank" class="${bank ? 'go' : ''}" ${bank ? '' : 'disabled'}>Trocar com o banco</button><button class="go" data-a="offer" ${off ? '' : 'disabled'}>Propor ${V.players.length === 2 ? 'a ' + esc(V.players[1 - V.me].name) : 'a todos'}</button></div>`);
  }
  if (sheet === 'cards') {
    const can = mine && !V.played && !V.free && (V.phase === 'main' || V.phase === 'roll'), all = [...P.dev.map(c => [c, 1]), ...P.fresh.map(c => [c, 0])];
    return wrap('Suas cartas', all.map(([c, ok]) => `<div class="card"><div><b>${CARDS[c][0]}</b><small>${CARDS[c][1]}</small></div>${c === 'vp' ? '' : `<button data-a="dev" data-c="${c}" ${can && ok ? '' : 'disabled'}>Usar</button>`}</div>`).join('') + '<p>Dá para usar uma por turno, e não no turno em que comprou.</p>');
  }
  if (sheet === 'plenty') return wrap('Pegue 2 recursos', steps('B', pickB, () => Engine.sum(pickB) >= 2 ? 0 : 2) + `<button class="go" data-a="plenty" ${Engine.sum(pickB) === 2 ? '' : 'disabled'}>Pegar</button>`);
  if (sheet === 'mono') return wrap('Tomar qual recurso?', RES.map((n, i) => `<button class="r${i}" data-a="mono" data-i="${i}">${n[0].toUpperCase() + n.slice(1)}</button>`).join(''));
  if (sheet === 'log') return wrap('O que aconteceu', `<ul class="logl">${V.log.slice().reverse().map(l => `<li>${esc(l)}</li>`).join('')}</ul>${askLeave ? '<p>Sair mesmo?</p><button class="go" data-a="leave">Sim, sair da partida</button>' : '<button data-a="askleave">Sair da partida</button>'}<button data-a="open" data-s="help">Como jogar</button>`);
  if (sheet === 'help') return wrap('Como jogar', help());
  return '';
}
const help = () => { const c = a => `<span class="lot">${a.map((n, i) => ico('r' + i).repeat(n)).join('')}</span>`; return `<p>Vence quem chegar primeiro aos pontos combinados, na própria vez.</p><table><tr><td>Estrada<td>${c(COST.road)}<td>0<tr><td>Aldeia<td>${c(COST.sett)}<td>1 ponto<tr><td>Cidade<td>${c(COST.city)}<td>2 pontos<tr><td>Carta<td>${c(COST.dev)}<td>surpresa</table>
<p>No seu turno, role os dados. Cada terreno com o número sorteado dá um recurso a cada aldeia vizinha e dois a cada cidade.</p><p>Aldeias precisam de pelo menos duas estradas de distância entre si.</p><p>Se sair 7, quem tem mais de 7 cartas descarta metade, e quem rolou move o ladrão. O terreno com ladrão não produz.</p><p>Maior estrada (5 ou mais seguidas) e maior exército (3 cavaleiros ou mais) valem 2 pontos cada.</p><p>Os círculos no mar são portos: uma aldeia ali troca mais barato com o banco.</p>`; };

function game() {
  return `<div class="game"><div class="players">${V.players.map((p, i) => `<div class="pl ${V.turn === i ? 't' : ''} ${online[i] === false ? 'off' : ''}"><div class="n"><span class="pip" style="background:${COLORS[i]}"></span><b>${esc(p.name)}</b><span class="slab" aria-label="${p.pts} de ${V.target} pontos">${p.pts}</span></div>
  <div class="m"><span aria-label="recursos">${ico('ic')}${p.resN}</span><span aria-label="cartas">${ico('id')}${p.devN}</span><span class="${V.la?.p === i ? 'aw' : ''}" aria-label="cavaleiros">${ico('ik')}${p.knights}</span><span class="${V.lr?.p === i ? 'aw' : ''}" aria-label="estrada mais longa">${ico('ir')}${p.len}</span></div></div>`).join('')}</div>
  <div class="say"><p role="status">${headline()}<small>${net ? esc(net) : online.includes(false) ? esc(V.players[online.indexOf(false)].name) + ' está sem conexão.' : esc(V.log.at(-1) || '')}</small></p>${V.dice ? `<div class="dice">${V.dice.map(dieSvg).join('')}</div>` : ''}<button data-a="open" data-s="log" aria-label="Histórico e menu">Menu</button></div>
  <div class="board">${board()}</div><div class="dock">${dock()}</div></div>${sheets()}${cover ? `<div class="cover"><p>Passe o celular para</p><h2>${esc(V.players[V.me].name)}</h2><button class="go" data-a="uncover">Sou eu, mostrar</button></div>` : ''}`;
}
function home() {
  const nm = esc(store.get('name') || ''), h = hashCode(), sv = store.get('host'), g = store.get('guest'), lc = store.get('local');
  const name = `<div><label for="nm">Seu nome</label><input id="nm" maxlength="14" autocomplete="given-name" value="${nm}"></div>`;
  if (screen === 'local') return `<div class="home"><h2 style="font-size:34px">No mesmo celular</h2>${[1, 2, 3, 4].map(i => `<div><label for="l${i}">Jogador ${i}${i > 2 ? ' (opcional)' : ''}</label><input id="l${i}" maxlength="14" value="${i === 1 ? nm : ''}"></div>`).join('')}${tgt()}<button class="go" data-a="startlocal">Começar</button><button class="txt" data-a="home">Voltar</button></div>`;
  if (h) return `<div class="home"><h1>Ilha Brava</h1><p>Você foi chamado para a sala <b>${h}</b>.</p>${name}<button class="go" data-a="join" data-c="${h}">Entrar na sala</button><button class="txt" data-a="nohash">Ir para o início</button></div>`;
  return `<div class="home"><h1>Ilha Brava</h1><p>Colonize a ilha antes do seu adversário. De 2 a 4 pessoas, cada uma no seu celular.</p>
  ${sv ? `<button class="go" data-a="resumehost">Voltar para a sala ${esc(sv.code)}</button>` : ''}${g ? `<button class="go" data-a="join" data-c="${esc(g.code)}">Voltar para a sala ${esc(g.code)}</button>` : ''}${lc ? '<button class="go" data-a="resumelocal">Continuar no mesmo celular</button>' : ''}
  ${name}<button class="go" data-a="host">Criar sala</button><div><label for="cd">Já tem um código?</label><div class="row"><input id="cd" maxlength="4" autocapitalize="characters" autocomplete="off" placeholder="4 letras"><button data-a="joincode">Entrar</button></div></div><button class="txt" data-a="local">Jogar no mesmo celular</button></div>`;
}
const tgt = () => `<div><label for="tg">Pontos para vencer</label><select id="tg" data-a="target">${[[7, '7, partida curta'], [10, '10, partida normal'], [12, '12, partida longa']].map(([n, t]) => `<option value="${n}" ${n === target ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
const seatList = () => `<ul class="seats">${seats.map((s, i) => `<li><span class="pip" style="background:${COLORS[i]}"></span><b>${esc(s.name)}</b>${mode === 'host' && i && !links.has(i) ? ' (desconectado)' : ''}</li>`).join('')}</ul>`;
function lobby() {
  const w = net ? `<p class="warn" role="status">${esc(net)}</p>` : '';
  if (screen === 'hostLobby') return `<div class="home"><p>Código da sala</p><div class="code slab">${code}</div>${w}<button class="go" data-a="share">Convidar pelo link</button>${seatList()}${seats.length < 2 ? '<p>Esperando alguém entrar. Deixe esta página aberta: a partida roda no seu celular.</p>' : ''}${tgt()}<button class="go" data-a="start" ${seats.length > 1 ? '' : 'disabled'}>Começar partida</button><button class="txt" data-a="leave">Fechar sala</button></div>`;
  return `<div class="home"><p>Sala</p><div class="code slab">${code}</div>${w}${net ? '' : seatList() + '<p>Você entrou. A partida começa quando quem criou a sala tocar em Começar.</p>'}<button class="txt" data-a="leave">Sair</button></div>`;
}
let pressing = false, dirty = false;
addEventListener('pointerdown', () => { pressing = true; });
['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => setTimeout(() => { pressing = false; if (dirty) render(); }, 30)));
function render() {
  if (pressing && screen === 'game' && render.last === 'game' && !render.tap) { dirty = true; return; }
  dirty = false;
  const f = document.activeElement, keep = f?.id && f.tagName === 'INPUT' ? [f.id, f.value, f.selectionStart] : null, vals = [...app.querySelectorAll('input')].map(i => [i.id, i.value]), sc = $('.sheet')?.scrollTop;
  app.innerHTML = screen === 'game' && V ? game() : screen === 'hostLobby' || screen === 'guestWait' ? lobby() : home();
  if (render.last === screen) { vals.forEach(([id, v]) => { const e = document.getElementById(id); if (e) e.value = v; }); if (keep) { const e = document.getElementById(keep[0]); e?.focus(); e?.setSelectionRange?.(keep[2], keep[2]); } }
  if (sc && $('.sheet')) $('.sheet').scrollTop = sc; render.last = screen;
}

// ---------- toques ----------
function reset() { closeNet(); mode = null; screen = 'home'; V = state = null; seats = []; sheet = place = pend = null; net = ''; cover = askLeave = false; online = []; pickA = zero(); pickB = zero(); }
const readName = () => { const n = $('#nm')?.value.trim(); if (!n) { toast('Escreva seu nome.'); $('#nm')?.focus(); return null; } store.set('name', cleanName(n)); return cleanName(n); };
function join(c) { if (!readName()) return; c = c.toUpperCase().trim(); if (!/^[A-Z0-9]{4}$/.test(c)) return toast('O código tem 4 caracteres.'); mode = 'guest'; code = c; seats = []; V = null; store.set('guest', { code }); openGuest(); awake(); }
const A = {
  host() { const n = readName(); if (!n) return; mode = 'host'; code = newCode(); state = null; V = null; seats = [{ name: n, token }]; screen = 'hostLobby'; openHost(); },
  resumehost() { const h = store.get('host'); mode = 'host'; ({ code, seats, state, target } = h); V = null; screen = state ? 'game' : 'hostLobby'; if (state) { online = seats.map((_, i) => !i); gotView(Engine.view(state, 0)); } openHost(); awake(); },
  join: d => join(d.c), joincode: () => join($('#cd').value),
  nohash() { history.replaceState(null, '', location.pathname + location.search); render(); },
  async share() {
    const url = location.href.split('#')[0] + '#sala=' + code, text = `Entra na minha sala do Ilha Brava. Código: ${code}`;
    if (navigator.share) try { await navigator.share({ title: 'Ilha Brava', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Link copiado. É só colar na conversa.'); } catch { toast('Passe o código ' + code); }
  },
  start() { state = Engine.create(seats.map(s => s.name), target); saveHost(); sync(); awake(); },
  local() { screen = 'local'; render(); }, home() { screen = 'home'; render(); },
  startlocal() { const n = [1, 2, 3, 4].map(i => $('#l' + i).value.trim()).filter(Boolean).map(cleanName); if (n.length < 2) return toast('Escreva pelo menos dois nomes.'); if (new Set(n).size < n.length) return toast('Use nomes diferentes.'); mode = 'local'; V = null; state = Engine.create(n, target); store.set('local', state); showLocal(); cover = true; render(); awake(); },
  resumelocal() { mode = 'local'; state = store.get('local'); V = null; showLocal(); cover = true; render(); awake(); },
  uncover() { cover = false; render(); },
  rematch() { const names = state.players.map(p => p.name), t = state.target; V = null; state = Engine.create(names, t); if (mode === 'host') { saveHost(); sync(); } else { store.set('local', state); showLocal(); cover = true; render(); } },
  askleave() { askLeave = true; render(); },
  leave() { store.set(mode === 'host' ? 'host' : mode, null); if (hashCode()) history.replaceState(null, '', location.pathname + location.search); reset(); render(); },
  step(d) { const a = d.w === 'A' ? pickA : pickB; a[d.i] = Math.max(0, a[d.i] + +d.d); render(); },
  open(d) { sheet = d.s; askLeave = false; place = null; pickA = zero(); pickB = zero(); render(); },
  close() { sheet = null; render(); }, unpend() { pend = null; render(); },
  build(d) { if (d.k === 'dev') return act({ t: 'buy' }); place = place === d.k ? null : d.k; render(); },
  roll: () => act({ t: 'roll' }), end: () => act({ t: 'end' }), discard: () => { const res = pickA; pickA = zero(); act({ t: 'discard', res }); },
  edge(d) { place = null; act({ t: 'road', e: +d.i }); }, vert(d) { place = null; act({ t: d.t, v: +d.i }); },
  hex(d) { const h = +d.i, vs = Engine.victims(V, V.me, h); if (vs.length > 1) { pend = h; render(); } else act({ t: 'robber', h, victim: vs[0] }); },
  steal(d) { const h = pend; pend = null; act({ t: 'robber', h, victim: +d.i }); },
  bank() { const give = pickA, want = pickB; pickA = zero(); pickB = zero(); sheet = null; act({ t: 'bank', give, want }); },
  offer() { const give = pickA, want = pickB; pickA = zero(); pickB = zero(); sheet = null; act({ t: 'offer', give, want }); },
  accept: () => act({ t: 'accept' }), decline: () => act({ t: 'decline' }), cancel: () => act({ t: 'cancel' }),
  dev(d) { if (d.c === 'plenty' || d.c === 'mono') return A.open({ s: d.c }); sheet = null; act({ t: d.c }); },
  plenty() { const [a, b] = pickB.flatMap((n, i) => Array(n).fill(i)); sheet = null; act({ t: 'plenty', a, b }); },
  mono(d) { sheet = null; act({ t: 'mono', r: +d.i }); }
};
app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  if (b.dataset.a === 'veil') { if (e.target === b) { pressing = false; A.close(); } return; }
  if (b.dataset.a !== 'target') { render.tap = true; try { A[b.dataset.a]?.(b.dataset); } finally { render.tap = false; } }
});
app.addEventListener('change', e => { if (e.target.id === 'tg') { target = +e.target.value; if (mode === 'host') saveHost(); } });
app.addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.target.id === 'cd') A.joincode(); else if (e.target.id === 'nm' && hashCode()) join(hashCode()); });
addEventListener('hashchange', () => { if (screen === 'home') render(); });
render();
})();
