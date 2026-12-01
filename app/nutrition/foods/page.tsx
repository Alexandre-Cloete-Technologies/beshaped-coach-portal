"use client";

import dynamic from "next/dynamic";
import NutritionShell, { NutritionSkeleton } from "../components/NutritionShell";

const FoodsLibrary = dynamic(() => import("../FoodsLibrary"), {
  ssr: false,
  loading: () => <NutritionSkeleton />,
});

export default function FoodsPage() {
  return (
    <NutritionShell>
      <FoodsLibrary />
    </NutritionShell>
  );
}
