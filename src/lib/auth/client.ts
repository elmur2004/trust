"use client";
import { createAuthClient } from "better-auth/react";
import { usernameClient } from "better-auth/client/plugins";

/** Browser auth client: only sign-in, sign-out and session reads are reachable (see AUTH_HTTP_ALLOWLIST). */
export const authClient = createAuthClient({ plugins: [usernameClient()] });
