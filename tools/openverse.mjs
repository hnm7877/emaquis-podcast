#!/usr/bin/env node
// Bruitages libres de droits via Openverse (api.openverse.org), sans dépendance.
//
//   node tools/openverse.mjs search "whoosh"            -> liste (CC0 par défaut)
//   node tools/openverse.mjs search "impact" --license cc0,by
//   node tools/openverse.mjs get <id> <nom>            -> assets/sfx/<nom>.mp3 + crédit dans assets/sfx/CREDITS.md
//
// CC0 par défaut : aucune attribution obligatoire, aucun risque de réclamation sur YouTube.
// Avec --license by, l'attribution est écrite dans CREDITS.md et doit figurer dans la description.
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://api.openverse.org/v1/audio/';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SFX = path.join(ROOT, 'assets', 'sfx');
// Openverse limite les requêtes anonymes (429) : on patiente puis on réessaie.
async function fetchRetry(url) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': 'emaquis-podcast/1.0 (bruitages CC0)' } });
    if (r.status !== 429) return r;
    const wait = Number(r.headers.get('retry-after')) || 10 * (i + 1);
    console.error(`… Openverse occupé, nouvel essai dans ${wait} s`);
    await new Promise(res => setTimeout(res, wait * 1000));
  }
  throw new Error('Openverse HTTP 429 (trop de requêtes, réessayer plus tard)');
}
const [cmd, arg, arg2, ...rest] = process.argv.slice(2);
const opt = (name, def) => {
  const all = [arg2, ...rest];
  const i = all.indexOf(`--${name}`);
  return i >= 0 ? all[i + 1] : def;
};

async function search(q) {
  const license = opt('license', 'cc0');
  const url = `${API}?q=${encodeURIComponent(q)}&license=${license}&page_size=${opt('n', '12')}` +
    `&length=${opt('length', 'shortest')}`;
  const r = await fetchRetry(url);
  if (!r.ok) throw new Error(`Openverse HTTP ${r.status}`);
  const d = await r.json();
  console.log(`${d.result_count} résultats pour « ${q} » (licence ${license})\n`);
  for (const a of d.results) {
    const s = a.duration ? (a.duration / 1000).toFixed(1) + ' s' : '?';
    console.log(`${a.id}  ${s.padStart(7)}  ${a.license.toUpperCase().padEnd(4)}  ${a.title}  — ${a.creator || '?'} (${a.source})`);
  }
}

async function get(id, name) {
  if (!id || !name) throw new Error('usage : get <id> <nom>');
  const r = await fetchRetry(`${API}${id}/`);
  if (!r.ok) throw new Error(`Openverse HTTP ${r.status}`);
  const a = await r.json();
  const f = await fetch(a.url);
  if (!f.ok) throw new Error(`téléchargement HTTP ${f.status}`);
  fs.mkdirSync(SFX, { recursive: true });
  const out = path.join(SFX, `${name}.mp3`);
  fs.writeFileSync(out, Buffer.from(await f.arrayBuffer()));
  const credit = `- **${name}.mp3** : « ${a.title} » par ${a.creator || 'inconnu'} (${a.source}), ` +
    `licence ${a.license.toUpperCase()} ${a.license_version || ''} — ${a.foreign_landing_url || a.url}\n`;
  const credits = path.join(SFX, 'CREDITS.md');
  if (!fs.existsSync(credits)) fs.writeFileSync(credits, '# Bruitages (Openverse)\n\n');
  fs.appendFileSync(credits, credit);
  console.log(`✅ ${path.relative(ROOT, out)}  (${a.license.toUpperCase()})`);
}

try {
  if (cmd === 'search') await search(arg);
  else if (cmd === 'get') await get(arg, arg2);
  else console.log('usage : node tools/openverse.mjs search "<mot>" | get <id> <nom>');
} catch (e) {
  console.error('❌', e.message);
  process.exit(1);
}
