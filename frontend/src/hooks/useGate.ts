import { useRouter } from "expo-router";

import { useProfile } from "@/src/hooks/useProfile";

// Plan-based locks. `has("bills")` says if the shop's plan includes a feature.
// `gate("bills", () => ...)` runs the action, or opens the Plans screen when it is locked.
export function useGate() {
  const { data: profile } = useProfile();
  const router = useRouter();
  const list: string[] = profile?.features?.features ?? [];
  const has = (feature: string) => !profile || profile.is_owner || list.includes(feature);
  const gate = (feature: string, action: () => void) => {
    if (has(feature)) action();
    else router.push(`/plans?need=${feature}` as any);
  };
  return { has, gate };
}
