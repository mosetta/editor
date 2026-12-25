import { describe, expect, it } from 'vitest';
import { extractSchemaFields, generateSchemaExample, summarizeActionSchema } from '../tiles/actions/schemaModel';

describe('server action JSON Schema model', () => {
  it('handles empty or non-object schemas cleanly', () => {
    expect(extractSchemaFields({})).toEqual([]);
    expect(generateSchemaExample({})).toEqual({});
    expect(generateSchemaExample(null)).toEqual({});
    expect(summarizeActionSchema({})).toEqual({
      fields: [],
      example: {},
      exampleJson: '{}',
      hasParameters: false,
    });
  });

  it('extracts nested object and array-of-object fields with required, enum, default, and format', () => {
    const schema = {
      type: 'object',
      required: ['email', 'filter'],
      properties: {
        email: { type: 'string', format: 'email', description: 'Recipient address' },
        status: { type: 'string', enum: ['draft', 'live'], default: 'live', description: 'Page status' },
        limit: { type: 'integer', minimum: 10 },
        filter: {
          type: 'object',
          required: ['tag'],
          properties: {
            tag: { type: 'string', description: 'Tag name' },
            active: { type: 'boolean' },
          },
        },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id'],
            properties: {
              id: { type: 'string', format: 'uuid' },
            },
          },
        },
      },
    };

    const summary = summarizeActionSchema(schema);
    expect(summary.hasParameters).toBe(true);
    expect(summary.fields.map((f) => [f.path, f.type, f.required, f.depth])).toEqual([
      ['email', 'string (email)', true, 0],
      ['status', 'string', false, 0],
      ['limit', 'integer', false, 0],
      ['filter', 'object', true, 0],
      ['filter.tag', 'string', true, 1],
      ['filter.active', 'boolean', false, 1],
      ['items', 'array<object>', false, 0],
      ['items[].id', 'string (uuid)', true, 1],
    ]);
    expect(summary.fields.find((f) => f.path === 'status')).toMatchObject({
      enumValues: ['draft', 'live'],
      defaultValue: 'live',
      description: 'Page status',
    });
    expect(summary.example).toEqual({
      email: 'user@example.com',
      status: 'live',
      limit: 10,
      filter: {
        tag: 'example-tag',
        active: false,
      },
      items: [{ id: '00000000-0000-4000-8000-000000000000' }],
    });
    expect(() => JSON.parse(summary.exampleJson)).not.toThrow();
  });

  it('supports oneOf, anyOf, allOf, const, and nullable types deterministically', () => {
    const schema = {
      allOf: [
        { type: 'object', required: ['kind'], properties: { kind: { const: 'webhook' } } },
        {
          type: 'object',
          properties: {
            target: { oneOf: [{ type: 'null' }, { type: 'string', format: 'uri' }] },
            label: { type: ['string', 'null'] },
          },
        },
      ],
    };
    const summary = summarizeActionSchema(schema);
    expect(summary.fields.map((f) => [f.path, f.type, f.required])).toEqual([
      ['kind', 'const ("webhook")', true],
      ['target', 'null | string (uri)', false],
      ['label', 'string | null', false],
    ]);
    expect(summary.example).toEqual({
      kind: 'webhook',
      target: 'https://example.com',
      label: 'example-label',
    });
  });

  it('guards against circular references and deep recursion without throwing', () => {
    const cyclic: Record<string, unknown> = {
      type: 'object',
      properties: {
        title: { type: 'string' },
      },
    };
    (cyclic.properties as Record<string, unknown>).child = cyclic;

    const fields = extractSchemaFields(cyclic);
    expect(fields.some((f) => f.path === 'title')).toBe(true);
    expect(fields.some((f) => f.path === 'child')).toBe(true);
    const example = generateSchemaExample(cyclic) as Record<string, unknown>;
    expect(example.title).toBe('example-title');
    expect(example.child).toEqual({});
  });
});
