/** Queues a camera photo as its own outbox item (multipart to /api/v1/field/media). Browser-only. */
import type { CapturedPhoto } from "./camera";
import { enqueue } from "./outbox/outbox";

/** Returns the photo's clientMutationId: later writes (task done, report) reference it and are queued after it. */
export async function queuePhoto(
  projectId: string,
  photo: CapturedPhoto,
  label: string,
  kind: "PHOTO" | "RECEIPT" = "PHOTO",
) {
  const clientMutationId = crypto.randomUUID();
  await enqueue({
    url: "/api/v1/field/media",
    body: { kind, projectId, clientMutationId, takenAt: new Date().toISOString() },
    file: { blob: photo.blob, name: "photo.jpg" },
    label,
  });
  return clientMutationId;
}
