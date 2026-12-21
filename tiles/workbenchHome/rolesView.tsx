/**
 * @ui-surface workbench.roles — Custom roles creation, editing, ROLE_IN_USE guard, and deletion
 * @ui-case workbench.roles.lifecycle-and-in-use-guard [browser] — Owner creates and edits custom role, hits ROLE_IN_USE guard while invited, and deletes role after revoking
 */
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link, useComponent } from '@mosetta/react';
import { tileScopeClass, useRouter } from '@mosetta/react/internal';
import { RolePolicy } from '@mosetta/server-action/access';
import type { IPermissionScope } from '@mosetta/server-action/access';
import { ConfirmDialog, Modal } from '@mosetta/ui';
import '@mosetta/ui/dialog.css';
import { PlusIcon, SaveCheckIcon, TrashIcon } from '../content/workbenchIcons';
import { WorkbenchSkeleton } from '../content/workbenchSkeleton';
import { NEW_ITEM } from '../workbench/workbenchAddress';
import { SitePeopleModel } from './peopleModel';
import type { ISitePeople, ISiteRole } from './peopleModel';
import { useMembers, useMembersAddress } from './membersState';
import type { IMembersState } from './membersState';
import { MemberChangeProblem, useMemberChange } from './memberChanges';
import { RoleCapabilitiesPanel, RoleDetailsPanel, RoleEffectivePanel, RolesTable } from './roleEditorParts';
import '../content/workbenchPage.css';
import './workbenchAccess.css';
import { HelpPoint } from '../content/helpPoint';

export function RolesView(): ReactElement {
  const { data, problem, change, reload } = useMembers();
  const scopeClass = tileScopeClass(useComponent().reference);
  const mutation = useMemberChange(change);
  const [modalRoleId, setModalRoleId] = useState<string | null>(null);
  const [confirmRole, setConfirmRole] = useState<ISiteRole | null>(null);
  const removeRole = async (): Promise<void> => {
    if (!data || !confirmRole || mutation.busy) return;
    const next = await mutation.send(data.revision, { do: 'delete', roleId: confirmRole.id });
    setConfirmRole(null);
    if (next) await reload();
  };
  const modalRole = modalRoleId && modalRoleId !== NEW_ITEM
    ? data?.roles.find((role) => role.id === modalRoleId)
    : undefined;
  return <section className="wb-page wb-access"
                  data-test-id="workbench-roles">
    <header className="wb-page__header"><div><div className="wb-heading-row"><h1 className="wb-page__heading">Roles</h1><HelpPoint topic="roles" /></div>
      <p className="wb-page__intro">Define which operations are allowed in each scope, then assign roles to people.</p></div>
    {data?.manage ? (
      <button type="button"
              className="wb-button wb-button--main"
              data-test-id="role-create"
              onClick={() => setModalRoleId(NEW_ITEM)}>
        <PlusIcon />
        <span>Create role</span>
      </button>
    ) : null}</header>
    {problem ? <p className="wb-problem"
                  role="alert">{problem}</p> : null}
    {data ? <MemberChangeProblem mutation={mutation}
                                 list={data}
                                 reload={() => reload().then(() => undefined)} /> : null}
    {!data && !problem ? <WorkbenchSkeleton variant="table"
                                            label="Loading roles" /> : null}
    {data?.roles.length ? (
      <RolesTable data={data}
                  busy={mutation.busy}
                  onOpenRole={(role) => setModalRoleId(role.id)}
                  onAskDelete={setConfirmRole} />
    ) : data ? <div className="wb-empty wb-empty--open"><p>No roles to show.</p></div> : null}
    <Modal open={modalRoleId !== null && Boolean(data)}
           title={modalRoleId === NEW_ITEM ? 'Create role' : modalRole?.title ?? 'Role'}
           description={roleIntroOf(modalRoleId === NEW_ITEM, Boolean(data?.manage && !modalRole?.protected), Boolean(modalRole?.protected))}
           size="md"
           className="wb-modal--wide"
           scopeClassName={scopeClass}
           testId="role-editor-modal"
           onClose={() => setModalRoleId(null)}>
      {modalRoleId && data ? (
        <RoleEditor key={modalRoleId}
                    initial={data}
                    roleId={modalRoleId}
                    change={change}
                    reload={reload}
                    modal
                    onDone={() => {
                      setModalRoleId(null);
                      void reload();
                    }}
                    onCancel={() => setModalRoleId(null)} />
      ) : null}
    </Modal>
    <ConfirmDialog open={Boolean(confirmRole)}
                   title={confirmRole ? `Delete ${confirmRole.title}?` : 'Delete role?'}
                   description="Remove its assignments, inclusions and active invitations first."
                   confirmLabel="Delete role"
                   tone="danger"
                   busy={mutation.busy}
                   scopeClassName={scopeClass}
                   testId="role-delete-dialog"
                   onConfirm={() => void removeRole()}
                   onCancel={() => {
                     if (!mutation.busy) setConfirmRole(null);
                   }} />
  </section>;
}

function roleIntroOf(creating: boolean, permitted: boolean, isProtected: boolean): string {
  if (isProtected) return 'The system Owner role has full access to the project and its scopes.';
  if (creating) return 'Add capabilities for this role, include other roles, or use both.';
  return permitted ? 'Changes apply to everyone who holds this role.' : 'You can view this role’s definition.';
}

function includedRoleIdsOf(rootId: string, roles: readonly ISiteRole[]): Set<string> {
  const byId = new Map(roles.map((role) => [role.id, role]));
  const visited = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    for (const included of byId.get(id)?.includes ?? []) stack.push(included);
  }
  return visited;
}

function evaluateRolePolicy(list: ISitePeople, current: ISiteRole): { invalid: boolean; effective: readonly IPermissionScope[] } {
  const roles = [...list.roles.filter((role) => role.id !== current.id), current].map((role) => ({
    ...role,
    allowances: SitePeopleModel.normalizeAllowances(role.allowances, list.permissions),
  }));
  const relevant = includedRoleIdsOf(current.id, roles);
  const policy = new RolePolicy(list.projectId, roles, list.scopes.map((one) => one.id), list.permissions);
  return {
    invalid: policy.issues().some((issue) => relevant.has(issue.roleId)),
    effective: policy.expand([{ roleId: current.id }]),
  };
}

function deriveRoleState(options: {
  list: ISitePeople;
  id: string;
  original: ISiteRole | undefined;
  title: string;
  allowances: readonly IPermissionScope[];
  includes: readonly string[];
  permission: string;
  scope: string;
  busy: boolean;
  stale: boolean;
}) {
  const { list, id, original, title, allowances, includes, permission, scope, busy, stale } = options;
  const permitted = list.manage && !original?.protected;
  const definition = list.permissions.find((one) => one.name === permission);
  const scopeId = definition?.target === 'project' ? '*' : scope;
  const current: ISiteRole = { projectId: list.projectId, id, title: title.trim(), allowances, includes, protected: original?.protected ?? false };
  const { invalid, effective } = evaluateRolePolicy(list, current);
  const disabled = !permitted || busy || stale;
  const includeOptions = list.roles.filter((role) => role.id !== id);
  const alreadyAdded = allowances.some((one) => one.permission === permission && one.scopeId === scopeId);
  return { permitted, definition, scopeId, current, invalid, effective, disabled, includeOptions, alreadyAdded };
}

function useRoleEditorController({ initial, roleId, change, reload, onDone }: {
  initial: ISitePeople;
  roleId: string;
  change: IMembersState['change'];
  reload: IMembersState['reload'];
  onDone?: () => void;
}) {
  // Background discovery never changes the revision or definition this form is editing.
  const [list, setList] = useState(initial);
  const creating = roleId === NEW_ITEM;
  const original = list.roles.find((role) => role.id === roleId);
  const [id] = useState(() => (creating ? `r_${crypto.randomUUID()}` : roleId));
  const [title, setTitle] = useState(original?.title ?? '');
  const [allowances, setAllowances] = useState<readonly IPermissionScope[]>(() => SitePeopleModel.normalizeAllowances(original?.allowances ?? [], list.permissions));
  const [includes, setIncludes] = useState<readonly string[]>(original?.includes ?? []);
  const [permission, setPermission] = useState(list.permissions[0]?.name ?? '');
  const [scope, setScope] = useState('common');
  const [deleting, setDeleting] = useState(false);
  const [removed, setRemoved] = useState(false);
  const mutation = useMemberChange(change);
  const href = useMembersAddress();
  const router = useRouter();
  const derived = deriveRoleState({ list, id, original, title, allowances, includes, permission, scope, busy: mutation.busy, stale: mutation.stale });
  const refresh = async (): Promise<void> => {
    const next = await reload();
    if (!next) return;
    setList(next);
    const role = next.roles.find((one) => one.id === roleId);
    setTitle(role?.title ?? '');
    setAllowances(SitePeopleModel.normalizeAllowances(role?.allowances ?? [], next.permissions));
    setIncludes(role?.includes ?? []);
    setDeleting(false);
  };
  const navigate = async (to: string): Promise<void> => {
    if (!await router.navigate(to)) window.location.assign(to);
  };
  const save = async (): Promise<void> => {
    if (derived.disabled || derived.invalid || removed || (!creating && !original)) return;
    const next = await mutation.send(list.revision, { do: 'define', role: { projectId: derived.current.projectId, id, title: derived.current.title, allowances, includes } });
    if (next) {
      setList(next);
      if (onDone) onDone();
      else await navigate(href('roles', id));
    }
  };
  const remove = async (): Promise<void> => {
    if (derived.disabled || !original || !deleting) return;
    const next = await mutation.send(list.revision, { do: 'delete', roleId });
    setDeleting(false);
    if (next) {
      setList(next);
      setRemoved(true);
      if (onDone) onDone();
      else await navigate(href('roles'));
    }
  };
  const toggleInclude = (targetId: string): void => {
    setIncludes(includes.includes(targetId) ? includes.filter((one) => one !== targetId) : [...includes, targetId]);
  };
  const addAllowance = (): void => {
    if (!derived.alreadyAdded) setAllowances([...allowances, { permission, scopeId: derived.scopeId }]);
  };
  const removeAllowance = (index: number): void => {
    setAllowances(allowances.filter((_one, at) => at !== index));
  };
  return {
    list, creating, original, title, setTitle, allowances, includes, permission, setPermission, setScope,
    deleting, setDeleting, removed, mutation, href, ...derived, refresh, save, remove, toggleInclude, addAllowance, removeAllowance,
  };
}

function RoleEditorBody({ s, onCancel }: { s: ReturnType<typeof useRoleEditorController>; onCancel?: () => void }): ReactElement {
  return (
    <>
      <form className="wb-access__form"
            onSubmit={(event) => {
              event.preventDefault();
              void s.save();
            }}>
        <RoleDetailsPanel title={s.title}
                          includes={s.includes}
                          includeOptions={s.includeOptions}
                          list={s.list}
                          permitted={s.permitted}
                          disabled={s.disabled}
                          href={s.href}
                          onTitle={s.setTitle}
                          onToggleInclude={s.toggleInclude} />
        <RoleCapabilitiesPanel list={s.list}
                               allowances={s.allowances}
                               permission={s.permission}
                               scopeId={s.scopeId}
                               definition={s.definition}
                               permitted={s.permitted}
                               disabled={s.disabled}
                               alreadyAdded={s.alreadyAdded}
                               onPermission={s.setPermission}
                               onScope={s.setScope}
                               onAdd={s.addAllowance}
                               onRemove={s.removeAllowance} />
        <RoleEffectivePanel list={s.list}
                            effective={s.effective}
                            invalid={s.invalid}
                            creating={s.creating}
                            hasTitle={Boolean(s.current.title)} />
        {s.permitted ? (
          <div className="wb-form-footer">
            {!s.creating ? (
              <button type="button"
                      className="wb-button wb-button--danger-muted"
                      disabled={s.disabled}
                      onClick={() => s.setDeleting(true)}><TrashIcon />Delete role</button>
            ) : <span />}
            <div className="wb-form-footer__primary">
              {onCancel ? (
                <button type="button"
                        className="wb-button"
                        disabled={s.mutation.busy}
                        onClick={onCancel}>Cancel</button>
              ) : null}
              <button type="submit"
                      className="wb-button wb-button--main"
                      disabled={s.disabled || s.invalid}><SaveCheckIcon />{s.mutation.busy ? 'Working…' : 'Save role'}</button>
            </div>
          </div>
        ) : null}
      </form>
      <ConfirmDialog open={s.deleting}
                     title={`Delete ${s.original?.title ?? 'role'}?`}
                     description="Remove its assignments, inclusions and active invitations first."
                     confirmLabel="Delete role"
                     tone="danger"
                     busy={s.mutation.busy}
                     testId="role-delete-dialog"
                     onConfirm={() => void s.remove()}
                     onCancel={() => {
                       if (!s.mutation.busy) s.setDeleting(false);
                     }} />
    </>
  );
}

function RoleEditor(props: {
  initial: ISitePeople;
  roleId: string;
  change: IMembersState['change'];
  reload: IMembersState['reload'];
  modal?: boolean;
  onDone?: () => void;
  onCancel?: () => void;
}): ReactElement {
  const s = useRoleEditorController(props);
  const emptyMessage = s.removed ? 'This role was deleted.' : (!s.creating && !s.original) ? 'This role is unavailable.' : null;
  const heading = s.creating ? 'Create role' : s.original?.title ?? 'Role';
  if (props.modal) {
    return (
      <div className="wb-access"
           data-test-id="workbench-role-page"
           aria-busy={s.mutation.busy}
           data-frozen={s.mutation.busy || undefined}>
        <MemberChangeProblem mutation={s.mutation}
                             list={s.list}
                             reload={s.refresh} />
        {emptyMessage ? <div className="wb-empty wb-empty--open"><p>{emptyMessage}</p></div> : (
          <RoleEditorBody s={s}
                          onCancel={props.onCancel} />
        )}
      </div>
    );
  }
  return (
    <section className="wb-page wb-page--narrow wb-access"
             data-test-id="workbench-role-page"
             aria-busy={s.mutation.busy}
             data-frozen={s.mutation.busy || undefined}>
      <Link className="wb-back"
            href={s.href('roles')}>Roles</Link>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">{heading}</h1>
          <p className="wb-page__intro">{roleIntroOf(s.creating, s.permitted, Boolean(s.original?.protected))}</p>
        </div>
        {s.original?.protected ? <span className="wb-pill">System</span> : null}
      </header>
      <MemberChangeProblem mutation={s.mutation}
                           list={s.list}
                           reload={s.refresh} />
      {emptyMessage ? <div className="wb-empty wb-empty--open"><p>{emptyMessage}</p></div> : <RoleEditorBody s={s} />}
    </section>
  );
}

export function RolePage({ id }: { id: string }): ReactElement {
  const state = useMembers();
  if (!state.data) {
    return (
      <section className="wb-page wb-page--narrow wb-access">
        {state.problem
          ? <p className="wb-problem"
               role="alert">{state.problem}</p>
          : <WorkbenchSkeleton variant="form"
                               label="Loading role" />}
      </section>
    );
  }
  return <RoleEditor key={id}
                     initial={state.data}
                     roleId={id}
                     change={state.change}
                     reload={state.reload} />;
}
