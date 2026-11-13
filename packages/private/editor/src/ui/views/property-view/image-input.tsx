import { Button, IconButton, Tooltip } from "@andesine/components";
import clsx from "clsx";
import { createEffect, createSignal, onCleanup, Show, untrack, type JSX } from "solid-js";
import type { EditorImages } from "#editor/client-types";

interface ImageInputProps {
  /** The asset ID, or "" when no image is set. */
  value: string;
  images?: EditorImages;
  disabled?: boolean;
  /** Schema mode: initial values can't hold images. */
  initialValue?: boolean;
  selectProperty(): void;
  setValue(value: string): void;
}

const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp";

/** An `image` property's value, e.g. a thumbnail: upload, replace or remove a JPEG, PNG or WebP. */
const ImageInput = (props: ImageInputProps): JSX.Element => {
  const [url, setURL] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let input: HTMLInputElement | undefined;
  let controller: AbortController | undefined;
  let objectURL: string | undefined;
  const canUpload = () => {
    return Boolean(!props.disabled && !props.initialValue && props.images?.enabled());
  };
  const clearPreview = () => {
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = undefined;
    setURL(null);
  };

  createEffect(() => {
    const assetID = props.value;
    const images = props.images;

    clearPreview();
    if (!assetID || !images) return;

    const load = new AbortController();
    const show = (file: Blob) => {
      if (load.signal.aborted || objectURL) return;
      objectURL = URL.createObjectURL(file);
      setURL(objectURL);
      setError("");
    };

    onCleanup(() => load.abort());
    void untrack(() => images.load(assetID, load.signal, show))
      .then(show)
      .catch((cause: unknown) => {
        if (load.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Image is not available");
      });
  });
  onCleanup(() => {
    controller?.abort();
    clearPreview();
  });

  const upload = async (file: File) => {
    const images = props.images;

    if (!images || !canUpload()) return;

    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;

    setBusy(true);
    setError("");
    try {
      const uploaded = await images.upload(file, signal);

      if (!signal.aborted && uploaded) props.setValue(uploaded.assetID);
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

  return (
    <div
      class={clsx("flex w-full min-w-0 items-center gap-1 px-1.5", props.disabled && "opacity-80")}
      data-property-image-value
    >
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGES}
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
                {props.initialValue ? "Upload images in entries" : "No image"}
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
              <div class="i-lucide:image-up h-4 w-4" />
              Upload image
            </Button>
          </Show>
        }
      >
        <div class="my-1 h-16 w-24 shrink-0 overflow-hidden rounded-md bg-gray-100">
          <Show
            when={url()}
            fallback={
              <div class="flex h-full w-full items-center justify-center text-gray-400">
                <div class="i-lucide:image h-5 w-5" />
              </div>
            }
          >
            {(src) => <img src={src()} alt="" class="h-full w-full object-cover" />}
          </Show>
        </div>
        <div class="flex-1" />
        <Show when={canUpload()}>
          <Tooltip content="Replace image">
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
          <Tooltip content="Remove image">
            <IconButton
              icon="i-lucide:x"
              variant="ghost"
              size="small"
              onClick={() => {
                controller?.abort();
                setBusy(false);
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

export { ImageInput };
