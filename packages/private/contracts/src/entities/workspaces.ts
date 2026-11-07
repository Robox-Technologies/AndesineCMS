import { id } from "../primitives/id";
import * as z from "zod";

const workspaceType = z.object({
  id: id().describe("ID of the workspace"),
  name: z.string().min(1).max(50).describe("Name of the workspace"),
  logo: z.string().optional().describe("Public workspace logo URL")
});
type Workspace = z.infer<typeof workspaceType>;
export { workspaceType };
export type { Workspace };
