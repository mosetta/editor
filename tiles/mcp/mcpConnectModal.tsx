// Connect MCP client modal with endpoint URL and per-harness configuration tabs (PM-0157).
import { useState } from 'react';
import type { ReactElement } from 'react';
import { CopyButton, Modal, TabPanel, Tabs } from '@mosetta/ui';
import '@mosetta/ui/copy-button.css';
import '@mosetta/ui/dialog.css';
import '@mosetta/ui/tabs.css';
import { McpCatalogModel } from './mcpModel';

export type TMcpHarnessId = 'claude' | 'codex' | 'cursor' | 'http';

export interface IMcpConnectModalProps {
  readonly open: boolean;
  readonly endpointUrl: string;
  readonly scopeClassName?: string;
  readonly onClose: () => void;
}

const HARNESS_TABS = [
  { value: 'claude' as const, label: 'Claude Code' },
  { value: 'codex' as const, label: 'Codex' },
  { value: 'cursor' as const, label: 'Cursor / VS Code' },
  { value: 'http' as const, label: 'Generic HTTP' },
] as const;

interface IHarnessGuide {
  readonly hint: string;
  readonly snippet: string;
  readonly copyLabel: string;
  readonly codeTestId: string;
}

function guideFor(harness: TMcpHarnessId, endpointUrl: string): IHarnessGuide {
  switch (harness) {
    case 'claude':
      return {
        hint: 'Run this command in your terminal. Claude Code discovers OAuth\u00A02.1 automatically on first connection.',
        snippet: McpCatalogModel.claudeCliCommand(endpointUrl),
        copyLabel: 'Copy command',
        codeTestId: 'mcp-cli-command',
      };
    case 'codex':
      return {
        hint: 'Register this site as a remote HTTP MCP server in Codex CLI.',
        snippet: McpCatalogModel.codexCliCommand(endpointUrl),
        copyLabel: 'Copy command',
        codeTestId: 'mcp-connect-snippet',
      };
    case 'cursor':
      return {
        hint: 'Add this entry to your Cursor (.cursor/mcp.json) or VS Code MCP configuration.',
        snippet: McpCatalogModel.cursorJsonConfig(endpointUrl),
        copyLabel: 'Copy JSON',
        codeTestId: 'mcp-connect-snippet',
      };
    case 'http':
      return {
        hint: 'Connect any Streamable HTTP MCP client using OAuth\u00A02.1 discovery or a personal API key in the Authorization: Bearer header.',
        snippet: McpCatalogModel.genericHttpSnippet(endpointUrl),
        copyLabel: 'Copy headers',
        codeTestId: 'mcp-connect-snippet',
      };
  }
}

/** Modal showing the site's built-in /mcp endpoint and client setup snippets by harness. */
export function McpConnectModal({
  open,
  endpointUrl,
  scopeClassName,
  onClose,
}: IMcpConnectModalProps): ReactElement {
  const [harness, setHarness] = useState<TMcpHarnessId>('claude');
  const guide = guideFor(harness, endpointUrl);

  return (
    <Modal open={open}
           title="Connect an MCP client"
           description="Changes to tool toggles take effect immediately on tools/list and tools/call."
           size="md"
           className="nc-dialog--lg wb-modal--wide"
           scopeClassName={scopeClassName}
           testId="mcp-connect-modal"
           footer={(
             <button type="button"
                     className="wb-button"
                     data-test-id="mcp-connect-close"
                     onClick={onClose}>
               Close
             </button>
           )}
           onClose={onClose}>
      <div className="mcp-connect-modal">
        <div className="wb-modal-section">
          <div className="wb-modal-section__head">
            <h3 className="wb-modal-section__title">Endpoint URL</h3>
          </div>
          <div className="mcp-endpoint-row">
            <span className="mcp-method">POST</span>
            <code className="mcp-endpoint-url"
                  data-test-id="mcp-endpoint-url">
              {endpointUrl}
            </code>
            <CopyButton value={endpointUrl}
                        label="Copy URL"
                        copiedLabel="Copied"
                        size="sm"
                        testId="mcp-copy-url" />
          </div>
        </div>

        <div className="wb-modal-section">
          <div className="wb-modal-section__head">
            <h3 className="wb-modal-section__title">Client setup</h3>
          </div>
          <Tabs items={HARNESS_TABS}
                value={harness}
                idPrefix="mcp-connect"
                ariaLabel="MCP client setup instructions"
                testId="mcp-connect-tabs"
                onChange={setHarness} />
          <TabPanel value={harness}
                    activeValue={harness}
                    idPrefix="mcp-connect"
                    className="mcp-connect-panel"
                    testId={`mcp-connect-panel-${harness}`}>
            <p className="mcp-connect-hint">{guide.hint}</p>
            <div className="mcp-connect-code-wrap">
              <pre className="mcp-connect-pre">
                <code data-test-id={guide.codeTestId}>{guide.snippet}</code>
              </pre>
              <div className="mcp-connect-copy">
                <CopyButton value={guide.snippet}
                            label={guide.copyLabel}
                            copiedLabel="Copied"
                            size="sm"
                            variant="subtle"
                            testId="mcp-copy-cli" />
              </div>
            </div>
          </TabPanel>
        </div>
      </div>
    </Modal>
  );
}
