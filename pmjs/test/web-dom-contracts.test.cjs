'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const { createHostContext } = require('./helpers/mz-host-context.cjs');
function setup() {
  const toggles = [];
  const c = createHostContext({ runtime: { env: () => '', windowSize: () => ({ width: 816, height: 624 }) },
    input: { setTextInput: enabled => toggles.push(enabled) } }, { graphics: false });
  for (const file of ['fonts', 'storage']) vm.runInContext(fs.readFileSync(require.resolve('../js/pmjs-web/' + file + '.js'), 'utf8'), c);
  c.PMJS.images = {};
  return { c, toggles };
}
test('created HTML elements share extensible interfaces and detach with focus cleanup', () => {
  const { c, toggles } = setup();
  vm.runInContext('HTMLElement.prototype.position = function() { return this.tagName; }', c);
  for (const tag of ['div', 'input', 'canvas', 'audio', 'video', 'img', 'script']) {
    const el = tag === 'img' ? new c.Image() : c.document.createElement(tag);
    assert.ok(el instanceof c.HTMLElement && el instanceof c.Element && el instanceof c.Node, tag);
    assert.equal(el.position(), tag.toUpperCase());
    c.document.body.appendChild(el); assert.ok(el.isConnected);
    el.remove(); assert.equal(el.isConnected, false);
  }
  const input = c.document.createElement('input');
  c.document.body.appendChild(input); input.focus(); input.remove(); input.remove();
  assert.equal(c.document.activeElement, c.document.body);
  assert.deepEqual(toggles.slice(-2), [true, false]);
});
for (const property of ['textContent', 'innerHTML']) test(property + ' replacement releases focus in a detached subtree', () => {
  const { c, toggles } = setup();
  const parent = c.document.createElement('div'), branch = c.document.createElement('span');
  const input = c.document.createElement('input');
  branch.appendChild(input); parent.appendChild(branch); c.document.body.appendChild(parent);
  input.value = 'retained'; input.focus();
  const events = [];
  input.addEventListener('blur', () => events.push('blur'));
  parent[property] = 'replacement';
  assert.equal(branch.parentNode, null);
  assert.equal(input.isConnected, false);
  assert.equal(c.document.activeElement, c.document.body);
  assert.deepEqual(toggles, [true, false]);
  assert.deepEqual(events, ['blur']);
  c.__pmjsReceiveInput({ keyEvents: [{ text: 'unexpected' }] });
  assert.equal(input.value, 'retained');
  assert.equal(parent.textContent, 'replacement');
});
for (const property of ['textContent', 'innerHTML']) {
  test(property + ' replacement tolerates removal and reparenting during blur', () => {
    for (const action of ['remove', 'reparent']) {
      const { c } = setup();
      const parent = c.document.createElement('div'), other = c.document.createElement('div');
      const input = c.document.createElement('input'), sibling = c.document.createElement('span');
      parent.appendChild(input); parent.appendChild(sibling);
      c.document.body.appendChild(parent); c.document.body.appendChild(other);
      input.focus();
      input.addEventListener('blur', () => {
        if (action === 'remove') input.remove();
        else other.appendChild(input);
      });
      parent[property] = 'replacement';
      // innerHTML parses its text into a child node here.
      assert.ok(!parent.children.includes(input) && !parent.children.includes(sibling));
      assert.equal(sibling.parentNode, null, action);
      assert.equal(sibling.isConnected, false, action);
      assert.equal(input.parentNode, action === 'remove' ? null : other);
      assert.equal(c.document.activeElement, c.document.body);
    }
  });
  test(property + ' replacement does not invoke a guest removeChild override', () => {
    const { c } = setup(), parent = c.document.createElement('div'), child = c.document.createElement('span');
    parent.appendChild(child);
    parent.removeChild = () => { throw new Error('guest override'); };
    parent[property] = 'replacement';
    assert.equal(child.parentNode, null);
    assert.equal(parent.textContent, 'replacement');
  });
}
test('element and document searches visit descendants in tree order', () => {
  const { c } = setup();
  const parent = c.document.createElement('div'), child = c.document.createElement('input');
  parent.appendChild(child); c.document.body.appendChild(parent);
  assert.deepEqual(Array.from(c.document.getElementsByTagName('input')), [child]);
  assert.deepEqual(Array.from(parent.getElementsByTagName('*')), [child]);
  assert.equal(parent.getElementsByTagName('input').item(1), null);
});
test('an element with an id is a global of that name, below real globals (NymPri MEO_Html)', () => {
  const { c } = setup();
  assert.equal(vm.runInContext('typeof GameCanvas', c), 'undefined');
  const canvas = c.document.createElement('canvas'); canvas.id = 'GameCanvas';
  c.document.body.appendChild(canvas);
  assert.equal(vm.runInContext('GameCanvas', c), canvas, 'an unqualified name finds it');
  assert.equal(vm.runInContext('window.GameCanvas', c), canvas);
  assert.equal(vm.runInContext('"GameCanvas" in window', c), true);
  const shadowed = c.document.createElement('div'); shadowed.id = 'document';
  c.document.body.appendChild(shadowed);
  assert.equal(vm.runInContext('document', c), c.document, 'a real global wins');
  vm.runInContext('var GameCanvas = 7', c);
  assert.equal(vm.runInContext('GameCanvas', c), 7, 'and so does a declaration');
  const detached = c.document.createElement('div'); detached.id = 'nowhere';
  assert.equal(vm.runInContext('typeof nowhere', c), 'undefined', 'only elements in the document');
});
test('ID lookup includes the document root and follows document order', () => {
  const { c } = setup();
  c.document.documentElement.id = 'root';
  assert.equal(c.document.getElementById('root'), c.document.documentElement);
  c.document.head.id = c.document.body.id = 'duplicate';
  assert.equal(c.document.getElementById('duplicate'), c.document.head);
  const child = c.document.createElement('div'); child.id = 'nested';
  c.document.body.appendChild(child);
  assert.equal(c.document.getElementById('nested'), child);
  child.remove();
  assert.equal(c.document.getElementById('nested'), null);
  assert.equal(c.document.getElementById(''), null);
});
test('font stylesheet enumeration preserves rules, paths and prototype extensions', () => {
  const { c } = setup();
  c.PMJS.fonts.registerStylesheet('@font-face {font-family: Pixel; src:url("pixel.ttf");}', 'fonts/gamefont.css');
  const [sheet] = c.document.styleSheets;
  assert.equal(sheet.href, 'fonts/gamefont.css');
  const [rule] = sheet.cssRules;
  assert.ok(rule instanceof c.CSSFontFaceRule);
  assert.equal(rule.style.fontFamily, 'Pixel');
  assert.equal(rule.style.getPropertyValue('src'), 'url("pixel.ttf")');
  assert.equal(c.PMJS.fonts.getRegisteredFaces().pixel.path, 'fonts/pixel.ttf');
  const style = c.document.createElement('style'); c.document.head.appendChild(style);
  style.sheet.insertRule('@font-face {font-family: New; src:url("new.ttf");}');
  assert.equal(c.document.styleSheets.length, 2);
  assert.equal(c.PMJS.fonts.getRegisteredFaces().new.path, 'new.ttf');
  style.remove(); assert.equal(c.document.styleSheets.length, 1);
});
test('FontFace loads a game font into document.fonts, as GBCR Alpha_ABSZ FontManager needs', async () => {
  const { c } = setup();
  c.DOMException = DOMException;
  c.NativeHost.canvas = Object.assign(c.NativeHost.canvas || {}, { canLoadFont: file => file === 'fonts/abs.ttf' });
  const face = new c.FontFace('ABS', 'url(fonts/abs.ttf)');
  assert.equal(face.status, 'unloaded');
  assert.equal(await face.load(), face);
  assert.equal(face.status, 'loaded');
  assert.equal(c.document.fonts.add(face), c.document.fonts);
  assert.ok(c.document.fonts.has(face));
  assert.equal(c.PMJS.fonts.getRegisteredFaces().abs.path, 'fonts/abs.ttf');
  const missing = new c.FontFace('Gone', 'url("fonts/gone.ttf")');
  await assert.rejects(missing.load(), error => error.name === 'NetworkError');
  assert.equal(missing.status, 'error');
});
test('CSS property recognition and computed reads support transform probes and named colors', () => {
  const { c } = setup();
  const el = c.document.createElement('div');
  assert.ok('transform' in el.style);
  assert.equal(c.getComputedStyle(el).transform, 'none');
  el.style.setProperty('transform-origin', '50% 50%');
  assert.equal(el.style.transformOrigin, '50% 50%');
  el.style.color = 'red';
  assert.equal(c.getComputedStyle(el).getPropertyValue('color'), 'rgb(255, 0, 0)');
  assert.equal(el.style.removeProperty('transform-origin'), '50% 50%');
  assert.equal(el.style.transformOrigin, '');
});
test('focused editing consumes ordered native text events and preserves submission propagation', () => {
  const { c } = setup();
  const input = c.document.createElement('input');
  input.value = 'AB'; input.setAttribute('maxlength', '4');
  c.document.body.appendChild(input); input.focus(); input.setSelectionRange(1, 2);
  const keys = [], submissions = [];
  c.document.addEventListener('keydown', event => keys.push(event.keyCode));
  input.addEventListener('keydown', event => {
    if (event.keyCode === 13) { submissions.push(input.value); input.remove(); }
    event.stopPropagation();
  });
  c.__pmjsReceiveInput({ keyEvents: [{ text: '猫' }, { text: 'XYZZ' }, { keyCode: 13, down: true }] });
  assert.deepEqual(submissions, ['A猫XY']); assert.deepEqual(keys, []);
  assert.equal(c.document.activeElement, c.document.body);
});
test('text editing removes a complete Unicode character and respects readonly', () => {
  const { c } = setup(); const input = c.document.createElement('input');
  input.value = 'A🙂'; input._editKey({ keyCode: 8 }); assert.equal(input.value, 'A');
  input.readOnly = true; input._insertText('B'); assert.equal(input.value, 'A');
});
test('text limits and arrow keys keep surrogate pairs intact', () => {
  const { c } = setup();
  const input = c.document.createElement('input');
  c.document.body.appendChild(input);
  input.focus();
  input.maxLength = 2;
  c.__pmjsReceiveInput({ keyEvents: [{ text: 'A🙂' }] });
  assert.equal(input.value, 'A');
  input.maxLength = 8;
  c.__pmjsReceiveInput({ keyEvents: [{ text: '🙂' }, { keyCode: 37, down: true }, { text: 'B' },
    { keyCode: 39, down: true }, { text: 'C' }] });
  assert.equal(input.value, 'AB🙂C');
});
test('session storage is isolated from persistent storage and a new guest', () => {
  const { c } = setup(); c.sessionStorage.setItem('key', 42); c.localStorage.setItem('key', 'persistent');
  assert.equal(c.sessionStorage.getItem('key'), '42'); assert.equal(c.sessionStorage.length, 1);
  assert.equal(c.sessionStorage.key(0), 'key'); assert.equal(setup().c.sessionStorage.getItem('key'), null);
  c.sessionStorage.clear(); assert.equal(c.localStorage.getItem('key'), 'persistent');
});
test('plugins can patch Web Audio classes while loading (Carnal Outbreak "Parche sonido")', () => {
  const { c } = setup();
  vm.runInContext(`(function () {
    const _start = AudioBuffer.prototype.start;
    AudioBuffer.prototype.start = function (when, offset, duration) {
      return _start.call(this, when, offset < 0 || isNaN(offset) ? 0 : offset, duration);
    };
  })();`, c);
  assert.equal(typeof c.AudioBuffer.prototype.start, 'function');
});
test('Pixi 5 bitmap-font detection can ask instanceof XMLDocument (Netorare God V0.11)', () => {
  const { c } = setup();
  // Pixi 5.3's XMLFormat.test, which BitmapFontLoader.use runs on every resource.
  const test = vm.runInContext(`(function (data) {
    return data instanceof XMLDocument && data.getElementsByTagName('page').length &&
      data.getElementsByTagName('info').length && data.getElementsByTagName('info')[0].getAttribute('face') !== null;
  })`, c);
  assert.equal(test({}), false);
  assert.equal(test(c.document), false);
  assert.throws(() => vm.runInContext('new XMLDocument()', c), /Illegal constructor/);
});
test('querySelector matches compound, attribute and grouped selectors over parsed HTML (upstream b8ebaf3)', () => {
  const { c } = setup();
  const parent = c.document.createElement('div');
  parent.innerHTML = '<section class="panel wide"><h2 data-ol="status">Hello &amp; goodbye</h2><input id="value" data-mode="hello"></section>';
  c.document.body.appendChild(parent);
  assert.equal(parent.querySelector('[data-ol=status]').textContent, 'Hello & goodbye');
  assert.equal(parent.querySelector('section.panel.wide').tagName, 'SECTION');
  assert.equal(c.document.querySelector('input#value[data-mode="hello"]').id, 'value');
  assert.equal(parent.querySelectorAll('[data-mode^="he"]').length, 1);
  assert.equal(parent.querySelectorAll('[data-mode$=lo], [data-ol*=tat]').length, 2);
  assert.deepEqual([...parent.querySelectorAll('h2, input')].map(element => element.tagName), ['H2', 'INPUT']);
  assert.equal(parent.querySelectorAll('section h2').length, 0);
  assert.throws(() => parent.querySelectorAll('h2,'), { name: 'SyntaxError' });
});
test('a script inserted through innerHTML never runs, as in NW.js', () => {
  const { c } = setup();
  const ran = [];
  c.pmjsExecuteScriptElement = script => ran.push(script.textContent);
  c.pmjsLoadScriptElement = script => ran.push(script.src);
  const parent = c.document.createElement('div');
  c.document.body.appendChild(parent);
  parent.innerHTML = '<script>inline()</script><script src="js/extra.js"></script>';
  assert.deepEqual([...parent.children].map(child => child.tagName), ['SCRIPT', 'SCRIPT']);
  const script = c.document.createElement('script');
  script.textContent = 'appended()';
  parent.appendChild(script);
  assert.deepEqual(ran, ['appended()']);
});
