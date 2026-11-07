import { type Component } from "solid-js";
import { ProfileSection } from "./profile-section";
import { AccountDeleteSection } from "./delete-section";

const PersonalSettingsPage: Component = () => (
  <>
    <ProfileSection />
    <AccountDeleteSection />
  </>
);

export default PersonalSettingsPage;
