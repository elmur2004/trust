/** The company data printed at the head of every PDF, read from the settings in one place. */
import { createHash } from "node:crypto";
import type { db as Db, Tx } from "@/lib/db";
import { getSettings } from "@/modules/settings/service";
import type { Company } from "./layout";

export async function companyInfo(client: typeof Db | Tx): Promise<Company> {
  const s = await getSettings(client, ["company.name", "company.address", "company.phone", "company.taxNo"]);
  return {
    name: s["company.name"],
    address: s["company.address"],
    phone: s["company.phone"],
    taxNo: s["company.taxNo"],
  };
}

/**
 * Part of a PDF's cache key: a file already rendered for a frozen document is made again once the tax number is
 * entered or corrected. Empty while there is none, so the keys of existing files do not change.
 */
export async function companyTag(client: typeof Db | Tx) {
  const { "company.taxNo": taxNo } = await getSettings(client, ["company.taxNo"]);
  return taxNo ? `-t${createHash("sha256").update(taxNo).digest("hex").slice(0, 8)}` : "";
}
