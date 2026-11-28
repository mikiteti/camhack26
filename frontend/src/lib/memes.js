// Visual identity for each meme stock: a Tabler icon plus a colour (tiles use `from`, one solid colour).
// The backend has no images, so the frontend owns this lookup (stocks come from backend/src/seed.js).
// Symbols not listed here fall back to a generated look, so new stocks never break the UI.
import * as I from '@tabler/icons-react'

// Muted colour from a single hue, so tiles sit calmly on the green theme
// while each stock keeps its own recognisable colour.
const hue = (h) => ({ from: `hsl(${h} 34% 46%)`, to: `hsl(${(h + 20) % 360} 40% 21%)` })

const MEMES = {
  // the original eight
  WIFI: { Icon: I.IconWifi, ...hue(205) },
  SHRK: { Icon: I.IconFish, ...hue(188) },
  SGMA: { Icon: I.IconBarbell, ...hue(35) },
  RIZZ: { Icon: I.IconMoodWink, ...hue(320) },
  OHIO: { Icon: I.IconGhost2, ...hue(42) },
  NPC: { Icon: I.IconRobot, ...hue(210) },
  GRSS: { Icon: I.IconPlant, ...hue(140) },
  CTDG: { Icon: I.IconPaw, ...hue(24) },

  // student life
  ZZZ: { Icon: I.IconZzz, ...hue(235) },
  DDLN: { Icon: I.IconHourglassHigh, ...hue(10) },
  WASH: { Icon: I.IconWashMachine, ...hue(195) },
  LATER: { Icon: I.IconClockPause, ...hue(40) },
  BSCT: { Icon: I.IconCookie, ...hue(30) },
  VOLT: { Icon: I.IconBolt, ...hue(75) },
  PANIC: { Icon: I.IconAlertTriangle, ...hue(0) },
  BROKE: { Icon: I.IconCoinOff, ...hue(25) },
  SNOOZ: { Icon: I.IconAlarmSnooze, ...hue(255) },

  // social energy
  EGO: { Icon: I.IconCrown, ...hue(45) },
  CHRSM: { Icon: I.IconMicrophone2, ...hue(300) },
  CRNG: { Icon: I.IconMoodConfuzed, ...hue(330) },
  DLSN: { Icon: I.IconCloud, ...hue(205) },
  UMM: { Icon: I.IconDots, ...hue(220) },
  OVRTH: { Icon: I.IconMessageQuestion, ...hue(265) },
  VLLN: { Icon: I.IconMask, ...hue(345) },
  VIBE: { Icon: I.IconWaveSine, ...hue(285) },

  // internet culture
  MEME: { Icon: I.IconWorld, ...hue(150) },
  SKBDI: { Icon: I.IconMoodCrazyHappy, ...hue(55) },
  BRAIN: { Icon: I.IconBrain, ...hue(320) },
  VIRAL: { Icon: I.IconBrandTiktok, ...hue(185) },
  LORE: { Icon: I.IconBook, ...hue(270) },
  CNCL: { Icon: I.IconBan, ...hue(355) },
  PNPL: { Icon: I.IconPizza, ...hue(50) },
  RETRO: { Icon: I.IconDeviceTvOld, ...hue(20) },

  // animals
  CAPY: { Icon: I.IconMoodHappy, ...hue(28) },
  HONK: { Icon: I.IconSwords, ...hue(5) },
  MEOW: { Icon: I.IconCat, ...hue(290) },
  ORNG: { Icon: I.IconBulbOff, ...hue(22) },
  TRASH: { Icon: I.IconTrash, ...hue(210) },
  CAWW: { Icon: I.IconFeather, ...hue(240) },
  WHEEL: { Icon: I.IconRotateClockwise, ...hue(35) },

  // everyday misery
  QUEUE: { Icon: I.IconUsersGroup, ...hue(200) },
  DRIZL: { Icon: I.IconCloudRain, ...hue(215) },
  MNDAY: { Icon: I.IconCalendarX, ...hue(350) },
  '1PCT': { Icon: I.IconBattery1, ...hue(8) },
  JAM: { Icon: I.IconCar, ...hue(15) },
  RESET: { Icon: I.IconPassword, ...hue(260) },
  PRNTR: { Icon: I.IconPrinter, ...hue(225) },
  SOCK: { Icon: I.IconHanger, ...hue(175) },
  LOO: { Icon: I.IconToiletPaper, ...hue(190) },
  YAWN: { Icon: I.IconMoodEmpty, ...hue(230) },

  // tech
  HYPE: { Icon: I.IconCpu, ...hue(275) },
  LAG: { Icon: I.IconAntennaBars1, ...hue(160) },
  RAM: { Icon: I.IconDeviceSdCard, ...hue(140) },
  GPU: { Icon: I.IconCpu2, ...hue(110) },
  QBIT: { Icon: I.IconAtom, ...hue(180) },
  PDOOM: { Icon: I.IconRobotOff, ...hue(340) },

  // big picture
  CHAOS: { Icon: I.IconTornado, ...hue(280) },
  UFO: { Icon: I.IconUfo, ...hue(125) },
  DOOM: { Icon: I.IconSkull, ...hue(0) },
  GRVTY: { Icon: I.IconApple, ...hue(135) },
  WHY: { Icon: I.IconMoodSad2, ...hue(250) },
  OFFSH: { Icon: I.IconBeach, ...hue(170) },
  BUBL: { Icon: I.IconBubble, ...hue(310) },
}

const FALLBACK_ICONS = [I.IconRocket, I.IconDiamond, I.IconFlame, I.IconMeteor, I.IconPlanet, I.IconCoin, I.IconPokerChip]

export function memeLook(symbol = '') {
  if (MEMES[symbol]) return MEMES[symbol]
  const hash = [...symbol].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  return { Icon: FALLBACK_ICONS[hash % FALLBACK_ICONS.length], ...hue(hash % 360) }
}
