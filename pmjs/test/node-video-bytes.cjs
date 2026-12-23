'use strict';

// A page's blob: video (Secret Dawn decrypts its videos in script) loads from bytes like the same file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const native = require(path.resolve(process.argv[2]));

async function main() {
  const root = path.resolve(process.argv[3]);
  native.initialize({ gameRoot: root, width: 32, height: 32, windowTitle: 'video bytes' });
  const fromFile = await native.media.loadVideoAsync('fixture-video.mp4');
  const bytes = fs.readFileSync(path.join(root, 'fixture-video.mp4'));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  const fromBytes = await native.media.loadVideoBytesAsync(buffer, 'chromium65');
  assert.ok(fromBytes.handle && fromBytes.image, 'bytes give a video and its first frame');
  assert.equal(fromBytes.width, fromFile.width);
  assert.equal(fromBytes.height, fromFile.height);
  assert.equal(fromBytes.duration, fromFile.duration);
  assert.equal(!!fromBytes.audio, !!fromFile.audio, 'the audio track comes along');
  for (const video of [fromFile, fromBytes]) {
    native.media.releaseVideo(video.handle);
    if (video.audio) native.media.releaseAudio(video.audio);
  }
  await assert.rejects(native.media.loadVideoBytesAsync(new Uint8Array([1, 2, 3, 4]).buffer));
  assert.throws(() => native.media.loadVideoBytesAsync(new ArrayBuffer(0)), /empty/);
  // Secret Dawn's pdance0 is 67 MiB: larger than the audio byte limit, so it must reach the decoder.
  const large = native.media.loadVideoBytesAsync(new ArrayBuffer(65 * 1024 * 1024));
  await assert.rejects(large, error => !/limit/.test(error.message));
  console.log('[pmjs-node-video-bytes] ready');
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
