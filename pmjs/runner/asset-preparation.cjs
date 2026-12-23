'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { preparationFiles, writeJson, fileIdentity, parseGameJson } = require('./preparation-files.cjs');
const { acquireLock, createLease, retainLeases } = require('./preparation-lifetime.cjs');
const { catalogInvalidator, readCatalog, publishCatalog, retainedCatalogKeys, previousGenerations } = require('./preparation-catalog.cjs');
const { yedSideviewFrames } = require('./yed-sideview-recipes.cjs');

const CACHE_VERSION = 1;
const PROCESSOR_IDENTITY = { processor: 'lossless-images-v13-png-gamma', decoder: 'png-rgba-gamma-v2', pageSize: 2048 };
const HASH = /^[a-f0-9]{64}$/;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const ENCRYPTED_HEADER = Buffer.from('5250474d560000000003010000000000', 'hex');

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}
function identity(value) {
  return crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}
async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function safeSource(source) {
  return typeof source === 'string' && source.startsWith('img/') &&
    !source.includes('\\') && !source.includes('\0') &&
    source.split('/').every(part => part && part !== '.' && part !== '..') && /\.png$/i.test(source);
}
function decryptedSource(source) {
  if (typeof source !== 'string' || source.includes('\\') || source.includes('\0') ||
      !source.split('/').every(part => part && part !== '.' && part !== '..')) return null;
  const image = source.match(/^(img\/.+)\.(png_|rpgmvp)$/i);
  if (image) return image[2].endsWith('_') ? source.slice(0, -1) : image[1] + '.png';
  const audio = source.match(/^(audio\/.+)\.(ogg_|m4a_|rpgmvo|rpgmvm)$/i);
  if (!audio) return null;
  if (audio[2].endsWith('_')) return source.slice(0, -1);
  return audio[1] + (audio[2].toLowerCase() === 'rpgmvo' ? '.ogg' : '.m4a');
}
function sourceFile(native, gameRoot, source) {
  if (typeof native.assets.sourcePath === 'function') {
    const file = native.assets.sourcePath(source);
    if (!file) throw new Error('source is unavailable');
    return file;
  }
  return path.join(gameRoot, source);
}
async function encryptionSettings(native, gameRoot) {
  try {
    const file = typeof native.assets.sourcePath === 'function'
      ? native.assets.sourcePath('data/System.json') : path.join(gameRoot, 'data/System.json');
    if (!file) return { images: false, audio: false, key: null };
    try { await fsp.stat(file); }
    catch (error) {
      if (error.code === 'ENOENT') return { images: false, audio: false, key: null };
      throw error;
    }
    let sourceIdentity = native.assets.sourceIdentity?.('data/System.json');
    const read = () => native.fs?.readBytes ? Buffer.from(native.fs.readBytes('data/System.json')) : fsp.readFile(file);
    const data = await read();
    const current = native.assets.sourceIdentity?.('data/System.json');
    if (sourceIdentity !== undefined && current !== sourceIdentity) {
      if (!(await read()).equals(data) || native.assets.sourceIdentity('data/System.json') !== current)
        throw new Error('encryption settings changed while reading');
      sourceIdentity = current;
    }
    const system = parseGameJson(data);
    return { images: system.hasEncryptedImages === true, audio: system.hasEncryptedAudio === true,
      key: /^[a-f0-9]{32}$/i.test(system.encryptionKey) ? Buffer.from(system.encryptionKey, 'hex') : null,
      hash: crypto.createHash('sha256').update(data).digest('hex'), sourceIdentity };
  } catch (cause) {
    // Unreadable settings must not prepare encrypted assets as plain ones; ordinary loading stays.
    return { error: new Error(`cannot read data/System.json encryption settings: ${cause.message}`, { cause }) };
  }
}
// Browsers sniff images, so games encrypt WebP, JPEG and AVIF under .png too (Exorcism Goddess,
// Corrupted Seas). They are decrypted once here and decoded at run time.
function imageHeader(bytes) {
  return bytes.subarray(0, 8).equals(PNG) || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') ||
    (bytes.subarray(4, 8).toString() === 'ftyp' && /^avi[fs]$/.test(bytes.subarray(8, 12).toString()));
}
function mediaHeader(bytes, extension) {
  if (extension === '.png') return imageHeader(bytes);
  // MP3 data (ID3 tag or MPEG frame sync) in an .ogg, as upstream 36ef06f; the audio decoder plays it.
  if (extension === '.ogg') return bytes.subarray(0, 4).toString() === 'OggS' ||
    (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WAVE') ||
    bytes.subarray(0, 3).toString() === 'ID3' ||
    bytes.length >= 4 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0;
  return extension === '.m4a' && bytes.subarray(4, 8).toString() === 'ftyp';
}
function pageHeaderMatches(header, page, size) {
  if (page.path.endsWith('.pml4')) {
    if (!header || header.length < 32) return false;
    const version = header.readUInt32LE(4), width = header.readUInt32LE(8), height = header.readUInt32LE(12);
    const decoded = header.readUInt32LE(16), length = header.readUInt32LE(20), count = width * height;
    return header.toString('ascii', 0, 4) === 'PML4' && [1, 2, 3].includes(version) &&
      width === page.width && height === page.height &&
      (version === 1 ? decoded === count * 4 :
        version === 2 ? decoded >= 8 && decoded <= count * 4 :
          decoded >= count + 8 && decoded <= count + 1028) &&
      length > 0 && length === size - 32;
  }
  return header.length >= 24 && header.subarray(0, 8).equals(PNG) &&
    header.readUInt32BE(16) === page.width && header.readUInt32BE(20) === page.height;
}
// The decrypted first 16 bytes of an RPG Maker encrypted file, checked against its extension.
async function decryptedPrefix(file, key, extension) {
  const handle = await fsp.open(file, 'r');
  const prefix = Buffer.alloc(32);
  try { if ((await handle.read(prefix, 0, 32, 0)).bytesRead !== 32) throw new Error('encrypted asset is truncated'); }
  finally { await handle.close(); }
  if (!prefix.subarray(0, 16).equals(ENCRYPTED_HEADER)) throw new Error('invalid encrypted asset header');
  const body = prefix.subarray(16);
  for (let i = 0; i < 16; ++i) body[i] ^= key[i];
  if (!mediaHeader(body, extension)) throw new Error('decrypted media signature does not match encryption settings');
  return body;
}
async function decryptFile(file, output, key, extension, files, sourceSize) {
  const body = await decryptedPrefix(file, key, extension);
  async function* chunks() {
    yield body;
    yield* fs.createReadStream(file, { start: 32 });
  }
  await files.writeVerified(output, chunks(), { expectedSize: sourceSize - 16 });
}
// The first 24 bytes of the PNG inside an MV .rpgmvp (its size is at 16), or null.
async function encryptedPngHeader(file, key) {
  const handle = await fsp.open(file, 'r');
  const prefix = Buffer.alloc(40);
  try { if ((await handle.read(prefix, 0, 40, 0)).bytesRead !== 40) return null; }
  finally { await handle.close(); }
  if (!prefix.subarray(0, 16).equals(ENCRYPTED_HEADER)) return null;
  const header = prefix.subarray(16);
  for (let i = 0; i < 16; ++i) header[i] ^= key[i];
  return header.subarray(0, 8).equals(PNG) ? header : null;
}
async function automaticRecipe(file, source, sourceHash, header, frames = new Map()) {
  let grid;
  const filenameGrid = path.basename(source).match(/\[([1-9]\d*)x([1-9]\d*)\]\.png$/i);
  if (filenameGrid) {
    grid = filenameGrid.slice(1).map(Number);
    if (!grid.every(Number.isSafeInteger) || grid[0] > 4096 / grid[1]) return undefined;
  } else if (source.startsWith('img/sv_actors/')) grid = [9, 6];
  else if (source.startsWith('img/characters/')) {
    grid = /^[!$]*\$/.test(path.basename(source)) ? [3, 4] : [12, 8];
  }
  if (!grid && !source.startsWith('img/parallaxes/')) return undefined;
  if (!header) {
    const handle = await fsp.open(file, 'r');
    header = Buffer.alloc(24);
    try { if ((await handle.read(header, 0, 24, 0)).bytesRead !== 24) return undefined; }
    finally { await handle.close(); }
  }
  if (frames.has(source)) {
    const frame = frames.get(source);
    if (!frame || header.length < 24 || !header.subarray(0, 8).equals(PNG)) return undefined;
    grid = [header.readUInt32BE(16) / frame.width, header.readUInt32BE(20) / frame.height];
    if (!grid.every(n => Number.isSafeInteger(n) && n > 0) || grid[0] > 4096 / grid[1]) return undefined;
  } else if (!filenameGrid && source.startsWith('img/sv_actors/') &&
      header.length >= 24 && header.subarray(0, 8).equals(PNG)) {
    const width = header.readUInt32BE(16), height = header.readUInt32BE(20);
    grid = [[9, 6], [4, 6], [4, 8], [4, 1], [3, 4]].find(
      ([columns, rows]) => width > 0 && height > 0 && width % columns === 0 && height % rows === 0);
  }
  if (!grid && header.length >= 24 && header.subarray(0, 8).equals(PNG)) {
    const width = header.readUInt32BE(16), height = header.readUInt32BE(20);
    if (width >= 2048 && height >= 2048) {
      const divisions = extent => {
        for (let count = Math.ceil(extent / 1536); count <= extent; ++count)
          if (extent % count === 0) return count;
        return null;
      };
      const columns = divisions(width), rows = divisions(height);
      if (columns && rows && columns * rows <= 4096) grid = [columns, rows];
    }
  }
  if (!grid) return undefined;
  if (header.length >= 24 && header.subarray(0, 8).equals(PNG) && header.readUInt32BE(16) > 0 && header.readUInt32BE(20) > 0 &&
      header.readUInt32BE(16) % grid[0] === 0 &&
      header.readUInt32BE(20) % grid[1] === 0) return { source, sourceHash, grid };
}
function validRecipes(value) {
  if (!Array.isArray(value)) throw new Error('asset recipes must be an array');
  const sources = new Set();
  for (const recipe of value) {
    if (!recipe || !safeSource(recipe.source) || !HASH.test(recipe.sourceHash) || sources.has(recipe.source)) {
      throw new Error('asset recipes require unique safe image paths and SHA-256 sourceHash');
    }
    sources.add(recipe.source);
    if (!Array.isArray(recipe.grid) || recipe.grid.length !== 2 ||
        !recipe.grid.every(n => Number.isSafeInteger(n) && n > 0) || recipe.grid[0] * recipe.grid[1] > 4096) {
      throw new Error(`invalid asset recipe grid: ${recipe.source}`);
    }
    if (recipe.crop !== undefined && (!Array.isArray(recipe.crop) || recipe.crop.length !== 4 ||
        !recipe.crop.every(n => Number.isSafeInteger(n) && n >= 0) || !recipe.crop[2] || !recipe.crop[3])) {
      throw new Error(`invalid asset recipe crop: ${recipe.source}`);
    }
    if (recipe.backdrop !== undefined && !rgba(recipe.backdrop)) throw new Error(`invalid asset recipe backdrop: ${recipe.source}`);
  }
  return value;
}
function rgba(value) {
  return Array.isArray(value) && value.length === 4 && value.every(n => Number.isInteger(n) && n >= 0 && n <= 255);
}
function rect(value, positive = true) {
  return Array.isArray(value) && value.length === 4 && value.every(n => Number.isSafeInteger(n) && n >= 0) &&
    (positive ? value[2] > 0 && value[3] > 0 : true);
}
function validStorageDecision(value) {
  return value && value.version === 1 &&
    [value.width, value.height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 8192) &&
    [0, 8, 16].includes(value.paletteBits) && [1, 2, 4].includes(value.channels) &&
    Array.isArray(value.source) && value.source.length === 4 &&
    value.source.every(n => Number.isInteger(n) && n >= 0 && n < 4) &&
    Array.isArray(value.swizzle) && value.swizzle.length === 4 &&
    value.swizzle.every(n => Number.isInteger(n) && (n >= 0 && n < value.channels || n === 4 || n === 5)) &&
    (!value.paletteBits || value.channels === 4) &&
    (value.pixelFactsVersion === undefined || value.pixelFactsVersion === 1 &&
      typeof value.opaque === 'boolean' && typeof value.allZero === 'boolean' &&
      !(value.opaque && value.allZero));
}

function validDescriptor(d) {
  if (!d || d.version !== 1 || !Number.isSafeInteger(d.width) || !Number.isSafeInteger(d.height) ||
      d.width < 1 || d.height < 1 || !Array.isArray(d.pages) || !Array.isArray(d.cells) || d.pages.length > 4096 || d.cells.length > 4096) return false;
  if (d.uniform !== undefined && !rgba(d.uniform)) return false;
  if (d.halo !== undefined && (!Number.isInteger(d.halo) || d.halo < 1 || d.halo > 2048)) return false;
  if (d.compactEligible !== undefined && typeof d.compactEligible !== 'boolean') return false;
  if (d.blockChannels !== undefined && (!d.blockGrid || ![0, 1, 2].includes(d.blockChannels))) return false;
  if (d.blockGrid !== undefined) {
    const g = d.blockGrid;
    if (d.uniform !== undefined || !Array.isArray(g) || g.length !== 3 || g[0] !== 64 ||
        !g.every(n => Number.isSafeInteger(n) && n > 0) || d.width % g[1] || d.height % g[2] ||
        Math.ceil(g[1] / 64) * Math.ceil(g[2] / 64) * (d.width / g[1]) * (d.height / g[2]) > 65536) return false;
  }
  if (d.pages.some(p => !p || !/^page-\d+\.(png|pml4)$/.test(p.path) || !Number.isInteger(p.width) ||
      !Number.isInteger(p.height) || p.width < 1 || p.height < 1 || p.width > 2048 || p.height > 2048)) return false;
  if (d.pages.some(p => p.storage !== undefined && (!validStorageDecision(p.storage) ||
      p.storage.width !== p.width || p.storage.height !== p.height))) return false;
  if (new Set(d.pages.map(p => p.path)).size !== d.pages.length) return false;
  let area = 0;
  for (let i = 0; i < d.cells.length; ++i) {
    const c = d.cells[i];
    if (!c || !rect(c.rect) || !rect(c.crop, false) || !rgba(c.fill) ||
        ((c.crop[2] === 0) !== (c.crop[3] === 0)) ||
        c.rect[0] + c.rect[2] > d.width || c.rect[1] + c.rect[3] > d.height ||
        c.crop[0] + c.crop[2] > c.rect[2] || c.crop[1] + c.crop[3] > c.rect[3]) return false;
    if (d.blockGrid) {
      const [, fw, fh] = d.blockGrid;
      const [x, y, w, h] = c.rect, lx = x % fw, ly = y % fh;
      if (lx + w > fw || ly + h > fh || lx % 64 || ly % 64 ||
          ((lx + w) % 64 && lx + w !== fw) || ((ly + h) % 64 && ly + h !== fh) ||
          (c.crop[2] && (w !== Math.min(64, fw - lx) || h !== Math.min(64, fh - ly) ||
            c.crop[0] !== 0 || c.crop[1] !== 0 || c.crop[2] !== w || c.crop[3] !== h))) return false;
    }
    if (c.crop[2] && c.crop[3]) {
      const page = d.pages[c.page];
      if (!Number.isInteger(c.page) || !page || !rect(c.atlas) ||
          c.atlas[2] !== c.crop[2] || c.atlas[3] !== c.crop[3] ||
          c.atlas[0] + c.atlas[2] > page.width || c.atlas[1] + c.atlas[3] > page.height ||
          (d.halo !== undefined && (c.atlas[0] < d.halo || c.atlas[1] < d.halo ||
            c.atlas[0] + c.atlas[2] + d.halo > page.width || c.atlas[1] + c.atlas[3] + d.halo > page.height))) return false;
    }
    for (let j = 0; j < i; ++j) {
      const other = d.cells[j].rect;
      if (c.rect[0] < other[0] + other[2] && other[0] < c.rect[0] + c.rect[2] &&
          c.rect[1] < other[1] + other[3] && other[1] < c.rect[1] + c.rect[3]) return false;
    }
    area += c.rect[2] * c.rect[3];
  }
  return area === d.width * d.height || (d.uniform !== undefined && d.cells.length === 0 && d.pages.length === 0);
}
async function discover(gameRoot, cacheRoot) {
  const result = [];
  const root = await fsp.realpath(gameRoot);
  const entryDirectory = path.resolve(cacheRoot, 'entries');
  const ownedEntries = await fsp.realpath(entryDirectory).catch(() => entryDirectory);
  async function visit(relative) {
    const directory = path.join(root, relative);
    if (directory === ownedEntries) return;
    let files;
    try { files = await fsp.readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of files.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) await visit(name);
      else if (entry.isFile() && (safeSource(name) || decryptedSource(name))) result.push(name);
    }
  }
  await visit('img');
  await visit('audio');
  return result;
}
// Upstream b75279c: a catalog leaves out images preparation could not decode; once one of those
// files changes (a game update repairs it), the catalog is not reused and the image is prepared.
async function failedSourceChanged(native, gameRoot, failures = []) {
  if (!Array.isArray(failures)) return true;
  for (const failure of failures) {
    try {
      const file = sourceFile(native, gameRoot, failure.source);
      if (fileIdentity(await fsp.stat(file, { bigint: true })) === failure.identity) continue;
      if (await hashFile(file) === failure.hash) continue;
    } catch (_) { /* A missing or unsafe source has changed too. */ }
    return true;
  }
  return false;
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch (_) { return null; }
}

const installedLeases = new WeakMap();

async function createImageLease(cacheRoot, keys, assets) {
  const releaseLease = await createLease(cacheRoot, keys);
  function release() {
    releaseLease();
    if (installedLeases.get(assets) === release) installedLeases.delete(assets);
  }
  return release;
}
async function cachedEntry(directory, key, sourceHash, files) {
  try {
    return await files.validatedJson(path.join(directory, 'manifest.json'), async (manifest, reused) => {
      if (!manifest || manifest.version !== CACHE_VERSION || manifest.key !== key || manifest.sourceHash !== sourceHash ||
          manifest.descriptorHash !== identity(manifest.descriptor)) return false;
      if (manifest.decrypted !== undefined && !/^source\.(png|ogg|m4a)$/.test(manifest.decrypted)) return false;
      if (manifest.descriptor !== null && !validDescriptor(manifest.descriptor)) return false;
      const pages = manifest.descriptor ? manifest.descriptor.pages : [];
      if (!manifest.outputs || Object.keys(manifest.outputs).length !== pages.length + (manifest.decrypted ? 1 : 0)) return false;
      const outputs = [...pages, ...(manifest.decrypted ? [{ path: manifest.decrypted }] : [])];
      for (const page of outputs) {
        const file = path.join(directory, page.path);
        if (!HASH.test(manifest.outputs[page.path])) return false;
        const checked = await files.inspect(file);
        if (checked.hash !== manifest.outputs[page.path]) return false;
        if (reused && checked.reused) continue;
        let header = checked.header;
        if (!header) {
          const handle = await fsp.open(file, 'r');
          header = Buffer.alloc(page.path.endsWith('.pml4') ? 32 : 24);
          try { if ((await handle.read(header, 0, header.length, 0)).bytesRead !== header.length) return false; }
          finally { await handle.close(); }
        }
        if (page.path === manifest.decrypted) {
          if (!mediaHeader(header, path.extname(page.path))) return false;
        } else if (!pageHeaderMatches(header, page, checked.size)) return false;
      }
      return true;
    });
  } catch (_) { return null; }
}

async function prepareAssets({ gameRoot, cacheRoot, recipes = [], native, onProgress = () => {},
  shouldCancel = () => false, logger = console, verifyHashes = false,
  workspaceBytes = 256 * 1024 * 1024,
  pageCodec = 'lz4',
  preparationContext = 'live',
  processorIdentity = (native && native.assets && native.assets.preparationVersion) || PROCESSOR_IDENTITY }) {
  if (!['live', 'offline'].includes(preparationContext)) throw new Error('invalid preparation context');
  if (!['png', 'lz4'].includes(pageCodec)) throw new Error('assetPreparation.pageCodec must be png or lz4');
  if (!Number.isSafeInteger(workspaceBytes) || workspaceBytes < 0 || workspaceBytes > 256 * 1024 * 1024)
    throw new Error('assetPreparation.workspaceBytes must be an integer from 0 to 268435456');
  const offline = preparationContext === 'offline';
  const audioViewSupport = !offline && typeof native?.media?.installAudioViews === 'function';
  let audioSettings;
  const started = performance.now();
  const result = { enabled: true, total: 0, completed: 0, generated: 0, hits: 0, negativeHits: 0, copiesRemoved: 0,
    fallback: 0, failedFiles: 0, installFailures: 0, prepared: 0, installed: 0, decrypted: 0, sourceBytes: 0, cacheBytes: 0,
    cancelled: false, entries: [], decryptedEntries: [], audioViewEntries: [], audioViews: 0, decisions: [], durationMs: 0 };
  const catalogFile = path.join(cacheRoot, 'catalog-'+identity(path.resolve(gameRoot))+'.json');
  result.invalidateCatalog = catalogInvalidator(catalogFile, logger);
  let release;
  let catalogNegativeHits = 0;
  let terminalPhase = 'complete';
  const report = (phase, source = '', terminal = false) => onProgress({
    phase, source, terminal, completed: result.completed, total: result.total,
    remaining: result.total - result.completed, generated: result.generated, hits: result.hits,
    fallback: result.fallback, sourceBytes: result.sourceBytes, elapsedMs: performance.now() - started
  });
  async function clearIndexes() {
    const results = await Promise.allSettled([
      Promise.resolve().then(() => native.assets.installPrepared([])),
      Promise.resolve().then(() => native.assets.installDecrypted?.([])),
      Promise.resolve().then(() => native.media?.installAudioViews?.([]))
    ]);
    for (const value of results) if (value.status === 'rejected')
      logger.warn('[pmjs] cannot clear preparation index: '+value.reason.message);
  }
  const cancelled = () => { if (shouldCancel()) result.cancelled = true; return result.cancelled; };
  try {
    report('discover');
    if (cancelled()) return result;
    if (audioViewSupport) {
      audioSettings = await encryptionSettings(native, gameRoot);
      if (audioSettings.error) throw audioSettings.error;
    }
    validRecipes(recipes);
    if (pageCodec === 'lz4') {
      if (native.assets?.preparationWorkspaceVersion !== 1 || typeof native.assets?.preparationLz4Version !== 'string')
        throw new Error('LZ4 image preparation is unavailable in this addon');
      processorIdentity = { ...processorIdentity, pageCodec: native.assets.preparationLz4Version };
    }
    if (!native.assets || typeof native.assets.processImage !== 'function' ||
        (!offline && typeof native.assets.installPrepared !== 'function')) {
      throw new Error('image preparation is unavailable in this addon');
    }

    const frames = await yedSideviewFrames(async source => {
      if (native.fs?.readBytes) {
        const bytes = native.fs.readBytes(source);
        return bytes === null ? null : Buffer.from(bytes);
      }
      const file = typeof native.assets.sourcePath === 'function'
        ? native.assets.sourcePath(source) : path.join(gameRoot, source);
      if (!file) return null;
      try { return await fsp.readFile(file); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    }, logger);
    const automaticRecipes = { version: 1, sideview: [...frames].sort(([a], [b]) => a.localeCompare(b)) };
    const binding = { gameRoot: path.resolve(gameRoot), cacheRoot: path.resolve(cacheRoot), processorIdentity, recipes, automaticRecipes,
      imageFormat: CACHE_VERSION, contentIdentity: 1, failureRecords: 1, directEncryptedImages: native.assets.encryptedImagePreparation === true ? 1 : 0, ...(audioViewSupport ? { audioViewVersion: 1, audioSettingsHash: audioSettings.hash || null } : {}) };
    const catalogCapable = typeof native.assets.installPreparedCatalog === 'function' &&
      typeof native.assets.installDerivedCatalog === 'function';
    result.catalogStatus = offline ? 'offline' : verifyHashes ? 'verify-hashes' :
      catalogCapable ? 'checking' : 'unsupported';
    if (!offline && !verifyHashes && catalogCapable) {
      await fsp.mkdir(cacheRoot, { recursive: true });
      report('wait');
      release = await acquireLock(cacheRoot, cancelled, () => report('wait'));
      if (!release) return result;
      report('catalog');
      let catalog = await readCatalog(catalogFile, binding, cacheRoot, (reason, changed) => {
        result.catalogStatus = reason;
        if (changed && changed.length) result.catalogChanged = changed;
      });
      if (catalog && await failedSourceChanged(native, gameRoot, catalog.failures)) {
        result.catalogStatus = 'failed-source-changed';
        catalog = null;
      }
      if (catalog && !cancelled()) {
        let lease;
        try {
          report('install');
          lease = await createImageLease(cacheRoot, catalog.keys, native.assets);
          await native.assets.installDerivedCatalog(catalog.decryptedEntries);
          if (audioViewSupport && native.media.installAudioViews(catalog.audioViewEntries || []) !== (catalog.audioViewEntries || []).length)
            throw new Error('incomplete audio view installation');
          if (audioViewSupport) {
            const currentSettings = await encryptionSettings(native, gameRoot);
            if (currentSettings.error) throw currentSettings.error;
            if (currentSettings.hash !== audioSettings.hash)
              throw new Error('audio encryption settings changed during preparation');
          }
          const installed = await native.assets.installPreparedCatalog(catalog.entries);
          if (installed !== catalog.entries.length) throw new Error('incomplete image catalog installation');
          if (cancelled()) throw new Error('catalog installation cancelled');
          const previous = installedLeases.get(native.assets);
          installedLeases.set(native.assets, lease);
          if (previous) previous();
          if (catalog.storedVersion < 4) {
            try { await publishCatalog(catalogFile, binding, cacheRoot, catalog); }
            catch (error) { logger.warn('[pmjs] cannot rewrite the image catalog: '+error.message); }
          }
          Object.assign(result, catalog.summary, { entries: catalog.entries, decryptedEntries: catalog.decryptedEntries,
            audioViewEntries: catalog.audioViewEntries || [],
            generated: 0, failedFiles: 0, installFailures: 0, catalogHit: true, catalogStatus: 'hit', releaseCacheLease: lease });
          report('install');
          return result;
        } catch (error) {
          result.catalogStatus = 'install-rejected';
          result.catalogError = error.message;
          if (lease) lease();
          await clearIndexes();
        }
      }
      await release(); release = undefined;
      if (cancelled()) return result;
    }
    report('discover');
    const sources = await discover(gameRoot, cacheRoot);
    const settings = await encryptionSettings(native, gameRoot);
    result.total = sources.length;
    if (settings.error) throw settings.error;
    report('discover');
    if (cancelled()) return result;
    if (!sources.length) {
      report('install');
      if (cancelled()) return result;
      if (!offline) {
        await native.assets.installPrepared([]);
        if (native.assets.installDecrypted) await native.assets.installDecrypted([]);
        if (audioViewSupport) native.media.installAudioViews([]);
      }
      return result;
    }
    await fsp.mkdir(path.join(cacheRoot, 'entries'), { recursive: true });
    report('wait');
    release = await acquireLock(cacheRoot, cancelled, () => report('wait'));
    if (!release) return result;
    report('validate');
    const files = await preparationFiles(cacheRoot, verifyHashes);
    result.validation = files.stats;
    async function refreshIdentity(source, expectedHash, previous) {
      const current = native.assets.sourceIdentity?.(source);
      if (current === undefined || current === previous) return current;
      const file = sourceFile(native, gameRoot, source);
      if (await files.hash(file) !== expectedHash || native.assets.sourceIdentity(source) !== current)
        throw new Error('source changed while validating '+source);
      return current;
    }
    const indexName = 'index-' + identity(path.resolve(gameRoot)) + '.json';
    const recipeMap = new Map(recipes.map(recipe => [recipe.source, recipe]));
    const keys = [], failures = [];
    let failuresRecorded = true;
    for (const source of sources) {
      if (cancelled()) break;
      report('validate', source);
      let stage;
      let sourcePhase = 'validate';
      try {
        const decryptedPath = decryptedSource(source);
        const encrypted = decryptedPath !== null;
        const logicalSource = decryptedPath || source;
        const extension = path.extname(logicalSource).toLowerCase();
        const audioView = audioViewSupport && encrypted && source.startsWith('audio/');
        if (encrypted && (!settings.key || !(extension === '.png' ? settings.images : settings.audio) ||
            (!offline && !audioView && typeof native.assets.installDecrypted !== 'function'))) throw new Error('cached decryption is unavailable');
        if (encrypted && !audioView && fs.existsSync(path.join(gameRoot, logicalSource))) throw new Error('plaintext source path already exists');
        const file = sourceFile(native, gameRoot, source);
        if (audioView) {
          // A failure recorded here, not at install, lets the catalog be kept: Secret Dawn's audio
          // carries its own encryption ("ART ENCRYPTER100"), which the game decrypts itself.
          await decryptedPrefix(file, settings.key, extension);
          const size = (await fsp.stat(file)).size;
          result.audioViewEntries.push({ source, logicalSource, key: settings.key.toString('hex') });
          result.sourceBytes += size;
          result.completed += 1;
          report('audio-view', source);
          continue;
        }
        let sourceIdentity = typeof native.assets.sourceIdentity === 'function' ? native.assets.sourceIdentity(source) : undefined;
        const checkedSource = await files.inspect(file), sourceHash = checkedSource.hash;
        if (sourceIdentity !== undefined && native.assets.sourceIdentity(source) !== sourceIdentity) throw new Error('source changed while hashing');
        result.sourceBytes += checkedSource.size;
        let recipe = recipeMap.get(logicalSource);
        // An MV .rpgmvp holding a PNG is prepared from the file itself, read through its key, instead
        // of from a decrypted copy (as upstream dadd050): the copies were 40-75% of each cache. A
        // tileset keeps its copy, which map preparation reads and keeps as the map's tile source.
        const directHeader = encrypted && extension === '.png' && source.toLowerCase().endsWith('.rpgmvp') &&
          !logicalSource.toLowerCase().startsWith('img/tilesets/') && native.assets.encryptedImagePreparation === true
          ? await encryptedPngHeader(file, settings.key) : null;
        const direct = directHeader !== null;
        if (!recipe && (!encrypted || direct))
          recipe = await automaticRecipe(file, logicalSource, sourceHash, direct ? directHeader : checkedSource.header, frames);
        if (recipe && recipe.sourceHash !== sourceHash) throw new Error('recipe source hash changed');
        const key = identity({ version: CACHE_VERSION, processorIdentity, sourceHash, source, recipe: recipe || null,
          automaticRecipes: { version: automaticRecipes.version, frame: frames.get(logicalSource) },
          ...(encrypted ? { encryption: { version: 1, settingsHash: settings.hash }, characterLayout: 'mz-standard-v1' } : {}) });
        const directory = path.join(cacheRoot, 'entries', key);
        let manifest = await cachedEntry(directory, key, sourceHash, files);
        if (manifest && encrypted && !direct && manifest.decrypted !== 'source' + extension) manifest = null;
        if (manifest && direct && manifest.decrypted) {
          // Prepared with a copy before: the pages stay, the copy goes.
          const { decrypted, ...kept } = manifest;
          const outputs = { ...manifest.outputs };
          delete outputs[decrypted];
          manifest = { ...kept, outputs };
          const next = path.join(directory, 'manifest.json.next-' + process.pid);
          await fsp.rm(next, { force: true });
          await writeJson(next, manifest, false);
          await fsp.rename(next, path.join(directory, 'manifest.json'));
          await fsp.rm(path.join(directory, decrypted), { force: true });
          if (!await cachedEntry(directory, key, sourceHash, files)) manifest = null;
          else ++result.copiesRemoved;
        }
        if (manifest) {
          result.hits += 1;
          if (!manifest.descriptor && !manifest.decrypted) result.negativeHits += 1;
        } else {
          sourcePhase = 'prepare';
          report('prepare', source);
          if (cancelled()) break;
          stage = await fsp.mkdtemp(path.join(cacheRoot, 'entries', '.stage-'));
          const decrypted = encrypted && !direct ? 'source' + extension : undefined;
          let input = file;
          if (decrypted) {
            input = path.join(stage, decrypted);
            await decryptFile(file, input, settings.key, extension, files, checkedSource.size);
            if (!recipe) recipe = await automaticRecipe(input, logicalSource, sourceHash, undefined, frames);
          }
          if (cancelled()) break;
          let descriptor = null;
          if (extension === '.png') {
            descriptor = await native.assets.processImage(source, stage, recipe || null,
              input, ...(native.assets.preparationWorkspaceVersion === 1
                ? [null, { workspaceBytes, ...(pageCodec === 'lz4' ? { pageCodec } : {}),
                  ...(direct ? { encryptionKey: settings.key.toString('hex') } : {}) }]
                : []));
          }
          if (cancelled()) break;
          if (descriptor !== null && !validDescriptor(descriptor)) throw new Error('processor returned invalid logical image descriptor');
          if (descriptor?.pages.some(p => !p.path.endsWith(pageCodec === 'lz4' ? '.pml4' : '.png')))
            throw new Error('processor returned a different page codec');
          // Ordinary boot assumes game assets remain unchanged while preparing.
          if (verifyHashes && await hashFile(file) !== sourceHash) throw new Error('source changed during image preparation');
          const outputs = {};
          if (decrypted) outputs[decrypted] = await files.hash(input);
          for (const page of descriptor ? descriptor.pages : []) outputs[page.path] = await files.hash(path.join(stage, page.path));
          manifest = { version: CACHE_VERSION, key, source, sourceHash, descriptor, descriptorHash: identity(descriptor), outputs,
            ...(decrypted ? { decrypted } : {}) };
          // Cache entries are disposable and hash-validated; locks, leases and indexes still flush.
          await writeJson(path.join(stage, 'manifest.json'), manifest, false);
          if (!await cachedEntry(stage, key, sourceHash, files)) throw new Error('prepared output validation failed');
          await fsp.rm(directory, { recursive: true, force: true });
          await fsp.rename(stage, directory);
          stage = null;
          if (!await cachedEntry(directory, key, sourceHash, files)) throw new Error('published output validation failed');
          result.generated += 1;
        }
        sourceIdentity = await refreshIdentity(source, sourceHash, sourceIdentity);
        if (offline) result.decisions.push({ source, sourceHash, recipe: recipe || null,
          encryptionSettingsSha256: encrypted ? settings.hash : null,
          descriptor: manifest.descriptor, outputs: Object.fromEntries(Object.entries(manifest.outputs)
            .filter(([name]) => name !== manifest.decrypted)) });
        if (encrypted) settings.sourceIdentity = await refreshIdentity('data/System.json', settings.hash, settings.sourceIdentity);
        keys.push(key);
        if (manifest.decrypted) {
          result.decryptedEntries.push({ source, logicalSource, file: path.join(directory, manifest.decrypted),
            sourceIdentity, sourceHash, settingsIdentity: settings.sourceIdentity,
            settingsHash: settings.hash, fileHash: manifest.outputs[manifest.decrypted] });
          result.cacheBytes += (await fsp.stat(path.join(directory, manifest.decrypted))).size;
        }
        if (manifest.descriptor) {
          for (const page of manifest.descriptor.pages) result.cacheBytes += (await fsp.stat(path.join(directory, page.path))).size;
          // A direct image is filed under its .rpgmvp, named as the runtime opens it: with its key.
          result.entries.push({ source: direct ? source : logicalSource, directory, descriptor: manifest.descriptor, sourceHash,
            sourceIdentity: direct && sourceIdentity !== undefined ? sourceIdentity + ':png-view:' + settings.key.toString('hex') : sourceIdentity,
            backingHash: manifest.decrypted ? manifest.outputs[manifest.decrypted] : sourceHash,
            pageHashes: manifest.descriptor.pages.map(page => manifest.outputs[page.path]),
            ...(manifest.decrypted ? { decryptedFile: path.join(directory, manifest.decrypted) } : {}) });
        } else if (!manifest.decrypted) { result.fallback += 1; ++catalogNegativeHits; }
            } catch (error) {
        result.fallback += 1;
        result.failedFiles += 1;
        logger.warn(`[pmjs] asset preparation fallback ${source}: ${error.message}`);
        try {
          const file = sourceFile(native, gameRoot, source);
          failures.push({ source, identity: fileIdentity(await fsp.stat(file, { bigint: true })), hash: await hashFile(file) });
        } catch (_) { failuresRecorded = false; }
      } finally {
        if (stage) await fsp.rm(stage, { recursive: true, force: true });
      }
      result.completed += 1;
      report(sourcePhase, source);
    }
    if (!cancelled()) {
      report('install');
      if (cancelled()) return result;
      if (result.decryptedEntries.length) {
        settings.sourceIdentity = await refreshIdentity('data/System.json', settings.hash, settings.sourceIdentity);
        for (const entry of result.decryptedEntries) {
          entry.sourceIdentity = await refreshIdentity(entry.source, entry.sourceHash, entry.sourceIdentity);
          entry.settingsIdentity = settings.sourceIdentity;
        }
      }
      if (offline) {
        result.prepared = result.installed = result.entries.length;
        result.decrypted = result.decryptedEntries.length;
        await files.save();
        return result;
      }
      const releaseCacheLease = await createImageLease(cacheRoot, keys, native.assets);
      const previousLease = installedLeases.get(native.assets);
      installedLeases.set(native.assets, releaseCacheLease);
      result.releaseCacheLease = releaseCacheLease;
      if (native.assets.installDecrypted) {
        await native.assets.installDecrypted(result.decryptedEntries, catalogCapable);
        result.decrypted = result.decryptedEntries.filter(entry => native.assets.hasDecrypted(entry.logicalSource)).length;
        result.installFailures += result.decryptedEntries.length - result.decrypted;
        result.fallback += result.decryptedEntries.length - result.decrypted;
        result.entries = result.entries.filter(entry => {
          if (!entry.decryptedFile) return true;
          if (!native.assets.hasDecrypted(entry.source)) return false;
          entry.sourceIdentity = native.assets.sourceIdentity(entry.source);
          if (native.assets.sourcePath(entry.source) !== entry.decryptedFile) return false;
          delete entry.decryptedFile;
          return true;
        });
      }
      if (audioViewSupport) {
        const currentSettings = await encryptionSettings(native, gameRoot);
        if (currentSettings.error) throw currentSettings.error;
        if (currentSettings.hash !== audioSettings.hash)
          throw new Error('audio encryption settings changed during preparation');
        result.audioViews = native.media.installAudioViews(result.audioViewEntries);
        result.fallback += result.audioViewEntries.length - result.audioViews;
        result.installFailures += result.audioViewEntries.length - result.audioViews;
      }
      const installed = await native.assets.installPrepared(result.entries, catalogCapable);
      if (previousLease) previousLease();
      result.prepared = result.entries.length;
      result.installed = Number.isInteger(installed) ? installed : result.entries.length;
      result.fallback += result.prepared - result.installed;
      result.installFailures += result.prepared - result.installed;
      if (result.installed < result.prepared) {
        logger.warn(`[pmjs] prepared image index installed ${result.installed}/${result.prepared}; remaining images use ordinary loading`);
      }
      if (catalogCapable && failuresRecorded && result.installed === result.entries.length && result.decrypted === result.decryptedEntries.length && result.audioViews === result.audioViewEntries.length) {
        report('publish');
        const summary = Object.fromEntries(Object.entries(result).filter(([, value]) => typeof value === 'number'));
        summary.hits = keys.length + result.audioViews;
        summary.negativeHits = catalogNegativeHits;
        await publishCatalog(catalogFile, binding, cacheRoot, { keys, entries: result.entries,
          decryptedEntries: result.decryptedEntries, audioViewEntries: result.audioViewEntries, failures, summary });
      }
      report('cleanup');
      await files.save();
      const indexStage = path.join(cacheRoot, '.' + indexName + '-' + crypto.randomBytes(6).toString('hex'));
      const generation = identity({ version: CACHE_VERSION, processorIdentity });
      const previous = previousGenerations(await readJson(path.join(cacheRoot, indexName)).catch(() => null), generation);
      await writeJson(indexStage, { version: CACHE_VERSION, generation, keys, previous });
      await fsp.rename(indexStage, path.join(cacheRoot, indexName));
      const retained = new Set([...keys, ...retainedCatalogKeys({ previous })]);
      for (const filename of await fsp.readdir(cacheRoot)) {
        if (!/^(index|catalog)-/.test(filename) || !filename.endsWith('.json') || filename === indexName) continue;
        const other = await readJson(path.join(cacheRoot, filename));
        for (const key of retainedCatalogKeys(other)) retained.add(key);
      }
      const mapRoot = path.join(cacheRoot, 'maps');
      for (const filename of await fsp.readdir(mapRoot).catch(() => [])) {
        if (!/^catalog-[a-f0-9]{64}\.json$/.test(filename)) continue;
        const catalog = await readJson(path.join(mapRoot, filename));
        for (const key of retainedCatalogKeys(catalog)) retained.add(key);
      }
      if (fs.existsSync(mapRoot)) await retainLeases(mapRoot, retained);
      await retainLeases(cacheRoot, retained);
      for (const name of await fsp.readdir(path.join(cacheRoot, 'entries'))) {
        if (name.startsWith('.stage-') || (HASH.test(name) && !retained.has(name))) {
          await fsp.rm(path.join(cacheRoot, 'entries', name), { recursive: true, force: true });
        }
      }
    }
  } catch (error) {
    terminalPhase = 'error';
    result.error = error.message;
    if (result.releaseCacheLease) {
      result.releaseCacheLease(); delete result.releaseCacheLease;
      await clearIndexes();
      result.installed = result.decrypted = result.audioViews = 0;
    }
    result.fallback += result.total - result.completed;
    logger.warn(`[pmjs] asset preparation unavailable: ${error.message}`);
  } finally {
    if (release) {
      try { await release(); }
      catch (error) { logger.warn(`[pmjs] cannot release asset preparation lock: ${error.message}`); }
    }
    result.durationMs = performance.now() - started;
    cancelled();
    if (result.cancelled && result.releaseCacheLease) {
      result.releaseCacheLease(); delete result.releaseCacheLease;
      await clearIndexes();
      result.installed = result.decrypted = result.audioViews = 0;
    }
    report(result.cancelled ? 'cancelled' : terminalPhase, '', true);
  }
  return result;
}

module.exports = { prepareAssets, validRecipes, validDescriptor, automaticRecipe, PROCESSOR_IDENTITY };
