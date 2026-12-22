// COPPER COMET CUP — make.fun best-kart-racer-game entry (Node 22+, stdlib only).
//
// A complete original top-down kart racer: 3 cups (Copper Coast, Lantern
// Hollow, Comet Summit), 8 karts on the grid, 3 laps, item boxes (pepper
// boost, oil slick, bubble shield, coin magnet), drift boost, a coins
// economy, a 4-goal cup checklist, a two-option pit decision between cups
// (bank the purse vs fresh tyres, explicit costs), dense HUD with minimap,
// standings and race radio, and a graded podium finish. Keyboard + mouse,
// WebAudio blips, zero network, zero assets — every pixel is canvas code.
//
// The game is the static site in game/ (index.html + style.css + game.js).
// This program is only the hand-in: it copies game/ and screenshots/ into
// the output directory and writes dossier.json there with the vendored
// make.fun library, which is what the judge reads.
//
// Screenshots (real renders of game/, see shots.json): 1-grid (countdown on
// the grid), 2-race (pepper boost, lap 2), 3-item (final lap, shield, oil),
// 4-finish (season podium, grade S).
// Play locally: node serve.ts -> localhost:8080.
// Hand-in dry run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// In the grader's container MAKEFUN_OUTPUT_DIR is unset and /output is used.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps for this bounty (kit manifest: at most 4 screenshots of
// 256 KiB each, dossier text budget, game/ tree limits). Passing them here
// means a local run refuses exactly what the scorer would refuse.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Verified locally before hand-in: full race simulated headlessly (grid ->
// 3 laps -> pit decision -> podium), grader-style run from / as uid 65534
// twice byte-identical, 4 real screenshots at 1280x800 under 256 KiB.
const structure = '3 cups, 8 karts, 3 laps, 4 items, drift boost, 4-goal checklist, pit decision';
const tagline = 'race the Copper Comet Cup through coast, hollow and summit — cross first';

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`COPPER COMET CUP (${structure}) — ${tagline}`);
  console.log(`dossier.json written to ${join(out, 'dossier.json')}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  for (const line of refusalHints(out, caps)) console.error(`  ${line}`);
  process.exitCode = 1;
}

/** Cheap pre-flight listing of the usual refusal causes. */
function refusalHints(dir: string, caps: DossierCaps): string[] {
  const hints: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  if (existsSync(shotsDir)) {
    const shots = readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort();
    if (shots.length === 0) hints.push('screenshots/ is empty (first image by name is the cover)');
    if (caps.screenshots && shots.length > caps.screenshots.max) {
      hints.push(`screenshots/ holds ${shots.length} files (max ${caps.screenshots.max})`);
    }
    for (const name of shots) {
      const bytes = lstatSync(join(shotsDir, name)).size;
      if (caps.screenshots && bytes > caps.screenshots.max_bytes) {
        hints.push(`screenshots/${name} is ${bytes} bytes (max ${caps.screenshots.max_bytes})`);
      }
    }
  } else {
    hints.push('screenshots/ is missing');
  }
  const gameDir = join(dir, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) hints.push('game/index.html is missing');
  let entries = 0;
  let totalBytes = 0;
  const stack = [gameDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let children;
    try {
      children = readdirSync(current, { withFileTypes: true });
    } catch {
      hints.push(`${current} cannot be read`);
      continue;
    }
    for (const child of children) {
      entries++;
      const childPath = join(current, child.name);
      if (child.isDirectory()) stack.push(childPath);
      else if (child.isFile()) totalBytes += lstatSync(childPath).size;
      else hints.push(`${childPath} is a link or special file (game/ holds plain files only)`);
    }
  }
  if (caps.game_max_files !== undefined && entries > caps.game_max_files) {
    hints.push(`game/ holds ${entries} entries (max ${caps.game_max_files})`);
  }
  if (caps.game_max_bytes !== undefined && totalBytes > caps.game_max_bytes) {
    hints.push(`game/ files come to ${totalBytes} bytes (max ${caps.game_max_bytes})`);
  }
  return hints;
}
