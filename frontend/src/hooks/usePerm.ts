import { useProfile } from "@/src/hooks/useProfile";

// What the signed-in person may do. The server enforces all of this too; this only hides what would be refused.
export function usePerm() {
  const { data: p } = useProfile();
  const role: string = (p as any)?.staff_role ?? "owner";
  return {
    role,
    isStaff: role !== "owner",
    isViewer: role === "viewer",
    canDelete: role === "owner" || role === "manager",
    canSettings: role === "owner",
    canReports: role !== "cashier",
  };
}
