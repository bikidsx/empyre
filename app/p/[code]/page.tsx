import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { OFFICIAL_PLANETS, resolvePlanet } from "@/shared/planet/catalog";

/** The official planets are built ahead of time. Shared codes are built the first time someone opens them. */
export function generateStaticParams() {
  return OFFICIAL_PLANETS.map(({ id }) => ({ code: id }));
}

export async function generateMetadata({ params }: PageProps<"/p/[code]">): Promise<Metadata> {
  const planet = resolvePlanet((await params).code);
  return planet ? { title: planet.name, description: `Land on ${planet.name}. ${planet.pitch}` } : { title: "Planet not found" };
}

export default async function PlanetPage({ params }: PageProps<"/p/[code]">) {
  const planet = resolvePlanet((await params).code);
  if (!planet) notFound();
  return <Shell start={planet.id} />;
}
