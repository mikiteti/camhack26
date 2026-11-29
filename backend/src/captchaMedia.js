import { randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

// These paths use the same grid and stroke width so neighbouring letters stay legible.
const glyphs = {
  A: 'M0 28L9 0 18 28M3 19H15',
  C: 'M18 5Q14 0 9 0Q0 0 0 14T9 28Q14 28 18 23',
  D: 'M0 0V28H6Q18 28 18 14T6 0Z',
  E: 'M18 0H0V28H18M0 14H15',
  F: 'M18 0H0V28M0 14H14',
  G: 'M18 5Q14 0 9 0Q0 0 0 14T9 28Q18 28 18 22V15H10',
  H: 'M0 0V28M18 0V28M0 14H18',
  J: 'M18 0V19Q18 28 9 28Q1 28 0 22',
  K: 'M0 0V28M18 0L0 16M7 10L18 28',
  M: 'M0 28V0L9 16 18 0V28',
  N: 'M0 28V0L18 28V0',
  P: 'M0 28V0H11Q18 0 18 7T11 14H0',
  Q: 'M9 0Q0 0 0 14T9 28Q18 28 18 14T9 0ZM11 21L20 30',
  R: 'M0 28V0H11Q18 0 18 7T11 14H0M9 14L18 28',
  T: 'M0 0H18M9 0V28',
  U: 'M0 0V19Q0 28 9 28T18 19V0',
  V: 'M0 0L9 28 18 0',
  W: 'M0 0L4 28 9 15 14 28 18 0',
  X: 'M0 0L18 28M18 0L0 28',
  Y: 'M0 0L9 14 18 0M9 14V28',
  3: 'M1 4Q5 0 10 0Q18 0 18 7Q18 14 9 14Q18 14 18 21Q18 28 9 28Q4 28 0 24',
  4: 'M14 28V0L0 20H18',
  6: 'M16 2Q1 -4 0 16V20Q0 28 9 28Q18 28 18 20T9 12Q3 12 0 19',
  7: 'M0 0H18L5 28',
  9: 'M18 12Q15 17 9 17Q0 17 0 8T9 0Q18 0 18 9V16Q17 31 3 26',
};
export const CAPTCHA_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';

const pick = (items) => items[randomInt(items.length)];

export async function captchaPng(code) {
  const width = 290;
  const height = 76;
  const dots = Array.from({ length: 145 }, () =>
    `<circle cx="${randomInt(width)}" cy="${randomInt(height)}" r="${pick([0.6, 0.9, 1.3])}" fill="${pick(['#31504e', '#574766', '#354653'])}"/>`,
  ).join('');
  const curves = Array.from({ length: 5 }, () =>
    `<path d="M0 ${randomInt(height)} Q ${randomInt(60, 220)} ${randomInt(height)} ${width} ${randomInt(height)}"/>`,
  ).join('');
  const letters = [...code].map((char, i) => {
    const x = 20 + i * 44 + randomInt(-4, 5);
    const y = randomInt(20, 32);
    const transform = `translate(${x} ${y}) rotate(${randomInt(-15, 16)} 9 14) skewX(${randomInt(-9, 10)}) scale(${randomInt(92, 112) / 100} ${randomInt(98, 118) / 100})`;
    return `<path d="${glyphs[char]}" transform="${transform}" stroke="${pick(['#a9e2be', '#d4c7f6', '#b0dbe7', '#f3ddb0'])}"/>`;
  }).join('');
  const lines = Array.from({ length: 2 }, () =>
    `<path d="M0 ${randomInt(22, 60)} C 75 ${randomInt(5, 70)}, 205 ${randomInt(5, 70)}, ${width} ${randomInt(20, 64)}"/>`,
  ).join('');
  // Only path geometry is used internally. Sharp sends the resulting pixels as PNG.
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#18222e"/>
    ${dots}
    <g fill="none" stroke="#526180" stroke-opacity=".65" stroke-width="1.2">${curves}</g>
    <g fill="none" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round">${letters}</g>
    <g fill="none" stroke="#9d8fbc" stroke-opacity=".56" stroke-width="1.3">${lines}</g>
  </svg>`;
  return sharp(Buffer.from(drawing)).png().toBuffer();
}

const SAMPLE_RATE = 11025;
const CLIP_BYTES = SAMPLE_RATE;
const voices = readFileSync(new URL('./captcha-voice.pcm', import.meta.url));
if (voices.length !== CAPTCHA_ALPHABET.length * CLIP_BYTES) throw new Error('Incomplete CAPTCHA audio alphabet');

export function captchaWav(code) {
  const parts = [];
  for (const char of code) {
    const index = CAPTCHA_ALPHABET.indexOf(char) * CLIP_BYTES;
    const pause = randomInt(1450, 3650);
    parts.push(Buffer.alloc(pause, 128));
    const speed = randomInt(92, 112) / 100;
    const clip = randomBytes(Math.floor(CLIP_BYTES / speed));
    for (let i = 0; i < clip.length; i++) {
      const sample = voices[index + Math.floor(i * speed)];
      clip[i] = Math.max(0, Math.min(255, sample + clip[i] % 7 - 3));
    }
    parts.push(clip);
  }
  const output = Buffer.concat(parts);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  const padding = Buffer.alloc(output.length % 2);
  header.writeUInt32LE(output.length + padding.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(output.length, 40);
  return Buffer.concat([header, output, padding]);
}
