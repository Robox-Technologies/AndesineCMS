import {
  Navigate,
  type Params,
  type SearchParams,
  type RouteDefinition,
  useCurrentMatches,
  useLocation,
  useParams
} from "@solidjs/router";
import { type Accessor, createMemo, lazy } from "solid-js";

import CollectionPage from "../../pages/workspace/collection/page";
import SettingsLayout from "../../pages/workspace/settings/layout";
import PersonalSettingsPage from "../../pages/workspace/settings/personal/page";
import WorkspaceSettingsPage from "../../pages/workspace/settings/workspace/page";
import PublishingSettingsPage from "../../pages/workspace/settings/publishing/page";
import PeopleSettingsPage from "../../pages/workspace/settings/people/page";
import InviteSettingsPage from "../../pages/workspace/settings/invite/page";
import RoleSettingsPage from "../../pages/workspace/settings/role/page";
import GroupSettingsPage from "../../pages/workspace/settings/group/page";
import APISettingsPage from "../../pages/workspace/settings/api/page";
import KeySettingsPage from "../../pages/workspace/settings/key/page";
import WebhookSettingsPage from "../../pages/workspace/settings/webhook/page";
import WebhookEventsPage from "../../pages/workspace/settings/webhook-events/page";

const AuthLayout = lazy(() => import("../../pages/auth/layout"));
const SignInPage = lazy(() => import("../../pages/auth/sign-in/page"));
const InvitePage = lazy(() => import("../../pages/invite/page"));
const NewWorkspacePage = lazy(() => import("../../pages/new-workspace/page"));
const WorkspaceLayout = lazy(() => import("../../pages/workspace/layout"));
const EntryPage = lazy(() => import("../../pages/workspace/entry/page"));
const SchemaPage = lazy(() => import("../../pages/workspace/schema/page"));

interface RouteData {
  title: string;
  breadcrumbs: Array<{
    label: string;
    path?: string;
  }>;
}

const routesData: Record<string, (params: Params, query: SearchParams) => RouteData> = {
  "/:workspaceID/settings/personal": () => ({
    title: "Personal",
    breadcrumbs: [{ label: "Settings" }, { label: "Personal", path: "/settings/personal" }]
  }),
  "/:workspaceID/settings/workspace": () => ({
    title: "General",
    breadcrumbs: [{ label: "Settings" }, { label: "General", path: "/settings/workspace" }]
  }),
  "/:workspaceID/settings/publishing": () => ({
    title: "Publishing",
    breadcrumbs: [{ label: "Settings" }, { label: "Publishing", path: "/settings/publishing" }]
  }),
  "/:workspaceID/settings/people": () => ({
    title: "People",
    breadcrumbs: [{ label: "Settings" }, { label: "People", path: "/settings/people" }]
  }),
  "/:workspaceID/settings/invite": () => ({
    title: "Invite member",
    breadcrumbs: [
      { label: "Settings" },
      { label: "People", path: "/settings/people" },
      { label: "Invite", path: "/settings/invite" }
    ]
  }),
  "/:workspaceID/settings/role/:roleID?": (params) => ({
    title: params.roleID ? "Edit role" : "Create role",
    breadcrumbs: [
      { label: "Settings" },
      { label: "People", path: "/settings/people" },
      {
        label: params.roleID ? "Edit role" : "Create role",
        path: `/settings/role/${params.roleID || ""}`
      }
    ]
  }),
  "/:workspaceID/settings/group/:groupID?": (params) => ({
    title: params.groupID ? "Edit group" : "Create group",
    breadcrumbs: [
      { label: "Settings" },
      { label: "People", path: "/settings/people" },
      {
        label: params.groupID ? "Edit group" : "Create group",
        path: `/settings/group/${params.groupID || ""}`
      }
    ]
  }),
  "/:workspaceID/settings/api": () => ({
    title: "API",
    breadcrumbs: [{ label: "Settings" }, { label: "API", path: "/settings/api" }]
  }),
  "/:workspaceID/settings/key/:keyID?": (params) => {
    const label = `${params.keyID ? "Edit" : "Create"} API key`;

    return {
      title: label,
      breadcrumbs: [
        { label: "Settings" },
        { label: "API", path: "/settings/api" },
        { label, path: `/settings/key/${params.keyID || ""}` }
      ]
    };
  },
  "/:workspaceID/settings/webhook/:webhookID?": (params) => ({
    title: params.webhookID ? "Edit webhook" : "Create webhook",
    breadcrumbs: [
      { label: "Settings" },
      { label: "API", path: "/settings/api" },
      {
        label: params.webhookID ? "Edit webhook" : "Create webhook",
        path: `/settings/webhook/${params.webhookID || ""}`
      }
    ]
  }),
  "/:workspaceID/settings/webhook/:webhookID/events": (params) => ({
    title: "Webhook events",
    breadcrumbs: [
      { label: "Settings" },
      { label: "API", path: "/settings/api" },
      { label: "Webhook events", path: `/settings/webhook/${params.webhookID}/events` }
    ]
  })
};
const routes: RouteDefinition[] = [
  {
    path: "/auth",
    component: AuthLayout,
    children: [
      { path: "/sign-in", component: SignInPage },
      // Sign-up and email codes are disabled; accounts are created with `pnpm user:create`
      {
        path: ["/sign-up", "/email"],
        component: () => Navigate({ href: ({ location }) => `/auth/sign-in${location.search}` })
      }
    ]
  },
  { path: "/invite", component: InvitePage },
  { path: "/new-workspace", component: NewWorkspacePage },
  {
    path: "/:workspaceID",
    component: WorkspaceLayout,
    children: [
      {
        path: "/settings",
        component: SettingsLayout,
        children: [
          {
            path: "/",
            // A component, not a throwing `preload`: the server render fails on a thrown redirect.
            component: () => Navigate({ href: `/${useParams().workspaceID}/settings/personal` })
          },
          {
            path: "/personal",
            component: PersonalSettingsPage
          },
          {
            path: "/workspace",
            component: WorkspaceSettingsPage
          },
          {
            path: "/publishing",
            component: PublishingSettingsPage
          },
          {
            path: "/people",
            component: PeopleSettingsPage
          },
          {
            path: "/invite",
            component: InviteSettingsPage
          },
          {
            path: "/role/:roleID?",
            component: RoleSettingsPage
          },
          {
            path: "/group/:groupID?",
            component: GroupSettingsPage
          },
          {
            path: "/api",
            component: APISettingsPage
          },
          {
            path: "/key/:keyID?",
            component: KeySettingsPage
          },
          {
            path: "/webhook/:webhookID/events",
            component: WebhookEventsPage
          },
          {
            path: "/webhook/:webhookID?",
            component: WebhookSettingsPage
          }
        ]
      },
      { path: "/", component: EntryPage },
      {
        path: "/:slug",
        matchFilters: { slug: /^ent_/ },
        component: EntryPage
      },
      {
        path: "/:slug",
        matchFilters: { slug: /^coll_/ },
        component: CollectionPage
      },
      {
        path: "/:slug",
        matchFilters: { slug: /^sch_/ },
        component: SchemaPage
      }
    ]
  }
];

const useRouteData = (): Accessor<RouteData | null> => {
  const params = useParams();
  const location = useLocation();
  const currentMatches = useCurrentMatches();
  const routeData = createMemo(() => {
    const matches = currentMatches();

    for (const match of matches) {
      const routeData = routesData[match.route.pattern];

      if (routeData) {
        return routeData(params, location.query);
      }
    }

    const segments = location.pathname.split("/").filter(Boolean);
    const settingsIndex = segments.indexOf("settings");
    const settingsRoute = segments[settingsIndex + 1];
    const optionalRoutePatterns: Record<string, string> = {
      group: "/:workspaceID/settings/group/:groupID?",
      key: "/:workspaceID/settings/key/:keyID?",
      role: "/:workspaceID/settings/role/:roleID?",
      webhook: "/:workspaceID/settings/webhook/:webhookID?"
    };
    const optionalRouteData = settingsRoute
      ? routesData[optionalRoutePatterns[settingsRoute]]
      : null;

    if (optionalRouteData) return optionalRouteData(params, location.query);

    return null;
  });

  return routeData;
};

export { routes, useRouteData };
