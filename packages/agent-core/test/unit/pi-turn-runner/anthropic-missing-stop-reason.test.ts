import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import { getModel, streamAnthropic } from '@earendil-works/pi-ai';
import { normalizeLLMError, toLLMRetryDecision } from '@mavis/shared/llm-error-classifier';

/**
 * Regression coverage for the vendored Anthropic completeness guard
 * (third_party/pi-mono/MINIMAX_CHANGES.md). A Messages stream that closes properly but never
 * reports a `stop_reason` used to keep the initial `stopReason: "stop"`, so a truncated answer
 * looked like a clean completion.
 */

const usage = {
  input_tokens: 12,
  output_tokens: 5,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

function createSseResponse(withStopReason: boolean): Response {
  const events: Array<{ event: string; data: string }> = [
    {
      event: 'message_start',
      data: JSON.stringify({
        type: 'message_start',
        message: { id: 'msg_test', usage: { ...usage, output_tokens: 0 } },
      }),
    },
    {
      event: 'content_block_start',
      data: JSON.stringify({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }),
    },
    {
      event: 'content_block_delta',
      data: JSON.stringify({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'partial answer' },
      }),
    },
    {
      event: 'content_block_stop',
      data: JSON.stringify({ type: 'content_block_stop', index: 0 }),
    },
    ...(withStopReason
      ? [
          {
            event: 'message_delta',
            data: JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage }),
          },
        ]
      : []),
    { event: 'message_stop', data: JSON.stringify({ type: 'message_stop' }) },
  ];
  const body = events.map(({ event, data }) => `event: ${event}\ndata: ${data}\n\n`).join('');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function createFakeAnthropicClient(response: Response): Anthropic {
  return {
    messages: { create: () => ({ asResponse: async () => response }) },
  } as unknown as Anthropic;
}

async function streamReply(withStopReason: boolean) {
  const stream = streamAnthropic(
    getModel('anthropic', 'claude-haiku-4-5'),
    { messages: [{ role: 'user', content: 'Say something.', timestamp: Date.now() }] },
    { client: createFakeAnthropicClient(createSseResponse(withStopReason)) },
  );
  return stream.result();
}

describe('Anthropic stream completeness', () => {
  it('fails a complete stream that never reported a stop_reason', async () => {
    const result = await streamReply(false);

    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toContain('stream ended without stop_reason');
  });

  it('keeps a stream that reported a stop_reason', async () => {
    const result = await streamReply(true);

    expect(result.stopReason).toBe('stop');
    expect(result.errorMessage).toBeUndefined();
    expect(result.content).toMatchObject([{ type: 'text', text: 'partial answer' }]);
  });

  it('classifies the failure as an incomplete stream, not as a request rejection', async () => {
    // The diagnostics are event counts and timings; the 413 here is a counter, not an HTTP status.
    const message =
      'Anthropic stream ended without stop_reason (messageDeltaCount=0; rawEventCount=413; ' +
      'messageEventCount=6; lastEventAtMs=120; eofAtMs=121)';
    const normalized = normalizeLLMError({ errorMessage: message, statusCode: 200 });

    expect(normalized.facts.signals.has('incomplete_stream')).toBe(true);
    expect(normalized.facts.signals.has('request_too_large')).toBe(false);
    expect(normalized.facts.signals.has('context_overflow')).toBe(false);
    expect(normalized.facts.httpStatus).toBe(200);
    expect(toLLMRetryDecision(normalized).retryable).toBe(false);
  });
});
