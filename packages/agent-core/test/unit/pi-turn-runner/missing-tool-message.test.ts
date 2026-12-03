import {
  type AssistantMessage,
  type AssistantMessageEvent,
  EventStream,
  type Model,
  type UserMessage,
} from '@earendil-works/pi-ai';
import { agentLoop } from '@earendil-works/pi-agent-core';
import type { AgentContext, AgentEvent, AgentLoopConfig, AgentTool } from '@earendil-works/pi-agent-core';
import { describe, expect, it } from 'vitest';

/**
 * Regression coverage for the vendored missing-tool result
 * (third_party/pi-mono/MINIMAX_CHANGES.md). A tool call for a name the turn never offered
 * used to answer a bare `Tool <name> not found`, which reads as a transient failure: the
 * model retries the same name instead of correcting itself. The result now names the tool
 * as unavailable in this session and lists what the model may call instead.
 */

class MockAssistantStream extends EventStream<AssistantMessageEvent, AssistantMessage> {
  constructor() {
    super(
      (event) => event.type === 'done' || event.type === 'error',
      (event) => (event.type === 'done' ? event.message : event.error),
    );
  }
}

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

function createAssistantMessage(
  content: AssistantMessage['content'],
  stopReason: AssistantMessage['stopReason'],
): AssistantMessage {
  return {
    role: 'assistant',
    content,
    api: 'openai-responses',
    provider: 'openai',
    model: 'mock',
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason,
    timestamp: Date.now(),
  };
}

function createUserMessage(text: string): UserMessage {
  return { role: 'user', content: text, timestamp: Date.now() };
}

function createTool(name: string): AgentTool {
  return {
    name,
    label: name,
    description: `${name} tool`,
    parameters: { type: 'object', properties: {} } as never,
    execute: async () => ({ content: [{ type: 'text', text: 'executed' }], details: {} }),
  };
}

/** Runs one turn where the model invents `missing`, then answers in text once told. */
async function runMissingToolCall(tools: AgentTool[]) {
  const replies = [
    createAssistantMessage([{ type: 'toolCall', id: 'call-1', name: 'missing', arguments: {} }], 'toolUse'),
    createAssistantMessage([{ type: 'text', text: 'corrected' }], 'stop'),
  ];
  let requests = 0;
  const events: AgentEvent[] = [];
  const config: AgentLoopConfig = {
    model: createModel(),
    convertToLlm: async (messages) => messages as never,
  };
  const context: AgentContext = { systemPrompt: '', messages: [], tools };

  for await (const event of agentLoop([createUserMessage('Use a tool')], context, config, undefined, () => {
    const stream = new MockAssistantStream();
    const message = replies[requests++]!;
    queueMicrotask(() => {
      stream.push({ type: 'done', reason: message.stopReason === 'stop' ? 'stop' : 'toolUse', message });
    });
    return stream;
  })) {
    events.push(event);
  }

  const toolResults = events.flatMap((event) =>
    event.type === 'message_end' && event.message.role === 'toolResult' ? [event.message] : [],
  );
  return { requests, toolResults };
}

describe('missing tool call result', () => {
  it('names the unavailable tool and lists the tools the model may call', async () => {
    const { requests, toolResults } = await runMissingToolCall([createTool('read'), createTool('write')]);

    expect(toolResults).toHaveLength(1);
    expect(toolResults[0]!.isError).toBe(true);
    const text = toolResults[0]!.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    expect(text).toBe('Tool "missing" is not available in this session. Available tools: read, write.');
    // The turn continues so the model can correct itself instead of being cut off.
    expect(requests).toBe(2);
  });

  it('tells the model to answer in text when the session offers no tools', async () => {
    const { requests, toolResults } = await runMissingToolCall([]);

    expect(toolResults).toHaveLength(1);
    expect(toolResults[0]!.isError).toBe(true);
    const text = toolResults[0]!.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
    expect(text).toBe(
      'Tool "missing" is not available: this session offers no tools. Answer in text without calling a tool.',
    );
    expect(requests).toBe(2);
  });
});
