import fs from 'node:fs';
import yaml from 'js-yaml';
import { withConfigFileLockSync } from './config-file-lock.js';
import { writePrivateConfigFileSync } from './private-config-file.js';
import { getConfig, getConfigPath, resetConfig } from './config.js';
import {
  type CuBackend,
  DEFAULT_CU_BACKEND,
  assertCuBackendSupported as assertCuBackendSupportedPure,
  parseCuBackend,
} from './cu-backend.js';

/** Set of accepted backend identifiers used for input validation. */
const VALID_BACKENDS: ReadonlySet<CuBackend> = new Set(['native', 'mcp']);

/**
 * Read the resolved Computer Use backend from `config.yaml`.
 *
 * Goes through the central {@link getConfig} parser so the resolved value
 * always matches what the rest of the runtime sees.
 */
export function getCuBackend(): CuBackend {
  return parseCuBackend((getConfig() as { cuBackend?: unknown }).cuBackend);
}

/**
 * Persist the Computer Use backend selection to `config.yaml` and reset the
 * cached `Config` so the next {@link getCuBackend} call observes the change.
 *
 * The cross-process config lock is held across the read-modify-write so a
 * concurrent writer cannot drop this field, and the document is replaced in one
 * step so a failure cannot leave a truncated config behind.
 */
export function setCuBackend(value: CuBackend): void {
  if (!VALID_BACKENDS.has(value)) {
    throw new Error(`invalid cuBackend value: ${String(value)}`);
  }

  const configPath = getConfigPath();
  withConfigFileLockSync(configPath, () => {
    const raw = readConfigDocumentForWrite(configPath);
    raw.cuBackend = value;
    writePrivateConfigFileSync(configPath, yaml.dump(raw));
  });
  resetConfig();
}

/**
 * A document that exists but cannot be read or parsed must abort the update:
 * treating it as empty would replace the user's whole config with one field.
 */
function readConfigDocumentForWrite(configPath: string): Record<string, unknown> {
  let text: string;
  try {
    text = fs.readFileSync(configPath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = yaml.load(text);
  } catch {
    // YAML errors quote the document, which may contain API keys.
    throw new Error('Invalid config.yaml: unable to parse YAML');
  }
  if (parsed == null) return {};
  if (typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid config.yaml: expected a YAML mapping');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Daemon-side wrapper around the pure
 * {@link assertCuBackendSupportedPure} guard. Defaults to {@link getCuBackend}
 * when the caller does not pass an explicit backend, sparing them an
 * extra config lookup at the call site.
 *
 * Renderer code should keep using the pure variant from
 * `@mavis/config/cu-backend` and feed it the value from the renderer-side
 * cache instead of touching `config.yaml`.
 */
export function assertCuBackendSupported(backend: CuBackend = getCuBackend()): void {
  assertCuBackendSupportedPure(backend);
}

// Re-export the pure surface for callers that want a single import target.
export { type CuBackend, DEFAULT_CU_BACKEND, parseCuBackend };
