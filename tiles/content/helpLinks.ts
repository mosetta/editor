// Where the public documentation of the installation lives, and the address of a help topic in it.
import type { IHelpTopic } from './helpManifest';

/** the documentation of the `mosetta.dev` stage */
const DOCS_DEV = 'https://docs.mosetta.dev';
/** the documentation of the `mosetta.link` stage */
const DOCS_LINK = 'https://docs.mosetta.link';

/**
 * The origin of the documentation for a Workbench served from `hostname`: each stage reads its own.
 * A local project, production (`*.mosetta.org`) and any other host read the `mosetta.dev` stage —
 * production has no documentation address of its own yet, so none is ever named.
 */
export function helpDocsOrigin(hostname: string): string {
  const host = hostname.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (host === 'mosetta.link' || host.endsWith('.mosetta.link')) return DOCS_LINK;
  return DOCS_DEV;
}

/** the documentation of the Workbench being used: read in the browser, the `mosetta.dev` stage elsewhere */
export function helpDocsOriginNow(): string {
  return typeof window === 'undefined' ? DOCS_DEV : helpDocsOrigin(window.location.hostname);
}

/** the address "Read guide →" opens: the guide, and the anchor written above its section */
export function helpUrlOf(topic: IHelpTopic, docsOrigin: string): string {
  return `${docsOrigin}/${topic.guide.slug}#${topic.guide.anchor}`;
}
