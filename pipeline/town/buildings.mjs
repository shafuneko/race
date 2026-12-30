// PLATEAU building tiles (b3dm, Draco) -> footprints with height, storeys and use.
//   node buildings.mjs <cache-dir>
// LOD1 solids are extruded footprints: the ring is the outline of the faces that point down.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const cache = process.argv[2];
const lib = path.join(import.meta.dirname, '../../node_modules/three/examples/jsm/libs/draco/draco_decoder.js');
const require = createRequire(import.meta.url);
const draco = await new Promise(done => {
  // The library folder is marked as ESM, so evaluate the CommonJS wrapper by hand.
  const module = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', fs.readFileSync(lib, 'utf8'))(module, module.exports, require, path.dirname(lib), lib);
  const ready = module.exports({ onModuleLoaded: m => done({ m }) });
  ready?.then?.(m => done({ m }));
}).then(x => x.m);

const A = 6378137, F = 1 / 298.257222101, E2 = F * (2 - F);
function geodetic(x, y, z) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2)), n = 0;
  for (let i = 0; i < 6; i++) { n = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2); lat = Math.atan2(z + E2 * n * Math.sin(lat), p); }
  return [Math.atan2(y, x) * 180 / Math.PI, lat * 180 / Math.PI, p / Math.cos(lat) - n];
}

function decode(bytes) {
  const buffer = new draco.DecoderBuffer(); buffer.Init(new Int8Array(bytes), bytes.length);
  const decoder = new draco.Decoder(), mesh = new draco.Mesh();
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  if (!status.ok()) throw new Error(status.error_msg());
  const read = (id, size) => {
    const attribute = decoder.GetAttributeByUniqueId(mesh, id), out = new Float32Array(mesh.num_points() * size), values = new draco.DracoFloat32Array();
    decoder.GetAttributeFloatForAllPoints(mesh, attribute, values);
    for (let i = 0; i < out.length; i++) out[i] = values.GetValue(i);
    draco.destroy(values); return out;
  };
  const position = read(0, 3), batch = read(2, 1), index = new Uint32Array(mesh.num_faces() * 3), face = new draco.DracoInt32Array();
  for (let i = 0; i < mesh.num_faces(); i++) { decoder.GetFaceFromMesh(mesh, i, face); for (let k = 0; k < 3; k++) index[i * 3 + k] = face.GetValue(k); }
  for (const x of [face, mesh, decoder, buffer]) draco.destroy(x);
  return { position, batch, index };
}

// Cancel shared edges, then walk what is left into closed rings.
function outline(triangles) {
  const edges = new Map(), key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  for (const t of triangles) for (let k = 0; k < 3; k++) {
    const a = t[k], b = t[(k + 1) % 3], ka = key(a), kb = key(b);
    if (ka === kb) continue;
    if (!edges.delete(kb + '|' + ka)) edges.set(ka + '|' + kb, [ka, kb, a]);
  }
  const next = new Map(); for (const [a, b, p] of edges.values()) { if (!next.has(a)) next.set(a, []); next.get(a).push([b, p]); }
  const rings = [];
  while (next.size) {
    const start = next.keys().next().value, ring = []; let at = start;
    for (let guard = 0; guard < 4000; guard++) {
      const out = next.get(at); if (!out) break;
      const [to, p] = out.pop(); if (!out.length) next.delete(at);
      ring.push([p[0], p[1]]); at = to; if (at === start) break;
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

const buildings = new Map();
for (const file of fs.readdirSync(path.join(cache, 'bldg')).filter(f => f.endsWith('.b3dm'))) {
  const b = fs.readFileSync(path.join(cache, 'bldg', file)), u = i => b.readUInt32LE(i);
  const [fj, fb, bj, bb] = [u(12), u(16), u(20), u(24)], table = 28 + fj + fb, glb = table + bj + bb;
  const props = JSON.parse(b.subarray(table, table + bj).toString('utf8')), jsonLength = u(glb + 12);
  const gltf = JSON.parse(b.subarray(glb + 20, glb + 20 + jsonLength).toString('utf8')), bin = glb + 20 + jsonLength + 8;
  const [cx, cy, cz] = gltf.extensions.CESIUM_RTC.center, ext = gltf.meshes[0].primitives[0].extensions.KHR_draco_mesh_compression;
  const view = gltf.bufferViews[ext.bufferView], { position, batch, index } = decode(b.subarray(bin + (view.byteOffset || 0), bin + (view.byteOffset || 0) + view.byteLength));
  const faces = new Map();
  for (let i = 0; i < index.length; i += 3) {
    // glTF is y-up; tiles are z-up in ECEF
    const t = [0, 1, 2].map(k => { const j = index[i + k] * 3; return geodetic(position[j] + cx, -position[j + 2] + cy, position[j + 1] + cz); });
    const id = batch[index[i]]; if (!faces.has(id)) faces.set(id, []); faces.get(id).push(t);
  }
  for (const [id, triangles] of faces) {
    const gml = props.gml_id[id]; if (buildings.has(gml)) continue;
    const heights = triangles.flat().map(p => p[2]), lo = Math.min(...heights), hi = Math.max(...heights);
    const floor = triangles.filter(t => t.every(p => p[2] - lo < 0.05)), rings = outline(floor);
    if (!rings.length) continue;
    const get = name => props[name]?.[id] ?? null;
    buildings.set(gml, {
      id: gml, rings, base: lo, height: +(hi - lo).toFixed(2), measured: get('bldg:measuredHeight'), storeys: get('bldg:storeysAboveGround'),
      use: get('bldg:usage'), structure: get('uro:BuildingDetailAttribute_uro:fireproofStructureType'), land: get('uro:BuildingDetailAttribute_uro:landUseType'),
      cls: get('bldg:class'), zone: get('uro:BuildingDetailAttribute_uro:districtsAndZonesType'),
    });
  }
}
const out = [...buildings.values()];
fs.writeFileSync(path.join(cache, 'buildings.json'), JSON.stringify(out));
console.log(out.length, 'buildings', 'vertices', out.reduce((n, b) => n + b.rings.reduce((m, r) => m + r.length, 0), 0), 'with holes', out.filter(b => b.rings.length > 1).length);
