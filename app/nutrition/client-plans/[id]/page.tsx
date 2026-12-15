"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import NutritionShell, { NutritionSkeleton } from "../../components/NutritionShell";

const NutritionBuilder = dynamic(() => import("../../NutritionBuilder"), {
  ssr: false,
  loading: () => <NutritionSkeleton />,
});

/** One client's own copy of a nutrition plan (userNutritionPlans), edited in the builder. */
export default function ClientNutritionPlanPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <NutritionShell>
      <NutritionBuilder key={id} clientPlanId={id} />
    </NutritionShell>
  );
}
