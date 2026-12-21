// Compact panel to link a GitHub repository or web URL into shared project memory.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { IProjectResource } from '@mosetta/content';
import { LinkChainIcon } from '../content/workbenchIcons';
import { RepositoryPicker } from '../workbenchHome/repositoryPicker';
import type { TResourceLink } from './memoryCommon';
import { MemoryResources } from './memoryLogic';

export interface IMemoryResourceFormProps {
  readonly mode: 'repository' | 'site';
  readonly repositories: string | null;
  readonly resources: readonly IProjectResource[];
  readonly busy: boolean;
  readonly modal?: boolean;
  readonly onLink: (link: TResourceLink) => Promise<void>;
  readonly onClose: () => void;
}

/** Form for linking external GitHub or web resources to project memory (renders cleanly inside a Modal). */
export function MemoryResourceForm(props: IMemoryResourceFormProps): ReactElement | null {
  const { mode, repositories, resources, busy, modal, onLink, onClose } = props;
  const [address, setAddress] = useState('');

  if (mode === 'repository') {
    if (!repositories) return null;
    const oldSite = resources.find((r) => r.kind === 'web')?.href ?? null;
    const linked = new Set(resources.map((r) => MemoryResources.idOf(r.link)));
    return (
      <div className={modal ? 'wb-modal-form' : 'wb-panel wb-memory__link-panel'}
           data-test-id="wb-memory-link-repo-panel">
        <RepositoryPicker path={repositories}
                          address={oldSite}
                          linked={linked}
                          onClose={onClose}
                          onLink={(repo) => void onLink({
                            kind: 'github',
                            fullName: repo.fullName,
                            installationId: repo.installationId,
                          })} />
      </div>
    );
  }

  return (
    <form className={`${modal ? 'wb-modal-form' : 'wb-panel wb-memory__link-panel'}${busy ? ' wb-busy' : ''}`}
          data-test-id="wb-memory-link-site-panel"
          onSubmit={(event) => {
            event.preventDefault();
            if (!address.trim() || busy) return;
            void onLink({ kind: 'web', url: address.trim() }).then(() => setAddress(''));
          }}>
      {modal ? null : (
        <>
          <h2 className="wb-panel__title">Link a web address</h2>
          <p className="wb-panel__lead">
            Add a reference site or documentation URL so teammates and the assistant can consult it.
          </p>
        </>
      )}
      <label className="wb-access__field">
        Website address
        <input type="text"
               inputMode="url"
               className="wb-input"
               data-test-id="wb-memory-site-url"
               aria-label="Website address"
               placeholder="https://example.com/docs"
               value={address}
               disabled={busy}
               onChange={(event) => setAddress(event.target.value)} />
      </label>
      <div className="wb-form-footer">
        <span />
        <div className="wb-form-footer__primary">
          <button type="button"
                  className="wb-button"
                  disabled={busy}
                  onClick={onClose}>
            Cancel
          </button>
          <button type="submit"
                  className="wb-button wb-button--main"
                  data-test-id="wb-memory-site-submit"
                  disabled={busy || !address.trim()}>
            <LinkChainIcon />
            <span>{busy ? 'Linking…' : 'Link URL'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
