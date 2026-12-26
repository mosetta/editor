// Dedicated Workbench tile for `/workbench/roles` and `/workbench/roles/{...rest}`.
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { RolePage, RolesView } from '../workbenchHome/rolesView';
import { WorkbenchAddress } from '../workbench/workbenchAddress';

function readRoleId(route: ReturnType<typeof useRoute>): string | null {
  const param = route?.params.rest;
  if (Array.isArray(param) && param.length > 0) return param[0] || null;
  if (typeof param === 'string' && param.length > 0) return param;
  if (typeof window === 'undefined') return null;
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, window.location.pathname);
  const view = WorkbenchAddress.parseWorkbenchPath(window.location.pathname, base, new URLSearchParams(window.location.search));
  return view.view === 'roles' && view.roleId ? view.roleId : null;
}

function RolesPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-roles"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Roles</h1>
          <p className="wb-page__intro">Project roles and scoped capabilities appear here.</p>
        </div>
      </header>
    </section>
  );
}

function RolesContent(): ReactElement {
  const roleId = readRoleId(useRoute());
  if (roleId) return <RolePage key={roleId} id={roleId} />;
  return <RolesView />;
}

function RolesRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <RolesPreview />;
  if (typeof window === 'undefined') return null;
  return <RolesContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: RolesRoute,
  defaultSettings() {
    return {};
  },
}));
