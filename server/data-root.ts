/**
 * The server's one data-root resolution.
 *
 * Will, 2026-11-28: "don't store data in that directory, revise all
 * file i/o to operate out of /var/lib/mutable" — paired with the same
 * day's rule that nothing is deployed that isn't tracked via git. The
 * checkout is source, never storage: every runtime-data path the
 * server chooses for itself (the standalone store roots, the embedded
 * database, uploads, the legacy graph / reactive-repository stores,
 * and relative Cavern paths) resolves under this root.
 *
 * Override with MUTABLE_DATA_DIR (deployments set it explicitly via
 * the systemd unit; tests and proofs point it at a temp dir). The
 * default is /var/lib/mutable. Paths a user names absolutely — an
 * opened Cavern folder — are the user's choice and are not rewritten;
 * only the server's own defaults and relative resolutions live here.
 */
import path from 'node:path';

export const DATA_ROOT_ENV = 'MUTABLE_DATA_DIR';
export const DEFAULT_DATA_ROOT = '/var/lib/mutable';

export function dataRoot(): string {
  const override = process.env[DATA_ROOT_ENV];
  return path.resolve(override && override.trim() ? override : DEFAULT_DATA_ROOT);
}

export function dataPath(...segments: string[]): string {
  return path.join(dataRoot(), ...segments);
}
