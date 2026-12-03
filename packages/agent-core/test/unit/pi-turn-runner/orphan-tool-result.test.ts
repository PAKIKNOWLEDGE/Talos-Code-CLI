import type { Model } from '@earendil-works/pi-ai';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { projectAgentMessagesForModel } from '@mavis/agent-core/pi-turn-runner';
import { describe, expect, it } from 'vitest';

/**
 * Locks in the orphan tool-result cleanup the provider-bound projection already performs.
 * A Messages-compatible endpoint rejects the whole request when a `tool_result` has no
 * matching `tool_use` immediately before it, so one stranded result used to cost the
 * entire conversation.
 */

function createModel(): Model<'openai-responses'> {
  return {
    id: 'mock',
    name: 'mock',
    api: 'openai-responses',
    provider: 'openai',
    baseUrl: 'https://example.invalid',
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8192,
    maxTokens: 2048,
  };
}

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function user(text: string): AgentMessage {
  return { role: 'user', content: text, timestamp: 1 } as AgentMessage;
}

function assistantWithToolCall(id: string): AgentMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name: 'read', arguments: {} }],
    api: 'openai-responses',
    provider: 'openai',
    model: 'mock',
    usage,
    stopReason: 'toolUse',
    timestamp: 2,
  } as AgentMessage;
}

function toolResult(toolCallId: string): AgentMessage {
  return {
    role: 'toolResult',
    toolCallId,
    toolName: 'read',
    content: [{ type: 'text', text: 'contents' }],
    isError: false,
    timestamp: 3,
  } as AgentMessage;
}

describe('provider-bound orphan tool results', () => {
  it('drops a tool result whose call is not in the history', () => {
    const projected = projectAgentMessagesForModel(
      [user('read it'), assistantWithToolCall('call-1'), toolResult('call-1'), toolResult('call-orphan')],
      createModel(),
    );

    expect(projected.removedCount).toBe(1);
    const resultIds = projected.messages.flatMap((message) =>
      message.role === 'toolResult' ? [message.toolCallId] : [],
    );
    expect(resultIds).toEqual(['call-1']);
  });

  it('leaves a legal history untouched', () => {
    const history = [user('read it'), assistantWithToolCall('call-1'), toolResult('call-1')];

    const projected = projectAgentMessagesForModel(history, createModel());

    expect(projected.removedCount).toBe(0);
    expect(projected.messages.filter((message) => message.role === 'toolResult')).toHaveLength(1);
  });
});
