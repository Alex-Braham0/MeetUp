// Venue helpers: whitelisted safe venue types, nearest-venue selection.
// The server (resolve-meet Edge Function) does the actual snapping; this
// module holds the shared whitelist and selection logic for tests and the
// client-side geofence fallback.

export const VENUE_TYPES = ["parking", "rest_area"] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

export type Venue = {
  id: string;
  name: string;
  type: VenueType;
  lat: number;
  lng: number;
};

export function nearestVenue(venue: Venue, candidates: Venue[]): Venue | null {
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestD = distance(venue.lat, venue.lng, best.lat, best.lng);
  for (const c of candidates.slice(1)) {
    const d = distance(venue.lat, venue.lng, c.lat, c.lng);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

function distance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}