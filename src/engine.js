// Motor de regras: sem tela e sem rede. Só o anfitrião aplica jogadas.
const Engine = (() => {
  const RES = ['madeira', 'tijolo', 'lã', 'trigo', 'minério'];
  const COST = { road: [1, 1, 0, 0, 0], sett: [1, 1, 1, 1, 0], city: [0, 0, 0, 2, 3], dev: [0, 0, 1, 1, 1] };
  const S = 60;

  // ---------- geometria (fixa) ----------
  const G = (() => {
    const hexes = [], verts = [], edges = [], vk = {}, ek = {};
    for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) if (Math.abs(q + r) <= 2)
      hexes.push({ q, r, x: S * Math.sqrt(3) * (q + r / 2), y: S * 1.5 * r, v: [], e: [] });
    hexes.forEach((h, hi) => {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i - 90), x = h.x + S * Math.cos(a), y = h.y + S * Math.sin(a);
        const k = Math.round(x) + ',' + Math.round(y);
        if (!(k in vk)) { vk[k] = verts.length; verts.push({ x, y, h: [], e: [], n: [] }); }
        h.v.push(vk[k]); verts[vk[k]].h.push(hi);
      }
      for (let i = 0; i < 6; i++) {
        const a = h.v[i], b = h.v[(i + 1) % 6], k = Math.min(a, b) + '-' + Math.max(a, b);
        if (!(k in ek)) {
          ek[k] = edges.length; edges.push({ a, b, h: [] });
          verts[a].e.push(ek[k]); verts[b].e.push(ek[k]); verts[a].n.push(b); verts[b].n.push(a);
        }
        h.e.push(ek[k]); edges[ek[k]].h.push(hi);
      }
    });
    const ang = e => Math.atan2(verts[e.a].y + verts[e.b].y, verts[e.a].x + verts[e.b].x);
    const coast = edges.map((e, i) => i).filter(i => edges[i].h.length === 1).sort((a, b) => ang(edges[a]) - ang(edges[b]));
    const nb = hexes.map((h, i) => hexes.map((o, j) => j).filter(j => j !== i && h.v.filter(v => hexes[j].v.includes(v)).length === 2));
    return { hexes, verts, edges, coast, nb };
  })();

  const rnd = n => Math.floor(Math.random() * n);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const sum = a => a.reduce((x, y) => x + y, 0);
  const has = (p, c) => c.every((n, i) => p.res[i] >= n);
  const fail = m => { throw new Error(m); };
  const isInt = (n, max) => Number.isInteger(n) && n >= 0 && n < max;
  const isRes = a => Array.isArray(a) && a.length === 5 && a.every(n => Number.isInteger(n) && n >= 0 && n <= 19);

  function create(names, target = 10) {
    const land = shuffle([0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5]);
    let hexes;
    do {
      const nums = shuffle([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
      hexes = land.map(t => ({ t, n: t === 5 ? 0 : nums.pop() }));
    } while (hexes.some((h, i) => (h.n === 6 || h.n === 8) && G.nb[i].some(j => hexes[j].n === 6 || hexes[j].n === 8)));
    const kinds = shuffle([0, 1, 2, 3, 4, 5, 5, 5, 5]);
    const at = [0, 3, 6, 10, 13, 16, 20, 23, 26], off = rnd(30);
    const s = {
      target, hexes, ports: at.map((k, i) => ({ e: G.coast[(k + off) % 30], t: kinds[i] })),
      robber: hexes.findIndex(h => h.t === 5), bank: [19, 19, 19, 19, 19],
      deck: shuffle([...Array(14).fill('knight'), ...Array(5).fill('vp'), 'roads', 'roads', 'plenty', 'plenty', 'mono', 'mono']),
      players: names.map(name => ({ name, res: [0, 0, 0, 0, 0], dev: [], fresh: [], knights: 0, roads: [], setts: [], cities: [] })),
      turn: rnd(names.length), phase: 'setup', step: 'sett', setupN: 0, last: null, dice: null, rolled: false, played: false,
      free: 0, discard: {}, offer: null, lr: null, la: null, winner: null, log: [], seq: 0
    };
    say(s, `${names[s.turn]} começa.`);
    return s;
  }

  function say(s, t, to, alt) { s.log.push(to ? { t, to, alt } : { t }); if (s.log.length > 60) s.log.shift(); }
  const list = r => r.map((n, i) => n ? `${n} ${RES[i]}` : 0).filter(Boolean).join(', ') || 'nada';

  // ---------- consultas (funcionam também na visão filtrada) ----------
  const ownerV = (s, v) => s.players.findIndex(p => p.setts.includes(v) || p.cities.includes(v));
  const ownerE = (s, e) => s.players.findIndex(p => p.roads.includes(e));
  const farEnough = (s, v) => ownerV(s, v) < 0 && G.verts[v].n.every(n => ownerV(s, n) < 0);

  function legalSetts(s, p) {
    const P = s.players[p];
    if (P.setts.length >= 5) return [];
    return G.verts.map((_, i) => i).filter(v => farEnough(s, v) && (s.phase === 'setup' || G.verts[v].e.some(e => P.roads.includes(e))));
  }
  function legalRoads(s, p) {
    const P = s.players[p];
    if (P.roads.length >= 15) return [];
    if (s.phase === 'setup') return G.verts[s.last].e.filter(e => ownerE(s, e) < 0);
    const ok = v => { const o = ownerV(s, v); return o === p || (o < 0 && G.verts[v].e.some(e => P.roads.includes(e))); };
    return G.edges.map((_, i) => i).filter(e => ownerE(s, e) < 0 && (ok(G.edges[e].a) || ok(G.edges[e].b)));
  }
  const legalCities = (s, p) => s.players[p].cities.length >= 4 ? [] : s.players[p].setts.slice();
  function rates(s, p) {
    const r = [4, 4, 4, 4, 4], P = s.players[p];
    for (const o of s.ports) {
      const e = G.edges[o.e];
      if (![e.a, e.b].some(v => P.setts.includes(v) || P.cities.includes(v))) continue;
      if (o.t === 5) r.forEach((x, i) => r[i] = Math.min(x, 3)); else r[o.t] = 2;
    }
    return r;
  }
  function bankOk(s, p, give, want) {
    const r = rates(s, p);
    if (!sum(give) || !sum(want) || give.some((n, i) => n % r[i] || (n && want[i]))) return false;
    return sum(give.map((n, i) => n / r[i])) === sum(want) && want.every((n, i) => n <= s.bank[i]);
  }
  function victims(s, p, h) {
    return s.players.map((_, i) => i).filter(i => i !== p && (s.players[i].resN ?? sum(s.players[i].res)) > 0 &&
      G.hexes[h].v.some(v => ownerV(s, v) === i));
  }
  function roadLen(s, p) {
    const mine = new Set(s.players[p].roads); let best = 0;
    const walk = (v, used, n) => {
      if (n > best) best = n;
      const o = ownerV(s, v);
      if (n && o >= 0 && o !== p) return;
      for (const e of G.verts[v].e) if (mine.has(e) && !used.has(e)) {
        used.add(e); walk(G.edges[e].a === v ? G.edges[e].b : G.edges[e].a, used, n + 1); used.delete(e);
      }
    };
    new Set([...mine].flatMap(e => [G.edges[e].a, G.edges[e].b])).forEach(v => walk(v, new Set(), 0));
    return best;
  }
  function points(s, p, hidden = true) {
    const P = s.players[p];
    return P.setts.length + 2 * P.cities.length + (s.lr?.p === p ? 2 : 0) + (s.la?.p === p ? 2 : 0) +
      (hidden ? [...P.dev, ...P.fresh].filter(c => c === 'vp').length : 0);
  }

  // ---------- jogadas ----------
  function pay(s, P, c) { if (!has(P, c)) fail('Faltam recursos.'); c.forEach((n, i) => { P.res[i] -= n; s.bank[i] += n; }); }
  function updateRoad(s) {
    const L = s.players.map((_, i) => roadLen(s, i)), m = Math.max(...L), old = s.lr?.p;
    if (m < 5) s.lr = null;
    else if (old != null && L[old] === m) s.lr = { p: old, n: m };
    else { const t = L.map((n, i) => i).filter(i => L[i] === m); s.lr = t.length === 1 ? { p: t[0], n: m } : null; }
    if (s.lr && s.lr.p !== old) say(s, `${s.players[s.lr.p].name} tem a maior estrada (+2).`);
  }
  function produce(s, n) {
    const want = s.players.map(() => [0, 0, 0, 0, 0]);
    s.hexes.forEach((h, i) => {
      if (h.n !== n || i === s.robber) return;
      G.hexes[i].v.forEach(v => { const o = ownerV(s, v); if (o >= 0) want[o][h.t] += s.players[o].cities.includes(v) ? 2 : 1; });
    });
    for (let r = 0; r < 5; r++) {
      const tot = sum(want.map(w => w[r]));
      if (tot > s.bank[r]) { const who = want.filter(w => w[r]); if (who.length === 1) who[0][r] = s.bank[r]; else want.forEach(w => w[r] = 0); }
    }
    want.forEach((w, i) => { w.forEach((k, r) => { s.players[i].res[r] += k; s.bank[r] -= k; }); if (sum(w)) say(s, `${s.players[i].name} recebeu ${list(w)}.`); });
    if (!want.some(sum)) say(s, 'Ninguém produziu.');
  }
  function useDev(s, P, c) {
    if (s.phase !== 'main' && s.phase !== 'roll') fail('Agora não.');
    if (s.free) fail('Termine as estradas grátis.');
    if (s.played) fail('Só uma carta por turno.');
    const i = P.dev.indexOf(c); if (i < 0) fail('Você não tem essa carta pronta.');
    P.dev.splice(i, 1); s.played = true; s.offer = null;
  }

  function apply(state, p, a) {
    const s = JSON.parse(JSON.stringify(state));
    const P = s.players[p];
    if (!P || !a || typeof a.t !== 'string') fail('Jogada inválida.');
    if (s.phase === 'over') fail('A partida acabou.');
    const N = P.name;

    if (a.t === 'discard') {
      const need = s.discard[p];
      if (s.phase !== 'discard' || !need) fail('Você não precisa descartar.');
      if (!isRes(a.res) || sum(a.res) !== need) fail(`Descarte ${need} cartas.`);
      pay(s, P, a.res); delete s.discard[p];
      say(s, `${N} descartou ${list(a.res)}.`);
      if (!Object.keys(s.discard).length) s.phase = 'robber';
    } else if (a.t === 'accept' || a.t === 'decline') {
      const o = s.offer;
      if (!o || p === s.turn || o.no.includes(p)) fail('Essa proposta não vale mais.');
      if (a.t === 'decline') {
        o.no.push(p); say(s, `${N} recusou a troca.`);
        if (o.no.length === s.players.length - 1) s.offer = null;
      } else {
        const T = s.players[s.turn];
        if (!has(P, o.want)) fail('Você não tem esses recursos.');
        if (!has(T, o.give)) fail('A proposta não vale mais.');
        for (let i = 0; i < 5; i++) { T.res[i] += o.want[i] - o.give[i]; P.res[i] += o.give[i] - o.want[i]; }
        say(s, `${T.name} deu ${list(o.give)} a ${N} por ${list(o.want)}.`); s.offer = null;
      }
    } else {
      if (p !== s.turn) fail('Não é a sua vez.');
      const main = () => { if (s.phase !== 'main') fail(s.phase === 'roll' ? 'Role os dados primeiro.' : 'Agora não.'); if (s.free) fail('Termine as estradas grátis.'); };
      switch (a.t) {
        case 'sett': {
          if (s.phase === 'setup') { if (s.step !== 'sett') fail('Agora coloque a estrada.'); } else main();
          if (!legalSetts(s, p).includes(a.v)) fail('Não dá para construir aí.');
          if (s.phase !== 'setup') pay(s, P, COST.sett);
          P.setts.push(a.v);
          if (s.phase === 'setup') {
            s.last = a.v; s.step = 'road';
            if (s.setupN >= s.players.length) {
              const g = [0, 0, 0, 0, 0];
              G.verts[a.v].h.forEach(h => { const t = s.hexes[h].t; if (t < 5) { g[t]++; P.res[t]++; s.bank[t]--; } });
              say(s, `${N} começa com ${list(g)}.`);
            } else say(s, `${N} fundou uma aldeia.`);
          } else { say(s, `${N} construiu uma aldeia.`); updateRoad(s); }
          break;
        }
        case 'road': {
          if (s.phase === 'setup') { if (s.step !== 'road') fail('Coloque a aldeia primeiro.'); } else if (!s.free) main();
          if (!legalRoads(s, p).includes(a.e)) fail('A estrada não pode ficar aí.');
          if (s.phase === 'setup') {
            P.roads.push(a.e); s.setupN++; s.step = 'sett'; s.last = null;
            const n = s.players.length;
            if (s.setupN === 2 * n) { s.phase = 'roll'; say(s, `Tudo pronto. Vez de ${N}.`); }
            else if (s.setupN < n) s.turn = (s.turn + 1) % n;
            else if (s.setupN > n) s.turn = (s.turn + n - 1) % n;
          } else {
            const free = s.free > 0;
            if (free) s.free--; else pay(s, P, COST.road);
            P.roads.push(a.e); say(s, `${N} construiu uma estrada.`); updateRoad(s);
            if (s.free && !legalRoads(s, p).length) s.free = 0;
          }
          break;
        }
        case 'city':
          main(); if (!legalCities(s, p).includes(a.v)) fail('Escolha uma aldeia sua.');
          pay(s, P, COST.city); P.setts.splice(P.setts.indexOf(a.v), 1); P.cities.push(a.v);
          say(s, `${N} ergueu uma cidade.`); break;
        case 'roll': {
          if (s.phase !== 'roll') fail('Agora não.'); if (s.free) fail('Termine as estradas grátis.');
          s.dice = [1 + rnd(6), 1 + rnd(6)]; s.rolled = true;
          const n = s.dice[0] + s.dice[1]; say(s, `${N} tirou ${n}.`);
          if (n === 7) {
            s.players.forEach((q, i) => { const c = sum(q.res); if (c > 7) s.discard[i] = Math.floor(c / 2); });
            s.phase = Object.keys(s.discard).length ? 'discard' : 'robber';
          } else { produce(s, n); s.phase = 'main'; }
          break;
        }
        case 'robber': {
          if (s.phase !== 'robber') fail('Agora não.');
          if (!isInt(a.h, 19) || a.h === s.robber) fail('Escolha outro terreno.');
          const vs = victims(s, p, a.h);
          if (vs.length && !vs.includes(a.victim)) fail('Escolha de quem roubar.');
          s.robber = a.h; say(s, `${N} moveu o ladrão.`);
          if (vs.length) {
            const V = s.players[a.victim], bag = V.res.flatMap((n, i) => Array(n).fill(i)), r = bag[rnd(bag.length)];
            V.res[r]--; P.res[r]++;
            say(s, `${N} roubou 1 ${RES[r]} de ${V.name}.`, [p, a.victim], `${N} roubou uma carta de ${V.name}.`);
          }
          s.phase = s.rolled ? 'main' : 'roll'; break;
        }
        case 'buy': {
          main(); if (!s.deck.length) fail('As cartas acabaram.');
          pay(s, P, COST.dev); P.fresh.push(s.deck.pop()); say(s, `${N} comprou uma carta.`); break;
        }
        case 'knight':
          useDev(s, P, 'knight'); P.knights++; s.phase = 'robber'; say(s, `${N} usou um cavaleiro.`);
          if (P.knights >= 3 && s.la?.p !== p && P.knights > (s.la?.n || 0)) { s.la = { p, n: P.knights }; say(s, `${N} tem o maior exército (+2).`); }
          else if (s.la?.p === p) s.la.n = P.knights;
          break;
        case 'roads':
          if (!legalRoads(s, p).length) fail('Não há onde construir estradas.');
          useDev(s, P, 'roads'); s.free = Math.min(2, 15 - P.roads.length); say(s, `${N} vai construir 2 estradas grátis.`); break;
        case 'plenty': {
          if (!isInt(a.a, 5) || !isInt(a.b, 5)) fail('Escolha dois recursos.');
          const g = [0, 0, 0, 0, 0]; g[a.a]++; g[a.b]++;
          if (g.some((n, i) => n > s.bank[i])) fail('O banco não tem esses recursos.');
          useDev(s, P, 'plenty'); g.forEach((n, i) => { P.res[i] += n; s.bank[i] -= n; }); say(s, `${N} pegou ${list(g)} do banco.`); break;
        }
        case 'mono': {
          if (!isInt(a.r, 5)) fail('Escolha um recurso.');
          useDev(s, P, 'mono'); let n = 0;
          s.players.forEach((q, i) => { if (i !== p) { n += q.res[a.r]; q.res[a.r] = 0; } });
          P.res[a.r] += n; say(s, `${N} usou monopólio e tomou ${n} ${RES[a.r]}.`); break;
        }
        case 'bank':
          main(); if (!isRes(a.give) || !isRes(a.want) || !bankOk(s, p, a.give, a.want)) fail('Essa troca não fecha com o banco.');
          pay(s, P, a.give); a.want.forEach((n, i) => { P.res[i] += n; s.bank[i] -= n; });
          s.offer = null; say(s, `${N} trocou ${list(a.give)} por ${list(a.want)} com o banco.`); break;
        case 'offer':
          main(); if (!isRes(a.give) || !isRes(a.want) || !sum(a.give) || !sum(a.want)) fail('Escolha o que dar e o que receber.');
          if (a.give.some((n, i) => n && a.want[i])) fail('Não troque um recurso por ele mesmo.');
          if (!has(P, a.give)) fail('Você não tem esses recursos.');
          s.offer = { give: a.give, want: a.want, no: [] }; say(s, `${N} oferece ${list(a.give)} por ${list(a.want)}.`); break;
        case 'cancel': s.offer = null; break;
        case 'end':
          main(); s.offer = null; P.dev.push(...P.fresh); P.fresh = [];
          s.turn = (s.turn + 1) % s.players.length; s.phase = 'roll'; s.rolled = s.played = false; s.dice = null;
          say(s, `Vez de ${s.players[s.turn].name}.`); break;
        default: fail('Jogada inválida.');
      }
      // proposta cai se quem propôs gastou o que ofereceu
      if (s.offer && !has(P, s.offer.give)) s.offer = null;
    }
    if (s.phase !== 'setup' && points(s, s.turn) >= s.target) {
      s.winner = s.turn; s.phase = 'over'; s.offer = null; say(s, `${s.players[s.turn].name} venceu!`);
    }
    s.seq++;
    return s;
  }

  // O que o jogador "me" pode ver.
  function view(s, me) {
    const v = JSON.parse(JSON.stringify(s)), over = s.phase === 'over';
    v.me = me; v.deckN = s.deck.length; delete v.deck;
    v.players.forEach((q, i) => {
      q.resN = sum(q.res); q.devN = q.dev.length + q.fresh.length; q.pts = points(s, i, i === me || over); q.len = roadLen(s, i);
      if (i !== me) { delete q.res; delete q.dev; delete q.fresh; }
    });
    v.log = s.log.map(l => l.to && !l.to.includes(me) ? l.alt : l.t);
    return v;
  }
  return { RES, COST, S, G, create, apply, view, legalSetts, legalRoads, legalCities, rates, bankOk, victims, points, roadLen, has, sum };
})();
if (typeof module !== 'undefined') module.exports = Engine;
