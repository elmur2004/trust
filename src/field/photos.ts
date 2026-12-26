/** Camera photos and signatures as outbox items (multipart to /api/v1/field/media). Browser-only. */
import type { CapturedPhoto } from "./camera";
import { enqueue } from "./outbox/outbox";

export type FieldMediaKind = "PHOTO" | "RECEIPT" | "SIGNATURE";

/** The upload of one captured image; `clientMutationId` is how the write that uses it refers to it. */
export function mediaStep(
  projectId: string,
  blob: Blob,
  label: string,
  kind: FieldMediaKind,
  clientMutationId: string,
  /** When and where the shutter fired; a signature has neither, it is timed here. */
  shot: Pick<CapturedPhoto, "takenAt" | "lat" | "lng"> = {},
) {
  return {
    url: "/api/v1/field/media",
    body: {
      kind,
      projectId,
      clientMutationId,
      takenAt: shot.takenAt ?? new Date().toISOString(),
      lat: shot.lat,
      lng: shot.lng,
    },
    file: { blob, name: kind === "SIGNATURE" ? "signature.png" : "photo.jpg" },
    label,
  };
}

/** Returns the photo's clientMutationId: later writes (task done, report) reference it and are queued after it. */
export async function queuePhoto(
  projectId: string,
  photo: CapturedPhoto,
  label: string,
  kind: "PHOTO" | "RECEIPT" = "PHOTO",
) {
  const clientMutationId = crypto.randomUUID();
  await enqueue(mediaStep(projectId, photo.blob, label, kind, clientMutationId, photo));
  return clientMutationId;
}
