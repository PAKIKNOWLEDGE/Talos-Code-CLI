import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LocalEditTool, LocalReadTool, LocalWriteTool } from '../../src/desktop/local-pi-tools.js';
import type { LocalRuntimeToolContext } from '../../src/desktop/types.js';

let workspace: string;
let sessionCounter = 0;

/**
 * A fresh session id per test keeps the process-local ledger from leaking a
 * read record between cases.
 */
function context(): LocalRuntimeToolContext {
  sessionCounter += 1;
  return {
    sessionId: `ledger-session-${sessionCounter}`,
    turnId: 'turn',
    toolCallId: 'call',
    agentName: 'mavis',
  };
}

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'talos-read-ledger-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

describe('desktop write read-guard', () => {
  it('refuses to overwrite a file this session never read', async () => {
    const target = join(workspace, 'notes.txt');
    await writeFile(target, 'external content\n', 'utf8');

    const result = await new LocalWriteTool(workspace).execute(context(), {
      path: target,
      content: 'replacement\n',
    });

    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({
      status: 'write_guard_rejected',
      error_code: 'WRITE_NOT_READ',
      path: target,
    });
    expect(result.text).toContain('Nothing was written');
    expect(await readFile(target, 'utf8')).toBe('external content\n');
  });

  it('allows an overwrite after the session read the file', async () => {
    const target = join(workspace, 'notes.txt');
    await writeFile(target, 'external content\n', 'utf8');
    const ctx = context();

    await new LocalReadTool(workspace).execute(ctx, { path: target });
    const result = await new LocalWriteTool(workspace).execute(ctx, {
      path: target,
      content: 'replacement\n',
    });

    expect(result.isError).toBeUndefined();
    expect(result.details).toMatchObject({ created: false });
    expect(await readFile(target, 'utf8')).toBe('replacement\n');
  });

  it('creates a new file without a prior read', async () => {
    const target = join(workspace, 'fresh.txt');

    const result = await new LocalWriteTool(workspace).execute(context(), {
      path: target,
      content: 'brand new\n',
    });

    expect(result.isError).toBeUndefined();
    expect(result.details).toMatchObject({ created: true });
    expect(await readFile(target, 'utf8')).toBe('brand new\n');
  });

  it('refuses when the file changed after the session read it', async () => {
    const target = join(workspace, 'notes.txt');
    await writeFile(target, 'external content\n', 'utf8');
    const ctx = context();

    await new LocalReadTool(workspace).execute(ctx, { path: target });
    await writeFile(target, 'someone else rewrote this file entirely\n', 'utf8');
    const result = await new LocalWriteTool(workspace).execute(ctx, {
      path: target,
      content: 'replacement\n',
    });

    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({ error_code: 'WRITE_STALE_READ' });
    expect(result.text).toContain('changed after this session last read it');
    expect(await readFile(target, 'utf8')).toBe('someone else rewrote this file entirely\n');
  });

  it('lets a session overwrite its own edit without reading again', async () => {
    const target = join(workspace, 'notes.txt');
    await writeFile(target, 'first line\nsecond line\n', 'utf8');
    const ctx = context();

    await new LocalReadTool(workspace).execute(ctx, { path: target });
    await new LocalEditTool(workspace).execute(ctx, {
      file_path: target,
      old_string: 'second line',
      new_string: 'edited line',
    });
    const result = await new LocalWriteTool(workspace).execute(ctx, {
      path: target,
      content: 'rewritten wholesale\n',
    });

    expect(result.isError).toBeUndefined();
    expect(await readFile(target, 'utf8')).toBe('rewritten wholesale\n');
  });

  it('does not grant write access from an edit alone', async () => {
    const target = join(workspace, 'notes.txt');
    await writeFile(target, 'first line\nsecond line\n', 'utf8');
    const ctx = context();

    await new LocalEditTool(workspace).execute(ctx, {
      file_path: target,
      old_string: 'second line',
      new_string: 'edited line',
    });
    const result = await new LocalWriteTool(workspace).execute(ctx, {
      path: target,
      content: 'rewritten wholesale\n',
    });

    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({ error_code: 'WRITE_NOT_READ' });
    expect(await readFile(target, 'utf8')).toBe('first line\nedited line\n');
  });
});
