// Pure zero-dependency JSON Schema field extractor and deterministic JSON payload example generator.

const MAX_SCHEMA_DEPTH = 5;

export interface ISchemaFieldRow {
  readonly path: string;
  readonly name: string;
  readonly depth: number;
  readonly type: string;
  readonly required: boolean;
  readonly enumValues?: readonly unknown[];
  readonly defaultValue?: unknown;
  readonly description: string;
}

export interface IActionSchemaSummary {
  readonly fields: readonly ISchemaFieldRow[];
  readonly example: unknown;
  readonly exampleJson: string;
  readonly hasParameters: boolean;
}

type TSchemaObject = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is TSchemaObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asSchemaList(value: unknown): readonly TSchemaObject[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

function primaryBranchOf(schema: TSchemaObject): TSchemaObject | null {
  const branches = asSchemaList(schema.oneOf ?? schema.anyOf);
  if (!branches.length) return null;
  return branches.find((branch) => branch.type !== 'null') ?? branches[0];
}

function mergeAllOf(schema: TSchemaObject, seen: Set<object>): TSchemaObject {
  const parts = asSchemaList(schema.allOf);
  if (!parts.length) return schema;
  const properties: Record<string, unknown> = isRecord(schema.properties) ? { ...schema.properties } : {};
  const required = new Set<string>(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === 'string') : []);
  let merged: Record<string, unknown> = { ...schema };
  for (const part of parts) {
    if (seen.has(part)) continue;
    const resolved = mergeAllOf(part, seen);
    if (isRecord(resolved.properties)) Object.assign(properties, resolved.properties);
    if (Array.isArray(resolved.required)) {
      for (const req of resolved.required) {
        if (typeof req === 'string') required.add(req);
      }
    }
    merged = { ...resolved, ...merged };
  }
  return {
    ...merged,
    ...(Object.keys(properties).length ? { type: 'object', properties } : {}),
    ...(required.size ? { required: [...required] } : {}),
  };
}

function formatSchemaType(schema: TSchemaObject, depth: number): string {
  if (depth > MAX_SCHEMA_DEPTH) return 'unknown';
  if ('const' in schema) return `const (${JSON.stringify(schema.const)})`;
  if (Array.isArray(schema.type)) {
    return schema.type.filter((item): item is string => typeof item === 'string').join(' | ') || 'any';
  }
  if (typeof schema.type === 'string') {
    if (schema.type === 'array' && isRecord(schema.items)) {
      return `array<${formatSchemaType(schema.items, depth + 1)}>`;
    }
    return typeof schema.format === 'string' && schema.format ? `${schema.type} (${schema.format})` : schema.type;
  }
  const union = asSchemaList(schema.oneOf ?? schema.anyOf);
  if (union.length) return union.map((branch) => formatSchemaType(branch, depth + 1)).join(' | ');
  if (isRecord(schema.properties)) return 'object';
  if (Array.isArray(schema.enum)) return 'enum';
  return 'any';
}

function requiredSetOf(schema: TSchemaObject): ReadonlySet<string> {
  if (!Array.isArray(schema.required)) return new Set();
  return new Set(schema.required.filter((item): item is string => typeof item === 'string'));
}

function collectFields(
  rawSchema: unknown,
  context: { readonly prefix: string; readonly depth: number; readonly seen: Set<object>; readonly out: ISchemaFieldRow[] },
): void {
  const { prefix, depth, seen, out } = context;
  if (!isRecord(rawSchema) || depth > MAX_SCHEMA_DEPTH || seen.has(rawSchema)) return;
  seen.add(rawSchema);
  try {
    const schema = rawSchema.allOf ? mergeAllOf(rawSchema, seen) : rawSchema;
    const props = isRecord(schema.properties) ? schema.properties : null;
    if (!props) {
      const branch = primaryBranchOf(schema);
      if (branch) collectFields(branch, { prefix, depth, seen, out });
      return;
    }
    const required = requiredSetOf(schema);
    for (const [name, propRaw] of Object.entries(props)) {
      if (!isRecord(propRaw)) continue;
      const prop = propRaw.allOf ? mergeAllOf(propRaw, seen) : propRaw;
      const path = prefix ? `${prefix}.${name}` : name;
      out.push({
        path,
        name,
        depth,
        type: formatSchemaType(prop, depth),
        required: required.has(name),
        ...(Array.isArray(prop.enum) ? { enumValues: prop.enum } : {}),
        ...('default' in prop ? { defaultValue: prop.default } : {}),
        description: typeof prop.description === 'string' ? prop.description : '',
      });
      if (isRecord(prop.properties)) {
        collectFields(prop, { prefix: path, depth: depth + 1, seen, out });
      } else if (prop.type === 'array' && isRecord(prop.items) && isRecord(prop.items.properties)) {
        collectFields(prop.items, { prefix: `${path}[]`, depth: depth + 1, seen, out });
      }
    }
  } finally {
    seen.delete(rawSchema);
  }
}

function stringExampleOf(schema: TSchemaObject, fieldName?: string): string {
  const format = typeof schema.format === 'string' ? schema.format : '';
  if (format === 'email') return 'user@example.com';
  if (format === 'uri' || format === 'url') return 'https://example.com';
  if (format === 'date-time') return '2026-01-01T00:00:00Z';
  if (format === 'date') return '2026-01-01';
  if (format === 'uuid') return '00000000-0000-4000-8000-000000000000';
  return fieldName ? `example-${fieldName}` : 'example';
}

function numberExampleOf(schema: TSchemaObject): number {
  if (typeof schema.minimum === 'number' && Number.isFinite(schema.minimum)) return schema.minimum;
  if (typeof schema.exclusiveMinimum === 'number' && Number.isFinite(schema.exclusiveMinimum)) return schema.exclusiveMinimum + 1;
  return 0;
}

function primaryTypeOf(schema: TSchemaObject): string | null {
  if (typeof schema.type === 'string') return schema.type;
  if (Array.isArray(schema.type)) {
    const types = schema.type.filter((item): item is string => typeof item === 'string');
    return types.find((item) => item !== 'null') ?? types[0] ?? null;
  }
  return isRecord(schema.properties) ? 'object' : null;
}

function buildExample(
  rawSchema: unknown,
  context: { readonly depth: number; readonly seen: Set<object>; readonly fieldName?: string },
): unknown {
  const { depth, seen, fieldName } = context;
  if (!isRecord(rawSchema) || depth > MAX_SCHEMA_DEPTH || seen.has(rawSchema)) return {};
  if ('default' in rawSchema) return rawSchema.default;
  if (Array.isArray(rawSchema.examples) && rawSchema.examples.length > 0) return rawSchema.examples[0];
  if ('example' in rawSchema) return rawSchema.example;
  if ('const' in rawSchema) return rawSchema.const;
  if (Array.isArray(rawSchema.enum) && rawSchema.enum.length > 0) return rawSchema.enum[0];
  seen.add(rawSchema);
  try {
    const schema = rawSchema.allOf ? mergeAllOf(rawSchema, seen) : rawSchema;
    const branch = primaryBranchOf(schema);
    if (branch && !isRecord(schema.properties) && !schema.type) {
      return buildExample(branch, { depth: depth + 1, seen, fieldName });
    }
    const kind = primaryTypeOf(schema);
    if (kind === 'object') {
      const result: Record<string, unknown> = {};
      if (isRecord(schema.properties)) {
        for (const [key, prop] of Object.entries(schema.properties)) {
          result[key] = buildExample(prop, { depth: depth + 1, seen, fieldName: key });
        }
      }
      return result;
    }
    if (kind === 'array') {
      return isRecord(schema.items) ? [buildExample(schema.items, { depth: depth + 1, seen })] : [];
    }
    if (kind === 'string') return stringExampleOf(schema, fieldName);
    if (kind === 'integer' || kind === 'number') return numberExampleOf(schema);
    if (kind === 'boolean') return false;
    if (kind === 'null') return null;
    return {};
  } finally {
    seen.delete(rawSchema);
  }
}

/** Extracts flat and nested parameter rows from an action's JSON Schema with cycle protection. */
export function extractSchemaFields(schema: unknown): readonly ISchemaFieldRow[] {
  const out: ISchemaFieldRow[] = [];
  collectFields(schema, { prefix: '', depth: 0, seen: new Set(), out });
  return out;
}

/** Generates a deterministic valid JSON payload example from a JSON Schema with cycle protection. */
export function generateSchemaExample(schema: unknown): unknown {
  if (!isRecord(schema) || Object.keys(schema).length === 0) return {};
  return buildExample(schema, { depth: 0, seen: new Set() });
}

/** Produces both structured parameter rows and formatted JSON example for a server action's input schema. */
export function summarizeActionSchema(schema: unknown): IActionSchemaSummary {
  const fields = extractSchemaFields(schema);
  const example = generateSchemaExample(schema);
  return {
    fields,
    example,
    exampleJson: JSON.stringify(example, null, 2),
    hasParameters: fields.length > 0,
  };
}
