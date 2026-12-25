/** Where the live game server is, or null when this copy only has practice mode. */
export function serverUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_GAME_SERVER;
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") return `ws://${location.hostname}:4100/play`;
  return null;
}

export interface PlanetCount {
  id: string;
  people: number;
  waiting: number;
}

/** Real head counts from the server, or null if it can't be reached. */
export async function fetchCounts(signal: AbortSignal): Promise<PlanetCount[] | null> {
  const socket = serverUrl();
  if (!socket) return null;
  try {
    const url = new URL("/planets", socket.replace(/^ws/, "http"));
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    return ((await response.json()) as { planets: PlanetCount[] }).planets;
  } catch {
    return null;
  }
}
