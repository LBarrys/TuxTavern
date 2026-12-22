'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');

const HASH = /^[a-f0-9]{64}$/;
const FUSE_SUPER_MAGIC = 0x65735546;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

async function writeJson(file, value, flush = true) {
  const handle = await fsp.open(file, 'wx');
  try {
    await handle.writeFile(JSON.stringify(value) + '\n');
    if (flush) await handle.sync();
  } finally { await handle.close(); }
}

function fileIdentity(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs].join(':');
}

async function preparationFiles(directory, verifyHashes = false) {
  const index = path.join(directory, 'verified-files.json');
  let previous = {}, previousHash;
  try {
    const saved = JSON.parse(await fsp.readFile(index, 'utf8'));
    if (saved.version === 1 && saved.files && saved.hash === digest(JSON.stringify(saved.files))) {
      previous = saved.files; previousHash = saved.hash;
    }
  } catch (_) { /* Missing or interrupted receipts require full verification. */ }
  const files = {}, known = new Map(), jsonValues = new Map(), filesystemTypes = new Map();
  const stats = { hashedFiles: 0, hashedBytes: 0, reusedFiles: 0, jsonReads: 0, jsonReuses: 0 };
  const identity = fileIdentity;
  // One 256 KiB buffer, reused between hashes, reads a file in a quarter of a stream's calls. A
  // concurrent hash takes its own while this one is lent out.
  let readBuffer;
  // FUSE file systems (sshfs, rclone) may number inodes afresh on each mount; there a receipt
  // still holds when everything but the inode matches.
  function matchesReceipt(receipt, signature, file, stat) {
    if (!receipt || !HASH.test(receipt.hash)) return false;
    if (receipt.identity === signature) return true;
    if (!/^\d+(?::\d+){5}$/.test(receipt.identity || '')) return false;
    const before = receipt.identity.split(':'), after = signature.split(':');
    if (before.some((value, i) => i !== 1 && value !== after[i])) return false;
    if (!filesystemTypes.has(stat.dev)) {
      let type;
      try { type = fs.statfsSync(file).type; } catch (_) { type = null; }
      filesystemTypes.set(stat.dev, type);
    }
    return filesystemTypes.get(stat.dev) === FUSE_SUPER_MAGIC;
  }
  async function inspect(file) {
    file = path.resolve(file);
    const before = await fsp.lstat(file, { bigint: true });
    if (!before.isFile()) throw new Error('preparation input is not a regular file');
    const signature = identity(before);
    const cached = previous[file];
    const retained = known.get(signature);
    let header = retained?.header;
    const receipt = !verifyHashes && matchesReceipt(cached, signature, file, before) ? cached : null;
    let checksum = !verifyHashes && (retained?.hash || receipt?.hash);
    const reused = !!checksum;
    if (reused) ++stats.reusedFiles;
    else {
      const hasher = crypto.createHash('sha256');
      header = Buffer.alloc(0);
      const buffer = readBuffer || Buffer.allocUnsafe(256 * 1024);
      readBuffer = undefined;
      let handle;
      try {
        handle = await fsp.open(file, 'r');
        for (;;) {
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
          if (!bytesRead) break;
          const chunk = buffer.subarray(0, bytesRead);
          hasher.update(chunk);
          if (header.length < 32) header = Buffer.concat([header, chunk.subarray(0, 32 - header.length)]);
        }
      } finally {
        try { await handle?.close(); }
        finally { readBuffer ||= buffer; }
      }
      checksum = hasher.digest('hex');
      ++stats.hashedFiles; stats.hashedBytes += Number(before.size);
      const after = await fsp.lstat(file, { bigint: true });
      if (!after.isFile() || identity(after) !== signature) throw new Error('preparation input changed while verifying');
    }
    files[file] = { identity: receipt?.identity || signature, hash: checksum };
    known.set(signature, { hash: checksum, header });
    return { hash: checksum, reused, size: Number(before.size), header };
  }
  async function hash(file) { return (await inspect(file)).hash; }
  // Writes a new file from chunks and hashes it in the same pass, so it need not be read back
  // (upstream 0a1ec50). A failed write, size or close removes the file and records nothing.
  async function writeVerified(target, chunks, { expectedSize } = {}) {
    target = path.resolve(target);
    let output, created = false;
    try {
      output = await fsp.open(target, 'wx'); created = true;
      const hasher = crypto.createHash('sha256');
      let header = Buffer.alloc(0), size = 0;
      for await (const chunk of chunks) {
        size += chunk.length;
        if (expectedSize !== undefined && size > expectedSize) throw new Error('output size differs');
        hasher.update(chunk);
        if (header.length < 32) header = Buffer.concat([header, chunk.subarray(0, 32 - header.length)]);
        await output.writeFile(chunk);
      }
      if (expectedSize !== undefined && size !== expectedSize) throw new Error('output size differs');
      const checksum = hasher.digest('hex');
      ++stats.hashedFiles; stats.hashedBytes += size;
      const written = await output.stat({ bigint: true });
      await output.close(); output = undefined;
      const signature = identity(written);
      if (!written.isFile() || Number(written.size) !== size || signature !== identity(await fsp.lstat(target, { bigint: true })))
        throw new Error('output changed while writing');
      files[target] = { identity: signature, hash: checksum };
      known.set(signature, { hash: checksum, header });
      return { hash: checksum, header, size };
    } catch (error) {
      if (created) await fsp.rm(target, { force: true });
      throw error;
    } finally { await output?.close(); }
  }
  async function validatedJson(file, validate) {
    file = path.resolve(file);
    const before = await fsp.lstat(file, { bigint: true });
    if (!before.isFile()) return null;
    const signature = identity(before), cached = previous[file] || jsonValues.get(signature);
    const reused = !verifyHashes && cached?.identity === signature && cached.json !== undefined;
    let value, checksum;
    if (reused) { value = cached.json; checksum = cached.hash; ++stats.jsonReuses; }
    else {
      const bytes = await fsp.readFile(file);
      value = parseGameJson(bytes); checksum = digest(bytes); ++stats.jsonReads;
    }
    if (!await validate(value, reused)) return null;
    const after = await fsp.lstat(file, { bigint: true });
    if (!after.isFile() || identity(after) !== signature) return null;
    files[file] = { identity: signature, hash: checksum, json: value };
    jsonValues.set(signature, files[file]);
    return value;
  }
  async function save() {
    const checksum = digest(JSON.stringify(files));
    if (checksum === previousHash) return;
    const temporary = index + '.stage-' + crypto.randomBytes(6).toString('hex');
    try {
      await fsp.writeFile(temporary, JSON.stringify({ version: 1, files, hash: checksum }) + '\n', { flag: 'wx' });
      await fsp.rename(temporary, index);
    } finally { await fsp.rm(temporary, { force: true }); }
  }
  return { hash, inspect, writeVerified, validatedJson, save, stats };
}

// A game's JSON as a browser reads it: the text decoder drops a UTF-8 byte order mark (Secret
// Dawn's data/System.json starts with one; TuxTavern).
function parseGameJson(bytes) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

module.exports = { preparationFiles, writeJson, fileIdentity, parseGameJson };

