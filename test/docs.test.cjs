'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

// Upstream's READMEs point at pages and pictures TuxTavern doesn't ship; the wiki has what users need.
test('every link to a file in the Markdown pages leads somewhere', () => {
  const skip = new Set(['node_modules', 'build', 'target']);
  const broken = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!skip.has(entry.name) && !entry.name.startsWith('.')) walk(file); continue; }
      if (!entry.name.endsWith('.md')) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const [, markdown, html] of text.matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)) {
        const link = (markdown || html).replace(/[?#].*$/, '');
        if (link && !/^[a-z]+:/.test(link) && !fs.existsSync(path.join(dir, link))) broken.push(`${path.relative(root, file)}: ${link}`);
      }
    }
  };
  walk(root);
  assert.deepEqual(broken, []);
});
