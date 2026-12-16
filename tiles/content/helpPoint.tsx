/**
 * @ui-surface workbench.context-help — "?" help points beside the headings of the Workbench: two lines about the concept and a link to the section of the documentation that explains it
 * @ui-case workbench.context-help.open-close-and-focus — A click, a tap, Enter or Space open the point; Escape, Tab out, a click elsewhere and the window losing focus close it, and Escape and Tab return focus to the point
 * @ui-case workbench.context-help.theme-and-placement — The panel wears the theme around its point, dark or light, and follows the point while staying inside the window
 * @ui-case workbench.context-help.guide-follows-the-stand — "Read guide →" leads to the documentation of the stage the Workbench is served from and never to a production address that does not exist
 * @ui-case workbench.context-help.targets-exist — Every topic of the help manifest names a guide and an anchor that the guides of mosetta/docs really have
 */
// The one help point of the Workbench: a "?" that reads its words and its guide from the manifest.
import type { ReactElement } from 'react';
import { useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { HelpPopover } from '@mosetta/ui';
import '@mosetta/ui/help-popover.css';
import './helpPoint.css';
import { HELP_TOPICS } from './helpManifest';
import type { THelpTopicId } from './helpManifest';
import { helpDocsOriginNow, helpUrlOf } from './helpLinks';

/** A "?" beside the heading of a section: two lines about `topic` and a link to the guide section that explains it. */
export function HelpPoint({ topic }: { readonly topic: THelpTopicId }): ReactElement {
  const self = useComponent().reference;
  const entry = HELP_TOPICS[topic];
  return (
    <HelpPopover label={entry.title}
                 summary={entry.summary}
                 href={helpUrlOf(entry, helpDocsOriginNow())}
                 topic={topic}
                 tooltip={`About ${entry.title} — what it is and where to read more`}
                 scopeClassName={tileScopeClass(self)} />
  );
}
