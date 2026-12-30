// Static scenery in 64 m tiles: a light version of everything, sewn into one mesh per material, and a detailed one near the driver that is built on demand.
import * as THREE from 'three';
import { Kit } from './kit.js';
import { TILE } from './ground.js';
import { Piece, Quilt, patch } from './quilt.js';

const plain = (k, name) => { const geo = k.geometry(); if (geo && name === 'print') for (const a of ['paint', 'rise']) geo.deleteAttribute(a); return geo; };

export class Scenery {
  constructor(scene, mats, { low = false, reach = low ? 62 : 118 } = {}) { this.scene = scene; this.mats = mats; this.reach = reach; this.tiles = new Map(); this.makers = []; this.queue = null; this.depth = { kit: mats.solid, leaf: mats.leafShadow }; this.kits = this.#kits(1 << 15); }
  #kits(n) { const k = new Kit(n); k.wire = new Kit(1024); k.print = new Kit(256); k.leaf = new Kit(n >> 2); return k; }
  #each(k) { return [['kit', k], ['wire', k.wire], ['print', k.print], ['leaf', k.leaf]]; }
  tile(x, z) { const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = i + ',' + j; let t = this.tiles.get(k); if (!t) this.tiles.set(k, t = { i, j, x: (i + .5) * TILE, z: (j + .5) * TILE, items: [], far: [], near: null }); return t; }
  // make(kit, item, near) draws one item. Items carry x and z.
  add(make, items) { for (const it of items) this.tile(it.x, it.z).items.push([make, it]); }
  // The light version of the whole town.
  far() {
    const K = this.#kits(1 << 21), list = {}, { mats } = this, depth = this.depth; for (const t of this.tiles.values()) { const from = this.#each(K).map(([, k]) => [k.n, k.m]); for (const [make, it] of t.items) make(K, it, false); this.#each(K).forEach(([name, k], i) => { const [n, m] = from[i]; if (k.m === m) return; const p = patch(k.pos, n, k.n, m, k.m - m); t.far.push(p); (list[name] ||= []).push(p); }); }
    this.quilts = {}; for (const [name, k] of this.#each(K)) if (list[name]) { const g = plain(k, name); this.scene.add(this.quilts[name] = new Quilt(g, list[name], mats[name], { depth: depth[name] })); }
  }
  #sew(kits) { const g = new THREE.Group(); for (const [name, k] of this.#each(kits)) { const geo = plain(k, name); k.clear(); if (!geo) continue; const mesh = new Piece(geo, this.mats[name], this.depth[name]); mesh.matrixAutoUpdate = false; g.add(mesh); } return g; }
  #show(t, near) { t.near = near; this.scene.add(near); for (const p of t.far) p.shown = false; }
  #near(t) { for (const [make, it] of t.items) make(this.kits, it, true); this.#show(t, this.#sew(this.kits)); }
  #drop(t) { this.scene.remove(t.near); t.near.traverse((o) => o.geometry?.dispose()); t.near = null; for (const p of t.far) p.shown = true; }
  #gap(t, x, z) { const h = TILE / 2; return Math.hypot(Math.max(0, Math.abs(x - t.x) - h), Math.max(0, Math.abs(z - t.z) - h)); }
  // Build everything in reach at once.
  settle(x, z) { if (this.queue) { for (const [, k] of this.#each(this.kits)) k.clear(); this.queue = null; } for (const t of this.tiles.values()) { const g = this.#gap(t, x, z); if (g < this.reach) { if (!t.near) this.#near(t); } else if (t.near && g > this.reach + 24) this.#drop(t); } }
  // Per frame: spend a little time on the nearest missing tile.
  update(x, z, budget = 2.2) {
    if (!this.queue) { let best = null, d = this.reach; for (const t of this.tiles.values()) { const g = this.#gap(t, x, z); if (t.near) { if (g > this.reach + 24) this.#drop(t); continue; } if (g < d && t.items.length) { d = g; best = t; } } if (best) this.queue = { t: best, i: 0 }; else return; }
    const q = this.queue, end = performance.now() + budget; while (q.i < q.t.items.length && performance.now() < end) { const [make, it] = q.t.items[q.i++]; make(this.kits, it, true); }
    if (q.i >= q.t.items.length) { this.#show(q.t, this.#sew(this.kits)); this.queue = null; }
  }
}
