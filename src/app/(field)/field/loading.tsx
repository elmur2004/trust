import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-4" role="status" aria-busy="true">
      <Skeleton className="h-7 w-48 max-w-full" />
      <Skeleton className="h-36 rounded-card" />
      <Skeleton className="h-20 rounded-card" />
    </div>
  );
}
