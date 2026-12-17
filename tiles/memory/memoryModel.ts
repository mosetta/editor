// Pure view-model, filtering, permission checks, and Home summary derivation for Workbench Memory.
import { Errors } from '@mosetta/core';
import type {
  IManagedProjectNotes,
  IProjectHomeMemory,
  IProjectJournalEntry,
  IProjectResource,
} from '@mosetta/content';
import { SafeMarkdown } from '@mosetta/app-kit/markdown/parser';
import type { IProjectInfo } from '../workbench/projectInfo';
import type { IConversationHead, IKeptConversation } from './memoryCommon';

export type TMemoryTab = 'project' | 'personal';
export type TProjectMemoryFilter = 'all' | 'notes' | 'resources' | 'journal';
export type TMemoryEntryKind = 'notes' | 'resources' | 'journal';
export type TMemoryErrorKind = 'forbidden' | 'error';

export interface IProjectMemoryItem {
  readonly id: string;
  readonly kind: TMemoryEntryKind;
  readonly title: string;
  readonly excerpt: string;
  readonly source: string;
  readonly scopeId: string;
  readonly updatedAt: string | null;
  readonly format: 'Markdown' | 'GitHub repository' | 'Web link' | 'Journal log';
  readonly searchText: string;
  readonly notes?: IManagedProjectNotes;
  readonly resource?: IProjectResource;
  readonly journal?: IProjectJournalEntry;
}

export interface IHomeMemorySummaryItem {
  readonly id: string;
  readonly kind: TMemoryEntryKind;
  readonly title: string;
  readonly excerpt: string;
  readonly updatedAt: string | null;
  readonly isNotes: boolean;
}

export interface IHomeMemorySummary {
  readonly items: readonly IHomeMemorySummaryItem[];
  readonly hasNotes: boolean;
  readonly resourceCount: number;
  readonly journalCount: number;
}

export interface IConversationPreviewItem {
  readonly kind: 'user' | 'assistant' | 'tool' | 'error';
  readonly text: string;
  readonly label?: string;
}

export const MEMORY_JOURNAL_LIMIT = 100;

function timestampOf(at: string | null, fallbackNow: number): number {
  if (!at) return fallbackNow;
  const parsed = Date.parse(at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function noteTitleOf(text: string): string {
  const firstHeading = /^#{1,6}\s+(.+?)\s*#*$/m.exec(text);
  if (firstHeading && firstHeading[1].trim()) return firstHeading[1].trim();
  return 'Project notes';
}

function hasAllowance(
  info: IProjectInfo | null,
  permission: string,
  scopeId?: string,
): boolean | null {
  if (!info) return null;
  if (!info.signedIn) return false;
  if (!info.may) return null;
  return info.may.some((entry) => {
    const permMatches = entry.permission === '*' || entry.permission === permission;
    if (!permMatches) return false;
    if (!scopeId) return true;
    return entry.scopeId === '*' || entry.scopeId === scopeId;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Pure domain helpers for `/workbench/memory` and the compact Home memory summary. */
export class MemoryModel {
  static formatFreshness(at: string | null, now: number = Date.now()): string {
    if (!at) return 'Not saved yet';
    const parsed = Date.parse(at);
    if (Number.isNaN(parsed)) return '';
    const seconds = Math.max(0, Math.round((now - parsed) / 1000));
    if (seconds < 60) return 'just now';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(parsed).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }

  static formatExactTimestamp(at: string | null): string {
    if (!at) return 'Just updated';
    const parsed = Date.parse(at);
    if (Number.isNaN(parsed)) return at;
    return new Date(parsed).toLocaleString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  static canReadProjectMemory(info: IProjectInfo | null): boolean | null {
    return hasAllowance(info, 'content.read');
  }

  static canEditNotes(info: IProjectInfo | null, scopeId: string): boolean | null {
    return hasAllowance(info, 'content.edit', scopeId);
  }

  static classifyError(caught: unknown): { readonly kind: TMemoryErrorKind; readonly message: string } {
    const err = Errors.toError(caught);
    const code = typeof (caught as { code?: unknown })?.code === 'string'
      ? (caught as { code: string }).code.toUpperCase()
      : '';
    const status = typeof (caught as { status?: unknown })?.status === 'number'
      ? (caught as { status: number }).status
      : null;
    const message = err.message || 'Could not load memory records.';
    const lower = message.toLowerCase();
    if (
      status === 401
      || status === 403
      || code === 'UNAUTHORIZED'
      || code === 'FORBIDDEN'
      || code === 'ACCESS_DENIED'
      || lower.includes('forbidden')
      || lower.includes('unauthorized')
      || lower.includes('permission')
    ) {
      return {
        kind: 'forbidden',
        message: 'You do not have permission to view this memory section. Sign in or ask a project owner for content.read access.',
      };
    }
    return { kind: 'error', message };
  }

  static isConflictError(caught: unknown): boolean {
    const status = typeof (caught as { status?: unknown })?.status === 'number'
      ? (caught as { status: number }).status
      : null;
    const code = typeof (caught as { code?: unknown })?.code === 'string'
      ? (caught as { code: string }).code.toUpperCase()
      : '';
    const message = Errors.toError(caught).message.toLowerCase();
    return status === 412 || code === 'CONFLICT' || message.includes('412') || message.includes('conflict');
  }

  static buildProjectEntries(memory: IProjectHomeMemory): readonly IProjectMemoryItem[] {
    const items: IProjectMemoryItem[] = [];
    if (memory.notes && memory.notes.text.trim().length > 0) {
      const title = noteTitleOf(memory.notes.text);
      const source = memory.notes.by ? memory.notes.by : 'Project notes';
      items.push({
        id: 'notes',
        kind: 'notes',
        title,
        excerpt: SafeMarkdown.toPlainExcerpt(memory.notes.text, 150),
        source,
        scopeId: memory.notes.scopeId,
        updatedAt: memory.notes.at,
        format: 'Markdown',
        searchText: [title, memory.notes.text, source, memory.notes.scopeId, 'notes', 'markdown'].join(' ').toLowerCase(),
        notes: memory.notes,
      });
    }
    for (const resource of memory.resources) {
      const format = resource.kind === 'github' ? 'GitHub repository' : 'Web link';
      const source = `${resource.kind === 'github' ? 'GitHub' : 'Web'} · ${resource.addedBy.login}`;
      items.push({
        id: `resource:${resource.id}`,
        kind: 'resources',
        title: resource.title,
        excerpt: resource.href,
        source,
        scopeId: resource.scopeId,
        updatedAt: resource.addedAt,
        format,
        searchText: [resource.title, resource.href, resource.id, source, resource.scopeId, format, 'resource'].join(' ').toLowerCase(),
        resource,
      });
    }
    memory.entries.forEach((entry, index) => {
      const source = entry.source === 'assistant'
        ? `Assistant for ${entry.by.login}`
        : entry.by.login;
      items.push({
        id: `journal:${index}:${entry.at}:${entry.action}`,
        kind: 'journal',
        title: entry.summary,
        excerpt: `${entry.action} · ${source}`,
        source,
        scopeId: entry.scopeId,
        updatedAt: entry.at,
        format: 'Journal log',
        searchText: [entry.summary, entry.action, source, entry.scopeId, 'journal'].join(' ').toLowerCase(),
        journal: entry,
      });
    });
    const freshFallback = Number.MAX_SAFE_INTEGER;
    return items.sort((a, b) => timestampOf(b.updatedAt, freshFallback) - timestampOf(a.updatedAt, freshFallback));
  }

  static filterProjectEntries(
    entries: readonly IProjectMemoryItem[],
    options: { readonly filter: TProjectMemoryFilter; readonly query: string },
  ): readonly IProjectMemoryItem[] {
    const terms = options.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((entry) => {
      if (options.filter !== 'all' && entry.kind !== options.filter) return false;
      if (terms.length === 0) return true;
      return terms.every((term) => entry.searchText.includes(term));
    });
  }

  static filterPersonalConversations(
    conversations: readonly IConversationHead[],
    query: string,
  ): readonly IConversationHead[] {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return conversations;
    return conversations.filter((conv) => {
      const hay = `${conv.title} ${conv.id}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }

  static buildHomeSummary(memory: IProjectHomeMemory, limit = 3): IHomeMemorySummary {
    const all = MemoryModel.buildProjectEntries(memory);
    const notesItem = all.find((item) => item.kind === 'notes') ?? null;
    const picked: IProjectMemoryItem[] = [];
    if (notesItem) picked.push(notesItem);
    for (const item of all) {
      if (picked.length >= limit) break;
      if (item.id === notesItem?.id) continue;
      picked.push(item);
    }
    return {
      items: picked.map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        excerpt: item.kind === 'notes' && item.notes ? item.notes.text : item.excerpt,
        updatedAt: item.updatedAt,
        isNotes: item.kind === 'notes',
      })),
      hasNotes: Boolean(notesItem),
      resourceCount: memory.resources.length,
      journalCount: memory.entries.length,
    };
  }

  static extractConversationMessages(conversation: IKeptConversation): readonly IConversationPreviewItem[] {
    const items = conversation.state?.items;
    if (!Array.isArray(items)) return [];
    const result: IConversationPreviewItem[] = [];
    for (const raw of items) {
      if (!isRecord(raw) || typeof raw.kind !== 'string') continue;
      if (raw.kind === 'user' && typeof raw.text === 'string') {
        result.push({ kind: 'user', text: raw.text, label: 'You' });
      } else if (raw.kind === 'assistant' && typeof raw.text === 'string') {
        result.push({ kind: 'assistant', text: raw.text, label: 'Assistant' });
      } else if (raw.kind === 'tool' && typeof raw.summary === 'string') {
        const name = typeof raw.name === 'string' ? raw.name : 'tool';
        result.push({ kind: 'tool', text: raw.summary, label: name });
      } else if (raw.kind === 'error' && typeof raw.text === 'string') {
        result.push({ kind: 'error', text: raw.text, label: 'Error' });
      }
    }
    return result;
  }
}
