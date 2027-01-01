/**
 * Makes the models smaller for the network: about a fifth of what Blender exports, looking the same.
 *
 *   npm run models                           every model in public/models that isn't compressed yet
 *   npm run models -- public/models/x.glb    only this one
 *
 * Run it after every export (tools/blender/*.py writes plain files). It writes
 * EXT_meshopt_compression, which the game and tools/viewer decode with three's MeshoptDecoder.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer';

const DIR = new URL('../../public/models/', import.meta.url).pathname;
const EXT = 'EXT_meshopt_compression';
/** Bits kept: positions are off by less than 0.2 mm, rotations by less than 0.03°. */
const POSITION_BITS = 14;
const NORMAL_BITS = 8;
const COLOR_BITS = 12;
const TRACK_BITS = 15;
const ROTATION_BITS = 13;

const BYTE = 5120;
const UBYTE = 5121;
const SHORT = 5122;
const USHORT = 5123;
const FLOAT = 5126;
const ARRAYS = { [UBYTE]: Uint8Array, [USHORT]: Uint16Array, [FLOAT]: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

function readGlb(file) {
  const data = readFileSync(file);
  if (data.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${file} is not a GLB file`);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.toString('utf8', 20, 20 + jsonLength));
  const start = 20 + jsonLength + 8;
  return { json, bin: data.subarray(start, start + data.readUInt32LE(20 + jsonLength)), size: data.length };
}

function writeGlb(file, json, bin) {
  const pad = (b, fill) => Buffer.concat([b, Buffer.alloc(-b.length & 3, fill)]);
  const chunk = (type, b) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(b.length, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, b]);
  };
  const body = Buffer.concat([chunk('JSON', pad(Buffer.from(JSON.stringify(json)), ' ')), chunk('BIN\0', pad(bin, 0))]);
  const head = Buffer.alloc(12);
  head.write('glTF', 0, 'latin1');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(body.length + 12, 8);
  writeFileSync(file, Buffer.concat([head, body]));
}

/** Collects accessors of one kind into a single buffer view: far less JSON, and it packs better. */
class Stream {
  parts = [];
  count = 0;

  constructor(stride, mode, filter = 'NONE', target = undefined) {
    Object.assign(this, { stride, mode, filter, target });
  }

  /** `data` is `count` elements of `stride` bytes, filtered already. Returns the offset it starts at. */
  add(data, count) {
    if (data.byteLength !== count * this.stride) throw new Error('Wrong length for a stream');
    const offset = this.count * this.stride;
    this.parts.push(data);
    this.count += count;
    return offset;
  }
}

/** Eight bits for each of the four weights, adding up to exactly 255. */
function packWeights(weights, count) {
  const out = new Uint8Array(count * 4);
  for (let v = 0; v < count; v++) {
    const w = [...weights.subarray(v * 4, v * 4 + 4)];
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    const q = w.map((x) => Math.round((x / sum) * 255));
    q[q.indexOf(Math.max(...q))] += 255 - q.reduce((a, b) => a + b, 0);
    out.set(q, v * 4);
  }
  return out;
}

function compress(file) {
  const { json, bin, size } = readGlb(file);
  if (json.extensionsUsed?.includes(EXT)) return { before: size, after: size };
  const read = (index) => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const n = SIZES[a.type];
    const Array_ = ARRAYS[a.componentType];
    if (!Array_ || !n || a.sparse || view.byteStride) throw new Error(`${basename(file)}: accessor ${index} is stored in a way this tool doesn't know`);
    const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    // Copied, since it may not be aligned.
    return { data: new Array_(new Uint8Array(bin.subarray(from, from + a.count * n * Array_.BYTES_PER_ELEMENT)).buffer), count: a.count, n };
  };

  const VERTICES = 34962;
  const streams = {
    position: new Stream(12, 'ATTRIBUTES', 'EXPONENTIAL', VERTICES),
    normal: new Stream(4, 'ATTRIBUTES', 'OCTAHEDRAL', VERTICES),
    color: new Stream(8, 'ATTRIBUTES', 'NONE', VERTICES),
    joints: new Stream(4, 'ATTRIBUTES', 'NONE', VERTICES),
    weights: new Stream(4, 'ATTRIBUTES', 'NONE', VERTICES),
    index: new Stream(2, 'TRIANGLES', 'NONE', 34963),
    matrix: new Stream(64, 'ATTRIBUTES'),
    time: new Stream(4, 'ATTRIBUTES'),
    vector: new Stream(12, 'ATTRIBUTES', 'EXPONENTIAL'),
    rotation: new Stream(8, 'ATTRIBUTES', 'QUATERNION'),
  };
  const accessors = [];
  const put = (stream, data, count, accessor) => {
    accessors.push({ view: stream, byteOffset: stream.add(data, count), count, ...accessor });
    return accessors.length - 1;
  };

  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      if ((prim.mode ?? 4) !== 4 || prim.targets || prim.indices === undefined) throw new Error(`${basename(file)}: only plain indexed triangles are supported`);
      // An order the GPU likes and that packs well. Vertices move along; the triangles stay the same.
      const indices = Uint32Array.from(read(prim.indices).data);
      const [remap, used] = MeshoptEncoder.reorderMesh(indices, true, true);
      const moved = ({ data, count, n }) => {
        const out = new data.constructor(used * n);
        for (let v = 0; v < count; v++) if (remap[v] !== 0xffffffff) out.set(data.subarray(v * n, v * n + n), remap[v] * n);
        return out;
      };
      const attributes = {};
      const source = Object.fromEntries(Object.entries(prim.attributes).map(([name, i]) => [name, moved(read(i))]));
      for (const [name, data] of Object.entries(source)) {
        if (name === 'POSITION') {
          const min = [Infinity, Infinity, Infinity];
          const max = [-Infinity, -Infinity, -Infinity];
          data.forEach((x, i) => {
            min[i % 3] = Math.min(min[i % 3], x);
            max[i % 3] = Math.max(max[i % 3], x);
          });
          attributes[name] = put(streams.position, MeshoptEncoder.encodeFilterExp(data, used, 12, POSITION_BITS, 'SharedVector'), used, { componentType: FLOAT, type: 'VEC3', min, max });
        } else if (name === 'NORMAL') {
          const padded = new Float32Array(used * 4);
          for (let v = 0; v < used; v++) padded.set(data.subarray(v * 3, v * 3 + 3), v * 4);
          attributes[name] = put(streams.normal, MeshoptEncoder.encodeFilterOct(padded, used, 4, NORMAL_BITS), used, { componentType: BYTE, normalized: true, type: 'VEC3' });
        } else if (name === 'COLOR_0') {
          const steps = (1 << COLOR_BITS) - 1;
          // Rounded to fewer steps, then spread over all 16 bits again so white stays white.
          const rounded = data.map((x) => {
            const q = Math.round((x / 65535) * steps);
            return (q << (16 - COLOR_BITS)) | (q >> (2 * COLOR_BITS - 16));
          });
          attributes[name] = put(streams.color, bytes(rounded), used, { componentType: USHORT, normalized: true, type: 'VEC4' });
        } else if (name === 'JOINTS_0') {
          // A joint without weight does nothing: 0 packs best.
          const weights = packWeights(source.WEIGHTS_0, used);
          attributes[name] = put(streams.joints, data.map((j, i) => (weights[i] ? j : 0)), used, { componentType: UBYTE, type: 'VEC4' });
        } else if (name === 'WEIGHTS_0') {
          attributes[name] = put(streams.weights, packWeights(data, used), used, { componentType: UBYTE, normalized: true, type: 'VEC4' });
        } else throw new Error(`${basename(file)}: unknown vertex attribute ${name}`);
      }
      prim.attributes = attributes;
      prim.indices = put(streams.index, bytes(Uint16Array.from(indices)), indices.length, { componentType: USHORT, type: 'SCALAR' });
    }
  }

  for (const skin of json.skins ?? []) {
    const { data, count } = read(skin.inverseBindMatrices);
    skin.inverseBindMatrices = put(streams.matrix, bytes(data), count, { componentType: FLOAT, type: 'MAT4' });
  }

  for (const { channels, samplers } of json.animations ?? []) {
    const times = new Map();
    for (const channel of channels) {
      const sampler = samplers[channel.sampler];
      if (!times.has(sampler.input)) {
        const { data, count } = read(sampler.input);
        times.set(sampler.input, put(streams.time, bytes(data), count, { componentType: FLOAT, type: 'SCALAR', min: [data[0]], max: [data[count - 1]] }));
      }
      const { data, count } = read(sampler.output);
      if (channel.target.path === 'rotation') sampler.packed = put(streams.rotation, MeshoptEncoder.encodeFilterQuat(data, count, 8, ROTATION_BITS), count, { componentType: SHORT, normalized: true, type: 'VEC4' });
      else sampler.packed = put(streams.vector, MeshoptEncoder.encodeFilterExp(data, count, 12, TRACK_BITS, 'SharedVector'), count, { componentType: FLOAT, type: 'VEC3' });
    }
    for (const sampler of samplers) {
      if (sampler.packed === undefined) throw new Error(`${basename(file)}: a sampler nothing uses`);
      Object.assign(sampler, { input: times.get(sampler.input), output: sampler.packed });
      delete sampler.packed;
    }
  }

  const chunks = [];
  let packed = 0;
  let unpacked = 0;
  const views = [];
  for (const stream of Object.values(streams)) {
    if (!stream.count) continue;
    const { stride: byteStride, mode, filter, count, target } = stream;
    const data = MeshoptEncoder.encodeGltfBuffer(Buffer.concat(stream.parts), count, byteStride, mode);
    stream.index = views.length;
    views.push({
      buffer: 1,
      byteOffset: unpacked,
      byteLength: count * byteStride,
      ...(target ? { target } : {}),
      ...(target === VERTICES ? { byteStride } : {}),
      extensions: { [EXT]: { buffer: 0, byteOffset: packed, byteLength: data.length, byteStride, mode, count, ...(filter === 'NONE' ? {} : { filter }) } },
    });
    chunks.push(data, new Uint8Array(-data.length & 3));
    packed += data.length + (-data.length & 3);
    unpacked += count * byteStride + (-(count * byteStride) & 3);
  }
  json.bufferViews = views;
  json.accessors = accessors.map(({ view, byteOffset, ...rest }) => ({ bufferView: view.index, ...(byteOffset ? { byteOffset } : {}), ...rest }));
  // The second buffer only says how big it all gets; it isn't in the file.
  json.buffers = [{ byteLength: packed }, { byteLength: unpacked, extensions: { [EXT]: { fallback: true } } }];
  for (const list of ['extensionsUsed', 'extensionsRequired']) json[list] = [...new Set([...(json[list] ?? []), EXT, 'KHR_mesh_quantization'])];
  writeGlb(file, json, Buffer.concat(chunks));
  return { before: size, after: readFileSync(file).length };
}

await MeshoptEncoder.ready;
const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith('.glb')).map((f) => join(DIR, f));
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;
for (const file of files) {
  const { before, after } = compress(file);
  console.log(`${basename(file)}: ${before === after ? `${mb(after)}, compressed already` : `${mb(before)} -> ${mb(after)}`}`);
}
