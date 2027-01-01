'use strict';

// Minimal read-only ZIP reader for BIOS checks (Phase 6), Node built-ins
// only. It lists members from the central directory and hashes a member's
// uncompressed bytes (stored or deflate). Nothing is extracted or written.
// Not supported, reported as such: ZIP64, encrypted members, compression
// methods other than stored/deflate, multi-disk archives.

const crypto = require('crypto');
const fs = require('fs');
const zlib = require('zlib');
const { crc32 } = require('./zipWriter');

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const DESCRIPTOR_SIGNATURE = 0x08074b50;
const EOCD_MIN_SIZE = 22;
const MAX_COMMENT = 0xffff;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
// A BIOS ZIP lists a few members; a central directory larger than this is
// not one (and is not read into memory).
const MAX_CENTRAL_DIRECTORY_BYTES = 1024 * 1024;

class ZipError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ZipError';
    this.code = code;
  }
}

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const read = fs.readSync(fd, buffer, offset, length - offset, position + offset);
    if (read === 0) break;
    offset += read;
  }
  return offset === length ? buffer : buffer.subarray(0, offset);
}

function findEndOfCentralDirectory(fd, fileSize) {
  const tailLength = Math.min(fileSize, EOCD_MIN_SIZE + MAX_COMMENT);
  const tail = readAt(fd, fileSize - tailLength, tailLength);
  for (let i = tail.length - EOCD_MIN_SIZE; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD_SIGNATURE) {
      return {
        disk: tail.readUInt16LE(i + 4),
        centralDisk: tail.readUInt16LE(i + 6),
        entries: tail.readUInt16LE(i + 10),
        size: tail.readUInt32LE(i + 12),
        offset: tail.readUInt32LE(i + 16),
      };
    }
  }
  throw new ZipError('not-zip', 'No ZIP end of central directory found');
}

// Member names as the core will see them: EmulatorJS writes archive members
// by base name, so folders inside the archive do not matter.
function baseName(name) {
  const parts = name.split('/');
  return parts[parts.length - 1];
}

// Lists the archive: [{ name, baseName, path, method, compressedSize, size,
// crc32, localOffset, encrypted, directory }].
// maxDirectoryBytes: for an archive known to list more than a BIOS one.
function listZip(filePath, { maxDirectoryBytes = MAX_CENTRAL_DIRECTORY_BYTES } = {}) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const { size: fileSize } = fs.fstatSync(fd);
    if (fileSize < EOCD_MIN_SIZE) throw new ZipError('not-zip', 'File too small to be a ZIP');
    const eocd = findEndOfCentralDirectory(fd, fileSize);
    if (eocd.disk !== 0 || eocd.centralDisk !== 0) throw new ZipError('unsupported', 'Multi-disk ZIP');
    if (eocd.entries === 0xffff || eocd.offset === 0xffffffff || eocd.size === 0xffffffff) {
      throw new ZipError('unsupported', 'ZIP64 archive');
    }
    if (eocd.offset + eocd.size > fileSize) throw new ZipError('corrupt', 'Central directory outside the file');
    if (eocd.size > maxDirectoryBytes) throw new ZipError('too-large', 'Central directory too large');
    const directory = readAt(fd, eocd.offset, eocd.size);
    const members = [];
    let pos = 0;
    for (let i = 0; i < eocd.entries; i++) {
      if (pos + 46 > directory.length || directory.readUInt32LE(pos) !== CENTRAL_SIGNATURE) {
        throw new ZipError('corrupt', 'Damaged central directory');
      }
      const flags = directory.readUInt16LE(pos + 8);
      const method = directory.readUInt16LE(pos + 10);
      const crc32 = directory.readUInt32LE(pos + 16);
      const compressedSize = directory.readUInt32LE(pos + 20);
      const size = directory.readUInt32LE(pos + 24);
      const nameLength = directory.readUInt16LE(pos + 28);
      const extraLength = directory.readUInt16LE(pos + 30);
      const commentLength = directory.readUInt16LE(pos + 32);
      const localOffset = directory.readUInt32LE(pos + 42);
      if (pos + 46 + nameLength + extraLength + commentLength > directory.length) {
        throw new ZipError('corrupt', 'Damaged central directory');
      }
      const rawName = directory.subarray(pos + 46, pos + 46 + nameLength);
      // Bit 11: UTF-8 names; otherwise CP437, read as latin1 (BIOS names are ASCII).
      const name = rawName.toString(flags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
      members.push({
        name,
        baseName: baseName(name),
        method,
        compressedSize,
        size,
        crc32,
        localOffset,
        encrypted: (flags & 0x1) !== 0,
        descriptor: (flags & 0x8) !== 0,
        directory: name.endsWith('/'),
      });
      pos += 46 + nameLength + extraLength + commentLength;
    }
    return members;
  } finally {
    fs.closeSync(fd);
  }
}

// The sizes a local header gives. A writer that did not know them yet (Info-ZIP
// writing from a pipe) puts 0xFFFFFFFF there and the real ones in a ZIP64
// extra field (id 1: size, then compressed size, 8 bytes each).
function localHeaderSizes(fd, member, header, nameLength) {
  let compressedSize = header.readUInt32LE(18);
  let size = header.readUInt32LE(22);
  if (compressedSize !== 0xffffffff && size !== 0xffffffff) return { compressedSize, size };
  const extra = readAt(fd, member.localOffset + 30 + nameLength, header.readUInt16LE(28));
  for (let pos = 0; pos + 4 <= extra.length;) {
    const id = extra.readUInt16LE(pos);
    const length = extra.readUInt16LE(pos + 2);
    if (id === 0x0001) {
      let field = pos + 4;
      const next = () => {
        if (field + 8 > pos + 4 + length || field + 8 > extra.length) return null;
        const value = Number(extra.readBigUInt64LE(field));
        field += 8;
        return value;
      };
      if (size === 0xffffffff) size = next();
      if (compressedSize === 0xffffffff) compressedSize = next();
      break;
    }
    pos += 4 + length;
  }
  return { compressedSize, size };
}

// One member's uncompressed bytes (checked against its size and CRC).
function readZipMember(filePath, member, { maxBytes = Infinity } = {}) {
  if (member.encrypted) throw new ZipError('unsupported', 'Encrypted member');
  if (member.method !== METHOD_STORED && member.method !== METHOD_DEFLATE) {
    throw new ZipError('unsupported', `Compression method ${member.method}`);
  }
  if (member.size > maxBytes || member.compressedSize > maxBytes) {
    throw new ZipError('too-large', 'Member too large to check');
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = readAt(fd, member.localOffset, 30);
    if (header.length < 30 || header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
      throw new ZipError('corrupt', 'Damaged local header');
    }
    // The local header must describe the same member as the central
    // directory (EmulatorJS's own unzip reads the local one): name, method,
    // encryption, and CRC and sizes unless a data descriptor (flag bit 3)
    // carries them after the data.
    const localFlags = header.readUInt16LE(6);
    const localNameLength = header.readUInt16LE(26);
    const localName = readAt(fd, member.localOffset + 30, localNameLength)
      .toString(localFlags & 0x800 ? 'utf8' : 'latin1').replace(/\\/g, '/');
    const descriptor = (localFlags & 0x8) !== 0;
    const localSizes = localHeaderSizes(fd, member, header, localNameLength);
    const sameSizes = descriptor || (header.readUInt32LE(14) >>> 0 === member.crc32 >>> 0 &&
      localSizes.compressedSize === member.compressedSize && localSizes.size === member.size);
    if (header.readUInt16LE(8) !== member.method || localName !== member.name || !sameSizes ||
        (localFlags & 0x1) !== (member.encrypted ? 1 : 0) || descriptor !== member.descriptor) {
      throw new ZipError('corrupt', 'Local header does not match the central directory');
    }
    const dataOffset = member.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    const compressed = readAt(fd, dataOffset, member.compressedSize);
    if (compressed.length !== member.compressedSize) throw new ZipError('corrupt', 'Truncated member');
    if (descriptor) {
      // The data descriptor follows the data, with or without its signature
      // (macOS's Compress writes one); it must repeat the central values.
      const tail = readAt(fd, dataOffset + member.compressedSize, 16);
      const start = tail.length >= 4 && tail.readUInt32LE(0) === DESCRIPTOR_SIGNATURE ? 4 : 0;
      if (tail.length < start + 12 || tail.readUInt32LE(start) >>> 0 !== member.crc32 >>> 0 ||
          tail.readUInt32LE(start + 4) !== member.compressedSize || tail.readUInt32LE(start + 8) !== member.size) {
        throw new ZipError('corrupt', 'Data descriptor missing or does not match the central directory');
      }
    }
    let data;
    try {
      // Never more than the member's stated size: a "zip bomb" stops there.
      data = member.method === METHOD_STORED ? compressed
        : zlib.inflateRawSync(compressed, { maxOutputLength: Math.max(1, member.size) });
    } catch (error) {
      throw new ZipError('corrupt', 'Member could not be decompressed');
    }
    if (data.length !== member.size) throw new ZipError('corrupt', 'Member size mismatch');
    if (crc32(data) !== member.crc32 >>> 0) {
      throw new ZipError('corrupt', 'Member CRC mismatch');
    }
    return data;
  } finally {
    fs.closeSync(fd);
  }
}

// MD5 (hex) of one member's uncompressed bytes.
function hashZipMember(filePath, member, options = {}) {
  return crypto.createHash('md5').update(readZipMember(filePath, member, options)).digest('hex');
}

function hashFile(filePath) {
  return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
}

module.exports = { ZipError, listZip, readZipMember, hashZipMember, hashFile };
