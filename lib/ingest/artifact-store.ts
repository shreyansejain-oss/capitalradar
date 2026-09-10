import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Original source files are archived verbatim before parsing. If a parser is
 * later found to be wrong, every historical file can be re-parsed without
 * re-crawling the source — and the audit trail (spec §37) stays intact.
 *
 * Local FS in development; set ARTIFACT_STORE_DIR to an object-store mount in
 * production. Layout is content-addressed by sha256 so identical files stored
 * twice cost nothing and duplicate detection is free.
 */

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function storeRoot(): string {
  return process.env.ARTIFACT_STORE_DIR || "./.data/artifacts";
}

export function artifactPath(sourceKey: string, hash: string, ext: string): string {
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").slice(0, 6) || "bin";
  return path.join(storeRoot(), sourceKey, hash.slice(0, 2), `${hash}.${safeExt}`);
}

export async function storeArtifact(
  sourceKey: string,
  buf: Buffer,
  ext: string,
): Promise<{ sha256: string; storagePath: string; byteSize: number; alreadyPresent: boolean }> {
  const hash = sha256(buf);
  const dest = artifactPath(sourceKey, hash, ext);
  const alreadyPresent = existsSync(dest);
  if (!alreadyPresent) {
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buf);
  }
  return { sha256: hash, storagePath: dest, byteSize: buf.byteLength, alreadyPresent };
}

export async function readArtifact(storagePath: string): Promise<Buffer> {
  return readFile(storagePath);
}
