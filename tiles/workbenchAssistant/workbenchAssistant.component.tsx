// Dedicated Workbench tile for `/workbench/assistant` (fullscreen Assistant studio room).
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { defineComponentSide, useIsPreviewMode, useRoute } from '@mosetta/react';
import { markInternalTile } from '@mosetta/react/internal';
import { useServerActionCall } from '@mosetta/react/server-action';
import '../content/workbenchScale.css';
import '../content/workbenchPage.css';
import { takeTaskToken } from '../memory/memoryCommon';
import { AssistantPanel } from '../workbench/assistant';
import type { IAssistantHost } from '../workbench/assistant';
import { AssistantFeedModel } from '../workbench/assistantFeedModel';
import { ONBOARDING_PARAM, WorkbenchOnboarding } from '../workbench/onboarding';
import { roleRouteOf, useRolePalettesState } from '../workbench/paletteRoles';
import { useProjectInfo } from '../workbench/projectInfo';
import type { IProjectInfo } from '../workbench/projectInfo';
import { useSelectedScope } from '../workbench/selectedScope';
import { WorkbenchAddress } from '../workbench/workbenchAddress';
import { StudioFallback, StudioNav } from '../workbench/workbenchStudioNav';

function useAssistantOnboarding({ project, assistantHost }: {
  readonly project: IProjectInfo;
  readonly assistantHost: IAssistantHost | null;
}) {
  const [starter, setStarter] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(WorkbenchOnboarding.read);
  const takeTask = useServerActionCall(takeTaskToken);

  // Clean up any legacy compact floating drawer preference from earlier versions.
  useEffect(() => {
    AssistantFeedModel.clearLegacyDrawerFlag(window.localStorage);
  }, []);

  const dismissOnboarding = useCallback((): void => {
    WorkbenchOnboarding.write(null);
    setOnboarding(null);
  }, []);

  useEffect(() => {
    if (!project.described || !project.signedIn || !assistantHost || !new URLSearchParams(window.location.search).has(ONBOARDING_PARAM)) return;
    window.history.replaceState(window.history.state, '', WorkbenchOnboarding.withoutParam(window.location.href));
    void WorkbenchOnboarding.take(() => takeTask({})).then((taken) => {
      if (!taken) return;
      const line = { from: taken.from };
      WorkbenchOnboarding.write(line);
      setOnboarding(line);
      setStarter(taken.task);
    });
  }, [project.described, project.signedIn, assistantHost, takeTask]);

  return { starter, onboarding, dismissOnboarding };
}

function WorkbenchAssistantPreview(): ReactElement {
  return (
    <section className="wb-page"
             data-test-id="workbench-assistant-preview"
             data-workbench-preview-stub>
      <header className="wb-page__header">
        <div>
          <h1 className="wb-page__heading">Assistant</h1>
          <p className="wb-page__intro">Conversational site builder and playground appear here.</p>
        </div>
      </header>
    </section>
  );
}

function WorkbenchAssistantContent(): ReactElement {
  const route = useRoute();
  const project = useProjectInfo();
  const palettesState = useRolePalettesState(project);
  const selectedScope = useSelectedScope();
  const pathname = route?.path ?? window.location.pathname;
  const base = WorkbenchAddress.basePathOf(route?.pattern ?? null, pathname);
  const assistantPath = roleRouteOf(palettesState.palettes, 'assistant');
  const transcribeAction = roleRouteOf(palettesState.palettes, 'transcribe');
  const assistantHost = useMemo(
    () => (assistantPath ? { assistant: assistantPath, conversations: true, transcribeAction } : null),
    [assistantPath, transcribeAction],
  );
  const assistant = useAssistantOnboarding({ project, assistantHost });
  const domainHref = project.domainsOrigin ? WorkbenchAddress.pathOfView(base, { view: 'domains' }).pathname : null;
  const onboardingLine = assistant.onboarding ? { ...assistant.onboarding, domainHref, onDismiss: assistant.dismissOnboarding } : null;

  if (assistantHost) {
    return (
      <AssistantPanel host={assistantHost}
                      starter={assistant.starter}
                      nav={<StudioNav base={base}
                                      project={project} />}
                      onboarding={onboardingLine} />
    );
  }
  return (
    <StudioFallback base={base}
                    project={project}
                    palettesState={palettesState}
                    selectedScope={selectedScope} />
  );
}

function WorkbenchAssistantRoute(): ReactElement | null {
  if (useIsPreviewMode()) return <WorkbenchAssistantPreview />;
  if (typeof window === 'undefined') return null;
  return <WorkbenchAssistantContent />;
}

export default markInternalTile(defineComponentSide({
  private: true,
  Component: WorkbenchAssistantRoute,
  defaultSettings() {
    return {};
  },
}));
