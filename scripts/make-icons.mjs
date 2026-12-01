// Gera os ícones PNG do PWA sem dependências (codificador PNG mínimo).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const ROOT = path.resolve(import.meta.dirname, '..');
function png(size) {
  const bg = [0x16, 0x21, 0x2a], ring = [0xc3, 0xd3, 0xd9], route = [0xd0, 0x3a, 0x86];
  const rows = [];
  const c = size / 2, R = size * 0.36, w = size * 0.035;
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const dx = x - c, dy = y - c, d = Math.hypot(dx, dy);
      let col = bg;
      if (Math.abs(d - R) < w) col = ring;
      // meridiano e paralelo
      if (d < R && (Math.abs(dx) < w * 0.5 || Math.abs(dy) < w * 0.5)) col = ring;
      // rota magenta: arco de (−0.55R, 0.35R) a (0.5R, −0.4R)
      const t = (x - (c - 0.55 * R)) / (1.05 * R);
      if (t >= 0 && t <= 1) {
        const yy = c + 0.35 * R - t * 0.75 * R - Math.sin(t * Math.PI) * 0.28 * R;
        if (Math.abs(y - yy) < w * 1.2) col = route;
      }
      for (const [px, py] of [[c - 0.55 * R, c + 0.35 * R], [c + 0.5 * R, c - 0.4 * R]]) if (Math.hypot(x - px, y - py) < w * 2.6) col = route;
      row.push(...col);
    }
    rows.push(Buffer.from(row));
  }
  const raw = zlib.deflateSync(Buffer.concat(rows));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', raw), chunk('IEND', Buffer.alloc(0))]);
}
for (const s of [192, 512]) fs.writeFileSync(path.join(ROOT, 'public', `icon-${s}.png`), png(s));
fs.writeFileSync(path.join(ROOT, 'public', 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#16212a"/><circle cx="32" cy="32" r="23" fill="none" stroke="#c3d3d9" stroke-width="2.2"/><path d="M32 9v46M9 32h46" stroke="#c3d3d9" stroke-width="1.2"/><path d="M19 40c6-2 8-12 14-14s10-6 11-8" fill="none" stroke="#d03a86" stroke-width="3" stroke-linecap="round"/><circle cx="19" cy="40" r="3.4" fill="#d03a86"/><circle cx="44" cy="18" r="3.4" fill="#d03a86"/></svg>`);
console.log('ícones gerados');
