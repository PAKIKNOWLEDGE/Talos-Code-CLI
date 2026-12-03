import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import { getModel, streamAnthropic } from '@earendil-works/pi-ai';
import {
  isLLMProviderRefusalMessage,
  normalizeLLMError,
  toLLMRetryDecision,
} from '@mavis/shared/llm-error-classifier';

/**
 * Regression coverage for the vendored refusal plumbing
 * (third_party/pi-mono/MINIMAX_CHANGES.md). A classifier refusal used to end the stream with the
 * generic "An unknown error occurred", which hid the provider's category and explanation.
 */

const usage = {
  input_tokens: 12,
  output_tokens: 5,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

function createSseResponse(stopDetails?: { category?: string; explanation?: string }): Response {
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
      event: 'message_delta',
      data: JSON.stringify({
        type: 'message_delta',
        delta: {
          stop_reason: 'refusal',
          ...(stopDetails ? { stop_details: stopDetails } : {}),
        },
        usage,
      }),
    },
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

async function streamReply(stopDetails?: { category?: string; explanation?: string }) {
  const stream = streamAnthropic(
    getModel('anthropic', 'claude-haiku-4-5'),
    { messages: [{ role: 'user', content: 'Say something.', timestamp: Date.now() }] },
    { client: createFakeAnthropicClient(createSseResponse(stopDetails)) },
  );
  return stream.result();
}

describe('Anthropic classifier refusal', () => {
  it('reports the refusal category and explanation instead of a generic error', async () => {
    const result = await streamReply({
      category: 'cyber',
      explanation: 'This request was declined by the safety classifier.',
    });

    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toContain('stop_reason: refusal');
    expect(result.errorMessage).toContain('category: cyber');
    expect(result.errorMessage).toContain('declined by the safety classifier');
  });

  it('keeps the refusal token when the provider sends no details', async () => {
    const result = await streamReply();

    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toContain('stop_reason: refusal');
    // The token alone must still be recognisable; the category is simply absent.
    expect(isLLMProviderRefusalMessage(result.errorMessage)).toBe(true);
  });

  it('classifies a refusal as content filtered and never retries it', async () => {
    // The explanation deliberately drops words like "safety" so only the token can classify it.
    const message =
      'Model declined the request (stop_reason: refusal; category: cyber): ' +
      'This request was declined by the classifier.';

    expect(isLLMProviderRefusalMessage(message)).toBe(true);

    const normalized = normalizeLLMError({ errorMessage: message, statusCode: 200 });
    expect(normalized.facts.signals.has('content_filter')).toBe(true);

    const decision = toLLMRetryDecision(normalized);
    expect(decision.retryable).toBe(false);
    expect(decision.reason).toBe('content_filter');
  });
});
