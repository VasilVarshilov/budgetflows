#!/usr/bin/env node
/**
 * Authenticated AES-256-GCM file encryption/decryption helper for
 * Budget Force 365 Supabase backups.
 *
 * File binary layout:
 *   [0..11]           Magic + version: "BF365BKUPv1\0" (12 bytes)
 *   [12..43]          Random scrypt salt (32 bytes)
 *   [44..55]          Random AES-GCM IV (12 bytes)
 *   [56..end-16)      AES-256-GCM ciphertext (with 56-byte header bound via AAD)
 *   [end-16..end)     AES-256-GCM authentication tag (16 bytes)
 *
 * Passphrase is read exclusively from process.env.SUPABASE_BACKUP_ENCRYPTION_KEY.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("BF365BKUPv1\0", "ascii"); // 12 bytes
const SALT_LEN = 32;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN; // 56 bytes
const MIN_KEY_LENGTH = 16;
const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 128 * 1024 * 1024,
};

function requireEncryptionKey() {
  const key = process.env.SUPABASE_BACKUP_ENCRYPTION_KEY;
  if (!key || key.length < MIN_KEY_LENGTH) {
    throw new Error(
      `SUPABASE_BACKUP_ENCRYPTION_KEY must be set via environment variable and at least ${MIN_KEY_LENGTH} characters long.`
    );
  }
  return key;
}

async function encryptFile(inputPath, outputPath) {
  const passphrase = requireEncryptionKey();
  const inStat = fs.statSync(inputPath);
  if (!inStat.isFile() || inStat.size <= 0) {
    throw new Error(`Input file must exist and be non-empty: ${inputPath}`);
  }

  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const derivedKey = crypto.scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);

  const header = Buffer.concat([MAGIC, salt, iv]);
  if (header.length !== HEADER_LEN) {
    throw new Error("Invalid internal encryption header length.");
  }

  const cipher = crypto.createCipheriv("aes-256-gcm", derivedKey, iv);
  cipher.setAAD(header);

  const tmpOutPath = `${outputPath}.tmp-${process.pid}`;
  try {
    const outStream = fs.createWriteStream(tmpOutPath, { mode: 0o600 });
    await new Promise((resolve, reject) => {
      outStream.once("error", reject);
      outStream.write(header, (err) => (err ? reject(err) : resolve()));
    });

    await pipeline(
      fs.createReadStream(inputPath),
      cipher,
      outStream,
      { end: false }
    );

    const authTag = cipher.getAuthTag();
    if (authTag.length !== TAG_LEN) {
      throw new Error("Unexpected AES-GCM authentication tag length.");
    }

    await new Promise((resolve, reject) => {
      outStream.once("error", reject);
      outStream.end(authTag, resolve);
    });

    fs.renameSync(tmpOutPath, outputPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpOutPath)) fs.unlinkSync(tmpOutPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  } finally {
    derivedKey.fill(0);
  }
}

async function decryptFile(inputPath, outputPath) {
  const passphrase = requireEncryptionKey();
  const stat = fs.statSync(inputPath);
  if (!stat.isFile() || stat.size <= HEADER_LEN + TAG_LEN) {
    throw new Error("Encrypted backup file is missing, invalid, or truncated.");
  }

  const fd = fs.openSync(inputPath, "r");
  const header = Buffer.alloc(HEADER_LEN);
  const authTag = Buffer.alloc(TAG_LEN);
  try {
    const headerBytesRead = fs.readSync(fd, header, 0, HEADER_LEN, 0);
    if (headerBytesRead !== HEADER_LEN) {
      throw new Error("Failed to read complete encrypted header.");
    }
    const tagBytesRead = fs.readSync(fd, authTag, 0, TAG_LEN, stat.size - TAG_LEN);
    if (tagBytesRead !== TAG_LEN) {
      throw new Error("Failed to read complete GCM authentication tag.");
    }
  } finally {
    fs.closeSync(fd);
  }

  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Invalid backup archive header or unsupported encryption format.");
  }

  const salt = header.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = header.subarray(MAGIC.length + SALT_LEN, HEADER_LEN);
  const derivedKey = crypto.scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);

  const decipher = crypto.createDecipheriv("aes-256-gcm", derivedKey, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(authTag);

  const ciphertextEnd = stat.size - TAG_LEN - 1;
  const inStream = fs.createReadStream(inputPath, {
    start: HEADER_LEN,
    end: ciphertextEnd,
  });

  if (outputPath === "-") {
    try {
      await pipeline(inStream, decipher, process.stdout, { end: false });
      process.stdout.end();
    } finally {
      derivedKey.fill(0);
    }
    return;
  }

  const resolvedOut = path.resolve(outputPath);
  const tmpOutPath = `${resolvedOut}.tmp-${process.pid}`;
  try {
    const outStream = fs.createWriteStream(tmpOutPath, { mode: 0o600 });
    await pipeline(inStream, decipher, outStream);
    fs.renameSync(tmpOutPath, resolvedOut);
  } catch (err) {
    try {
      if (fs.existsSync(tmpOutPath)) fs.unlinkSync(tmpOutPath);
    } catch {
      // ignore cleanup error
    }
    throw new Error(
      `Decryption or authentication verification failed (wrong key or tampered/corrupted archive): ${err.message}`
    );
  } finally {
    derivedKey.fill(0);
  }
}

async function main() {
  const [, , mode, inputPath, outputPath] = process.argv;
  if (!mode || !inputPath || !outputPath || !["encrypt", "decrypt"].includes(mode)) {
    console.error("Usage: backup-crypto.mjs <encrypt|decrypt> <input-file> <output-file|->");
    process.exit(1);
  }

  if (mode === "encrypt") {
    await encryptFile(inputPath, outputPath);
  } else {
    await decryptFile(inputPath, outputPath);
  }
}

main().catch((err) => {
  console.error(`[backup-crypto] ${err?.message || "Operation failed."}`);
  process.exit(1);
});
