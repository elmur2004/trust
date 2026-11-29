/** Staff/field project list item. No money here; costs live in finance/estimate DTOs behind their own actions. */
export interface ProjectListItem {
  id: string;
  code: string;
  name: string;
  status: "PLANNED" | "ACTIVE" | "ON_HOLD" | "HANDED_OVER" | "CLOSED";
  address: string | null;
  clientName: string;
  regionName: string | null;
  startDate: string | null;
  plannedEndDate: string | null;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function toProjectListItem(p: {
  id: string;
  code: string;
  name: string;
  status: ProjectListItem["status"];
  address: string | null;
  startDate: Date | null;
  plannedEndDate: Date | null;
  client: { name: string };
  region: { nameAr: string } | null;
}): ProjectListItem {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    status: p.status,
    address: p.address,
    clientName: p.client.name,
    regionName: p.region?.nameAr ?? null,
    startDate: day(p.startDate),
    plannedEndDate: day(p.plannedEndDate),
  };
}
