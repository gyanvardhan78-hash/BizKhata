import { useQuery } from "@tanstack/react-query";

import { api } from "@/src/api/client";

export type Profile = {
  user: { user_id: string; email: string; name?: string; picture?: string; role: string; is_owner: boolean };
  is_owner: boolean;
  needs_onboarding: boolean;
  business: any | null;
  trial: { plan: string; days_left: number; trial_end: string; expired: boolean } | null;
  plan: string | null;
  features: any | null;
  can_edit?: boolean;
  plans_config: Record<string, any>;
  business_types?: string[];
};

export const profileKey = ["profile"];

export function useProfile(enabled = true) {
  return useQuery<Profile>({
    queryKey: profileKey,
    queryFn: () => api<Profile>("/profile"),
    enabled,
    staleTime: 30_000,
  });
}
