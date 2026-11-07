// Creates an account, or sets a new password for an existing one. Sign-up is disabled, so
// this is the only way to add people:
//
//   pnpm user:create <email> [name] [--workspace <name or ws_ID>] [--role <role name>]
//
// --workspace adds the account to that workspace, creating the workspace (with the account as
// its admin) when no workspace has that name. --role picks the member's role by name (default:
// Editor for an existing workspace); an existing member's role is changed to it.
// The password is asked for interactively, or read from the first line of stdin when piped.
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import * as z from "zod";

const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;

// Reads a line in raw mode, so typed characters aren't echoed (readline redraws the prompt away)
const readHidden = (prompt: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let value = "";
    const finish = (error?: Error) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");

      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n" || char === "\u0004") return finish();
        if (char === "\u0003") return finish(new Error("Cancelled"));
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };

    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.resume();
  });
};
const readLine = (): Promise<string> => {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin });

    rl.once("line", (line) => {
      resolve(line);
      rl.close();
    });
    rl.once("close", () => resolve(""));
  });
};
const readPassword = async (): Promise<string> => {
  if (!process.stdin.isTTY) return readLine();

  const password = await readHidden("Password: ");
  const confirmation = await readHidden("Confirm password: ");

  if (password !== confirmation) throw new Error("Passwords don't match");

  return password;
};

const USAGE =
  "Usage: pnpm user:create <email> [name] [--workspace <name or ws_ID>] [--role <role name>]";
const { values: options, positionals } = parseArgs({
  options: { workspace: { type: "string" }, role: { type: "string" } },
  allowPositionals: true
});
const [rawEmail, ...nameParts] = positionals;
const email = z.email().safeParse(rawEmail?.trim().toLowerCase());

if (!email.success || (options.role && !options.workspace)) {
  console.error(USAGE);
  process.exit(1);
}

/** Adds the user to the workspace (by ID or name), creating it when no workspace has the name. */
const addToWorkspace = async (userID: string, workspace: string, roleName?: string) => {
  const { db } = await import("#backend/lib/adapters");
  const { memberships, roles, users, workspaces } = await import("@andesine/server/database");
  const { Workspaces } = await import("#backend/services/workspaces");
  const { Auth } = await import("#backend/services/auth");
  const { toUUID, toUserID } = await import("@andesine/contracts/primitives");
  const { and, eq, isNull, sql } = await import("drizzle-orm");
  const isID = /^ws_[A-Za-z\d]{1,22}$/.test(workspace);
  const workspaceUUID = isID ? toUUID(workspace) : null;
  const [existing] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(
      and(
        workspaceUUID
          ? eq(workspaces.id, workspaceUUID)
          : sql`lower(${workspaces.name}) = lower(${workspace})`,
        isNull(workspaces.deletingAt)
      )
    );

  if (!existing) {
    if (workspaceUUID) throw new Error(`No workspace with the ID ${workspace}`);

    const created = await Workspaces.create({ name: workspace, userID: toUserID(userID) });

    console.log(`Created workspace "${created.name}" (${created.id}) with ${email.data} as Admin`);
    if (!roleName || roleName.toLowerCase() === "admin") return;

    return addToWorkspace(userID, created.id, roleName);
  }

  const workspaceRoles = await db
    .select({ id: roles.id, name: roles.name })
    .from(roles)
    .where(eq(roles.workspaceID, existing.id));
  const wanted = (roleName ?? "Editor").toLowerCase();
  const role = workspaceRoles.find((candidate) => candidate.name.toLowerCase() === wanted);

  if (!role) {
    const names = workspaceRoles.map((candidate) => candidate.name).join(", ");

    throw new Error(`No role "${roleName ?? "Editor"}" in "${existing.name}". Roles: ${names}`);
  }

  const userUUID = toUUID(userID);
  const [membership] = await db
    .select({ id: memberships.id, roleID: memberships.roleID })
    .from(memberships)
    .where(and(eq(memberships.workspaceID, existing.id), eq(memberships.userID, userUUID)));

  if (!membership) {
    await db.insert(memberships).values({
      workspaceID: existing.id,
      userID: userUUID,
      roleID: role.id
    });
    console.log(`Added ${email.data} to "${existing.name}" as ${role.name}`);
  } else if (membership.roleID !== role.id) {
    await db.update(memberships).set({ roleID: role.id }).where(eq(memberships.id, membership.id));
    console.log(`Changed ${email.data}'s role in "${existing.name}" to ${role.name}`);
  } else {
    console.log(`${email.data} is already ${role.name} in "${existing.name}"`);
  }

  await Auth.invalidateSessionData({ userID, workspaceID: existing.id });
  await db
    .update(users)
    .set({ currentWorkspaceID: existing.id })
    .where(and(eq(users.id, userUUID), isNull(users.currentWorkspaceID)));
};

try {
  const password = await readPassword();

  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(
      `Password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters long`
    );
  }

  // Loaded after the password is read, so nothing connects while it's typed
  const { auth } = await import("#backend/lib/adapters/auth");
  const context = await auth.$context;
  const passwordHash = await context.password.hash(password);
  const existing = await context.internalAdapter.findUserByEmail(email.data);
  let userID: string;

  if (existing) {
    const accounts = await context.internalAdapter.findAccounts(existing.user.id);

    if (accounts.some((account) => account.providerId === "credential")) {
      await context.internalAdapter.updatePassword(existing.user.id, passwordHash);
    } else {
      await context.internalAdapter.linkAccount({
        userId: existing.user.id,
        providerId: "credential",
        accountId: existing.user.id,
        password: passwordHash
      });
    }

    console.log(`Password set for existing account ${email.data}`);
    userID = existing.user.id;
  } else {
    const user = await context.internalAdapter.createUser(
      {
        email: email.data,
        name: nameParts.join(" ").trim() || email.data.split("@")[0],
        emailVerified: true
      },
      { method: "admin" }
    );

    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: passwordHash
    });
    console.log(`Created account ${email.data}`);
    userID = user.id;
  }

  if (options.workspace) {
    await addToWorkspace(userID, options.workspace.trim(), options.role?.trim());
  } else if (!existing) {
    console.log("The account has no workspace yet; add one with --workspace <name>.");
  }

  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
