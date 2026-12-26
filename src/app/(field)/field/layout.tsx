import { FieldShell } from "@/components/shells/field-shell";
import { requireShell } from "@/lib/auth/session";
import { FieldRuntime } from "@/field/field-runtime";
import { fieldNavFor } from "./_nav";

export const dynamic = "force-dynamic";

export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireShell("field");
  return (
    <FieldShell user={{ name: ctx.name ?? "", role: ctx.role }} items={fieldNavFor(ctx.role)}>
      {children}
      <FieldRuntime userId={ctx.userId} />
    </FieldShell>
  );
}
