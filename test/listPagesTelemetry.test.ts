import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentError, ContentRepository, DevContentTransport } from '@mosetta/content';
import { ProjectAccess } from '@mosetta/server-action/access';
import { IDENTITY_HEADER } from '@mosetta/server-action/core';
import content from '../tiles/content/content.server';
import { ListPagesAction } from '../tiles/content/contentReadActions';

type TEmit = (batch: readonly { name: string; attrs: unknown; durationMs: number }[]) => void;

const projectId = 'project';
const traceId = '019394bf-4445-7667-8000-100000000000';
const page = { name: 'sensitive-title', meta: { scopeId: 'private' } };
const hidden = { name: 'hidden', meta: { scopeId: 'restricted' } };
const prefab = { name: 'footer', meta: { scopeId: 'private' } };
const eventName = 'workbench.list.phase';

function request(input: object, allowed = true) {
  const may = allowed ? [{ projectId, permission: 'content.read', scopeId: 'private' }] : [];
  return ProjectAccess.withContext(new Request('https://site.test/api/server-action/@mosetta/editor@1.0.0/content/server/listPages?query=secret', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [IDENTITY_HEADER]: JSON.stringify({ id: 'caller', may }),
      'x-mosetta-trace-id': traceId,
    },
    body: JSON.stringify(input),
  }), { projectId, scopeIds: ['private', 'restricted'] });
}

const env = { PROVIDER_ORIGIN: 'https://provider.test' };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('listPages request telemetry', () => {
  it.each([
    { input: { kind: 'pages', scopeId: 'private' }, reads: ['pages'], expected: { pages: [page] } },
    { input: { kinds: ['prefabs'] }, reads: ['prefabs'], expected: { pages: [prefab] } },
    { input: { kinds: ['pages', 'prefabs'] }, reads: ['all'], expected: { pages: [page], prefabs: [prefab] } },
    { input: { kinds: ['prefabs', 'pages'] }, reads: ['all', 'pages', 'prefabs'], expected: { pages: [page], prefabs: [prefab] } },
  ])('emits three bounded intervals for $reads through the server DI binding', async ({ input, reads, expected }) => {
    const read = vi.spyOn(DevContentTransport.prototype, 'read').mockImplementation(async (key) => {
      if (key === '_workbench/all.json') return reads.length === 1 ? { pages: [page, hidden], prefabs: [prefab] } : null;
      return { pages: key === '_workbench/pages.json' ? [page, hidden] : [prefab] };
    });
    const emit = vi.fn<TEmit>();
    const response = await content.fetch(request(input), { ...env, TELEMETRY: { emit } });
    expect(await response.json()).toEqual({ ok: true, ...expected });
    expect(read.mock.calls.map(([key]) => key)).toEqual(reads.map(kind => '_workbench/' + kind + '.json'));
    expect(emit).toHaveBeenCalledTimes(1);
    const events = emit.mock.calls[0][0].filter(event => event.name === eventName);
    expect(events.map(event => event.attrs)).toEqual([{ phase: 'read' }, { phase: 'filter' }, { phase: 'total' }]);
    for (const event of events) {
      expect(event).toMatchObject({ traceId, stage: 'action', message: '' });
      expect(event.durationMs).toBeGreaterThanOrEqual(0);
    }
    expect(JSON.stringify(events)).not.toMatch(/sensitive-title|secret|caller|restricted|private|hidden/);
  });

  it('measures phase durations separately and never includes time spent emitting events', async () => {
    const transport = new DevContentTransport(env.PROVIDER_ORIGIN, []);
    const event = vi.fn();
    const action = new ListPagesAction(new ContentRepository(transport), transport, { event });
    vi.spyOn(transport, 'read').mockResolvedValue({ pages: [] });
    vi.spyOn(Date, 'now').mockReturnValueOnce(100).mockReturnValueOnce(109).mockReturnValueOnce(111);
    await action.action({ input: {}, block: null });
    expect(event.mock.calls).toEqual([
      [eventName, { phase: 'read' }, { durationMs: 9 }],
      [eventName, { phase: 'filter' }, { durationMs: 2 }],
      [eventName, { phase: 'total' }, { durationMs: 11 }],
    ]);
  });

  it('reports only attempted phases on read failure, without error details', async () => {
    const transport = new DevContentTransport(env.PROVIDER_ORIGIN, []);
    const event = vi.fn();
    const action = new ListPagesAction(new ContentRepository(transport), transport, { event });
    vi.spyOn(transport, 'read').mockRejectedValue(new ContentError('NOT_FOUND', 'sensitive diagnostic'));
    expect(await action.action({ input: {}, block: null })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(event.mock.calls).toEqual(['read', 'total'].map(phase => [eventName, { phase }, { durationMs: expect.any(Number) }]));
  });

  it('keeps success and the original failure when diagnostics throw', async () => {
    const transport = new DevContentTransport(env.PROVIDER_ORIGIN, []);
    const event = vi.fn(() => { throw new Error('sink unavailable'); });
    const action = new ListPagesAction(new ContentRepository(transport), transport, { event });
    const original = new Error('read failed');
    vi.spyOn(transport, 'read').mockResolvedValueOnce({ pages: [] }).mockRejectedValueOnce(original);
    expect(await action.action({ input: {}, block: null })).toEqual({ ok: true, pages: [] });
    await expect(action.action({ input: {}, block: null })).rejects.toBe(original);
    expect(event).toHaveBeenCalledTimes(5);
  });

  it('returns the same filtered projection without a telemetry sink', async () => {
    vi.spyOn(DevContentTransport.prototype, 'read').mockResolvedValue({ pages: [page, hidden] });
    const response = await content.fetch(request({ kind: 'pages' }), env);
    expect(await response.json()).toEqual({ ok: true, pages: [page] });
  });

  it('performs no reads or list measurements for a refused request', async () => {
    const read = vi.spyOn(DevContentTransport.prototype, 'read').mockResolvedValue({ pages: [] });
    const emit = vi.fn<TEmit>();
    const result = await content.fetch(request({}, false), { ...env, TELEMETRY: { emit } });
    expect(result.status).toBe(403);
    expect(read).not.toHaveBeenCalled();
    expect(emit.mock.calls.flatMap(([batch]) => batch).some(event => event.name === eventName)).toBe(false);
  });
});
