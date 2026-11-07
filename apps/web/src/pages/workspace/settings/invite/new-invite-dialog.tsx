import { Button, Card, Dialog, IconButton } from "@andesine/components";
import { type Component, createEffect, createSignal } from "solid-js";

import { useClipboard } from "#web/context/clipboard";

interface NewInviteDialogProps {
  link: string;
  onClose(): void;
}

const NewInviteDialog: Component<NewInviteDialogProps> = (props) => {
  const { copyText } = useClipboard();
  const [copied, setCopied] = createSignal(false);
  const copyLink = async () => {
    if (!props.link || copied()) return;

    const success = await copyText(props.link, {
      success: "Invite link copied to clipboard",
      error: "Failed to copy invite link. Copy it manually instead.",
      fallback: { title: "Copy invite link manually" }
    });

    if (!success) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  createEffect(() => {
    if (props.link) setCopied(false);
  });

  return (
    <Dialog
      opened={Boolean(props.link)}
      onOverlayClick={props.onClose}
      size="large"
      aria-label="Invite link"
    >
      <div class="flex flex-col gap-0.5">
        <h3 class="text-lg font-semibold leading-tight">Invitation created</h3>
        <p class="text-sm leading-tight text-gray-400">
          Share this link with the invitee. They sign in with their account to accept it.
        </p>
      </div>
      <Card
        class="flex min-h-16 items-center justify-center break-all rounded-xl border-0 p-3 font-mono text-sm select-all"
        color="contrast"
      >
        {props.link}
      </Card>
      <div class="flex gap-2">
        <IconButton icon="i-lucide:x" onClick={props.onClose} />
        <Button onClick={copyLink} disabled={copied()} class="flex-1">
          {copied() ? "Copied!" : "Copy link"}
        </Button>
      </div>
    </Dialog>
  );
};

export { NewInviteDialog };
