'use strict';
// English for the names the F8 menu lists (items, switches, variables): node translate.js FILE, which
// the menu starts when the player asks. Names come on stdin, one a line; those with English go out
// as "name<tab>English", then a line with no tab says how it went. FILE keeps them, for the next start.
// Google's public translator is asked, or TUXTAVERN_TRANSLATE: a command that reads lines and
// writes each one's English.
const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const URL = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=en';
const BATCH = 500, BATCH_CHARS = 20000, AT_ONCE = 4;

const foreign = name => /(?![A-Za-z])\p{L}/u.test(name);
const accented = name => /(?![A-Za-z])\p{Script=Latin}/u.test(name);

function load(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return new Map(text.split(/\r?\n/).map(line => line.split('\t')).filter(p => p.length === 2 && p[0] && p[1]));
}

function save(file, names) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.new`, [...names].map(pair => pair.join('\t') + '\n').join(''));
  fs.renameSync(`${file}.new`, file);
}

// The names to translate: those not in English letters. A game in Spanish or French has names without
// an accent too, so there all are sent; not where only a few have one (Cyberslayers, in English, kept
// the French names of a new project), as "Dan" came back as "And".
function wanted(names, known) {
  const missing = names.filter(name => !known.has(name));
  return names.filter(accented).length > names.length / 10 ? missing : missing.filter(foreign);
}

function batches(names) {
  const list = [];
  let chars = Infinity;
  for (const name of names) {
    if (chars + name.length > BATCH_CHARS || list[list.length - 1].length >= BATCH) { list.push([]); chars = 0; }
    list[list.length - 1].push(name);
    chars += name.length;
  }
  return list;
}

async function google(names) {
  let answer;
  try {
    answer = await fetch(URL, { method: 'POST', body: new URLSearchParams(names.map(name => ['q', name])), signal: AbortSignal.timeout(60000) });
  } catch { throw new Error('Google Translate cannot be reached'); }
  if (!answer.ok) throw new Error(`Google Translate answered ${answer.status}${answer.status === 429 ? ' (too many requests: try later)' : ''}`);
  return (await answer.json()).map(one => (Array.isArray(one) ? one[0] : one));
}

function command(line) {
  return async names => {
    const run = childProcess.spawnSync('/bin/sh', ['-c', line], { input: names.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'inherit'] });
    if (run.status !== 0) throw new Error('the TUXTAVERN_TRANSLATE command failed');
    return run.stdout.replace(/\r?\n$/, '').split(/\r?\n/);
  };
}

async function translate(names, known, ask, keep = () => {}) {
  const todo = batches(wanted(names, known));
  let count = 0;
  while (todo.length) {
    const group = todo.splice(0, AT_ONCE);
    const answers = await Promise.allSettled(group.map(ask));
    let failed = null;
    answers.forEach(({ value, reason }, i) => {
      if (reason || !Array.isArray(value) || value.length !== group[i].length) { failed = reason || new Error('the translator did not answer line for line'); return; }
      group[i].forEach((name, k) => {
        const english = String(value[k]).replace(/\s+/g, ' ').trim() || name;
        known.set(name, english[0].toUpperCase() + english.slice(1));
        count++;
      });
    });
    keep();
    if (failed) throw failed;
  }
  return count;
}

async function main(file) {
  const names = [...new Set(fs.readFileSync(0, 'utf8').split('\n').map(name => name.trim()).filter(name => name && !name.includes('\t')))];
  let known = new Map(), said;
  try {
    known = load(file);
    const ask = process.env.TUXTAVERN_TRANSLATE ? command(process.env.TUXTAVERN_TRANSLATE) : google;
    said = `Names translated: ${await translate(names, known, ask, () => save(file, known))}.`;
  } catch (e) { said = `Not all translated: ${e.message}.`; }
  process.stdout.write(names.filter(name => known.has(name)).map(name => `${name}\t${known.get(name)}\n`).join('') + said + '\n');
}

if (require.main === module) main(process.argv[2]);

module.exports = { load, save, wanted, batches, translate };
