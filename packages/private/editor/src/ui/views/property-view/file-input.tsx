import { Button, IconButton, Tooltip } from "@andesine/components";
import clsx from "clsx";
import { createEffect, createSignal, onCleanup, Show, type JSX } from "solid-js";
import type { EditorFileAsset, EditorImages } from "#editor/client-types";
import { openEntryFile } from "#editor/lib/entry-files";

interface FileInputProps {
  /** The asset ID, or "" when no file is set. */
  value: string;
  files?: EditorImages;
  disabled?: boolean;
  /** Schema mode: initial values can't hold files. */
  initialValue?: boolean;
  selectProperty(): void;
  setValue(value: string): void;
}

const ACCEPTED_FILES = ".pdf,.pptx,.docx";
const FILE_EXTENSION = /\.(pdf|pptx|docx)$/i;
const FILE_ICONS: Record<string, string> = {
  pdf: "i-lucide:file-text",
  pptx: "i-lucide:presentation",
  docx: "i-lucide:file-type"
};

const formatByteSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;

  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
};

/** A `file` property's value: upload, replace, open or remove a PDF, PPTX or DOCX. */
const FileInput = (props: FileInputProps): JSX.Element => {
  const [details, setDetails] = createSignal<(EditorFileAsset & { url?: string }) | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let input: HTMLInputElement | undefined;
  let controller: AbortController | undefined;
  const canUpload = () => {
    return Boolean(
      !props.disabled && !props.initialValue && props.files?.uploadFile && props.files.enabled()
    );
  };

  createEffect(() => {
    const assetID = props.value;
    const files = props.files;

    if (!assetID) {
      setDetails(null);
      return;
    }
    if (details()?.assetID === assetID || !files?.getFile) return;

    const load = new AbortController();

    onCleanup(() => load.abort());
    files
      .getFile(assetID, load.signal)
      .then((file) => {
        setDetails(file);
        setError("");
      })
      .catch((cause: unknown) => {
        if (load.signal.aborted) return;
        setDetails(null);
        setError(cause instanceof Error ? cause.message : "File is not available");
      });
  });
  onCleanup(() => controller?.abort());

  const upload = async (file: File) => {
    const files = props.files;

    if (!files?.uploadFile || !canUpload()) return;
    if (!FILE_EXTENSION.test(file.name)) {
      setError("Choose a PDF, PPTX or DOCX file");
      return;
    }

    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;

    setBusy(true);
    setError("");
    try {
      const uploaded = await files.uploadFile(file, signal);

      if (signal.aborted) return;
      setDetails(uploaded);
      props.setValue(uploaded.assetID);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Upload failed");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  };
  const openPicker = () => {
    props.selectProperty();
    input?.click();
  };
  // Download URLs are short-lived, so each open fetches a fresh one.
  const open = () => {
    if (props.value) void openEntryFile(props.files, props.value);
  };

  return (
    <div
      class={clsx("flex w-full min-w-0 items-center gap-1 px-1.5", props.disabled && "opacity-80")}
      data-property-file-value
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_FILES}
        class="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];

          event.currentTarget.value = "";
          if (file) void upload(file);
        }}
      />
      <Show
        when={props.value}
        fallback={
          <Show
            when={canUpload()}
            fallback={
              <span class="py-1.25 text-sm text-gray-400">
                {props.initialValue ? "Upload files in entries" : "No file"}
              </span>
            }
          >
            <Button
              size="small"
              variant="ghost"
              class="flex items-center gap-1"
              loading={busy()}
              onClick={openPicker}
            >
              <div class="i-lucide:upload h-4 w-4" />
              Upload PDF, PPTX or DOCX
            </Button>
          </Show>
        }
      >
        <div
          class={clsx(
            "h-4.5 w-4.5 shrink-0 text-gray-500",
            FILE_ICONS[details()?.format || ""] || "i-lucide:file"
          )}
        />
        <button
          type="button"
          class="min-w-0 truncate py-1.25 text-left text-sm text-gray-700 media-mouse:hover:underline"
          title="Open file"
          onClick={open}
        >
          {details()?.filename || (error() ? "Unavailable file" : "Loading…")}
        </button>
        <Show when={details()}>
          {(file) => (
            <span class="shrink-0 text-xs text-gray-400">{formatByteSize(file().byteSize)}</span>
          )}
        </Show>
        <div class="flex-1" />
        <Show when={canUpload()}>
          <Tooltip content="Replace file">
            <IconButton
              icon="i-lucide:replace"
              variant="ghost"
              size="small"
              loading={busy()}
              onClick={openPicker}
            />
          </Tooltip>
        </Show>
        <Show when={!props.disabled}>
          <Tooltip content="Remove file">
            <IconButton
              icon="i-lucide:x"
              variant="ghost"
              size="small"
              onClick={() => {
                controller?.abort();
                setBusy(false);
                setDetails(null);
                setError("");
                props.setValue("");
              }}
            />
          </Tooltip>
        </Show>
      </Show>
      <Show when={error()}>
        <span class="shrink-0 text-xs text-red-600" role="alert">
          {error()}
        </span>
      </Show>
    </div>
  );
};

export { FileInput, formatByteSize };
