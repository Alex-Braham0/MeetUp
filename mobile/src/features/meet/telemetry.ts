// Location + speed + elevation sampling during an active meet.
// Samples are batched into telemetry_points; on arrival the client
// computes trip stats and posts them via the arrival Edge Function.

import * as Location from "expo-location";
import { supabase } from "../../lib/supabase";
import { computeTripStats, type TelemetrySample, type TripStats } from "../../lib/stats";
import { msToMph } from "../../lib/speed";

export type TelemetryRecorder = {
  start: () => void;
  stop: () => void;
  samples: () => TelemetrySample[];
  computeStats: () => TripStats;
};

const SAMPLE_INTERVAL_MS = 5000;
const BATCH_SIZE = 6; // flush every ~30 s

export function createTelemetryRecorder(
  meetId: string,
  userId: string,
  onBatch?: (points: TelemetrySample[]) => void
): TelemetryRecorder {
  let samples: TelemetrySample[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;

  const sample = async () => {
    try {
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const point: TelemetrySample = {
        ts: Date.now(),
        lat: loc.coords.latitude,
        lng: loc.coords.longitude,
        speed_mph: msToMph(loc.coords.speed ?? 0),
        elevation_m: loc.coords.altitude,
      };
      samples.push(point);
      onBatch?.([point]);

      if (samples.length >= BATCH_SIZE) {
        void flush();
      }
    } catch {
      // transient location failure — skip this sample
    }
  };

  const flush = async () => {
    if (samples.length === 0) return;
    const batch = samples.splice(0, BATCH_SIZE);
    try {
      await supabase.from("telemetry_points").insert(
        batch.map((p) => ({
          meet_id: meetId,
          user_id: userId,
          ts: new Date(p.ts).toISOString(),
          lat: p.lat,
          lng: p.lng,
          speed_mph: p.speed_mph,
          elevation_m: p.elevation_m,
        }))
      );
    } catch {
      // best-effort; samples remain local for stats computation
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      void sample();
      timer = setInterval(() => void sample(), SAMPLE_INTERVAL_MS);
    },
    stop() {
      running = false;
      if (timer) clearInterval(timer);
      timer = null;
      void flush();
    },
    samples: () => [...samples],
    computeStats: () => computeTripStats(samples),
  };
}

// Compute stats from the local samples plus anything already flushed.
export async function computeStats(meetId: string, userId: string): Promise<TripStats> {
  const local = createTelemetryRecorder(meetId, userId).samples();
  const { data: remote } = await supabase
    .from("telemetry_points")
    .select("ts, lat, lng, speed_mph, elevation_m")
    .eq("meet_id", meetId)
    .eq("user_id", userId)
    .order("ts", { ascending: true });

  const remoteSamples: TelemetrySample[] = ((remote ?? []) as { ts: string; lat: number; lng: number; speed_mph: number; elevation_m: number | null }[]).map(
    (r) => ({ ts: new Date(r.ts).getTime(), lat: r.lat, lng: r.lng, speed_mph: r.speed_mph, elevation_m: r.elevation_m })
  );
  const all: TelemetrySample[] = [...remoteSamples, ...local].sort((a, b) => a.ts - b.ts);

  return computeTripStats(all);
}