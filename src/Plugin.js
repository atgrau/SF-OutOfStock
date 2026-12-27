// Minimal Starfield plugin, BA2 and string table access.
const fs = require('fs'), zlib = require('zlib');

function subrecords(b) {
  const out = [];
  let p = 0, big = 0;
  while (p < b.length) {
    const type = b.toString('latin1', p, p + 4);
    let size = b.readUInt16LE(p + 4);
    p += 6;
    if (type === 'XXXX') { big = b.readUInt32LE(p); p += size; continue; }
    if (big) { size = big; big = 0; }
    out.push({ type, data: Buffer.from(b.subarray(p, p + size)) });
    p += size;
  }
  return out;
}

function walk(b, p, end, out) {
  while (p < end) {
    const type = b.toString('latin1', p, p + 4), size = b.readUInt32LE(p + 4);
    if (type === 'GRUP') { walk(b, p + 24, p + size, out); p += size; continue; }
    const flags = b.readUInt32LE(p + 8);
    let data = b.subarray(p + 24, p + 24 + size);
    if (flags & 0x40000) data = zlib.inflateSync(data.subarray(4));
    out.push({ type, flags: (flags & ~0x40000) >>> 0, id: b.readUInt32LE(p + 12), version: b.readUInt16LE(p + 20), subs: subrecords(data) });
    p += 24 + size;
  }
}

// Reads only the top level groups in types: Starfield.esm is over 1 GB.
function readPlugin(file, types) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, h = Buffer.alloc(24);
  const recs = {};
  fs.readSync(fd, h, 0, 24, 0);
  const header = Buffer.alloc(h.readUInt32LE(4));
  fs.readSync(fd, header, 0, header.length, 24);
  const flags = h.readUInt32LE(8);
  let p = 24 + header.length;
  while (p < size) {
    fs.readSync(fd, h, 0, 24, p);
    const n = h.readUInt32LE(4), type = h.toString('latin1', 8, 12);
    if (!types || types.includes(type)) {
      const b = Buffer.alloc(n);
      fs.readSync(fd, b, 0, n, p);
      walk(b, 24, n, recs[type] = []);
    }
    p += n;
  }
  fs.closeSync(fd);
  return { flags, header: subrecords(header), recs };
}

const sub = (type, data) => ({ type, data });
const zstr = s => Buffer.from(s + '\0', 'utf8');
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const get = (r, type) => r.subs.find(s => s.type === type)?.data;
const edid = r => (get(r, 'EDID') || Buffer.alloc(0)).toString('latin1').replace(/\0.*$/s, '');

function encode(r) {
  const parts = [];
  for (const s of r.subs) {
    const h = Buffer.alloc(6);
    h.write(s.type, 0, 'latin1');
    if (s.data.length > 0xffff) {
      const x = Buffer.alloc(10);
      x.write('XXXX', 0, 'latin1'); x.writeUInt16LE(4, 4); x.writeUInt32LE(s.data.length, 6);
      parts.push(x);
    } else h.writeUInt16LE(s.data.length, 4);
    parts.push(h, s.data);
  }
  const body = Buffer.concat(parts), h = Buffer.alloc(24);
  h.write(r.type, 0, 'latin1');
  h.writeUInt32LE(body.length, 4); h.writeUInt32LE(r.flags, 8); h.writeUInt32LE(r.id, 12); h.writeUInt16LE(r.version, 20);
  return Buffer.concat([h, body]);
}

function group(type, recs) {
  const body = Buffer.concat(recs.sort((a, b) => a.id - b.id).map(encode)), h = Buffer.alloc(24);
  h.write('GRUP', 0, 'latin1'); h.writeUInt32LE(body.length + 24, 4); h.write(type, 8, 'latin1');
  return Buffer.concat([h, body]);
}

// General archives, enough for "Starfield - Localization.ba2".
function openBa2(file) {
  const fd = fs.openSync(file, 'r'), h = Buffer.alloc(36);
  fs.readSync(fd, h, 0, 36, 0);
  const version = h.readUInt32LE(4), count = h.readUInt32LE(12), names = Number(h.readBigUInt64LE(16));
  if (h.toString('latin1', 8, 12) !== 'GNRL') throw new Error(`${file}: not a general archive`);
  const table = Buffer.alloc(count * 36), nb = Buffer.alloc(fs.fstatSync(fd).size - names);
  fs.readSync(fd, table, 0, table.length, version === 3 ? 36 : version === 2 ? 32 : 24);
  fs.readSync(fd, nb, 0, nb.length, names);
  const files = new Map();
  for (let i = 0, p = 0; i < count; i++) {
    const n = nb.readUInt16LE(p), o = i * 36;
    files.set(nb.toString('latin1', p + 2, p + 2 + n).replace(/\\/g, '/').toLowerCase(),
      { offset: Number(table.readBigUInt64LE(o + 16)), packed: table.readUInt32LE(o + 24), size: table.readUInt32LE(o + 28) });
    p += 2 + n;
  }
  return {
    names: [...files.keys()],
    read(name) {
      const e = files.get(name), b = Buffer.alloc(e.packed || e.size);
      fs.readSync(fd, b, 0, b.length, e.offset);
      return e.packed ? zlib.inflateSync(b) : b;
    },
    close() { fs.closeSync(fd); }
  };
}

// .STRINGS tables: zero terminated texts.
function readStrings(b) {
  const n = b.readUInt32LE(0), base = 8 + n * 8, map = new Map();
  for (let i = 0; i < n; i++) {
    const p = base + b.readUInt32LE(12 + i * 8);
    map.set(b.readUInt32LE(8 + i * 8), b.toString('utf8', p, b.indexOf(0, p)));
  }
  return map;
}

function writeStrings(map) {
  const dir = [], data = [];
  let offset = 0;
  for (const [id, text] of [...map].sort((a, b) => a[0] - b[0])) {
    dir.push(u32(id), u32(offset));
    const t = zstr(text);
    data.push(t);
    offset += t.length;
  }
  return Buffer.concat([u32(map.size), u32(offset), ...dir, ...data]);
}

module.exports = { readPlugin, group, encode, sub, zstr, u32, f32, get, edid, openBa2, readStrings, writeStrings };
