// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  classifyAttachmentFile,
  formatAttachmentSize,
  prepareAttachments,
  toWireAttachments,
} from '../tiles/workbench/assistantAttachments';
import { AssistantDates, localWelcomeFallback, welcomeEndpointOf } from '../tiles/workbench/assistantDates';
import { WorkbenchLanguage } from '../tiles/workbench/workbenchLanguage';

describe('PM-0099 WorkbenchLanguage persistence and resolution', () => {
  it('parses preferences, resolves auto from browser languages, and builds cross-subdomain cookies', () => {
    expect(WorkbenchLanguage.parse('RU')).toBe('ru');
    expect(WorkbenchLanguage.parse('en')).toBe('en');
    expect(WorkbenchLanguage.parse('auto')).toBe('auto');
    expect(WorkbenchLanguage.parse('de')).toBeNull();

    expect(WorkbenchLanguage.resolve('ru', ['en-US'])).toBe('ru');
    expect(WorkbenchLanguage.resolve('auto', ['ru-RU', 'en-US'])).toBe('ru');
    expect(WorkbenchLanguage.resolve('auto', ['en-GB'])).toBe('en');
    expect(WorkbenchLanguage.resolve('auto', ['fr-FR'])).toBe('en');

    const cookie = WorkbenchLanguage.buildCookieString('ru', 'demo.mosetta.link', true);
    expect(cookie).toContain('mosetta_lang=ru');
    expect(cookie).toContain('Domain=.mosetta.link');
    expect(cookie).toContain('Secure');
    expect(WorkbenchLanguage.readCookie('other=1; mosetta_lang=ru')).toBe('ru');
  });
});

describe('PM-0099 AssistantDates & welcome helpers', () => {
  it('formats Telegram-style day dividers in EN and RU and derives welcome endpoint', () => {
    const now = new Date(2026, 11, 22, 15, 30, 0).getTime();
    const today = new Date(2026, 11, 22, 9, 5, 0).getTime();
    const yesterday = new Date(2026, 11, 21, 20, 15, 0).getTime();
    const earlier = new Date(2026, 10, 10, 11, 0, 0).getTime();

    expect(AssistantDates.formatDayLabel(today, 'en', now)).toBe('Today');
    expect(AssistantDates.formatDayLabel(yesterday, 'en', now)).toBe('Yesterday');
    expect(AssistantDates.formatDayLabel(today, 'ru', now)).toBe('Сегодня');
    expect(AssistantDates.formatDayLabel(yesterday, 'ru', now)).toBe('Вчера');
    expect(AssistantDates.formatDayLabel(earlier, 'en', now)).toContain('10');
    expect(AssistantDates.formatTime(today, 'en')).toBe('09:05');

    expect(welcomeEndpointOf('/api/server-action/assistant/turn')).toBe('/api/server-action/assistant/welcome');
    expect(localWelcomeFallback('ru', 'demo').greeting).toContain('demo');
    expect(localWelcomeFallback('en', 'demo').actions.length).toBeGreaterThanOrEqual(2);
  });
});

describe('PM-0099 Assistant attachments validation', () => {
  it('accepts valid images and text files, rejects unsupported or oversized files, and formats sizes', async () => {
    expect(classifyAttachmentFile({ name: 'shot.png', type: 'image/png' })).toBe('image');
    expect(classifyAttachmentFile({ name: 'notes.md', type: '' })).toBe('text');
    expect(classifyAttachmentFile({ name: 'archive.zip', type: 'application/zip' })).toBeNull();
    expect(formatAttachmentSize(512)).toBe('512 B');
    expect(formatAttachmentSize(2048)).toBe('2.0 KB');

    const md = new File(['# Hello\nWorld'], 'brief.md', { type: 'text/markdown' });
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const img = new File([pngBytes], 'screen.png', { type: 'image/png' });
    const bad = new File(['zip'], 'bad.zip', { type: 'application/zip' });

    const res = await prepareAttachments([md, img, bad], 0, 'ru');
    expect(res.added).toHaveLength(2);
    expect(res.error).toContain('bad.zip');
    const wire = toWireAttachments(res.added);
    expect(wire[0]).toMatchObject({ kind: 'text', name: 'brief.md', content: '# Hello\nWorld' });
    expect(wire[1]).toMatchObject({ kind: 'image', name: 'screen.png', mediaType: 'image/png' });
  });
});
