import type { Editor } from "@tiptap/core";
import type { EditorImages } from "#editor/client-types";

const ASSET_LINK_PREFIX = "asset:";

/** The entry's uploads (images and files), as configured on the `images` extension. */
const getEntryFiles = (editor: Editor): EditorImages | undefined => {
  const images = editor.extensionManager.extensions.find(({ name }) => name === "images");

  return (images?.options as { images?(): EditorImages | undefined } | undefined)?.images?.();
};
/** The asset ID of an `asset:` link to an uploaded file, e.g. a PDF. */
const getLinkedAssetID = (href: string): string | null => {
  return href.startsWith(ASSET_LINK_PREFIX) ? href.slice(ASSET_LINK_PREFIX.length) : null;
};
/** Opens an uploaded file in a new tab, through a fresh short-lived URL. */
const openEntryFile = async (files: EditorImages | undefined, assetID: string) => {
  // Opened first, while the click still allows a new tab, then pointed at the file.
  const tab = window.open("about:blank", "_blank");
  const file = await files?.getFile?.(assetID, new AbortController().signal).catch(() => null);

  if (!tab) return;
  if (file) {
    tab.opener = null;
    tab.location.href = file.url;
  } else {
    tab.close();
  }
};

export { ASSET_LINK_PREFIX, getEntryFiles, getLinkedAssetID, openEntryFile };
