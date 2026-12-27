// Sub-sections and tables of the role editor: flat Title, Included roles table, and unified Capabilities table (PM-0160).
import type { ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import type { IPermissionScope } from '@mosetta/server-action/access';
import { PlusIcon, SettingsGearIcon, TrashIcon } from '../content/workbenchIcons';
import { SitePeopleModel } from './peopleModel';
import type { IPermissionShown, ISitePeople, ISiteRole } from './peopleModel';

export function capabilityPartsOf(list: ISitePeople, one: IPermissionScope): {
  readonly operationTitle: string;
  readonly scopeTitle: string;
} {
  const operation = SitePeopleModel.resolveOperation(one.permission, list.permissions);
  const operationTitle = one.permission === '*' ? 'Everything' : operation?.title ?? 'Unavailable operation';
  const scopeTitle = operation?.target === 'project'
    ? 'Entire project'
    : one.scopeId === '*' ? 'All current and future scopes' : list.scopes.find((item) => item.id === one.scopeId)?.title ?? 'Unavailable scope';
  return { operationTitle, scopeTitle };
}

export function capabilityLabelOf(list: ISitePeople, one: IPermissionScope): string {
  const { operationTitle, scopeTitle } = capabilityPartsOf(list, one);
  return `${operationTitle}\u00A0·\u00A0${scopeTitle}`;
}

export interface IUnifiedCapabilityRow {
  readonly key: string;
  readonly permission: string;
  readonly scopeId: string;
  readonly operationTitle: string;
  readonly scopeTitle: string;
  readonly source: 'direct' | 'inherited';
  readonly directIndex: number | null;
}

/** Merges direct allowances and effective inherited permissions into a single deduplicated table model. */
export function buildUnifiedCapabilities(
  list: ISitePeople,
  allowances: readonly IPermissionScope[],
  effective: readonly IPermissionScope[],
  invalid: boolean,
): readonly IUnifiedCapabilityRow[] {
  const rows: IUnifiedCapabilityRow[] = [];
  const directKeys = new Set<string>();
  allowances.forEach((one, index) => {
    const key = `${one.permission}:${one.scopeId}`;
    directKeys.add(key);
    const { operationTitle, scopeTitle } = capabilityPartsOf(list, one);
    rows.push({
      key,
      permission: one.permission,
      scopeId: one.scopeId,
      operationTitle,
      scopeTitle,
      source: 'direct',
      directIndex: index,
    });
  });
  if (!invalid) {
    for (const one of effective) {
      const key = `${one.permission}:${one.scopeId}`;
      if (directKeys.has(key)) continue;
      directKeys.add(key);
      const { operationTitle, scopeTitle } = capabilityPartsOf(list, one);
      rows.push({
        key,
        permission: one.permission,
        scopeId: one.scopeId,
        operationTitle,
        scopeTitle,
        source: 'inherited',
        directIndex: null,
      });
    }
  }
  return rows;
}

export function RoleTitleField({ title, disabled, onTitle }: {
  readonly title: string;
  readonly disabled: boolean;
  readonly onTitle: (value: string) => void;
}): ReactElement {
  return (
    <div className="wb-modal-section">
      <label className="wb-access__field">
        Title
        <input className="wb-input"
               aria-label="Role title"
               data-test-id="role-title-input"
               required
               maxLength={80}
               value={title}
               disabled={disabled}
               onChange={(event) => onTitle(event.target.value)} />
      </label>
    </div>
  );
}

export function RoleIncludedSection({ includes, includeOptions, list, permitted, disabled, href, onToggleInclude }: {
  readonly includes: readonly string[];
  readonly includeOptions: readonly ISiteRole[];
  readonly list: ISitePeople;
  readonly permitted: boolean;
  readonly disabled: boolean;
  readonly href: (section: 'people' | 'roles', id?: string) => string;
  readonly onToggleInclude: (roleId: string) => void;
}): ReactElement {
  const shownRoles = permitted
    ? includeOptions
    : includes.map((roleId) => list.roles.find((role) => role.id === roleId)).filter((role): role is ISiteRole => Boolean(role));

  return (
    <div className="wb-modal-section">
      <div className="wb-modal-section__head">
        <h3 className="wb-modal-section__title">Included roles</h3>
      </div>
      {shownRoles.length ? (
        <div className="wb-modal-table-wrap">
          <table className="wb-data-table wb-role-table"
                 aria-label="Included roles"
                 data-test-id="role-included-table">
            <thead>
              <tr>
                <th style={{ width: '28%' }}>Role</th>
                <th>Access</th>
                {permitted ? <th className="wb-role-table__col-check">Included</th> : null}
              </tr>
            </thead>
            <tbody>
              {shownRoles.map((role) => {
                const summary = SitePeopleModel.roleSummary({ role, scopes: list.scopes, roles: list.roles, permissions: list.permissions });
                const checked = includes.includes(role.id);
                return (
                  <tr key={role.id}
                      data-test-id="role-included-row"
                      data-role-id={role.id}>
                    <td>
                      {permitted ? (
                        <span className="wb-table__title">{role.title}</span>
                      ) : (
                        <Link className="wb-table__title"
                              href={href('roles', role.id)}>{role.title}</Link>
                      )}
                    </td>
                    <td>
                      <span className="wb-table__ellipsis"
                            title={summary}>{summary}</span>
                    </td>
                    {permitted ? (
                      <td className="wb-role-table__col-check">
                        <input type="checkbox"
                               className="wb-role-table__check"
                               aria-label={`Include ${role.title}`}
                               checked={checked}
                               disabled={disabled}
                               onChange={() => onToggleInclude(role.id)} />
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="wb-access__note">
          {permitted ? 'There are no other roles to include.' : 'No included roles.'}
        </p>
      )}
    </div>
  );
}

export function RoleCapabilitiesSection({
  list,
  allowances,
  effective,
  invalid,
  creating,
  hasTitle,
  permission,
  scopeId,
  definition,
  permitted,
  disabled,
  alreadyAdded,
  onPermission,
  onScope,
  onAdd,
  onRemove,
}: {
  readonly list: ISitePeople;
  readonly allowances: readonly IPermissionScope[];
  readonly effective: readonly IPermissionScope[];
  readonly invalid: boolean;
  readonly creating: boolean;
  readonly hasTitle: boolean;
  readonly permission: string;
  readonly scopeId: string;
  readonly definition: IPermissionShown | undefined;
  readonly permitted: boolean;
  readonly disabled: boolean;
  readonly alreadyAdded: boolean;
  readonly onPermission: (value: string) => void;
  readonly onScope: (value: string) => void;
  readonly onAdd: () => void;
  readonly onRemove: (index: number) => void;
}): ReactElement {
  const rows = buildUnifiedCapabilities(list, allowances, effective, invalid);
  return (
    <div className="wb-modal-section"
         aria-live="polite">
      <div className="wb-modal-section__head">
        <h3 className="wb-modal-section__title">Capabilities</h3>
      </div>
      {permitted ? (
        <div className="wb-role-add-block">
          <div className="wb-role-add-bar">
            <label className="wb-access__field">
              Operation
              <Select className="wb-input"
                      ariaLabel="Operation"
                      searchable
                      value={permission}
                      disabled={disabled}
                      options={list.permissions.map((one) => ({ value: one.name, label: one.title }))}
                      onChange={onPermission} />
            </label>
            <label className="wb-access__field">
              Scope
              <Select className="wb-input"
                      ariaLabel="Capability scope"
                      searchable
                      value={scopeId}
                      disabled={disabled || definition?.target === 'project'}
                      options={[
                        ...list.scopes.map((one) => ({ value: one.id, label: one.title })),
                        { value: '*', label: definition?.target === 'project' ? 'Entire project' : 'All current and future scopes' },
                      ]}
                      onChange={onScope} />
            </label>
            <button type="button"
                    className="wb-button wb-role-add-bar__btn"
                    data-test-id="role-add-capability"
                    disabled={disabled || !definition || alreadyAdded}
                    onClick={onAdd}>
              <PlusIcon />
              <span>Add</span>
            </button>
          </div>
          {definition?.about ? <p className="wb-access__note">{definition.about}</p> : null}
        </div>
      ) : null}

      {invalid ? (
        <p className="wb-access__note"
           data-test-id="role-policy-invalid">
          {creating && !hasTitle
            ? 'Name the role to preview its effective capabilities.'
            : 'Use a title, known operations and scopes, and roles without circular inclusions.'}
        </p>
      ) : null}

      {rows.length ? (
        <div className="wb-modal-table-wrap">
          <table className="wb-data-table wb-role-table"
                 aria-label="Role capabilities"
                 data-test-id="role-capabilities-table">
            <thead>
              <tr>
                <th style={{ width: '34%' }}>Capability</th>
                <th style={{ width: '30%' }}>Scope</th>
                <th style={{ width: '18%' }}>Source</th>
                <th className="wb-data-table__col-actions">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}
                    data-test-id="role-capability-row"
                    data-source={row.source}>
                  <td>
                    <span className="wb-table__title">{row.operationTitle}</span>
                  </td>
                  <td>
                    <span className="wb-table__ellipsis"
                          title={row.scopeTitle}>{row.scopeTitle}</span>
                  </td>
                  <td>
                    <span className={`wb-pill${row.source === 'direct' ? ' wb-pill--on' : ''}`}>
                      {row.source === 'direct' ? 'Direct' : 'Inherited'}
                    </span>
                  </td>
                  <td className="wb-data-table__col-actions">
                    {row.source === 'direct' && row.directIndex !== null && permitted ? (
                      <button type="button"
                              className="wb-icon-btn wb-icon-btn--danger"
                              aria-label={`Remove ${row.operationTitle} · ${row.scopeTitle}`}
                              title="Remove capability"
                              disabled={disabled}
                              data-test-id="role-capability-remove"
                              onClick={() => onRemove(row.directIndex!)}>
                        <TrashIcon />
                      </button>
                    ) : <span className="wb-access__note">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !invalid ? (
        <p className="wb-access__note">This role grants no capabilities.</p>
      ) : null}
    </div>
  );
}

export function RolesTable({ data, busy, onOpenRole, onAskDelete }: {
  readonly data: ISitePeople;
  readonly busy: boolean;
  readonly onOpenRole: (role: ISiteRole) => void;
  readonly onAskDelete: (role: ISiteRole) => void;
}): ReactElement {
  return (
    <div className="wb-table-wrap">
      <table className="wb-data-table"
             aria-label="Project roles"
             data-test-id="roles-table">
        <thead>
          <tr>
            <th style={{ width: '28%' }}>Role</th>
            <th>Access</th>
            <th className="wb-data-table__col-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          {data.roles.map((role) => {
            const summary = SitePeopleModel.roleSummary({ role, scopes: data.scopes, roles: data.roles, permissions: data.permissions });
            const actionLabel = data.manage && !role.protected ? 'Settings' : 'Details';
            return (
              <tr key={role.id}
                  data-test-id="role-row"
                  data-role-id={role.id}>
                <td>
                  <div className="wb-table__primary">
                    <button type="button"
                            className="wb-table__title-btn"
                            onClick={() => onOpenRole(role)}>{role.title}</button>
                    {role.protected ? <span className="wb-pill">System</span> : null}
                  </div>
                </td>
                <td>
                  <span className="wb-table__ellipsis"
                        title={summary}>{summary}</span>
                </td>
                <td className="wb-data-table__col-actions">
                  <div className="wb-row-actions">
                    <button type="button"
                            className="wb-icon-btn"
                            aria-label={`${actionLabel} for ${role.title}`}
                            title={actionLabel}
                            data-test-id="role-settings"
                            onClick={() => onOpenRole(role)}>
                      <SettingsGearIcon />
                    </button>
                    {data.manage && !role.protected ? (
                      <button type="button"
                              className="wb-icon-btn wb-icon-btn--danger"
                              aria-label={`Delete ${role.title}`}
                              title={`Delete ${role.title}`}
                              disabled={busy}
                              data-test-id="role-delete"
                              onClick={() => onAskDelete(role)}>
                        <TrashIcon />
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
