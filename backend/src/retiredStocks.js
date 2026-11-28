// The original catalogue included generic indexes. Keep these symbols available
// for historical records and sales from existing holdings.
export const retiredSymbols = [
  'WIFI', 'SHRK', 'CTDG', 'ZZZ', 'DDLN', 'WASH', 'LATER', 'EGO', 'CHRSM',
  'CRNG', 'DLSN', 'UMM', 'OVRTH', 'BSCT', 'VOLT', 'PNPL', 'MEME', 'VIRAL',
  'LORE', 'CNCL', 'HYPE', 'MEOW', 'TRASH', 'CAWW', 'WHEEL', 'QUEUE', 'DRIZL',
  'MNDAY', '1PCT', 'JAM', 'RESET', 'PRNTR', 'SOCK', 'CHAOS', 'QBIT', 'LAG',
  'RAM', 'GPU', 'UFO', 'VLLN', 'RETRO', 'YAWN', 'VIBE', 'LOO', 'DOOM',
  'SNOOZ', 'PANIC', 'BROKE', 'GRVTY', 'WHY', 'OFFSH', 'BUBL', 'PDOOM',
];

const retired = new Set(retiredSymbols);
export const isRetired = (symbol) => retired.has(symbol.toUpperCase());
export const retiredPlaceholders = retiredSymbols.map(() => '?').join(', ');
