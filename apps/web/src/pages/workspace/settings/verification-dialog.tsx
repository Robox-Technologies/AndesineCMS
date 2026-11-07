import { useNotify } from "#web/context/notifications";
import { useWorkspace } from "#web/context/workspace";
import { authClient } from "#web/lib/api";
import { Button, Dialog, IconButton, Input, Tooltip } from "@andesine/components";
import { createAsync } from "@solidjs/router";
import { createMutation } from "@tanstack/solid-query";
import { getPasskeyErrorMessage } from "#web/lib/validation";
import clsx from "clsx";
import { type Component, createEffect, createSignal, Match, on, Show, Switch } from "solid-js";
import { useSettings } from "./settings-context";
import { passkeysQuery } from "#web/lib/data";

interface VerificationDialogPasswordViewProps {
  onVerified(): void;
  onBack(): void;
}
const VerificationDialogPasswordView: Component<VerificationDialogPasswordViewProps> = (props) => {
  const { currentSession } = useWorkspace();
  const notify = useNotify();
  const [password, setPassword] = createSignal("");
  const email = () => currentSession()?.user.email || "";
  // Signing in again starts a fresh session, which sensitive settings require
  const verifyPasswordMutation = createMutation(() => ({
    mutationFn: async () => {
      const { error } = await authClient.signIn.email({
        email: email(),
        password: password()
      });

      if (error) throw error;

      return true;
    },
    onSuccess: () => {
      props.onVerified();
    },
    onError: (error) => {
      console.error(error);
      setPassword("");
      notify({ type: "error", text: "Incorrect password" });
    }
  }));
  const canVerify = () => password().length > 0 && !verifyPasswordMutation.isPending;

  return (
    <>
      <div class="flex flex-col gap-0.5">
        <h3 class="text-lg font-semibold leading-tight">Enter your password</h3>
        <p class="text-sm leading-tight text-gray-400">
          Confirm the password for <br />
          <span class="font-medium bg-gradient-to-tr bg-clip-text text-transparent">{email()}</span>
        </p>
      </div>
      <form
        class="flex flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();

          if (canVerify()) verifyPasswordMutation.mutate();
        }}
      >
        <input type="email" class="hidden" autocomplete="username" value={email()} readOnly />
        <Input
          type="password"
          placeholder="Password"
          autocomplete="current-password"
          color="contrast"
          variant="outlined"
          value={password()}
          setValue={setPassword}
        />
        <div class="flex gap-2">
          <Tooltip content="Go back">
            <IconButton type="button" icon="i-lucide:chevron-left" onClick={props.onBack} />
          </Tooltip>
          <Button
            type="submit"
            class="w-full"
            loading={verifyPasswordMutation.isPending}
            disabled={!canVerify()}
          >
            Verify and continue
          </Button>
        </div>
      </form>
    </>
  );
};
const VerificationDialog: Component = () => {
  const notify = useNotify();
  const { currentSession } = useWorkspace();
  const { closeVerificationDialog, onVerified, verificationDialogOpened } = useSettings();
  const passkeys = createAsync(() => passkeysQuery(), { initialValue: [] });
  const [view, setView] = createSignal<"methods" | "password">("methods");
  const email = () => currentSession()?.user.email || "";
  const hasPasskey = () => (passkeys() ?? []).length > 0;
  let passkeyStartedAt = 0;
  const passkeyMutation = createMutation(() => ({
    mutationFn: async () => {
      passkeyStartedAt = Date.now();
      const { error } = await authClient.signIn.passkey();

      if (error) throw error;

      return true;
    },
    onSuccess: () => {
      onVerified();
    },
    onError: (error) => {
      console.error(error);
      notify({
        type: "error",
        text: getPasskeyErrorMessage(error, "verify", Date.now() - passkeyStartedAt)
      });
    }
  }));

  createEffect(
    on(verificationDialogOpened, (opened) => {
      if (!opened) setView("methods");
    })
  );

  return (
    <Dialog
      opened={verificationDialogOpened()}
      onOverlayClick={closeVerificationDialog}
      cardClass="relative"
      size="small"
    >
      <Tooltip content="Close" wrapperClass="absolute right-2 top-2" placement="left">
        <IconButton variant="ghost" icon="i-lucide:x" onClick={closeVerificationDialog} />
      </Tooltip>
      <Switch>
        <Match when={view() === "methods"}>
          <div class="flex flex-col gap-0.5">
            <h3 class="text-lg font-semibold leading-tight">Verification required</h3>
            <p class="text-sm leading-tight text-gray-400">
              To change sensitive security settings, verify your identity using one of the methods
              below
            </p>
          </div>
          <div class="flex flex-col gap-1">
            <Show when={hasPasskey()}>
              <IconButton
                icon="i-lucide:fingerprint"
                iconProps={{ class: "h-4 w-4" }}
                variant="primary"
                class="w-full"
                label={passkeyMutation.isPending ? "Verifying..." : "Verify with passkey"}
                loading={passkeyMutation.isPending}
                onClick={() => passkeyMutation.mutate()}
              />
              <div class="flex items-center gap-2 text-xs text-gray-400">
                <div class="h-px flex-1 bg-gray-200" />
                Or
                <div class="h-px flex-1 bg-gray-200" />
              </div>
            </Show>
            <IconButton
              icon="i-lucide:key-round"
              iconProps={{
                class: clsx("h-4 w-4", hasPasskey() && "text-gray-400")
              }}
              class="w-full"
              variant={hasPasskey() ? "secondary" : "primary"}
              text="base"
              label="Verify with password"
              disabled={!email() || passkeyMutation.isPending}
              onClick={() => setView("password")}
            />
          </div>
        </Match>
        <Match when={view() === "password"}>
          <VerificationDialogPasswordView
            onVerified={() => {
              onVerified();
            }}
            onBack={() => setView("methods")}
          />
        </Match>
      </Switch>
    </Dialog>
  );
};

export { VerificationDialog };
