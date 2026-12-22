'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('a blob: video loads from its bytes, as Secret Dawn\'s Md_Decrypt plays its decrypted videos', async () => {
  const calls = { paths: [], bytes: [] };
  const context = vm.createContext({
    console, Blob, Utils: {}, PMJS: {},
    __pmjsBuiltinRequire: require, performance: { now: () => 1000 },
    CanvasContext2D: function CanvasContext2D() {},
    releaseNativeResource() {},
    trackNativeResource: resource => resource,
    NativeHost: {
      runtime: { env: () => '' },
      media: {
        loadVideoAsync(source) {
          calls.paths.push(source);
          return Promise.reject(new Error('not a file'));
        },
        loadVideoBytesAsync(buffer, profile) {
          calls.bytes.push({ bytes: Array.from(new Uint8Array(buffer)), profile });
          return Promise.resolve({ handle: 1, image: 2, width: 32, height: 24, duration: 1, audio: null });
        },
        releaseVideo() {},
        releaseAudio() {}
      }
    }
  });
  const modules = ['pmjs-core/methods.js', 'pmjs-web/scheduler.js', 'pmjs-web/events.js',
    'pmjs-web/object-urls.js',
    ...require('./helpers/web-element-sources.cjs').elementSources.map(file => file.slice(3))];
  for (const relative of modules) {
    const filename = path.resolve(__dirname, '../js', relative);
    vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  }
  const url = vm.runInContext('URL.createObjectURL(new Blob([new Uint8Array([26, 69, 223, 163])], { type: "video/webm" }))', context);
  const video = context.document.createElement('video');
  const events = [];
  for (const type of ['loadeddata', 'canplay', 'error']) video.addEventListener(type, () => events.push(type));
  video.src = url;
  video.load();
  await context.PMJS.tasks.idle();
  await new Promise(resolve => setImmediate(resolve));
  await context.PMJS.tasks.idle();
  assert.deepEqual(calls.paths, [], 'never treated as a game file path');
  assert.deepEqual(calls.bytes, [{ bytes: [26, 69, 223, 163], profile: 'chromium65' }]);
  assert.deepEqual(events, ['loadeddata', 'canplay']);
  assert.equal(video.readyState, video.HAVE_ENOUGH_DATA);
  assert.equal(video.videoWidth, 32);
});
