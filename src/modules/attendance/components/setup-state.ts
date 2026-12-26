/**
 * What this phone still needs before attendance and location checks work: location, camera, (iPhone) the home screen,
 * and notifications with a live push subscription. Browser-only except the two pure functions at the top.
 */
import { needsHomeScreen, pushState, type PushState } from "@/lib/push/client";

export type Grant = "granted" | "denied" | "prompt";
export type SetupStep = "location" | "camera" | "install" | "notifications";
export interface SetupState {
  geo: Grant;
  cam: Grant;
  push: PushState;
  needsHomeScreen: boolean;
}
export interface SetupIssue {
  step: SetupStep;
  /** Refused or not possible here: asking again does nothing, the person has to change a setting. */
  blocked: boolean;
}

export function setupIssues(s: SetupState): SetupIssue[] {
  const out: SetupIssue[] = [];
  if (s.geo !== "granted") out.push({ step: "location", blocked: s.geo === "denied" });
  if (s.cam !== "granted") out.push({ step: "camera", blocked: s.cam === "denied" });
  if (s.needsHomeScreen) out.push({ step: "install", blocked: false });
  else if (s.push !== "on")
    out.push({ step: "notifications", blocked: s.push === "denied" || s.push === "unsupported" });
  return out;
}

/**
 * The browser's answer, falling back to what happened last time: when it cannot be asked at all, or on Apple devices,
 * which answer "prompt" again after the person allowed it.
 */
export function grantOf(queried: Grant | null, remembered: string | null, apple: boolean): Grant {
  if (queried === "granted" || queried === "denied") return queried;
  if (queried === null || apple) return remembered === "granted" || remembered === "denied" ? remembered : "prompt";
  return "prompt";
}

type Permission = "geolocation" | "camera";
const KEY = (name: Permission) => `trust.perm.${name}`;
const remember = (name: Permission, g: Grant) => {
  try {
    localStorage.setItem(KEY(name), g);
  } catch {
    // private mode: the browser's own answer is all we have
  }
  return g;
};

export async function permissionState(name: Permission): Promise<Grant> {
  const queried = await navigator.permissions
    ?.query({ name: name as PermissionName })
    .then((p) => p.state as Grant)
    .catch(() => null);
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(KEY(name));
  } catch {
    // no storage
  }
  return grantOf(queried ?? null, remembered, /iphone|ipad|ipod/i.test(navigator.userAgent));
}

export function askLocation(): Promise<Grant> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve("denied");
    navigator.geolocation.getCurrentPosition(
      () => resolve(remember("geolocation", "granted")),
      // only a refusal is remembered: a weak signal says nothing about the permission
      (e) => resolve(e.code === 1 ? remember("geolocation", "denied") : "prompt"),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });
}

export async function askCamera(): Promise<Grant> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stream.getTracks().forEach((t) => t.stop());
    return remember("camera", "granted");
  } catch (e) {
    return (e as Error).name === "NotAllowedError" ? remember("camera", "denied") : "prompt";
  }
}

export async function readSetup(): Promise<SetupState> {
  const [geo, cam, push] = await Promise.all([
    permissionState("geolocation"),
    permissionState("camera"),
    pushState().catch((): PushState => "off"),
  ]);
  return { geo, cam, push, needsHomeScreen: needsHomeScreen() };
}

/** The first visit on a phone opens the setup screen once per person. */
export const setupSeenKey = (username: string) => `trust.setupSeen.${username}`;
