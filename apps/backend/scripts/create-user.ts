// Creates an account, or sets a new password for an existing one. Sign-up is disabled, so
// this is the only way to add people: `pnpm user:create <email> [name]`.
// The password is asked for interactively, or read from the first line of stdin when piped.
import { createInterface } from "node:readline";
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

const [rawEmail, ...nameParts] = process.argv.slice(2);
const email = z.email().safeParse(rawEmail?.trim().toLowerCase());

if (!email.success) {
  console.error("Usage: pnpm user:create <email> [name]");
  process.exit(1);
}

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
  }

  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
