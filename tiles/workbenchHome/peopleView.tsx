/**
 * @ui-surface workbench.people — Project members, invitations, role assignments, and member removal
 * @ui-case workbench.people.invites-rbac-and-removal [browser] — Owner invites member, member enforces scoped RBAC boundaries, and owner changes roles or removes member
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass } from '@mosetta/react/internal';
import { ConfirmDialog, Modal, Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import '@mosetta/ui/dialog.css';
import { PlusIcon, SettingsGearIcon, TrashIcon, UserPlusIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { useHostDescription } from '../workbench/projectInfo';
import { InvitationsView } from './invitationsView';
import { SitePeopleModel } from './peopleModel';
import type { ISitePeople, ISitePerson, ISiteRole, TPeopleChange } from './peopleModel';
import { useMembers, useMembersAddress } from './membersState';
import type { IMembersState } from './membersState';
import { MemberChangeProblem, useMemberChange } from './memberChanges';
import '../content/workbenchPage.css';
import './workbenchAccess.css';

function PersonAvatar({ login }: { login: string }): ReactElement {
  return <span className="wb-access__avatar"
               aria-hidden="true">{Array.from(login.trim())[0]?.toLocaleUpperCase() ?? '•'}</span>;
}

export function PeopleView(): ReactElement {
  const { data, problem, change, reload } = useMembers();
  const { info } = useHostDescription();
  const href = useMembersAddress();
  const scopeClass = tileScopeClass(useComponent().reference);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [modalPersonId, setModalPersonId] = useState<string | null>(null);
  const canInvite = Boolean(info?.capabilities.invitations && data?.assign);

  return (
    <section className="wb-page wb-access"
             data-test-id="workbench-people">
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">People</h1>
          <p className="wb-page__intro">See who has access to this project and which roles they hold.</p>
        </div>
        {canInvite ? (
          <button type="button"
                  className="wb-button wb-button--main"
                  data-test-id="invite-open"
                  onClick={() => setInviteOpen(true)}>
            <UserPlusIcon />
            <span>Invite</span>
          </button>
        ) : null}
      </header>
      {problem ? <p className="wb-problem"
                    role="alert">{problem}</p> : null}
      {!data && !problem ? <WorkbenchSkeleton variant="table"
                                              label="Loading people" /> : null}
      {data ? (
        <>
          {data.people.length ? (
            <div className="wb-table-wrap">
              <table className="wb-data-table"
                     aria-label="Project members"
                     data-test-id="people-table">
                <thead>
                  <tr>
                    <th style={{ width: '32%' }}>Member</th>
                    <th>Roles</th>
                    <th className="wb-data-table__col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.people.map((person) => {
                    const actionLabel = data.assign ? 'Manage roles' : 'View roles';
                    return (
                      <tr key={person.id}
                          data-test-id="person-row">
                        <td>
                          <div className="wb-access__identity">
                            <PersonAvatar login={person.login} />
                            <button type="button"
                                    className="wb-table__title-btn"
                                    onClick={() => setModalPersonId(person.id)}>{person.login}</button>
                          </div>
                        </td>
                        <td>
                          {person.grants.length ? (
                            <ul className="wb-access__roles"
                                aria-label="Assigned roles">
                              {person.grants.map((held) => (
                                <li key={held.roleId}>
                                  <Link className="wb-chip wb-chip--role"
                                        href={href('roles', held.roleId)}>{SitePeopleModel.heldRoleLabel(held, data.roles)}</Link>
                                </li>
                              ))}
                            </ul>
                          ) : <span className="wb-access__note">No roles assigned</span>}
                        </td>
                        <td className="wb-data-table__col-actions">
                          <div className="wb-row-actions">
                            <button type="button"
                                    className="wb-icon-btn"
                                    aria-label={`${actionLabel} for ${person.login}`}
                                    title={actionLabel}
                                    data-test-id="person-manage"
                                    onClick={() => setModalPersonId(person.id)}>
                              <SettingsGearIcon />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="wb-empty wb-empty--open"><p>No project members to show.</p></div>}
          <InvitationsView people={data}
                           reloadPeople={reload}
                           inviteOpen={inviteOpen}
                           onCloseInvite={() => setInviteOpen(false)} />
          {modalPersonId ? (
            <PersonRolesModal key={modalPersonId}
                              initial={data}
                              personId={modalPersonId}
                              scopeClassName={scopeClass}
                              change={change}
                              reload={reload}
                              onClose={() => {
                                setModalPersonId(null);
                                void reload();
                              }}
                              onMutated={() => void reload()} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function AssignedRolesSection({ list, person, disabled, href, onRevoke }: {
  readonly list: ISitePeople;
  readonly person: ISitePerson;
  readonly disabled: boolean;
  readonly href: (section: 'people' | 'roles', id?: string) => string;
  readonly onRevoke: (roleId: string) => void;
}): ReactElement {
  return (
    <div className="wb-modal-section">
      <div className="wb-modal-section__head">
        <h3 className="wb-modal-section__title">Assigned roles</h3>
      </div>
      {person.grants.length ? (
        <div className="wb-modal-table-wrap">
          <table className="wb-data-table wb-person-roles-table"
                 aria-label="Assigned roles"
                 data-test-id="person-assigned-roles-table">
            <thead>
              <tr>
                <th style={{ width: '28%' }}>Role</th>
                <th>Description</th>
                {list.assign ? <th className="wb-person-roles-table__col-action">Action</th> : null}
              </tr>
            </thead>
            <tbody>
              {person.grants.map((held) => {
                const role = list.roles.find((one) => one.id === held.roleId);
                const summary = role
                  ? SitePeopleModel.roleSummary({ role, scopes: list.scopes, roles: list.roles, permissions: list.permissions })
                  : 'This role is unavailable.';
                const label = SitePeopleModel.heldRoleLabel(held, list.roles);
                return (
                  <tr key={held.roleId}
                      data-test-id="person-assigned-role-row"
                      data-role-id={held.roleId}>
                    <td>
                      <Link className="wb-table__title"
                            href={href('roles', held.roleId)}>{label}</Link>
                    </td>
                    <td>
                      <span className="wb-table__ellipsis"
                            title={summary}>{summary}</span>
                    </td>
                    {list.assign ? (
                      <td className="wb-person-roles-table__col-action">
                        <button type="button"
                                className="wb-button wb-button--danger-muted wb-person-revoke-btn"
                                aria-label={`Revoke ${label}`}
                                disabled={disabled}
                                data-test-id="person-revoke-role"
                                onClick={() => onRevoke(held.roleId)}>
                          <TrashIcon />
                          <span>Revoke</span>
                        </button>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="wb-access__note">No roles assigned.</p>}
    </div>
  );
}

function AssignRoleSection({ assignable, selected, disabled, onSelect, onAssign }: {
  readonly assignable: readonly ISiteRole[];
  readonly selected: string;
  readonly disabled: boolean;
  readonly onSelect: (roleId: string) => void;
  readonly onAssign: () => void;
}): ReactElement {
  return (
    <div className="wb-modal-section">
      <div className="wb-modal-section__head">
        <h3 className="wb-modal-section__title">Assign a role</h3>
      </div>
      {assignable.length ? (
        <form className="wb-access__inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (selected) onAssign();
              }}>
          <label className="wb-access__field">
            Role
            <Select className="wb-input"
                    value={selected}
                    disabled={disabled}
                    ariaLabel="Role to assign"
                    searchable={assignable.length > 5}
                    options={[
                      { value: '', label: 'Choose a role' },
                      ...assignable.map((role) => ({ value: role.id, label: role.title })),
                    ]}
                    onChange={onSelect} />
          </label>
          <button type="submit"
                  className="wb-button wb-button--main"
                  data-test-id="person-assign-role"
                  disabled={!selected || disabled}>
            <PlusIcon />
            <span>Assign role</span>
          </button>
        </form>
      ) : <p className="wb-access__note">This person already holds all available roles.</p>}
    </div>
  );
}

function usePersonRolesController({ initial, personId, change, reload, onMutated }: {
  readonly initial: ISitePeople;
  readonly personId: string;
  readonly change: IMembersState['change'];
  readonly reload: IMembersState['reload'];
  readonly onMutated?: () => void;
}) {
  const [list, setList] = useState(initial);
  const person = list.people.find((one) => one.id === personId);
  const [selected, setSelected] = useState('');
  const [removing, setRemoving] = useState(false);
  const mutation = useMemberChange(change);
  const href = useMembersAddress();
  const disabled = mutation.stale || mutation.busy;
  const refresh = async (): Promise<void> => {
    const next = await reload();
    if (next) setList(next);
    setSelected('');
    setRemoving(false);
  };
  const assignable = list.roles.filter((role) => !person?.grants.some((held) => held.roleId === role.id));
  const apply = async (command: TPeopleChange): Promise<void> => {
    const next = await mutation.send(list.revision, command);
    setRemoving(false);
    if (next) {
      setList(next);
      setSelected('');
      onMutated?.();
    }
  };
  return { list, person, selected, setSelected, removing, setRemoving, mutation, href, disabled, refresh, assignable, apply };
}

function PersonRolesModal({ initial, personId, scopeClassName, change, reload, onClose, onMutated }: {
  readonly initial: ISitePeople;
  readonly personId: string;
  readonly scopeClassName: string;
  readonly change: IMembersState['change'];
  readonly reload: IMembersState['reload'];
  readonly onClose: () => void;
  readonly onMutated: () => void;
}): ReactElement {
  const s = usePersonRolesController({ initial, personId, change, reload, onMutated });
  return (
    <>
      <Modal open
             title={s.person?.login ?? 'Participant'}
             description="Each assigned role grants all of its capabilities."
             size="md"
             className="nc-dialog--lg wb-modal--wide"
             scopeClassName={scopeClassName}
             testId="person-roles-modal"
             closeDisabled={s.mutation.busy}
             footer={(
               <div className="wb-form-footer wb-form-footer--modal">
                 {s.person && s.list.assign ? (
                   <button type="button"
                           className="wb-button wb-button--danger-muted"
                           data-test-id="person-remove-from-project"
                           disabled={s.disabled}
                           onClick={() => s.setRemoving(true)}>
                     <TrashIcon />
                     <span>Remove from project</span>
                   </button>
                 ) : <span />}
                 <div className="wb-form-footer__primary">
                   <button type="button"
                           className="wb-button"
                           disabled={s.mutation.busy}
                           onClick={onClose}>Close</button>
                 </div>
               </div>
             )}
             onClose={onClose}>
        <div className="wb-modal-form"
             data-test-id="workbench-person"
             aria-busy={s.mutation.busy}
             data-frozen={s.mutation.busy || undefined}>
          <MemberChangeProblem mutation={s.mutation}
                               list={s.list}
                               reload={s.refresh} />
          {!s.person ? <p className="wb-access__note">This person no longer participates in the project.</p> : (
            <>
              <AssignedRolesSection list={s.list}
                                    person={s.person}
                                    disabled={s.disabled}
                                    href={s.href}
                                    onRevoke={(roleId) => void s.apply({ do: 'revoke', userId: personId, roleId })} />
              {s.list.assign ? (
                <AssignRoleSection assignable={s.assignable}
                                   selected={s.selected}
                                   disabled={s.disabled}
                                   onSelect={s.setSelected}
                                   onAssign={() => void s.apply({ do: 'assign', userId: personId, roleId: s.selected })} />
              ) : <p className="wb-note">You can view these role assignments.</p>}
            </>
          )}
        </div>
      </Modal>
      {s.person ? (
        <ConfirmDialog open={s.removing}
                       title={`Remove ${s.person.login} from project?`}
                       description={`Remove all project roles from ${s.person.login}? They will immediately lose access to this project.`}
                       confirmLabel="Remove person"
                       tone="danger"
                       busy={s.mutation.busy}
                       scopeClassName={scopeClassName}
                       testId="person-remove-dialog"
                       onConfirm={() => void s.apply({ do: 'remove-member', userId: personId })}
                       onCancel={() => {
                         if (!s.mutation.busy) s.setRemoving(false);
                       }} />
      ) : null}
    </>
  );
}

function PersonRoles({ initial, personId, change, reload }: {
  readonly initial: ISitePeople;
  readonly personId: string;
  readonly change: IMembersState['change'];
  readonly reload: IMembersState['reload'];
}): ReactElement {
  const scopeClass = tileScopeClass(useComponent().reference);
  const s = usePersonRolesController({ initial, personId, change, reload });
  return (
    <section className="wb-page wb-page--narrow wb-access"
             data-test-id="workbench-person"
             aria-busy={s.mutation.busy}
             data-frozen={s.mutation.busy || undefined}>
      <Link className="wb-back"
            href={s.href('people')}>People</Link>
      <header className="wb-page__header">
        <div className="wb-access__identity">
          {s.person ? <PersonAvatar login={s.person.login} /> : null}
          <div>
            <h1 className="wb-page__heading">{s.person?.login ?? 'Participant'}</h1>
            <p className="wb-page__intro">Each assigned role grants all of its capabilities.</p>
          </div>
        </div>
      </header>
      <div className="wb-modal-form">
        <MemberChangeProblem mutation={s.mutation}
                             list={s.list}
                             reload={s.refresh} />
        {!s.person ? <div className="wb-empty wb-empty--open"><p>This person no longer participates in the project.</p></div> : (
          <>
            <AssignedRolesSection list={s.list}
                                  person={s.person}
                                  disabled={s.disabled}
                                  href={s.href}
                                  onRevoke={(roleId) => void s.apply({ do: 'revoke', userId: personId, roleId })} />
            {s.list.assign ? (
              <AssignRoleSection assignable={s.assignable}
                                 selected={s.selected}
                                 disabled={s.disabled}
                                 onSelect={s.setSelected}
                                 onAssign={() => void s.apply({ do: 'assign', userId: personId, roleId: s.selected })} />
            ) : <p className="wb-note">You can view these role assignments.</p>}
            {s.list.assign ? (
              <div className="wb-form-footer">
                <button type="button"
                        className="wb-button wb-button--danger-muted"
                        disabled={s.disabled}
                        onClick={() => s.setRemoving(true)}>
                  <TrashIcon />
                  <span>Remove from project</span>
                </button>
              </div>
            ) : null}
            <ConfirmDialog open={s.removing}
                           title={`Remove ${s.person.login} from project?`}
                           description={`Remove all project roles from ${s.person.login}? They will immediately lose access to this project.`}
                           confirmLabel="Remove person"
                           tone="danger"
                           busy={s.mutation.busy}
                           scopeClassName={scopeClass}
                           testId="person-remove-dialog"
                           onConfirm={() => void s.apply({ do: 'remove-member', userId: personId })}
                           onCancel={() => {
                             if (!s.mutation.busy) s.setRemoving(false);
                           }} />
          </>
        )}
      </div>
    </section>
  );
}

export function PersonPage({ id }: { id: string }): ReactElement {
  const state = useMembers();
  if (!state.data) {
    return (
      <section className="wb-page wb-page--narrow wb-access">
        {state.problem
          ? <p className="wb-problem"
               role="alert">{state.problem}</p>
          : <WorkbenchSkeleton variant="form"
                               label="Loading person" />}
      </section>
    );
  }
  return <PersonRoles key={id}
                      initial={state.data}
                      personId={id}
                      change={state.change}
                      reload={state.reload} />;
}
