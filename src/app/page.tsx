import { KayakExplorer } from "@/components/KayakExplorer";
import { CURATED_RIVERS, DEFAULT_LOCATION } from "@/lib/rivers";
import { enrichRivers } from "@/lib/services";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialRivers = await enrichRivers(CURATED_RIVERS, {
    lat: DEFAULT_LOCATION.lat,
    lon: DEFAULT_LOCATION.lon,
  });

  return (
    <KayakExplorer
      initialRivers={initialRivers}
      initialFetchedAt={new Date().toISOString()}
    />
  );
}
