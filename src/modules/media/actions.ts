"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import * as gallery from "./gallery";

const id = z.string().min(1).max(64);
const one = z.object({ mediaId: id, projectId: id });

export const publishAction = defineAction(
  z.object({
    projectId: id,
    mediaIds: z.array(id).min(1).max(200),
    caption: z.string().max(300).optional().nullable(),
    estimateSectionId: id.optional().nullable(),
  }),
  async (ctx, i) => {
    const r = await gallery.publishToClient(ctx, i);
    revalidatePath(`/projects/${i.projectId}/photos`);
    return r;
  },
);

const visibility = (fn: (ctx: Parameters<typeof gallery.hidePhoto>[0], raw: unknown) => Promise<unknown>) =>
  defineAction(one, async (ctx, i) => {
    const r = await fn(ctx, { mediaId: i.mediaId });
    revalidatePath(`/projects/${i.projectId}/photos`);
    return r;
  });

export const unpublishAction = visibility(gallery.unpublish);
export const hideAction = visibility(gallery.hidePhoto);
export const unhideAction = visibility(gallery.unhidePhoto);
