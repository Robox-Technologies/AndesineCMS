import { schema } from "@andesine/server/database";
import { Asset } from "#backend/services/assets";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { multiSession } from "better-auth/plugins";
import { toUserID, toUUID, toWorkspaceID } from "@andesine/contracts/primitives";
import { db } from "./postgres";
import { config } from "#backend/lib/config";
import { incrementWithExpiry, redis } from "./redis";
import { RATE_LIMITS } from "#backend/lib/security";
import { createOAuthPlugins, OAUTH_DISABLED_PATHS } from "#backend/lib/auth/oauth";
import { Auth } from "#backend/services/auth";

const auth = betterAuth({
  appName: "Andesine",
  baseURL: config.PUBLIC_API_URL,
  secret: config.SECRET,
  basePath: "/auth",
  disabledPaths: [
    ...OAUTH_DISABLED_PATHS,
    // Email + password: sign-in only; accounts are created with `pnpm user:create`
    "/sign-up/email",
    // Passwords are reset with `pnpm user:create`
    "/request-password-reset",
    "/reset-password/:token",
    "/reset-password",
    "/verify-password",
    "/change-password",
    // Account email changes aren't supported
    "/change-email"
  ],
  logger: { level: config.NODE_ENV === "production" ? "error" : "debug" },
  rateLimit: {
    enabled: true,
    storage: "secondary-storage",
    ...RATE_LIMITS.authentication,
    customRules: {
      "/sign-in/*": RATE_LIMITS.signIn,
      "/device/code": RATE_LIMITS.oauthDevice,
      "/device": RATE_LIMITS.oauthDevice,
      "/device/approve": RATE_LIMITS.oauthDevice,
      "/device/deny": RATE_LIMITS.oauthDevice,
      "/oauth2/token": RATE_LIMITS.oauthToken
    }
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
    usePlural: true,
    transaction: true
  }),
  trustedOrigins: [config.PUBLIC_APP_URL, config.PUBLIC_API_URL],
  advanced: {
    database: {
      generateId: "uuid"
    },
    ipAddress: {
      ipAddressHeaders: ["x-client-ip"]
    },
    ...(config.PUBLIC_COOKIE_DOMAIN && {
      crossSubDomainCookies: {
        enabled: true,
        domain: config.PUBLIC_COOKIE_DOMAIN
      }
    })
  },
  secondaryStorage: {
    get: async (key) => {
      return await redis.get(`auth:${key}`);
    },
    set: async (key, value, ttl) => {
      if (ttl) {
        await redis.set(`auth:${key}`, value, { EX: ttl });
      } else {
        await redis.set(`auth:${key}`, value);
      }
    },
    delete: async (key) => {
      await redis.del(`auth:${key}`);
    },
    getAndDelete: async (key) => {
      return await redis.getDel(`auth:${key}`);
    },
    increment: async (key, ttl) => {
      const result = await incrementWithExpiry(redis, `auth:${key}`, ttl);

      return result.count;
    }
  },
  session: {
    storeSessionInDatabase: true
  },
  verification: {
    storeInDatabase: true
  },
  // Accounts are created by an administrator only (`pnpm user:create`), never by signing up.
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128
  },
  user: {
    additionalFields: {
      currentWorkspaceID: {
        type: "string",
        required: false,
        transform: {
          input: (value) => {
            if (!value) return null;

            return toUUID(value as string) as unknown as string;
          },
          output: (value) => {
            if (!value) return null;

            return toWorkspaceID(value as string);
          }
        }
      }
    }
  },
  databaseHooks: {
    user: {
      delete: {
        before: async (user) => {
          await Asset.Profile.deleteUser({ userID: toUserID(user.id) });
        }
      },
      create: {
        before: async (user) => {
          // Ensure the name is at most 320 chars
          const name = (user.name || user.email.split("@")[0]).slice(0, 320);

          return {
            data: {
              ...user,
              name
            }
          };
        }
      }
    }
  },
  plugins: [
    ...createOAuthPlugins({
      apiURL: config.PUBLIC_API_URL,
      appURL: config.PUBLIC_APP_URL,
      // Read when called: services/auth imports this module, so Auth isn't ready at load time.
      prepareMCPResource: (input) => Auth.OAuth.prepareMCPResource(input),
      consentWorkspace: {
        select: (input) => {
          return Auth.OAuth.selectConsentWorkspace({ ...input, userID: toUserID(input.userID) });
        },
        get: (sessionID) => Auth.OAuth.getConsentWorkspace(sessionID),
        clear: (sessionID) => Auth.OAuth.clearConsentWorkspace(sessionID)
      }
    }),
    {
      id: "andesine-oauth-client",
      init: async (): Promise<void> => {
        await Auth.OAuth.provision();
      }
    },
    multiSession()
  ]
});

export { auth };
export type { auth as Auth };
