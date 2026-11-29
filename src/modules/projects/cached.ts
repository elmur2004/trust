/** Per-request memo of the project header (layout + page both need it). */
import "server-only";
import { cache } from "react";
import type { Ctx } from "@/lib/auth/permissions";
import { getProject } from "./repo";

export const projectFor = cache((ctx: Ctx, projectId: string) => getProject(ctx, projectId));
