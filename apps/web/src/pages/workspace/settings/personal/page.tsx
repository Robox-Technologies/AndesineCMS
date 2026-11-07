import { type Component } from "solid-js";
import { ProfileSection } from "./profile-section";
import { ConnectedAppsSection } from "./connected-apps-section";
import { AccountDeleteSection } from "./delete-section";

const PersonalSettingsPage: Component = () => (
  <>
    <ProfileSection />
    <ConnectedAppsSection />
    <AccountDeleteSection />
  </>
);

export default PersonalSettingsPage;
