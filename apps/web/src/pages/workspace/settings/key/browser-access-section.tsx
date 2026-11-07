import { TagInput } from "@andesine/components";
import { type Component } from "solid-js";
import { Setting } from "../setting";
import { SettingsSection } from "../settings-section";
import type { Webhook } from "#web/lib/data";
import { CollectionTreeField } from "../webhook/collection-tree-field";

interface BrowserAccessSectionProps {
  disabled: boolean;
  collections: Webhook["collections"];
  allowedOrigins: string[];
  setCollections(collections: Webhook["collections"]): void;
  setAllowedOrigins(allowedOrigins: string[]): void;
}

const originPattern = /^https?:\/\/[a-z\d.-]+(?::\d{1,5})?$/i;

/** The scope of a publishable key: the published collections and browser origins. */
const BrowserAccessSection: Component<BrowserAccessSectionProps> = (props) => {
  return (
    <SettingsSection label="Browser access">
      <Setting
        label="Collections"
        description="Publishing-enabled collections that the key can read, with their subcollections"
        fade={false}
      >
        <CollectionTreeField
          disabled={props.disabled}
          restrictedContent
          publishingOnly
          scope={props.collections}
          setScope={props.setCollections}
        />
      </Setting>
      <Setting label="Allowed origins" description="Sites that can use this key" fade={false}>
        <TagInput
          inputClass="bg-white"
          tagListClass="justify-end"
          values={props.allowedOrigins}
          setValues={(origins) => {
            props.setAllowedOrigins(origins.map((origin) => origin.trim().toLowerCase()));
          }}
          disabled={props.disabled}
          disableAutoFocus
          maxValues={20}
          placeholder="https://docs.example.com"
          validate={(origins) => {
            return origins.every((origin) => originPattern.test(origin))
              ? undefined
              : "Use origins without a path, e.g. https://docs.example.com";
          }}
        />
      </Setting>
    </SettingsSection>
  );
};

export { BrowserAccessSection, originPattern };
