import type { Role } from "@/lib/auth/permissions";

/** Staff-facing user row. Never includes password hashes, sessions or tokens. */
export interface UserRow {
  id: string;
  name: string;
  username: string | null;
  phone: string | null;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  clientName: string | null;
}

export function toUserRow(u: {
  id: string;
  name: string;
  username: string | null;
  phone: string | null;
  role: string;
  banned: boolean;
  lastLoginAt: Date | null;
  mustChangePassword: boolean;
  client: { name: string } | null;
}): UserRow {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    phone: u.phone,
    role: u.role as Role,
    active: !u.banned,
    mustChangePassword: u.mustChangePassword,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    clientName: u.client?.name ?? null,
  };
}
