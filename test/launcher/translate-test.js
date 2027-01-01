'use strict';
// lib/translate.js: English for the F8 menu's names, here from a command, as tests have no network.
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { wanted, batches, translate } = require('../../lib/translate.js');

let failed = 0;
function is(desc, got, want) {
  got = JSON.stringify(got);
  want = JSON.stringify(want);
  if (got === want) { console.log('ok translate: ' + desc); return; }
  failed++;
  console.log('FAIL translate: ' + desc + ' (got ' + got + ', wanted ' + want + ')');
}

const top = fs.mkdtempSync(path.join(os.tmpdir(), 'tuxtavern-translate-'));
const file = path.join(top, 'names', 'game.tsv');
const run = (input, line) => childProcess.spawnSync(process.execPath, [require.resolve('../../lib/translate.js'), file],
  { input, encoding: 'utf8', env: { ...process.env, TUXTAVERN_TRANSLATE: line } }).stdout;

(async () => {
  is('names in English letters are not sent', wanted(['HP', '剣', 'Ключ', '★1'], new Map()), ['剣', 'Ключ']);
  is('nor those already translated', wanted(['剣', '盾'], new Map([['剣', 'Sword']])), ['盾']);
  is('a game in Spanish has names without an accent: all are sent', wanted(['Poción', 'Espada'], new Map()), ['Poción', 'Espada']);
  const english = Array.from({ length: 20 }, (_, i) => 'Dan ' + i);
  is('an English game with a few French ones has only those sent', wanted([...english, 'Épée'], new Map()), ['Épée']);
  is('many names go in several requests', batches(Array.from({ length: 1201 }, (_, i) => String(i))).map(b => b.length), [500, 500, 201]);
  is('so do long ones', batches(['a'.repeat(15000), 'b'.repeat(15000)]).length, 2);

  is('each name comes back with its English', run('剣\nHP\n 盾 \n剣\n', 'sed "s/剣/iron  sword/; s/盾/shield/"'), '剣\tIron sword\n盾\tShield\nNames translated: 2.\n');
  is('and is kept', fs.readFileSync(file, 'utf8'), '剣\tIron sword\n盾\tShield\n');
  fs.writeFileSync(file, '剣\tBlade\n');
  is('a name the player changed stays', run('剣\n', 'false'), '剣\tBlade\nNames translated: 0.\n');
  is('a failure says so, with what there is', run('剣\n鍵\n', 'false'), '剣\tBlade\nNot all translated: the TUXTAVERN_TRANSLATE command failed.\n');
  is('an answer of another length is not used', run('鍵\n', 'echo a; echo b'), 'Not all translated: the translator did not answer line for line.\n');

  const known = new Map();
  const names = Array.from({ length: 2500 }, (_, i) => '剣' + i);
  let asked = 0;
  await translate(names, known, async list => { if (++asked === 5) throw new Error('later'); return list; }).catch(e => is('what came before a failure is kept', [e.message, known.size], ['later', 2000]));
  fs.rmSync(top, { recursive: true });
  process.exit(failed ? 1 : 0);
})();
