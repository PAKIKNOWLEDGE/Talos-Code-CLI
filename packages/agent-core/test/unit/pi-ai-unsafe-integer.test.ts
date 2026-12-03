import { describe, expect, it } from 'vitest';

import type { Tool, ToolCall } from '@earendil-works/pi-ai';
import { parseStreamingJson, validateToolArguments } from '@earendil-works/pi-ai';

/**
 * Regression coverage for the vendored `pi-ai` unsafe-integer patch
 * (third_party/pi-mono/MINIMAX_CHANGES.md). The vendored test suite is not part of this
 * distribution's verification, so the behaviour is asserted here from the published package.
 */

const submitTool = {
  name: 'submit',
  description: 'Submit entities.',
  parameters: {
    type: 'object',
    required: ['entities'],
    additionalProperties: false,
    properties: {
      entities: {
        type: 'array',
        items: {
          type: 'object',
          required: ['typeId', 'text'],
          additionalProperties: false,
          properties: {
            typeId: { type: 'string' },
            text: { type: 'string', minLength: 1 },
          },
        },
      },
    },
  },
} as unknown as Tool;

function toolCallFrom(name: string, partialJson: string): ToolCall {
  return {
    type: 'toolCall',
    id: 'call_unsafe_integer',
    name,
    arguments: parseStreamingJson(partialJson),
  };
}

describe('pi-ai tool arguments beyond Number.MAX_SAFE_INTEGER', () => {
  it('keeps the model-emitted digits for a string parameter', () => {
    const toolCall = toolCallFrom(
      'submit',
      '{"entities":[{"typeId":"id-number","text":440103198004279575},{"typeId":"phone","text":16765277584}]}',
    );

    expect(validateToolArguments(submitTool, toolCall)).toEqual({
      entities: [
        { typeId: 'id-number', text: '440103198004279575' },
        { typeId: 'phone', text: '16765277584' },
      ],
    });
  });

  it('converts back to the same double for numeric parameters', () => {
    const lookup = {
      name: 'lookup',
      description: 'Look up a row.',
      parameters: {
        type: 'object',
        required: ['id', 'score'],
        additionalProperties: false,
        properties: { id: { type: 'integer' }, score: { type: 'number' } },
      },
    } as unknown as Tool;

    const toolCall = toolCallFrom('lookup', '{"id":440103198004279575,"score":2.5}');
    const validated = validateToolArguments(lookup, toolCall) as { id: number; score: number };

    expect(validated.score).toBe(2.5);
    expect(validated.id).toBe(Number('440103198004279575'));
  });

  it('only rewrites integer literals a double cannot hold exactly', () => {
    expect(
      parseStreamingJson(
        '{"max":9007199254740991,"neg":-9007199254740993,"big":9007199254740993,"float":1.5,"exp":1e21,"inner":"9007199254740993"}',
      ),
    ).toEqual({
      max: 9007199254740991,
      neg: '-9007199254740993',
      big: '9007199254740993',
      float: 1.5,
      exp: 1e21,
      inner: '9007199254740993',
    });
  });

  it('keeps the digits as a string for a field the schema leaves untyped', () => {
    const passthrough = {
      name: 'passthrough',
      description: 'Forward an arbitrary payload.',
      parameters: { type: 'object', additionalProperties: true },
    } as unknown as Tool;

    const validated = validateToolArguments(
      passthrough,
      toolCallFrom('passthrough', '{"runId":440103198004279575,"retries":2}'),
    ) as { runId: unknown; retries: unknown };

    // Nothing coerces an untyped field, so the exact digits arrive as a string. The double
    // path would have delivered 440103198004279550 instead.
    expect(validated.runId).toBe('440103198004279575');
    expect(validated.retries).toBe(2);
  });
});
