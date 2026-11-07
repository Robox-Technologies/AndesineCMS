import { useNotify } from "#web/context/notifications";
import { useWorkspace } from "#web/context/workspace";
import { authClient } from "#web/lib/api";
import { Button, Dialog, IconButton, Input, Tooltip } from "@andesine/components";
import { createMutation } from "@tanstack/solid-query";
import { type Component, createSignal } from "solid-js";
import { useSettings } from "./settings-context";

interface VerificationDialogPasswordViewProps {
  onVerified(): void;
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
        <Button
          type="submit"
          class="w-full"
          loading={verifyPasswordMutation.isPending}
          disabled={!canVerify()}
        >
          Verify and continue
        </Button>
      </form>
    </>
  );
};
// Sensitive settings need a fresh session, so the password is confirmed again.
const VerificationDialog: Component = () => {
  const { closeVerificationDialog, onVerified, verificationDialogOpened } = useSettings();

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
      <VerificationDialogPasswordView onVerified={() => onVerified()} />
    </Dialog>
  );
};

export { VerificationDialog };
