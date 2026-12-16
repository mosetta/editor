// Handles Canvas clipboard operations (cut/copy/paste) and shareable preview link creation.
import type { EditingSession } from '@mosetta/content';
import { EditorRequestError } from '../../src/errors';
import type { EditingClipboard } from '../content/editingClipboard';
import { parseBlocks, serializeBlocks } from '../content/editingClipboard';
import { blocksLabel } from '../content/editingNotices';
import type { EditingNotices } from '../content/editingNotices';

/** Clipboard cut/copy/paste and preview link sharing for the Canvas action bar. */
export class CanvasClipboardController {
  static async sharedPreviewLink(previewToken: string, path: string): Promise<string> {
    const res = await fetch('/__mosetta__/preview/share', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ previewToken, path, hours: 168 }),
    });
    if (!res.ok) throw new EditorRequestError(`share: ${res.status}`, res.status);
    const { url } = await res.json() as { url?: unknown };
    if (typeof url !== 'string') throw new EditorRequestError('share: no link', 502);
    return url;
  }

  static copyLater(clipboard: Clipboard, text: Promise<string>): Promise<void> {
    if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
      return clipboard
        .write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })])
        .catch(async () => clipboard.writeText(await text));
    }
    return text.then((t) => clipboard.writeText(t));
  }

  static sharePreview(options: {
    readonly previewToken: string;
    readonly pattern: string;
    readonly previewHref: string;
    readonly notices: EditingNotices | null;
  }): void {
    const { previewToken, pattern, previewHref, notices } = options;
    const clipboard = typeof window === 'undefined' ? undefined : window.navigator.clipboard;
    if (!clipboard?.writeText) {
      notices?.show('link', 'Copying is not available here');
      return;
    }
    const link = CanvasClipboardController.sharedPreviewLink(previewToken, pattern)
      .then((url) => ({ url, anyone: true }))
      .catch(() => ({ url: new URL(previewHref, window.location.origin).href, anyone: false }));
    CanvasClipboardController.copyLater(clipboard, link.then(({ url }) => url))
      .then(async () => notices?.show('link', (await link).anyone
        ? 'Preview link copied — it opens for anyone, for a week'
        : 'Preview link copied — it opens for this site\'s editors'))
      .catch(() => notices?.show('link', 'Could not copy the link'));
  }

  // The keyboard follows the active session facade. Each toolbar has its own dock session.
  private static readonly clipboards = new WeakMap<EditingSession, EditingClipboard>();

  static bind(session: EditingSession, clipboard: EditingClipboard): () => void {
    this.clipboards.set(session, clipboard);
    return () => this.clipboards.delete(session);
  }

  private static async writeSelection(session: EditingSession, notices: EditingNotices | null, cut: boolean): Promise<void> {
    const blocks = session.copySelection();
    if (!blocks.length) return;
    const start = session.snapshot();
    const record = this.clipboards.get(session)?.pendingWrite();
    try {
      await navigator.clipboard.writeText(serializeBlocks(blocks));
    } catch {
      notices?.show('refuse', 'The browser did not let the page write the clipboard');
      return;
    }
    // Never delete a newer selection while the browser is asking for permission.
    const now = session.snapshot();
    const remove = cut && start.doc === now.doc && start.selectionStamp === now.selectionStamp;
    const mode = remove ? 'Cut' : 'Copied';
    if (record && !record(mode, blocks)) return;
    if (remove) session.removeSelection();
    notices?.show(remove ? 'cut' : 'copy', blocksLabel(mode, blocks.length));
  }

  static cutSelection(session: EditingSession, notices: EditingNotices | null): void {
    void this.writeSelection(session, notices, true);
  }

  static copySelection(session: EditingSession, notices: EditingNotices | null): void {
    void this.writeSelection(session, notices, false);
  }

  static pasteSelection(session: EditingSession, notices: EditingNotices | null): void {
    void navigator.clipboard?.readText().then((text) => {
      const blocks = parseBlocks(text);
      this.clipboards.get(session)?.observePaste(text, blocks);
      if (!blocks) return;
      session.pasteNodes(blocks);
      notices?.show('paste', blocksLabel('Pasted', blocks.length));
    }).catch(() => undefined);
  }
}
