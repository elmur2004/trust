import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * The adapter sends Date parameters without an offset, so every timestamp is read in the session time zone: pin it
 * to UTC whatever the server or database default is. Startup options already in the URL (e.g. the worker's longer
 * statement_timeout, docker-compose.prod.yml) are kept: node-pg lets URL options replace explicit ones, so they are
 * moved out of the URL and merged here.
 */
export function connectionConfig(url = process.env.DATABASE_URL) {
  // no URL yet (unit tests import modules that import this): the client is created but never connects
  if (!url) return { connectionString: url, options: "-c TimeZone=UTC" };
  const u = new URL(url);
  const extra = u.searchParams.get("options");
  u.searchParams.delete("options");
  return { connectionString: u.toString(), options: ["-c TimeZone=UTC", extra].filter(Boolean).join(" ") };
}

function create() {
  const adapter = new PrismaPg(connectionConfig());
  return new PrismaClient({ adapter });
}

export const db = globalForPrisma.prisma ?? create();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
