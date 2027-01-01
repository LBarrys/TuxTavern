'use strict';
// F12 saves the screen as a PNG (TUXTAVERN_SCREENSHOTS), from NW.js's capturePage as PMJS gives it:
// the frame as presented. TuxTavern bundles this into a PMJS adapter. A shell writes it: what the
// game's own fs writes outside its folder, PMJS keeps in the save folder.

const stamp = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('') +
  '-' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join('');

// $1: the folder, $2: the name without .png; the picture comes on stdin. Prints the file's name.
const WRITE = 'mkdir -p "$1" && f=$1/$2.png && i=2 && while [ -e "$f" ]; do f=$1/$2-$i.png; i=$((i + 1)); done && cat > "$f" && printf %s "$f"';

function install(w, dir, name) {
  let busy = false;
  w.document.addEventListener('keydown', e => {
    if (e.keyCode !== 123 || e.repeat || busy) return;
    busy = true;
    w.nw.Window.get().capturePage(png => {
      const child = w.require('child_process').execFile('/bin/sh', ['-c', WRITE, 'sh', dir, `${name}-${stamp(new Date())}`], {}, (error, file, why) => {
        busy = false;
        console.log(error ? 'tt: screenshot not saved: ' + (String(why).trim() || error.message) : 'tt: screenshot saved to ' + file);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(png);
    }, { format: 'png', datatype: 'buffer' });
  });
}

module.exports = { install, stamp };
