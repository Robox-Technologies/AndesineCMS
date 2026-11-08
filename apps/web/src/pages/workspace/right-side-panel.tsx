import { IconButton, Skeleton, Tooltip } from "@andesine/components";
import { useLocation, useParams, useSearchParams } from "@solidjs/router";
import { type Component, createEffect, createMemo, For, Show, Suspense } from "solid-js";
import { Dynamic } from "solid-js/web";
import { useLayout } from "#web/context/layout";
import { useWorkspace } from "#web/context/workspace";
import { VersionHistoryPanel } from "./version-history-panel";
import { VersionHistorySkeleton } from "./version-history/skeleton";
import { SchemaVersionHistoryPanel } from "./schema/version-history-panel";
import { PublishingPanel, PublishingPanelFallback } from "./publishing";
import { usePublishing } from "#web/context/publishing";
import { RIGHT_SIDE_PANEL_PARAM } from "./panel-navigation";
import { usePanelContext, usePublishingResolved } from "./use-panel-context";

interface RightSidePanelOption {
  id: string;
  label: string;
  icon: string;
  component: Component<{ opened?: boolean }>;
  fallback: Component;
  available(): boolean;
}

const DEFAULT_RIGHT_SIDE_PANEL_WIDTH = 248;
const PUBLISHING_PANEL_ID = "publishing";
// The built-in versions panels are the default, so they have no search parameter.
const DEFAULT_PANEL_IDS = ["versions", "schema-versions"];

const VersionHistoryPanelFallback: Component = () => {
  return (
    <div class="flex min-h-0 w-full flex-1 flex-col overflow-hidden px-1">
      <div class="flex h-9 shrink-0 items-center">
        <h2 class="text-2xl font-semibold">Versions</h2>
      </div>
      <VersionHistorySkeleton />
    </div>
  );
};

/** Whether the route has no right panel: settings, or a collection's access page. */
const useRightSidePanelHidden = () => {
  const location = useLocation();
  const params = useParams<{ workspaceID?: string }>();

  return () => location.pathname.startsWith(`/${params.workspaceID || ""}/settings`);
};
/** Whether the panels may still change, e.g. while the publishing state loads. */
const useRightSidePanelLoading = () => {
  const { content } = useWorkspace();
  const publishingAvailabilityResolved = usePublishingResolved();

  // Offline, no panels show.
  return () => !content.offline() && !publishingAvailabilityResolved();
};
const useRightSidePanelOptions = () => {
  const params = useParams<{ slug?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { content, currentWorkspace } = useWorkspace();
  const publishing = usePublishing();
  const panelContext = usePanelContext();
  const entry = createMemo(() => content.entries.get({ entryID: params.slug || "" }));
  const deletedEntry = createMemo(() => {
    return entry() ? undefined : publishing.getDeletedEntry(params.slug || "");
  });
  const schema = createMemo(() => {
    return content.schemasCollection().findOne({ id: params.slug || "" });
  });
  const publishingAvailable = createMemo(() => {
    const currentEntry = entry();
    const currentDeletedEntry = deletedEntry();
    const status = currentEntry ? content.getEntryPublishingStatus(currentEntry.id) : null;
    const publishedRoot = publishing.getPublishedEntryRoot(params.slug || "");
    // Collection and schema pages show their collection's.
    const collectionID = currentEntry || currentDeletedEntry ? null : panelContext().collectionID;
    const publishingCollectionID = collectionID && content.getPublishingCollectionID(collectionID);

    return Boolean(
      currentWorkspace() &&
      (currentDeletedEntry ||
        publishedRoot ||
        (currentEntry &&
          status &&
          status !== "outside" &&
          content.canEntry(currentEntry.collectionID || null, "publishing:read")) ||
        (publishingCollectionID && content.canEntry(publishingCollectionID, "publishing:read")))
    );
  });
  const publishingAvailabilityResolved = usePublishingResolved();
  const options: RightSidePanelOption[] = [
    {
      id: "versions",
      label: "Versions",
      icon: "i-lucide:history",
      component: VersionHistoryPanel,
      fallback: VersionHistoryPanelFallback,
      available: () => {
        const currentEntry = entry();

        return Boolean(
          (currentEntry || deletedEntry()?.canReadVersions) &&
          currentWorkspace() &&
          (!currentEntry || content.canEntry(currentEntry.collectionID || null, "version:read"))
        );
      }
    },
    {
      id: "schema-versions",
      label: "Versions",
      icon: "i-lucide:history",
      component: SchemaVersionHistoryPanel,
      fallback: VersionHistoryPanelFallback,
      available: () => {
        const currentSchema = schema();

        return Boolean(
          currentSchema &&
          currentWorkspace() &&
          content.canCollection(currentSchema.collectionID, "collection:read")
        );
      }
    },
    {
      id: PUBLISHING_PANEL_ID,
      label: "Publishing",
      icon: "i-lucide:radio",
      component: PublishingPanel,
      fallback: PublishingPanelFallback,
      available: () => {
        return (
          publishingAvailable() ||
          (searchParams[RIGHT_SIDE_PANEL_PARAM] === PUBLISHING_PANEL_ID &&
            !publishingAvailabilityResolved())
        );
      }
    }
  ];

  createEffect(() => {
    if (searchParams[RIGHT_SIDE_PANEL_PARAM] !== PUBLISHING_PANEL_ID) return;
    if (!publishingAvailabilityResolved() || publishingAvailable()) return;

    setSearchParams({ [RIGHT_SIDE_PANEL_PARAM]: undefined }, { replace: true });
  });

  return createMemo(() => {
    return content.offline() ? [] : options.filter((option) => option.available());
  });
};

const RightSidePanel: Component = () => {
  const { layout } = useLayout();
  const [searchParams, setSearchParams] = useSearchParams();
  const options = useRightSidePanelOptions();
  const loading = useRightSidePanelLoading();
  const selectedOption = createMemo(() => {
    const requested = searchParams[RIGHT_SIDE_PANEL_PARAM];
    const requestedOptionID = typeof requested === "string" && requested ? requested : "versions";
    const option = options().find((item) => item.id === requestedOptionID);

    // A requested panel shows once it's available, not another panel meanwhile.
    return option || (loading() && requested ? undefined : options()[0]);
  });
  const selectOption = (option: RightSidePanelOption) => {
    setSearchParams({
      [RIGHT_SIDE_PANEL_PARAM]: DEFAULT_PANEL_IDS.includes(option.id) ? undefined : option.id
    });
  };

  return (
    <div class="flex min-h-0 w-full flex-1 flex-col">
      <div class="flex w-full gap-1 px-1">
        <Show when={options().length === 0 && layout.rightSidePanelWidth > 0}>
          <Skeleton class={["h-7 w-7 rounded-lg", "h-7 w-7 rounded-lg", "h-7 w-7 rounded-lg"]} />
        </Show>
        <For each={options()}>
          {(option) => {
            const selected = () => selectedOption()?.id === option.id;

            return (
              <Tooltip content={option.label} placement="bottom" fixed>
                <div class="relative flex items-center justify-center">
                  <Show when={selected()}>
                    <div class="absolute left-0 top-0 h-full w-full rounded-lg bg-gradient-to-tr opacity-10" />
                  </Show>
                  <IconButton
                    // The selected option shows a gradient icon on its highlight.
                    variant={selected() ? "link" : "ghost"}
                    hover={!selected()}
                    iconProps={{ class: "h-5 w-5" }}
                    icon={option.icon}
                    onClick={() => selectOption(option)}
                    aria-label={option.label}
                    aria-pressed={selected()}
                  />
                </div>
              </Tooltip>
            );
          }}
        </For>
      </div>
      <div class="relative flex min-h-0 w-full flex-1">
        <Show
          when={layout.rightSidePanelWidth > 0 && selectedOption()}
          fallback={
            <Show when={layout.rightSidePanelWidth > 0}>
              {/* While panels load, only the option skeletons show; each panel has its own. */}
              <Show when={!loading()}>
                <VersionHistoryPanelFallback />
              </Show>
            </Show>
          }
          keyed
        >
          {(option) => (
            <Suspense fallback={<Dynamic component={option.fallback} />}>
              <Dynamic component={option.component} />
            </Suspense>
          )}
        </Show>
      </div>
    </div>
  );
};

const RightSidePanelToggle: Component = () => {
  const { layout, setLayout } = useLayout();
  const options = useRightSidePanelOptions();
  const loading = useRightSidePanelLoading();
  const hidden = useRightSidePanelHidden();
  const opened = () => layout.rightSidePanelWidth > 0;

  return (
    <Show when={!hidden() && (options().length > 0 || (opened() && loading()))}>
      <Tooltip
        content={opened() ? "Close side panel" : "Open side panel"}
        placement="bottom"
        wrapperClass="hidden md:flex"
        fixed
      >
        <IconButton
          icon={opened() ? "i-lucide:panel-right-close" : "i-lucide:panel-right-open"}
          variant="ghost"
          onClick={() => {
            setLayout("rightSidePanelWidth", opened() ? 0 : DEFAULT_RIGHT_SIDE_PANEL_WIDTH);
          }}
          aria-label={opened() ? "Close side panel" : "Open side panel"}
          aria-expanded={opened()}
        />
      </Tooltip>
    </Show>
  );
};

export {
  DEFAULT_RIGHT_SIDE_PANEL_WIDTH,
  RightSidePanel,
  RightSidePanelToggle,
  useRightSidePanelHidden,
  useRightSidePanelLoading,
  useRightSidePanelOptions
};
