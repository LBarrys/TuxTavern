'use strict';

const { createSubprocesses } = require('./subprocess.cjs');
const { installPromiseRejectionBridge } = require('./promise-rejections.cjs');

const { prepareMaps } = require('./map-preparation.cjs');

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { performance } = require('node:perf_hooks');
const { createStorage, createGameFilesystem } = require('./storage.cjs');
const { createMemoryReclaimer, memoryState } = require('./memory-reclamation.cjs');
const { prepareAssets, validRecipes } = require('./asset-preparation.cjs');
const hostTimers = require('node:timers');

function resolveDefaults(input) {
  let title = input.title;
  let width = input.width;
  let height = input.height;
  let assetPreparation = {};
  let preparedFrameCacheBytes = input.preparedFrameCacheBytes;
  let preparedCompactSampling = input.preparedCompactSampling;
  let preparedCropUploads = input.preparedCropUploads;
  let preparationFonts = [];
  let virtualFiles = input.virtualFiles;
  let configDirectory = process.cwd();
  let fullscreen = false;

  if (input.config) {
    const configPath = path.resolve(input.config);
    if (!fs.existsSync(configPath)) {
      throw new Error(`config file not found: ${configPath}`);
    }
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); }
    catch (error) { throw new Error(`invalid JSON in config file ${configPath}: ${error.message}`); }
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('configuration must be an object');
    if (title === undefined && cfg.title) title = cfg.title;
    if (width === undefined && cfg.display && cfg.display.width) width = Number(cfg.display.width);
    if (height === undefined && cfg.display && cfg.display.height) height = Number(cfg.display.height);
    if (cfg.fonts && typeof cfg.fonts === 'object') {
      preparationFonts = Object.values(cfg.fonts).flat().filter(font => typeof font === 'string');
    }
    assertDisableOptimizationsShape(cfg.disableOptimizations, configPath);
    if (virtualFiles === undefined) virtualFiles = cfg.virtualFiles;
    configDirectory = path.dirname(configPath);
    if (cfg.assetPreparation !== undefined) assetPreparation = cfg.assetPreparation;
    if (preparedFrameCacheBytes === undefined) preparedFrameCacheBytes = cfg.preparedFrameCacheBytes;
    if (preparedCompactSampling === undefined) preparedCompactSampling = cfg.preparedCompactSampling;
    if (preparedCropUploads === undefined) preparedCropUploads = cfg.preparedCropUploads;
  }

  if (input.gameRoot) {
    const rootPath = path.resolve(input.gameRoot);
    if (title === undefined) {
      const systemPath = path.join(rootPath, 'data', 'System.json');
      if (fs.existsSync(systemPath)) {
        try {
          const sys = JSON.parse(fs.readFileSync(systemPath, 'utf8'));
          if (sys && typeof sys.gameTitle === 'string' && sys.gameTitle.trim()) {
            title = sys.gameTitle.trim();
          }
        } catch (_) {}
      }
    }
    // MV games keep package.json beside www/, the folder that is run.
    let pkgPath = path.join(rootPath, 'package.json');
    if (!fs.existsSync(pkgPath) && path.basename(rootPath).toLowerCase() === 'www') {
      pkgPath = path.join(path.dirname(rootPath), 'package.json');
    }
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        fullscreen = !!(pkg.window && pkg.window.fullscreen);
        if (title === undefined && pkg.window && pkg.window.title) title = pkg.window.title;
        if (title === undefined && pkg.name) title = pkg.name;
        if (width === undefined && pkg.window && pkg.window.width) width = Number(pkg.window.width);
        if (height === undefined && pkg.window && pkg.window.height) height = Number(pkg.window.height);
      } catch (_) {}
    }
  }

  if (width === undefined) width = 816;
  if (height === undefined) height = 624;
  if (title === undefined) title = 'PMJS';

  if (!assetPreparation || typeof assetPreparation !== 'object' || Array.isArray(assetPreparation)) {
    throw new Error('assetPreparation must be an object');
  }
  assetPreparation = { enabled: true, maps: true, verifyHashes: false, pageCodec: 'lz4', workspaceBytes: 256 * 1024 * 1024, ...assetPreparation,
    ...(typeof input.assetPreparation === 'object' ? input.assetPreparation : {}) };
  if (input.assetPreparation === 'on' || input.assetPreparation === 'off') {
    assetPreparation.enabled = input.assetPreparation === 'on';
  } else if (input.assetPreparation !== undefined && typeof input.assetPreparation !== 'object') {
    throw new Error('assetPreparation must be on or off');
  }
  if (input.mapPreparation !== undefined) {
    if (!['on', 'off'].includes(input.mapPreparation)) throw new Error('mapPreparation must be on or off');
    assetPreparation.maps = input.mapPreparation === 'on';
  }
  if (typeof assetPreparation.maps !== 'boolean') throw new Error('assetPreparation.maps must be a boolean');
  if (!['png', 'lz4'].includes(assetPreparation.pageCodec)) throw new Error('assetPreparation.pageCodec must be png or lz4');
  if (typeof assetPreparation.verifyHashes !== 'boolean') throw new Error('assetPreparation.verifyHashes must be a boolean');
  if (!Number.isSafeInteger(assetPreparation.workspaceBytes) || assetPreparation.workspaceBytes < 0 ||
      assetPreparation.workspaceBytes > 256 * 1024 * 1024)
    throw new Error('assetPreparation.workspaceBytes must be an integer from 0 to 268435456');
  if (!assetPreparation.enabled) assetPreparation.maps = false;
  if (input.assetCacheRoot !== undefined) assetPreparation.cacheRoot = path.resolve(input.assetCacheRoot);
  else if (assetPreparation.cacheRoot !== undefined) {
    assetPreparation.cacheRoot = path.resolve(configDirectory, assetPreparation.cacheRoot);
  }
  if (input.assetRecipes !== undefined) assetPreparation.recipes = path.resolve(input.assetRecipes);
  else if (typeof assetPreparation.recipes === 'string') {
    assetPreparation.recipes = path.resolve(configDirectory, assetPreparation.recipes);
  }
  if (typeof assetPreparation.enabled !== 'boolean') throw new Error('assetPreparation.enabled must be a boolean');
  if (typeof assetPreparation.recipes === 'string') {
    assetPreparation.recipes = JSON.parse(fs.readFileSync(assetPreparation.recipes, 'utf8'));
  }
  assetPreparation.recipes = validRecipes(assetPreparation.recipes || []);
  // The window NW.js would open: filling the screen instead stretches and blurs the game.
  const windowSize = fullscreen ? null : width + 'x' + height;
  return { ...input, width, height, title, windowSize, assetPreparation, preparationFonts, virtualFiles,
    preparedFrameCacheBytes, preparedCompactSampling, preparedCropUploads };
}

function assertDisableOptimizationsShape(value, configPath) {
  if (value === undefined) return;
  const ok = Array.isArray(value) && value.every(id => typeof id === 'string' && id) &&
    new Set(value).size === value.length;
  if (!ok) {
    throw new Error(`disableOptimizations in ${configPath} must be an array of unique nonempty strings`);
  }
}

const PMJS_MV_LOGIC_HZ = 60;
const PMJS_SUPPORTED_RENDER_HZ = [30, 60, 120];

function parseTimingConfig(env, refreshRate = 0, vsync = true) {
  const source = env || {};
  if (source.PMJS_LOGIC_HZ !== undefined && source.PMJS_LOGIC_HZ !== '' &&
      Number(source.PMJS_LOGIC_HZ) !== PMJS_MV_LOGIC_HZ) {
    throw new Error(
      `PMJS_LOGIC_HZ must be ${PMJS_MV_LOGIC_HZ} ` +
      `(MV simulation is fixed at the authored rate): ${source.PMJS_LOGIC_HZ}`);
  }
  const rawCatchup = source.PMJS_CATCHUP_MODE;
  let catchupMode = 'burst';
  if (rawCatchup !== undefined && rawCatchup !== '') {
    if (rawCatchup !== 'smooth' && rawCatchup !== 'burst') {
      throw new Error(`PMJS_CATCHUP_MODE must be 'smooth' or 'burst': ${rawCatchup}`);
    }
    catchupMode = rawCatchup;
  }
  const uncappedFlag = source.PMJS_UNCAPPED === '1';
  const raw = source.PMJS_RENDER_HZ;
  // Unset draws once a refresh above 60 Hz, vsync pacing it: 60 frames shown on a 144/165 Hz
  // screen judder (Karryn's Prison on a 165 Hz display). At 60 Hz or less it is paced to 60, which
  // looks the same; an unknown rate counts as fast. Without vsync the timer paces it to the
  // refresh rate (60 when unknown), not as fast as it can.
  if (raw === undefined || raw === '') {
    if (!uncappedFlag && refreshRate > 0 && refreshRate <= 61) {
      return { logicHz: PMJS_MV_LOGIC_HZ, renderHz: 60, uncapped: false, renderPeriod: 1000 / 60, catchupMode };
    }
    if (!uncappedFlag && !vsync) {
      const hz = refreshRate > 0 ? refreshRate : 60;
      return { logicHz: PMJS_MV_LOGIC_HZ, renderHz: hz, uncapped: false, renderPeriod: 1000 / hz, catchupMode };
    }
    return { logicHz: PMJS_MV_LOGIC_HZ, renderHz: 0, uncapped: true, renderPeriod: Infinity, catchupMode };
  }
  const renderHz = Number(raw);
  if (renderHz === 0) {
    return { logicHz: PMJS_MV_LOGIC_HZ, renderHz: 0, uncapped: true,
      renderPeriod: Infinity, catchupMode };
  }
  if (!PMJS_SUPPORTED_RENDER_HZ.includes(renderHz)) {
    throw new Error(
      `PMJS_RENDER_HZ must be one of 0 (uncapped), ` +
      `${PMJS_SUPPORTED_RENDER_HZ.join(', ')}: ${raw}`);
  }
  if (uncappedFlag) {
    return { logicHz: PMJS_MV_LOGIC_HZ, renderHz: 0, uncapped: true,
      renderPeriod: Infinity, catchupMode };
  }
  return { logicHz: PMJS_MV_LOGIC_HZ, renderHz, uncapped: false,
    renderPeriod: 1000 / renderHz, catchupMode };
}

// With neither set: vsync, the draw rate then following the display (parseTimingConfig).
function resolveSwapDefault(env, timing) {
  const source = env || {};
  if (source.PMJS_SWAP_INTERVAL !== undefined && source.PMJS_SWAP_INTERVAL !== '') return null;
  if ((source.PMJS_RENDER_HZ === undefined || source.PMJS_RENDER_HZ === '') && source.PMJS_UNCAPPED !== '1') return '1';
  return timing.uncapped ? '0' : null;
}

function advanceDeadline(deadline, now, period) {
  let next = deadline + period;
  if (next < now - period) {
    next += Math.floor((now - next) / period) * period;
  }
  return next;
}

function validate(input) {
  const options = resolveDefaults(input);
  const requiredPaths = ['addon', 'gameRoot', 'bootstrap', 'saveRoot'];
  for (const name of requiredPaths) {
    if (typeof options[name] !== 'string' || !options[name]) {
      throw new Error(`${name} is required`);
    }
  }
  for (const name of ['width', 'height']) {
    if (!Number.isInteger(options[name]) || options[name] < 1 || options[name] > 16384) {
      throw new Error(`${name} must be an integer between 1 and 16384`);
    }
  }
  const configuredWarmBytes = options.imageWarmCacheBytes;
  const imageWarmCacheBytes = configuredWarmBytes === undefined ? undefined :
    Number(configuredWarmBytes);
  if (imageWarmCacheBytes !== undefined &&
      (!Number.isSafeInteger(imageWarmCacheBytes) || imageWarmCacheBytes < 0)) {
    throw new Error('imageWarmCacheBytes must be a non-negative safe integer');
  }
  const configuredFrameBytes = options.preparedFrameCacheBytes === undefined ?
    process.env.PMJS_PREPARED_FRAME_CACHE_BYTES : options.preparedFrameCacheBytes;
  const preparedFrameCacheBytes = configuredFrameBytes === undefined ? 32 * 1024 * 1024 :
    Number(configuredFrameBytes);
  if ((configuredFrameBytes !== undefined &&
       typeof configuredFrameBytes !== 'number' && typeof configuredFrameBytes !== 'string') ||
      !Number.isSafeInteger(preparedFrameCacheBytes) || preparedFrameCacheBytes < 0) {
    throw new Error('preparedFrameCacheBytes must be a non-negative safe integer');
  }
  for (const name of ['preparedCompactSampling', 'preparedCropUploads']) {
    if (options[name] !== undefined && typeof options[name] !== 'boolean') {
      throw new Error(`${name} must be a boolean`);
    }
  }
  if (options.greenworksModule !== undefined &&
      (typeof options.greenworksModule !== 'string' || !options.greenworksModule)) {
    throw new Error('greenworksModule must be a nonempty host module path');
  }
  return {
    ...options,
    ...(options.greenworksModule === undefined ? {} :
      { greenworksModule: path.resolve(options.greenworksModule) }),
    addon: path.resolve(options.addon),
    gameRoot: path.resolve(options.gameRoot),
    bootstrap: path.resolve(options.bootstrap),
    saveRoot: path.resolve(options.saveRoot),
    assetRoot: options.assetRoot ? path.resolve(options.assetRoot) : '',
    assetPreparation: { ...options.assetPreparation,
      cacheRoot: options.assetPreparation.cacheRoot || path.join(path.resolve(options.saveRoot), 'asset-cache') },
    ...(imageWarmCacheBytes === undefined ? {} : { imageWarmCacheBytes }),
    preparedFrameCacheBytes,
    preparedCompactSampling: options.preparedCompactSampling ?? true,
    preparedCropUploads: options.preparedCropUploads ?? true,
    title: options.title,
  };
}

function progressClock(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function stageKeyOf(phase) {
  return typeof phase === 'string' && phase.startsWith('map-') ? 'maps' : 'assets';
}

function stageProgress(current, elapsedMs, stageBaseline) {
  const stage = stageKeyOf(current.phase);
  if (!stageBaseline || stageBaseline.key !== stage) {
    stageBaseline = { key: stage, completed: current.completed || 0, elapsedMs };
  }
  return { baseline: stageBaseline, progress: { ...current, elapsedMs,
    stageElapsedMs: Math.max(0, elapsedMs - stageBaseline.elapsedMs),
    stageCompleted: stageBaseline.completed } };
}

function progressLines(progress) {
  const { phase, source = '', completed = 0, total = 0, generated = 0,
    hits = 0, fallback = 0, elapsedMs = 0, stageElapsedMs, stageCompleted } = progress;
  const mapStage = stageKeyOf(phase) === 'maps';
  const titles = {
    discover: 'Finding game assets', wait: 'Waiting for asset cache',
    validate: 'Checking cached assets', prepare: 'Preparing new assets',
    'audio-view': 'Preparing audio',
    'map-wait': 'Waiting for map cache', 'map-compile': 'Compiling maps',
    'map-pack': 'Packing maps', 'map-validate': 'Checking cached maps',
    ready: 'Checking game assets', install: 'Finishing asset preparation',
    cleanup: 'Finishing asset preparation', complete: 'Assets ready',
    cancelled: 'Asset preparation cancelled', error: 'Continuing with original assets',
  };
  const hasStageBaseline = stageElapsedMs !== undefined && stageCompleted !== undefined;
  const stageDone = hasStageBaseline ? Math.max(0, completed - stageCompleted) : completed;
  const stageTime = hasStageBaseline ? stageElapsedMs : elapsedMs;
  const rate = stageTime > 0 && stageDone > 0 ? stageDone * 1000 / stageTime : null;
  const remaining = Math.max(0, total - completed);
  const working = phase === 'validate' || phase === 'prepare' ||
    phase === 'map-compile' || phase === 'map-pack' || phase === 'map-validate';
  const unit = mapStage ? 'maps/s' : 'files/s';
  const lines = [titles[phase] || (mapStage ? 'Preparing maps' : 'Preparing game assets'),
    phase === 'discover' ? 'Counting files...' :
      `${completed} / ${total} done (${total ? Math.floor(completed * 100 / total) : 100}%)  |  ${remaining} left`,
    source ? `Current file: ${source.replace(/[\r\n\t]/g, ' ')}` : '',
    mapStage ? `Maps: ${generated} new, ${hits} reused  |  Skipped: ${fallback}`
      : `Cache: ${generated} new, ${hits} reused  |  Originals: ${fallback}`,
    `Elapsed: ${progressClock(elapsedMs)}  |  Average: ${rate === null ? 'estimating...' : `${rate.toFixed(1)} ${unit}`}`];
  if (!progress.terminal && total && remaining && rate !== null && stageDone >= 3 &&
      (phase === 'ready' || working)) {
    lines.push(`Estimated time left: ${progressClock(remaining * 1000 / rate)}`);
  } else if (phase === 'prepare') {
    lines.push('Large files can take longer. Original files are preserved.');
  } else if (phase === 'wait' || phase === 'map-wait') {
    lines.push('Another launch is preparing this cache.');
  } else if (phase === 'discover' || phase === 'validate' || phase === 'map-validate') {
    lines.push('Existing prepared assets are reused when unchanged.');
  } else if (phase === 'install' || phase === 'cleanup') {
    lines.push('All files checked; finishing up...');
  }
  return lines;
}

function createPreparationLog(details, { log = message => console.log(message), now = () => performance.now() } = {}) {
  const started = now();
  let updated = started, phaseStarted = started, progressAt = started, finished = false;
  let current = { phase: 'start', source: '', completed: 0, total: 0, generated: 0, hits: 0, fallback: 0 };
  const phases = {};
  const elapsed = value => Math.max(0, value).toFixed(1);
  const emit = (event, fields) => log(`[pmjs] preparation stage=${details.stage} event=${event} ${fields}`);
  emit('start', `started_at=${new Date().toISOString()} codec=${details.codec} ` +
    `verify_hashes=${details.verifyHashes} cache_root=${JSON.stringify(details.cacheRoot)}`);
  function progress(value) {
    if (finished) return;
    const time = now();
    if (['phase', 'source', 'completed', 'generated', 'hits', 'fallback'].some(key => current[key] !== value[key])) progressAt = time;
    if (current.phase !== value.phase) {
      phases[current.phase] = (phases[current.phase] || 0) + time - phaseStarted;
      phaseStarted = time;
      if (!(value.phase in phases) || /^(map-)?(discover|wait|catalog|install|publish|cleanup)$/.test(value.phase))
        emit('phase', `phase=${value.phase} elapsed_ms=${elapsed(time - started)} source=${JSON.stringify(value.source || '')}`);
    }
    current = value;
  }
  return {
    progress,
    heartbeat() {
      const time = now();
      if (finished || time - updated < 10000) return;
      updated = time;
      emit('progress', `phase=${current.phase} elapsed_ms=${elapsed(time - started)} ` +
        `phase_elapsed_ms=${elapsed(time - phaseStarted)} no_progress_ms=${elapsed(time - progressAt)} ` +
        `completed=${current.completed || 0} total=${current.total || 0} generated=${current.generated || 0} ` +
        `hits=${current.hits || 0} fallback=${current.fallback || 0} source=${JSON.stringify(current.source || '')}`);
    },
    finish(result, error) {
      if (finished) return;
      finished = true;
      const time = now();
      phases[current.phase] = (phases[current.phase] || 0) + time - phaseStarted;
      const status = error ? 'failed' : result.cancelled ? 'cancelled' : result.error ? 'failed' :
        result.failedFiles || result.installFailures || result.installed < result.prepared ? 'partial' : 'complete';
      const reused = (result.hits || 0) + (result.compilationHits || 0);
      const cache = status !== 'complete' ? 'incomplete' : result.generated ? (reused ? 'mixed' : 'cold') :
        (reused || result.catalogHit ? 'warm' : 'empty');
      emit('finish', `status=${status} cache=${cache} catalog_hit=${result.catalogHit === true} ` +
        `catalog=${result.catalogStatus || 'not-checked'}${result.catalogChanged ? '(' + result.catalogChanged.join(',') + ')' : ''} duration_ms=${elapsed(time - started)} ` +
        `codec=${details.codec} verify_hashes=${details.verifyHashes} cache_root=${JSON.stringify(details.cacheRoot)} ` +
        `generated=${result.generated || 0} hits=${result.hits || 0} fallback=${result.fallback ?? result.refused ?? 0} ` +
        `total=${result.total ?? result.maps?.length ?? 0} prepared=${result.prepared ?? result.selected ?? 0} ` +
        `installed=${result.installed || 0} failed_files=${result.failedFiles || 0} install_failures=${result.installFailures || 0} ` +
        `hashed_files=${result.validation?.hashedFiles || 0} ` +
        `hashed_bytes=${result.validation?.hashedBytes || 0} reused_files=${result.validation?.reusedFiles || 0} ` +
        `phase_ms=${JSON.stringify(Object.fromEntries(Object.entries(phases).map(([phase, ms]) => [phase, Number(elapsed(ms))])))} ` +
        `error=${JSON.stringify(error?.message || result.error || result.catalogError || '')}`);
    }
  };
}

// Diagnostics keep counts and scalars only: retained entry lists and callbacks would hold every
// prepared image and map record for the whole session (upstream PMJS 4d33e10).
function summarizePreparation(value) {
  const summary = {};
  for (const [key, item] of Object.entries(value || {})) {
    if (item === null || ['number', 'boolean', 'string'].includes(typeof item)) summary[key] = item;
    else if (Array.isArray(item)) summary[key + 'Count'] = item.length;
  }
  for (const key of ['maps', 'inventory', 'validation', 'activation', 'phaseMs', 'hashCategories']) {
    const item = value?.[key];
    if (item && typeof item === 'object' && !Array.isArray(item)) summary[key] = summarizePreparation(item);
  }
  return summary;
}

async function prepareStartupAssets(options, native) {
  const preparationStarted = performance.now();
  console.log(`[pmjs] preparation event=start workspace_bytes=${options.assetPreparation.workspaceBytes} ` +
    `processor=${JSON.stringify(native.assets.preparationVersion || null)} ` +
    `lz4_version=${JSON.stringify(native.assets.preparationLz4Version || null)}`);
  let cancelled = false;
  let preparationFailed = false;
  let preparationError;
  const failPreparation = error => {
    if (!preparationFailed) preparationError = error;
    preparationFailed = true;
    cancelled = true;
  };
  const screenStarted = performance.now();
  let screenUpdated = -Infinity;
  let current = { completed: 0, total: 0, phase: 'discover' };
  let stageBaseline = null;
  const showProgress = () => {
    if (preparationFailed || (cancelled && !current.terminal) ||
        typeof native.runtime.preparationProgress !== 'function') return;
    const elapsedMs = performance.now() - screenStarted;
    // Coalesce file notifications before formatting or crossing into native drawing.
    if (!current.terminal && elapsedMs - screenUpdated < 500) return;
    screenUpdated = elapsedMs;
    const stepped = stageProgress(current, elapsedMs, stageBaseline);
    stageBaseline = stepped.baseline;
    const progress = stepped.progress;
    native.runtime.preparationProgress({ ...progress, lines: progressLines(progress),
      fonts: options.preparationFonts });
  };
  showProgress();
  let activeLog;
  const pump = setInterval(() => {
    if (cancelled) return;
    try {
      if (!native.pollEvents()) cancelled = true;
      activeLog?.heartbeat();
      showProgress();
    } catch (error) { failPreparation(error); }
  }, 16);
  let preparation, preparationStatus = 'failed';
  try {
    activeLog = createPreparationLog({ stage: 'images', codec: options.assetPreparation.pageCodec,
      cacheRoot: options.assetPreparation.cacheRoot, verifyHashes: options.assetPreparation.verifyHashes });
    preparation = await prepareAssets({ gameRoot: options.gameRoot,
      cacheRoot: options.assetPreparation.cacheRoot, recipes: options.assetPreparation.recipes, native,
      verifyHashes: options.assetPreparation.verifyHashes,
      workspaceBytes: options.assetPreparation.workspaceBytes,
      pageCodec: options.assetPreparation.pageCodec,
      shouldCancel: () => cancelled,
      onProgress: progress => {
        activeLog.progress(progress);
        current = progress;
        try { showProgress(); }
        catch (error) { failPreparation(error); }
      } });
    activeLog.finish(preparation, preparationFailed ? preparationError : undefined);
    console.log(`[pmjs] asset preparation generated=${preparation.generated} hits=${preparation.hits} ` +
      `decrypted=${preparation.decrypted} audio_views=${preparation.audioViews} fallback=${preparation.fallback} ` +
      `hashed_files=${preparation.validation?.hashedFiles || 0} hashed_bytes=${preparation.validation?.hashedBytes || 0} ` +
      `reused_files=${preparation.validation?.reusedFiles || 0} duration_ms=${preparation.durationMs.toFixed(1)}`);
    if (!cancelled && options.assetPreparation.maps) {
      activeLog = createPreparationLog({ stage: 'maps', codec: 'png',
        cacheRoot: path.join(options.assetPreparation.cacheRoot, 'maps'), verifyHashes: options.assetPreparation.verifyHashes });
      current = { phase: 'map-discover', completed: 0, total: 0 };
      preparation.maps = await prepareMaps({ gameRoot: options.gameRoot,
        cacheRoot: options.assetPreparation.cacheRoot, native, width: options.width, height: options.height,
        verifyHashes: options.assetPreparation.verifyHashes, virtualFiles: options.virtualFiles || {},
        shouldCancel: () => cancelled, onProgress: progress => {
          activeLog.progress(progress); current = progress;
          try { showProgress(); }
          catch (error) { failPreparation(error); }
        } });
      const maps = preparation.maps;
      activeLog.finish(maps, preparationFailed ? preparationError : undefined);
      console.log(`[pmjs] map preparation generated=${maps.generated} hits=${maps.hits} ` +
        `compilation_hits=${maps.compilationHits} selected=${maps.selected} ` +
        `native_packs=${maps.nativePacks} ` +
        `hashed_files=${maps.validation?.hashedFiles || 0} hashed_bytes=${maps.validation?.hashedBytes || 0} ` +
        `reused_files=${maps.validation?.reusedFiles || 0} duration_ms=${maps.durationMs.toFixed(1)}`);
    }
    preparationStatus = preparationFailed ? 'failed' :
      cancelled || preparation.cancelled || preparation.maps?.cancelled ? 'cancelled' :
        preparation.error || preparation.maps?.error ? 'failed' :
          preparation.failedFiles || preparation.installFailures ? 'partial' : 'complete';
  } catch (error) {
    activeLog?.finish({ ...current, cancelled }, preparationFailed ? preparationError : error);
    throw preparationFailed ? preparationError : error;
  } finally {
    clearInterval(pump);
    console.log(`[pmjs] preparation event=finish status=${preparationStatus} duration_ms=${(performance.now() - preparationStarted).toFixed(1)}`);
  }
  if (preparationFailed) throw preparationError;
  // Counts only: run() lasts the whole game, and the entries it kept held Karryn's Prison's
  // 19,520-image catalog (about 90 MB of heap) after the native side had installed it.
  return { stats: summarizePreparation(preparation), cancelled: cancelled || !!preparation.cancelled,
    invalidateImages: preparation.invalidateCatalog,
    invalidateMaps: preparation.maps && preparation.maps.invalidateCatalog };
}

// NW.js runs from the folder of Game.exe and its package.json: above www/ in MV games, so guest paths like
// www/data name the game root there, even when www/ keeps a stray package.json (Satisfy Him).
function gamePackage(gameRoot) {
  const root = path.resolve(gameRoot);
  const above = path.basename(root).toLowerCase() === 'www' ? path.join(path.dirname(root), 'package.json') : null;
  const file = [path.join(root, 'package.json'), above].find(filename => filename && fs.existsSync(filename));
  return { manifest: file ? JSON.parse(fs.readFileSync(file, 'utf8')) : {},
    subdirectory: above && fs.existsSync(above) ? path.basename(root) : null };
}

async function run(input) {
  // Shared scene walks meet many display-object subclass shapes; V8's default (4) deoptimizes them.
  require('node:v8').setFlagsFromString('--max-valid-polymorphic-map-count=128');
  const startupStarted = performance.now();
  const options = validate(input);
  console.log(`[pmjs] startup event=start started_at=${new Date().toISOString()} ` +
    `preparation=${options.assetPreparation.enabled ? 'on' : 'off'} maps=${options.assetPreparation.maps ? 'on' : 'off'}`);
  const hostProcess = process;
  // Load host addons before the bootstrap installs the guest process and require.
  const greenworks = options.greenworksModule ? require(options.greenworksModule) : null;
  if (options.greenworksModule && (!greenworks || typeof greenworks.initAPI !== 'function' ||
      typeof greenworks.isSteamRunning !== 'function')) {
    throw new Error('Greenworks backend must export initAPI and isSteamRunning');
  }

  let timing = parseTimingConfig(hostProcess.env);
  const swapDefault = resolveSwapDefault(hostProcess.env, timing);
  if (swapDefault !== null) hostProcess.env.PMJS_SWAP_INTERVAL = swapDefault;
  if (!hostProcess.env.PMJS_WINDOW_SIZE && options.windowSize) {
    hostProcess.env.PMJS_WINDOW_SIZE = options.windowSize;
  }
  const native = require(options.addon);
  native.initialize({ gameRoot: options.gameRoot, assetRoot: options.assetRoot,
    width: options.width, height: options.height, windowTitle: options.title,
    programCacheRoot: path.join(options.assetPreparation.cacheRoot, 'programs'),
    ...(options.imageWarmCacheBytes === undefined ? {} :
      { imageWarmCacheBytes: options.imageWarmCacheBytes }),
    preparedFrameCacheBytes: options.preparedFrameCacheBytes,
    preparedCompactSampling: options.preparedCompactSampling,
    preparedCropUploads: options.preparedCropUploads });
  const memoryReclaimer = createMemoryReclaimer({ native, readMemory: () => memoryState(),
    readRss: () => process.memoryUsage.rss(), now: () => performance.now() });
  console.log(`[pmjs] startup stage=host-initialized elapsed_ms=${(performance.now() - startupStarted).toFixed(1)}`);
  if (swapDefault === '1') {
    const state = native.runtime.windowState ? native.runtime.windowState() : {};
    timing = parseTimingConfig(hostProcess.env, state.refreshRate || 0, state.vsync !== false);
    console.log(`[pmjs] display_hz=${state.refreshRate || 'unknown'}: ` + (timing.uncapped ?
      'drawing once a refresh, with vsync' : `drawing at ${timing.renderHz}` + (state.vsync === false ? ', no vsync' : ' with vsync')));
  }
  let pendingInvalidations = 0, retryInvalidationAt = 0;
  let invalidateImages, invalidateMaps;
  let dispatcher;
  let removePromiseRejectionBridge;
  let subprocesses, reloadRequested = false, finishSession;
  let cancelFrameSchedule = () => {};
  native.assets.invalidateMapCatalog = () => { pendingInvalidations |= 2; };
  function flushPreparationInvalidations(force = false) {
    if (typeof native.assets.consumePreparationInvalidations === 'function')
      pendingInvalidations |= native.assets.consumePreparationInvalidations();
    if (!pendingInvalidations || (!force && performance.now() < retryInvalidationAt)) return;
    if ((pendingInvalidations & 1) && invalidateImages && invalidateImages()) pendingInvalidations &= ~1;
    if ((pendingInvalidations & 2) && invalidateMaps && invalidateMaps()) pendingInvalidations &= ~2;
    retryInvalidationAt = performance.now() + 1000;
  }
  try {
    native.storage = createStorage(options.saveRoot);
    native.fs = createGameFilesystem(native.fs, path.join(options.saveRoot, 'game-files'));
    if (options.assetPreparation.enabled) {
      const startup = await prepareStartupAssets(options, native);
      invalidateImages = startup.invalidateImages;
      invalidateMaps = startup.invalidateMaps;
      native.assets.preparationStats = startup.stats;
      if (startup.cancelled) { native.runtime.quit(); return; }
      memoryReclaimer.atBoundary('startup');
    } else if (native.assets && typeof native.assets.installPrepared === 'function') {
      native.assets.installPrepared([]);
      if (native.assets.installDecrypted) native.assets.installDecrypted([]);
    }
    native.assets.mapPreparationEnabled = options.assetPreparation.maps;
    console.log(`[pmjs] map preparation=${options.assetPreparation.maps ? "on" : "off"}`);
    native.runtime.now = () => performance.now();
    native.runtime.platform = () => ({ platform: process.platform, arch: process.arch });
    function executeScript(source, filename) {
      const evaluate = () => vm.runInThisContext(source, { filename });
      const tasks = globalThis.PMJS && globalThis.PMJS.tasks;
      return tasks ? tasks.runGuest('browser', evaluate) : evaluate();
    }
    native.runtime.loadScript = (relative, transformSource) => {
      let source = native.fs.readText(relative);
      if (source === null) throw new Error(`cannot load script: ${relative}`);
      if (transformSource) source = transformSource(source);
      return executeScript(source, path.join(options.gameRoot, relative));
    };
    native.runtime.runScript = source => executeScript(String(source), 'inline-script.js');
    const gamePackageInfo = gamePackage(options.gameRoot);
    native.runtime.manifest = gamePackageInfo.manifest;
    if (gamePackageInfo.subdirectory) native.runtime.gameSubdirectory = gamePackageInfo.subdirectory;
    native.runtime.arguments = options.guestArguments || [];
    native.runtime.reload = () => {
      if (reloadRequested) return true;
      if (!options.supervised) throw new Error('Session reload requires the runtime supervisor');
      try {
        if (globalThis.pmjsSteam) globalThis.pmjsSteam.flush();
        else if (globalThis.pmjsAchievements && globalThis.pmjsAchievements.initialized) globalThis.pmjsAchievements.flush();
      } catch (error) { console.error('[pmjs] reload blocked by save failure:', error); return false; }
      reloadRequested = true;
      if (dispatcher) dispatcher.stop();
      native.runtime.quit();
      if (finishSession) finishSession();
      return true;
    };
    subprocesses = createSubprocesses({ tasks: () => globalThis.PMJS.tasks,
      resolveDirectory: directory => {
        const virtual = path.posix.resolve('/game', String(directory).replace(/\\/g, '/'));
        const storage = virtual === '/save' || virtual.startsWith('/save/');
        const host = storage ? native.storage : native.fs;
        const relative = virtual === '/save' || virtual === '/game' ? '.' :
          storage ? virtual.slice(6) : virtual.startsWith('/game/') ? virtual.slice(6) : null;
        if (relative === null) throw new Error('working directory is outside the virtual filesystem');
        const physical = host.resolvePath(relative);
        if (physical === null) throw Object.assign(new Error('working directory does not exist'), { code: 'ENOENT' });
        return physical;
      }, openExternal: url => native.runtime.openExternal(url) });
    native.runtime.childProcess = subprocesses.api;
    const hostSetTimeout = hostTimers.setTimeout;
    const hostSetImmediate = hostTimers.setImmediate;
    native.runtime.scheduling = { ...hostTimers, nextTick: hostProcess.nextTick.bind(hostProcess) };
    const physicalDisplay = (native.runtime && typeof native.runtime.displaySize === 'function')
      ? native.runtime.displaySize()
      : { width: 640, height: 480 };
    function hostFilesystem(service) {
      const methods = new Map();
      for (const name of Reflect.ownKeys(service)) {
        const value = Reflect.get(service, name);
        if (typeof value !== 'function' || methods.has(value)) continue;
        methods.set(value, function(...args) {
          const tasks = globalThis.PMJS && globalThis.PMJS.tasks;
          return tasks ? tasks.runHost(value, service, args) : value.apply(service, args);
        });
      }
      return new Proxy(service, {
        get(target, name) {
          const value = Reflect.get(target, name);
          // Guest replacements must keep their identity for guarded restoration.
          return methods.get(value) || value;
        }
      });
    }
    globalThis.NativeHost = { runtime: native.runtime, render: native.render,
      plugins: native.plugins, mv: native.mv, compression: native.compression,
      scene: native.scene, images: native.images, assets: native.assets, fs: hostFilesystem(native.fs),
      storage: hostFilesystem(native.storage), input: native.input, canvas: native.canvas,
      media: native.media, dialog: native.dialog, effects: native.effects,
      greenworks };
    globalThis.__pmjsBuiltinRequire = require;
    globalThis.__pmjsNativeRuntime = true;
    globalThis.__pmjsTimingConfig = {
      renderHz: timing.renderHz,
      catchupMode: timing.catchupMode
    };
    globalThis.__pmjsGameInfo = {
      title: options.title,
      width: options.width,
      height: options.height,
      displayWidth: physicalDisplay.width,
      displayHeight: physicalDisplay.height
    };
    if (!native.pollEvents()) { native.runtime.quit(); return; }
    // Preparation input belongs to the host screen, not the guest's first step.
    native.input.snapshot();
    native.input.consumePressed();
    try {
      vm.runInThisContext(fs.readFileSync(options.bootstrap, 'utf8'), {
        filename: options.bootstrap, displayErrors: true,
      });
    } finally {
      dispatcher = globalThis.PMJS && globalThis.PMJS.tasks;
    }
    if (typeof globalThis.__pmjsTick !== 'function' ||
        typeof globalThis.__pmjsRender !== 'function') {
      throw new Error('bootstrap did not install __pmjsTick and __pmjsRender');
    }
    removePromiseRejectionBridge = installPromiseRejectionBridge(hostProcess, {
      getTasks: () => dispatcher,
      reportUnhandled: (reason, promise, origin) => {
        if (typeof globalThis.pmjsReportUnhandledPromiseRejection !== 'function') throw reason;
        globalThis.pmjsReportUnhandledPromiseRejection(reason, promise, origin);
      },
      reportHandled: (promise, origin) => {
        if (typeof globalThis.pmjsReportHandledPromiseRejection !== 'function') return;
        globalThis.pmjsReportHandledPromiseRejection(promise, origin);
      }
    });

    if (reloadRequested) return { reload: true };
    const period = timing.renderPeriod;
    let deadline = timing.uncapped ? 0 : native.runtime.monotonicNow() + period;
    console.log(`[pmjs] timing logic_hz=${timing.logicHz} ` +
      (timing.uncapped ? 'render_hz=uncapped' : `render_hz=${timing.renderHz}`));
    console.log(`[pmjs] ready size=${options.width}x${options.height} startup_ms=${(performance.now() - startupStarted).toFixed(1)}`);
    await new Promise((resolve, reject) => {
      finishSession = resolve;
      native.runtime.scheduling.onFatal = reject;
      let frameHandle, immediateFrame = false, previousFullscreen;
      cancelFrameSchedule = () => {
        if (immediateFrame) hostTimers.clearImmediate(frameHandle);
        else hostTimers.clearTimeout(frameHandle);
        frameHandle = undefined;
      };
      function schedule() {
        if (dispatcher && dispatcher.stopped) return;
        if (timing.uncapped) { immediateFrame = true; frameHandle = hostSetImmediate(tick); return; }
        const delay = Math.max(0, deadline - native.runtime.monotonicNow());
        immediateFrame = delay < 1;
        frameHandle = immediateFrame ? hostSetImmediate(tick) : hostSetTimeout(tick, delay);
      }
      function tick() {
        frameHandle = undefined;
        if (dispatcher && dispatcher.stopped) return;
        try {
          flushPreparationInvalidations();
          if (!native.pollEvents()) { flushPreparationInvalidations(true); resolve(); return; }
          const events = globalThis.__pmjsDispatchWindowEvents && typeof native.runtime.windowEvents === 'function'
            ? native.runtime.windowEvents() : null;
          let windowState;
          if (typeof globalThis.__pmjsUpdateWindowState === 'function') {
            windowState = native.runtime.windowState();
            globalThis.__pmjsUpdateWindowState(windowState, events);
          }
          if (events) {
            if (events.length || !windowState || windowState.fullscreen !== previousFullscreen) {
              if (dispatcher) dispatcher.enqueue(() => globalThis.__pmjsDispatchWindowEvents(events), { errorMode: 'event' });
              else globalThis.__pmjsDispatchWindowEvents(events);
            }
            previousFullscreen = windowState && windowState.fullscreen;
          }
          if (typeof globalThis.__pmjsReceiveInput === 'function' &&
              typeof native.input.snapshot === 'function') {
            globalThis.__pmjsReceiveInput(native.input.snapshot());
          }
          const now = performance.now();
          const frame = () => {
            native.beginFrame();
            return Promise.resolve(globalThis.__pmjsTick(now)).then(() => {
              if (dispatcher && dispatcher.stopped) return;
              globalThis.__pmjsRender(now);
              native.renderFrame();
              if (globalThis.__pmjsAfterPresent) globalThis.__pmjsAfterPresent();
              native.swapFrame();
              flushPreparationInvalidations();
            });
          };
          const complete = dispatcher ? dispatcher.runFrame(frame) : frame();
          complete.then(() => {
            memoryReclaimer.poll();
            if (memoryReclaimer.pending) {
              // Engines without a boundary hook (MZ) still get the critical-pressure trim.
              memoryReclaimer.atBoundary(typeof globalThis.__pmjsMemoryReclamationBoundary === 'function' ?
                globalThis.__pmjsMemoryReclamationBoundary() : null);
            }
            if (!timing.uncapped) {
              deadline = advanceDeadline(deadline, native.runtime.monotonicNow(), period);
            }
            schedule();
          }, reject);
        } catch (error) {
          reject(error);
        }
      }
      schedule();
    });
    if (globalThis.pmjsSteam) globalThis.pmjsSteam.flush();
    else if (globalThis.pmjsAchievements && globalThis.pmjsAchievements.initialized) globalThis.pmjsAchievements.flush();
    return { reload: reloadRequested };
  } catch (error) {
    try { flushPreparationInvalidations(true); } catch (_) {}
    try { native.runtime.quit(); } catch (_) {}
    throw error;
  } finally {
    if (removePromiseRejectionBridge) removePromiseRejectionBridge();
    cancelFrameSchedule();
    if (dispatcher) dispatcher.stop();
    if (subprocesses) await subprocesses.stop();
  }
}

module.exports = { run, gamePackage, summarizePreparation, createPreparationLog, validate, resolveDefaults, progressLines, stageProgress, stageKeyOf, parseTimingConfig, resolveSwapDefault, advanceDeadline,
  PMJS_MV_LOGIC_HZ, PMJS_SUPPORTED_RENDER_HZ };
