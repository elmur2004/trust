import { LIST } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { FieldStore } from "@/modules/inventory/components/field-store";
import { listProjects } from "@/modules/projects/repo";

export default async function FieldStorePage() {
  const ctx = await requirePermission("stock.view", LIST);
  const projects = (await listProjects(ctx)).filter((p) => p.status !== "CLOSED");
  return <FieldStore projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))} />;
}
