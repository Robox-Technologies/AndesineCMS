import { useDelegationPermissions } from "#web/lib/policy/delegation";
import {
  Button,
  Fragment,
  IconButton,
  Input,
  Skeleton,
  ToggleGroup,
  Tooltip
} from "@andesine/components";
import { createAsync, useNavigate, useParams } from "@solidjs/router";
import { type Component, createEffect, createMemo, createSignal, Suspense, For } from "solid-js";

import { useNotify } from "#web/context/notifications";
import { type KeyPermission } from "#web/lib/api";
import { Setting } from "../setting";
import { SettingsSection } from "../settings-section";
import { SecretDialog } from "../secret-dialog";
import { Dynamic } from "solid-js/web";
import { useWorkspace } from "#web/context/workspace";
import { apiKeyQuery, useKeyMutations } from "#web/lib/data";
import { type AccessLevel, createPermissionAccessMapper } from "#web/lib/permissions";

type Resource =
  "collections" | "entries" | "memberships" | "publishing" | "roles" | "versions" | "webhooks";
type ResourceAccess = Record<Resource, AccessLevel>;

const resources: Array<{ id: Resource; label: string; description: string }> = [
  { id: "entries", label: "Entries", description: "Content entries within collections" },
  { id: "versions", label: "Versions", description: "Entry versions and version history" },
  { id: "publishing", label: "Publishing", description: "Published content and channels" },
  { id: "collections", label: "Collections", description: "Collection structure and metadata" },
  { id: "memberships", label: "People", description: "Workspace members and invitations" },
  { id: "roles", label: "Roles", description: "Workspace roles and permissions" },
  {
    id: "webhooks",
    label: "Webhooks",
    description: "View or manage webhooks"
  }
];

const accessLevels: Array<{ value: AccessLevel; label: string }> = [
  { value: "default", label: "None" },
  { value: "read", label: "Read" },
  { value: "write", label: "Write" }
];

const { accessToPermissions, permissionsToAccess } = createPermissionAccessMapper<
  Resource,
  KeyPermission
>({
  resources: [
    { id: "entries", read: "read:entries", write: "entries" },
    { id: "versions", read: "read:versions", write: "versions" },
    { id: "publishing", read: "read:publishing", write: "publishing" },
    { id: "collections", read: "read:collections", write: "collections" },
    { id: "memberships", read: "read:memberships", write: "memberships" },
    { id: "roles", read: "read:roles", write: "roles" },
    { id: "webhooks", read: "read:webhooks", write: "webhooks" }
  ]
});

const KeySettingsPage: Component = () => {
  const notify = useNotify();
  const { canGrantKeyPermission } = useDelegationPermissions();
  const { hasPermission } = useWorkspace();
  const navigate = useNavigate();
  const params = useParams<{ workspaceID?: string; keyID?: string }>();
  const keyID = () => params.keyID || null;
  const navigateToAPI = () => navigate(`/${params.workspaceID || ""}/settings/api`);
  const keyResult = createAsync(async () => {
    if (!keyID()) return { key: null };

    try {
      return { key: await apiKeyQuery({ keyID: keyID()! }) };
    } catch (error) {
      console.error(error);

      return { key: null, error: true };
    }
  });
  const key = () => keyResult()?.key ?? null;
  const [keyName, setKeyName] = createSignal("");
  const [resourceAccess, setResourceAccess] = createSignal<ResourceAccess>(permissionsToAccess([]));
  const [revealedKey, setRevealedKey] = createSignal<string>();
  const { createKeyMutation, updateKeyMutation } = useKeyMutations({
    keyID,
    navigateToAPI,
    onCreated: setRevealedKey
  });
  const disabled = () => {
    return (
      !hasPermission("api_keys") ||
      (Boolean(keyID()) && !keyResult()) ||
      createKeyMutation.isPending ||
      updateKeyMutation.isPending
    );
  };
  const permissions = (): KeyPermission[] => accessToPermissions(resourceAccess());
  const permissionsChanged = createMemo(() => {
    const currentPermissions = key()?.permissions;
    const selected = permissions();

    return (
      !currentPermissions ||
      currentPermissions.length !== selected.length ||
      selected.some((permission) => !currentPermissions.includes(permission))
    );
  });
  const fillError = createMemo((): string => {
    if (!keyName().trim()) {
      return "Key name is required";
    }

    if (!permissionsChanged()) return "";

    if (permissions().some((permission) => !canGrantKeyPermission(permission)))
      return "You cannot grant permissions beyond your own role";

    if (permissions().length === 0) {
      return "Grant at least one permission";
    }

    return "";
  });
  createEffect(() => {
    const result = keyResult();
    const currentKey = key();

    if (keyID() && result?.error) {
      notify({ type: "error", text: "API key is unavailable" });
      navigate(`/${params.workspaceID || ""}/settings/api`, { replace: true });

      return;
    }

    if (currentKey) {
      setKeyName(currentKey.name);
      setResourceAccess(permissionsToAccess(currentKey.permissions));
    }
  });

  return (
    <>
      <SecretDialog
        kind="api-key"
        secret={revealedKey() ?? ""}
        onClose={() => {
          setRevealedKey(undefined);
          createKeyMutation.reset();
          navigateToAPI();
        }}
      />
      <div class="flex min-w-0 flex-col">
        <SettingsSection label="Key details">
          <Setting label="Name" description="A clear name for this key" fade={false}>
            <Input
              placeholder="My API key"
              value={keyName()}
              setValue={setKeyName}
              disabled={!hasPermission("api_keys") || (Boolean(keyID()) && !keyResult())}
              class="w-full max-w-md"
            />
          </Setting>
        </SettingsSection>
        <SettingsSection label="Permissions">
          <For each={resources}>
            {(resource) => (
              <Setting
                label={resource.label}
                description={resource.description}
                fade={false}
                hover
              >
                <ToggleGroup
                  disabled={disabled()}
                  value={resourceAccess()[resource.id]}
                  setValue={(value) => {
                    setResourceAccess((prev) => ({
                      ...prev,
                      [resource.id]: value as AccessLevel
                    }));
                  }}
                  options={accessLevels.filter(
                    (option) =>
                      option.value === "default" ||
                      canGrantKeyPermission(
                        (option.value === "write"
                          ? resource.id
                          : `read:${resource.id}`) as KeyPermission
                      )
                  )}
                />
              </Setting>
            )}
          </For>
        </SettingsSection>
        <div class="w-full h-4 flex justify-center items-center">
          <div class="flex-1 h-px bg-gray-200" />
        </div>
        <Suspense fallback={<Skeleton class="h-9 w-full rounded-lg" />}>
          <div class="flex items-center justify-end gap-2">
            <Tooltip content="Go back">
              <IconButton icon="i-lucide:chevron-left" onClick={navigateToAPI} />
            </Tooltip>
            <Dynamic
              component={fillError() ? Tooltip : Fragment}
              content={fillError()}
              wrapperClass="flex-1"
            >
              <Button
                onClick={() => {
                  if (keyID()) {
                    updateKeyMutation.mutate({
                      id: keyID()!,
                      name: keyName(),
                      ...(permissionsChanged() && { permissions: permissions() })
                    });
                  } else {
                    createKeyMutation.mutate({
                      name: keyName(),
                      permissions: permissions()
                    });
                  }
                }}
                class="flex items-center gap-1 w-full justify-center"
                disabled={!hasPermission("api_keys") || Boolean(fillError())}
                loading={createKeyMutation.isPending || updateKeyMutation.isPending}
              >
                {Boolean(keyID()) ? "Save changes" : "Create key"}
              </Button>
            </Dynamic>
          </div>
        </Suspense>
      </div>
    </>
  );
};

export default KeySettingsPage;
