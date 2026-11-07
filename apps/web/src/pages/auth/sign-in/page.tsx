import { useSearchParams } from "@solidjs/router";
import { Title } from "@solidjs/meta";
import { type Component, createMemo, createSignal } from "solid-js";
import { IconButton, Button, Input } from "@andesine/components";
import { useNotify } from "#web/context/notifications";
import { authClient } from "#web/lib/api";
import { normalizeRedirectTo, redirectAfterAuth } from "#web/lib/navigation";
import { createMutation } from "@tanstack/solid-query";
import { getPasskeyErrorMessage, validateEmail } from "#web/lib/validation";

// Accounts are created by an administrator (`pnpm user:create`); there's no sign-up.
const SignInPage: Component = () => {
  const [searchParams] = useSearchParams();
  const notify = useNotify();
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const signInWithPasskeyMutation = createMutation(() => ({
    mutationFn: async () => {
      const { error } = await authClient.signIn.passkey();

      if (error) throw error;

      return true;
    }
  }));
  const signInWithPasswordMutation = createMutation(() => ({
    mutationFn: async (input: { email: string; password: string }) => {
      const { error } = await authClient.signIn.email({
        email: input.email,
        password: input.password
      });

      if (error) throw error;

      return true;
    }
  }));
  const signingInWithPasskey = createMemo(() => signInWithPasskeyMutation.isPending);
  const signingInWithPassword = createMemo(() => signInWithPasswordMutation.isPending);
  const canSignInWithPassword = () =>
    validateEmail(email()) && password().length > 0 && !signingInWithPassword();
  const redirectTo = () =>
    normalizeRedirectTo(
      Array.isArray(searchParams.redirectTo) ? searchParams.redirectTo[0] : searchParams.redirectTo
    );

  const signInWithPasskey = async () => {
    const startedAt = Date.now();

    try {
      await signInWithPasskeyMutation.mutateAsync();

      await redirectAfterAuth(redirectTo());
    } catch (error) {
      notify({
        type: "error",
        text: getPasskeyErrorMessage(error, "sign-in", Date.now() - startedAt)
      });
    }
  };
  const signInWithPassword = async () => {
    if (!canSignInWithPassword()) return;

    try {
      await signInWithPasswordMutation.mutateAsync({ email: email(), password: password() });

      await redirectAfterAuth(redirectTo());
    } catch {
      setPassword("");
      notify({ type: "error", text: "Incorrect email or password" });
    }
  };

  return (
    <div class="flex flex-col gap-4">
      <Title>Sign in | Andesine</Title>
      <div>
        <span class="text-2xl font-semibold">Welcome back!</span>
        <div class="text-gray-400 leading-5 text-sm">Sign in with the account you were given</div>
      </div>
      <form
        class="flex flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          void signInWithPassword();
        }}
      >
        <Input
          size="medium"
          color="base"
          variant="solid"
          type="email"
          placeholder="name@email.com"
          autocomplete="username"
          value={email()}
          setValue={setEmail}
        />
        <Input
          size="medium"
          color="base"
          variant="solid"
          type="password"
          placeholder="Password"
          autocomplete="current-password"
          value={password()}
          setValue={setPassword}
        />
        <Button
          type="submit"
          size="medium"
          variant="primary"
          class="w-full mt-1"
          loading={signingInWithPassword()}
          disabled={!canSignInWithPassword() || signingInWithPasskey()}
        >
          Sign in
        </Button>
      </form>
      <div class="flex flex-col gap-2.5">
        <div class="flex items-center justify-start gap-2 text-gray-400 text-xs">
          <div class="h-px flex-1 bg-gray-200"></div>
          Or sign in with
          <div class="h-px flex-1 bg-gray-200"></div>
        </div>
        <IconButton
          icon="i-lucide:fingerprint"
          class="w-full gap-1"
          iconProps={{ class: "h-5 w-5 text-gray-400" }}
          text="base"
          size="medium"
          label="Passkey"
          onClick={signInWithPasskey}
          disabled={signingInWithPasskey() || signingInWithPassword()}
        />
      </div>
    </div>
  );
};

export default SignInPage;
