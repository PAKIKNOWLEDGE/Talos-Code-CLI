import { readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  MINIMAX_CODE_MAX_ATTACHMENT_COUNT,
  MINIMAX_CODE_PASTED_TEXT_ATTACHMENT_THRESHOLD,
} from '../../../../../src/application/attachment-policy.js';
import { tuiAttachmentLabel } from '../../../../../src/tui/features/composer/attachments.js';
import { TuiComposerDraft } from '../../../../../src/tui/features/composer/draft.js';
import {
  createTuiPastedTextLease,
  summarizeTuiPastedText,
  TUI_PASTED_TEXT_FILE_NAME,
} from '../../../../../src/host/pasted-text-attachment.js';
import type { TuiAttachment } from '../../../../../src/types/invocation.js';

function pastedTextAttachment(text: string, overrides: Partial<TuiAttachment> = {}): TuiAttachment {
  return {
    type: 'file',
    filePath: join(tmpdir(), TUI_PASTED_TEXT_FILE_NAME),
    fileName: TUI_PASTED_TEXT_FILE_NAME,
    mimeType: 'text/plain',
    sizeBytes: Buffer.byteLength(text, 'utf8'),
    pastedText: summarizeTuiPastedText(text),
    ...overrides,
  };
}

function createDraft(options: {
  readonly attachPastedText?: (
    text: string,
    onPasted: (attachment: TuiAttachment) => boolean,
  ) => Promise<boolean>;
  readonly acceptsPastedTextAttachment?: () => boolean;
  readonly append?: (message: string, kind?: 'warning' | 'error') => void;
}): TuiComposerDraft {
  return new TuiComposerDraft({
    workspaceDir: tmpdir(),
    resolveAttachment: async (reference) => pastedTextAttachment(reference),
    clipboard: {
      paste: async () => undefined,
      abortRead: () => false,
      ...(options.attachPastedText ? { attachPastedText: options.attachPastedText } : {}),
      transferToQueue: () => undefined,
      releaseAttachments: async () => undefined,
      releaseQueueItem: async () => undefined,
    },
    acceptsPastedTextAttachment: options.acceptsPastedTextAttachment ?? (() => true),
    append: options.append ?? (() => undefined),
    onChanged: () => undefined,
  });
}

describe('pasted text attachments', () => {
  it('writes a private temporary text file and reports its line count', async () => {
    const text = 'first line\nsecond line\nthird line';
    const lease = await createTuiPastedTextLease(text);

    try {
      expect(lease.attachment.fileName).toBe(TUI_PASTED_TEXT_FILE_NAME);
      expect(lease.attachment.mimeType).toBe('text/plain');
      expect(lease.attachment.sizeBytes).toBe(Buffer.byteLength(text, 'utf8'));
      expect(lease.attachment.pastedText).toEqual({ lineCount: 3, charCount: text.length });
      expect(await readFile(lease.attachment.filePath, 'utf8')).toBe(text);
      expect((await stat(lease.attachment.filePath)).isFile()).toBe(true);
    } finally {
      const directory = dirname(lease.attachment.filePath);
      await lease.dispose();
      await expect(stat(directory)).rejects.toThrow();
    }
  });

  it('labels a multi-line paste by line count and a single-line paste by characters', () => {
    expect(tuiAttachmentLabel(pastedTextAttachment('a\nb\nc'), 0)).toBe(
      '[Pasted text #1 +3 lines]',
    );
    expect(tuiAttachmentLabel(pastedTextAttachment('abcd'), 1)).toBe(
      '[Pasted text #2 4 chars]',
    );
  });

  it('keeps a short paste inline', async () => {
    const insertInline = vi.fn();
    const attachPastedText = vi.fn(async () => true);
    const draft = createDraft({ attachPastedText });

    expect(draft.pasteLongText('short paste', insertInline)).toBe(false);
    expect(attachPastedText).not.toHaveBeenCalled();
    expect(insertInline).not.toHaveBeenCalled();
  });

  it('turns a long paste into an attachment', async () => {
    const text = 'x'.repeat(MINIMAX_CODE_PASTED_TEXT_ATTACHMENT_THRESHOLD);
    const draft = createDraft({
      attachPastedText: async (value, onPasted) => onPasted(pastedTextAttachment(value)),
    });

    expect(draft.pasteLongText(text, () => undefined)).toBe(true);
    await vi.waitFor(() => {
      expect(draft.snapshot().attachments).toHaveLength(1);
    });
  });

  it('keeps the text inline when the draft cannot carry attachments', () => {
    const attachPastedText = vi.fn(async () => true);
    const draft = createDraft({ attachPastedText, acceptsPastedTextAttachment: () => false });
    const text = 'y'.repeat(MINIMAX_CODE_PASTED_TEXT_ATTACHMENT_THRESHOLD);

    expect(draft.pasteLongText(text, () => undefined)).toBe(false);
    expect(attachPastedText).not.toHaveBeenCalled();
  });

  it('keeps the text inline and warns when the attachment cannot be written', async () => {
    const text = 'z'.repeat(MINIMAX_CODE_PASTED_TEXT_ATTACHMENT_THRESHOLD);
    const append = vi.fn();
    const insertInline = vi.fn();
    const draft = createDraft({
      attachPastedText: async () => {
        throw new Error('disk full');
      },
      append,
    });

    expect(draft.pasteLongText(text, insertInline)).toBe(true);
    await vi.waitFor(() => {
      expect(insertInline).toHaveBeenCalledWith(text);
    });
    expect(append).toHaveBeenCalledWith(
      "Couldn't save the long paste as an attachment. It was kept in the message instead.",
      'warning',
    );
  });

  it('caps the number of attachments at 20', () => {
    expect(MINIMAX_CODE_MAX_ATTACHMENT_COUNT).toBe(20);
  });
});
