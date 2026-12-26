const E = require('./engine.js'), assert = require('assert');
const pick = a => a[Math.floor(Math.random() * a.length)];
assert.equal(E.G.hexes.length, 19); assert.equal(E.G.verts.length, 54); assert.equal(E.G.edges.length, 72); assert.equal(E.G.coast.length, 30);
let turnsAll = [], wins = 0, seen = {};
for (let g = 0; g < 300; g++) {
  const n = 2 + g % 3; let s = E.create(['A', 'B', 'C', 'D'].slice(0, n)), k = 0, turns = 0;
  const pv = new Set(s.ports.flatMap(o => [E.G.edges[o.e].a, E.G.edges[o.e].b])); assert.equal(pv.size, 18);
  const act = (p, a) => { seen[a.t] = (seen[a.t] || 0) + 1; s = E.apply(s, p, a); };
  while (s.phase !== 'over' && k++ < 6000) {
    for (let r = 0; r < 5; r++) assert.equal(s.bank[r] + E.sum(s.players.map(p => p.res[r])), 19);
    assert(s.players.every(p => p.res.every(x => x >= 0)));
    E.view(s, 0);
    const p = s.turn, P = s.players[p];
    if (s.phase === 'setup') { s.step === 'sett' ? act(p, { t: 'sett', v: pick(E.legalSetts(s, p)) }) : act(p, { t: 'road', e: pick(E.legalRoads(s, p)) }); continue; }
    if (s.phase === 'discard') { const q = +Object.keys(s.discard)[0], c = [0, 0, 0, 0, 0], h = s.players[q].res.slice(); for (let i = 0; i < s.discard[q]; i++) { const r = pick([0, 1, 2, 3, 4].filter(r => h[r])); h[r]--; c[r]++; } act(q, { t: 'discard', res: c }); continue; }
    if (s.phase === 'robber') { const h = pick([...Array(19).keys()].filter(h => h !== s.robber)); act(p, { t: 'robber', h, victim: pick(E.victims(s, p, h)) }); continue; }
    if (s.free) { act(p, { t: 'road', e: pick(E.legalRoads(s, p)) }); continue; }
    if (!s.played) { const c = P.dev.find(c => c !== 'vp' && (c !== 'roads' || E.legalRoads(s, p).length)); if (c) { try { act(p, { t: c, a: 0, b: 1, r: 2 }); continue; } catch (e) { assert(/banco/.test(e.message)); } } }
    if (s.phase === 'roll') { act(p, { t: 'roll' }); continue; }
    if (E.has(P, E.COST.city) && E.legalCities(s, p).length) { act(p, { t: 'city', v: E.legalCities(s, p)[0] }); continue; }
    if (E.has(P, E.COST.sett) && E.legalSetts(s, p).length) { act(p, { t: 'sett', v: pick(E.legalSetts(s, p)) }); continue; }
    if (E.has(P, E.COST.dev) && s.deck.length) { act(p, { t: 'buy' }); continue; }
    if (E.has(P, E.COST.road) && E.legalRoads(s, p).length && !E.legalSetts(s, p).length) { act(p, { t: 'road', e: pick(E.legalRoads(s, p)) }); continue; }
    const rt = E.rates(s, p), hi = P.res.findIndex((x, i) => x > rt[i]), lo = P.res.indexOf(0);
    if (hi >= 0 && lo >= 0 && s.bank[lo]) { const a = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0]; a[hi] = rt[hi]; b[lo] = 1; act(p, { t: 'bank', give: a, want: b }); continue; }
    if (Math.random() < .3 && P.res.some(Boolean)) { const a = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0], i = P.res.findIndex(Boolean); a[i] = 1; b[(i + 1) % 5] = 1; act(p, { t: 'offer', give: a, want: b }); const q = (p + 1) % n; act(q, { t: E.has(s.players[q], b) ? 'accept' : 'decline' }); if (s.offer) act(p, { t: 'cancel' }); }
    act(p, { t: 'end' }); turns++;
  }
  if (s.phase === 'over') { wins++; turnsAll.push(turns); assert(E.points(s, s.winner) >= 10); }
}
// jogadas ilegais
let s = E.create(['A', 'B']); const o = 1 - s.turn;
for (const [p, a] of [[o, { t: 'sett', v: 0 }], [s.turn, { t: 'roll' }], [s.turn, { t: 'sett', v: 999 }], [s.turn, { t: 'sett', v: '0' }], [s.turn, null], [s.turn, { t: 'bank', give: [-4, 0, 0, 0, 0], want: [0, 1, 0, 0, 0] }]]) assert.throws(() => E.apply(s, p, a));
// maior estrada: linha de 5 e corte por aldeia rival
s.phase = 'main'; const h = E.G.hexes[9]; s.players[0].roads = h.e.slice(0, 5); assert.equal(E.roadLen(s, 0), 5);
s.players[0].roads = h.e.slice(); assert.equal(E.roadLen(s, 0), 6);
s.players[0].roads = h.e.slice(0, 5); s.players[1].setts = [h.v[2]]; assert.equal(E.roadLen(s, 0), 3);
// segredo: a visão não vaza cartas
const v = E.view(s, 0); assert(!v.deck && !v.players[1].res && !v.players[1].dev);
console.log('ok', wins + '/300 partidas concluídas; turnos médios', Math.round(E.sum(turnsAll) / wins), seen);
