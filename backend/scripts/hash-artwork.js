// Fingerprints the catalogue's artwork so player listings can't reuse it.
//   npm run hash-artwork      (rerun after adding pictures to frontend/public/meme-artwork)
// Writes src/artworkHashes.json: { "frames/capy.jpg": "<dHash hex>", ... }
import fs from 'node:fs';
import path from 'node:path';
import { processIcon } from '../src/images.js';

const root = new URL('../../frontend/public/meme-artwork/', import.meta.url);
const out = {};
for (const dir of ['frames', 'photos']) {
  const folder = new URL(`${dir}/`, root);
  if (!fs.existsSync(folder)) continue;
  for (const file of fs.readdirSync(folder).sort()) {
    if (!/\.(png|jpe?g|webp|gif)$/i.test(file)) continue;
    const { hash } = await processIcon(fs.readFileSync(new URL(file, folder)));
    out[`${dir}/${file}`] = hash;
  }
}
const dest = new URL('../src/artworkHashes.json', import.meta.url);
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n');
console.log(`Hashed ${Object.keys(out).length} pictures into ${path.relative(process.cwd(), dest.pathname)}`);
