import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
// Pass the absolute path to espeak-ng@1.0.2's dist/espeak-ng.js.
if (!process.argv[2]) throw Error('Provide the path to espeak-ng.js');
const pkg = pathToFileURL(process.argv[2]).href;
const { default: espeak } = await import(pkg);
const alphabet = 'ACDEFGHJKMNPQRTUVWXY34679';
const names = 'Alpha Charlie Delta Echo Foxtrot Golf Hotel Juliet Kilo Mike November Papa Quebec Romeo Tango Uniform Victor Whiskey X-ray Yankee three four six seven nine'.split(' ');
const clips = [];
for (const word of names) {
  const instance = await espeak({ arguments: ['-v','en-us','-s','166','-z','-w','code.wav',word] });
  const wav = Buffer.from(instance.FS.readFile('code.wav'));
  const chunk = wav.indexOf('data');
  if (chunk < 0 || wav.readUInt32LE(24) !== 22050) throw Error('Unexpected voice format: ' + word);
  const samples = Math.min(wav.readUInt32LE(chunk + 4), wav.length - chunk - 8) / 2;
  if (samples > 22050) throw Error('Voice clip exceeds one second: ' + word);
  const clip = Buffer.alloc(11025,128);
  for (let i = 0; i + 1 < samples; i += 2) {
    const sample = (wav.readInt16LE(chunk + 8 + i * 2) + wav.readInt16LE(chunk + 10 + i * 2)) / 2;
    clip[i/2] = Math.max(0,Math.min(255,Math.round(128 + sample / 230)));
  }
  clips.push(clip);
}
if (clips.length !== alphabet.length) throw Error('Incomplete clips');
writeFileSync(new URL('../src/captcha-voice.pcm', import.meta.url), Buffer.concat(clips));
