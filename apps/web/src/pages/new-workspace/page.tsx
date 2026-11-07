import { createAsync, query, useNavigate } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { type Component, Show } from "solid-js";
import { IconButton, DotsBackground } from "@andesine/components";
import { authClient, client } from "#web/lib/api";
import { getPostAuthRedirectPath } from "#web/lib/navigation";
import { createMutation } from "@tanstack/solid-query";

const workspacesQuery = query(() => client.workspaces.list(), "workspaces");

// Workspaces and memberships are set up by an administrator with
// `pnpm user:create <email> --workspace <name> --role <role>`; people can't create them here.
const NewWorkspacePage: Component = () => {
  const navigate = useNavigate();
  const workspaces = createAsync(() => workspacesQuery());
  const signOutMutation = createMutation(() => ({
    mutationFn: async () => {
      await authClient.signOut();

      return true;
    }
  }));
  const goBack = async () => {
    const fallbackWorkspaceID = workspaces()?.[0]?.id;
    const redirectPath = await getPostAuthRedirectPath();

    navigate(
      redirectPath === "/new-workspace" && fallbackWorkspaceID
        ? `/${fallbackWorkspaceID}/`
        : redirectPath
    );
  };

  return (
    <div class="flex h-full w-full">
      <Title>No workspace | Andesine</Title>
      <DotsBackground class="absolute mask-edge-fading-16" />
      <div class="flex-1 relative flex justify-center items-center min-w-0">
        <div class="p-4 lg:p-24 relative min-w-0">
          <div class="absolute h-full w-full top-0 left-0 mask-edge-fading-4 lg:mask-edge-fading-24 bg-gray-100 rounded-2xl" />
          <div class="relative flex flex-col gap-4 w-80 max-w-full">
            <div>
              <span class="text-2xl font-semibold">No workspace yet</span>
              <div class="text-gray-400 leading-5 text-sm">
                Your account isn't a member of a workspace. Ask an administrator to add you.
              </div>
            </div>
            <div class="flex flex-col items-start justify-center w-full text-sm text-gray-400">
              <Show
                when={(workspaces() || []).length > 0}
                fallback={
                  <IconButton
                    icon="i-lucide:log-out"
                    iconProps={{ class: "h-4 w-4" }}
                    variant="link"
                    label={() => <span>Log out</span>}
                    class="gap-1 inline-flex font-medium px-0"
                    loading={signOutMutation.isPending}
                    onClick={async () => {
                      await signOutMutation.mutateAsync();
                      window.location.href = "/auth/sign-in";
                    }}
                  />
                }
              >
                <IconButton
                  icon="i-lucide:arrow-left"
                  iconProps={{ class: "h-4 w-4" }}
                  variant="link"
                  label={() => <span>Go back</span>}
                  class="gap-1 inline-flex font-medium px-0"
                  onClick={goBack}
                />
              </Show>
            </div>
          </div>
        </div>
      </div>
      <div class="flex items-center font-bold text-3xl top-4 left-4 absolute">
        <div class="h-8 w-8 i-andesine:logo bg-gradient-to-tr" />
        ndesine
      </div>
    </div>
  );
};

export default NewWorkspacePage;
