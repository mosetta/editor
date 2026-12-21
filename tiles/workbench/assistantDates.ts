// Telegram-style calendar day dividers, subtle message timestamps, and localized welcome fallbacks (PM-0099).
import type { TResolvedLanguage } from './workbenchLanguage';

export interface IAssistantWelcomeData {
  readonly greeting: string;
  readonly actions: readonly string[];
  readonly language: TResolvedLanguage;
  readonly source: 'model' | 'fallback';
}

export class AssistantDates {
  static dayKey(timestampMs: number): string {
    const d = new Date(timestampMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  static formatDayLabel(timestampMs: number, language: TResolvedLanguage, nowMs: number = Date.now()): string {
    const targetKey = AssistantDates.dayKey(timestampMs);
    const todayKey = AssistantDates.dayKey(nowMs);
    if (targetKey === todayKey) return language === 'ru' ? 'Сегодня' : 'Today';

    const yesterday = new Date(nowMs);
    yesterday.setDate(yesterday.getDate() - 1);
    if (targetKey === AssistantDates.dayKey(yesterday.getTime())) {
      return language === 'ru' ? 'Вчера' : 'Yesterday';
    }

    const target = new Date(timestampMs);
    const sameYear = target.getFullYear() === new Date(nowMs).getFullYear();
    const locale = language === 'ru' ? 'ru-RU' : 'en-US';
    return target.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  }

  static formatTime(timestampMs: number, language: TResolvedLanguage): string {
    const locale = language === 'ru' ? 'ru-RU' : 'en-GB';
    return new Date(timestampMs).toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
}

export function localWelcomeFallback(language: TResolvedLanguage, siteName?: string): IAssistantWelcomeData {
  const name = siteName?.trim();
  if (language === 'ru') {
    return {
      greeting: name
        ? `Привет! Готов помочь с сайтом ${name} — собирать страницы, править тексты и обновлять дизайн с живыми превью.`
        : 'Привет! Расскажите, что нужно сделать на сайте — соберу черновик с живыми превью, который можно открыть в редакторе в любой момент.',
      actions: [
        'Какие страницы сейчас есть на этом сайте?',
        'Создай новую страницу /about с заголовком и кратким описанием',
        'Предложи улучшения для главной страницы',
      ],
      language: 'ru',
      source: 'fallback',
    };
  }
  return {
    greeting: name
      ? `Welcome back! Ready to work on ${name} — ask for new pages, copy edits, or layout tweaks with live inline previews.`
      : 'Ask for what you want on the site — the assistant builds drafts with inline previews you can inspect here and open in the editor whenever you are ready.',
    actions: [
      'What pages does this site have?',
      'Make a new page /about with a heading and a short text about us',
      'Review the homepage and suggest improvements',
    ],
    language: 'en',
    source: 'fallback',
  };
}

export function welcomeEndpointOf(assistantEndpoint: string): string | null {
  if (!assistantEndpoint) return null;
  if (/\/turn(?:$|\?)/.test(assistantEndpoint)) {
    return assistantEndpoint.replace(/\/turn(?=$|\?)/, '/welcome');
  }
  return null;
}

export async function fetchAssistantWelcome(options: {
  readonly assistantEndpoint: string;
  readonly language: TResolvedLanguage;
  readonly scopeId: string;
  readonly siteName?: string;
  readonly signal?: AbortSignal;
}): Promise<IAssistantWelcomeData> {
  const endpoint = welcomeEndpointOf(options.assistantEndpoint);
  if (!endpoint) return localWelcomeFallback(options.language, options.siteName);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ language: options.language, scopeId: options.scopeId }),
      signal: options.signal,
    });
    if (!res.ok) return localWelcomeFallback(options.language, options.siteName);
    const body = (await res.json()) as Partial<IAssistantWelcomeData> | null;
    if (body && typeof body.greeting === 'string' && body.greeting.trim() && Array.isArray(body.actions) && body.actions.length >= 2) {
      return {
        greeting: body.greeting.trim(),
        actions: body.actions.filter((a): a is string => typeof a === 'string' && a.trim().length > 0).slice(0, 4),
        language: body.language === 'ru' ? 'ru' : 'en',
        source: body.source === 'model' ? 'model' : 'fallback',
      };
    }
  } catch {
    // safe: fall back immediately when welcome endpoint is unreachable or aborted
  }
  return localWelcomeFallback(options.language, options.siteName);
}
