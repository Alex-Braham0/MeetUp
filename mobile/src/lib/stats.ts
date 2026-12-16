// Trip stats computed client-side from sampled telemetry on arrival.
// Cosmetic only — never affects win/loss.

export type TelemetrySample = {
  ts: number; // epoch ms
  lat: number;
  lng: number;
  speed_mph: number;
  elevation_m: number | null;
};

export type TripStats = {
  avg_speed_mph: number;
  max_speed_mph: number;
  stop_count: number;
  elevation_gain_m: number;
  distance_m: number;
  duration_s: number;
};

export const STOP_SPEED_MPH = 5;

export function computeTripStats(samples: TelemetrySample[]): TripStats {
  if (samples.length === 0) {
    return {
      avg_speed_mph: 0,
      max_speed_mph: 0,
      stop_count: 0,
      elevation_gain_m: 0,
      distance_m: 0,
      duration_s: 0,
    };
  }

  let maxSpeed = 0;
  let stopCount = 0;
  let inStop = false;
  let elevationGain = 0;
  let lastElev: number | null = null;
  let distance = 0;
  let speedSum = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    maxSpeed = Math.max(maxSpeed, s.speed_mph);
    speedSum += s.speed_mph;

    // Stops: consecutive samples below threshold collapse into one stop.
    if (s.speed_mph < STOP_SPEED_MPH) {
      if (!inStop) {
        stopCount++;
        inStop = true;
      }
    } else {
      inStop = false;
    }

    // Elevation gain: sum positive deltas, skipping GPS noise under 1 m.
    if (s.elevation_m != null) {
      if (lastElev != null && s.elevation_m - lastElev > 1) {
        elevationGain += s.elevation_m - lastElev;
      }
      lastElev = s.elevation_m;
    }

    // Distance: haversine between consecutive samples.
    if (i > 0) {
      const prev = samples[i - 1];
      const dLat = ((s.lat - prev.lat) * Math.PI) / 180;
      const dLng = ((s.lng - prev.lng) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos((prev.lat * Math.PI) / 180) * Math.cos((s.lat * Math.PI) / 180) *
          Math.sin(dLng / 2) ** 2;
      distance += 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
  }

  const durationS = (samples[samples.length - 1].ts - samples[0].ts) / 1000;

  return {
    avg_speed_mph: speedSum / samples.length,
    max_speed_mph: maxSpeed,
    stop_count: stopCount,
    elevation_gain_m: elevationGain,
    distance_m: distance,
    duration_s: Math.max(0, durationS),
  };
}