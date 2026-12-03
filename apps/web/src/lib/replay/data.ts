import type { Client } from "@/lib/supabase/types";
import type { HourlyRow, ReplayRange, WeatherEvent, EventKind } from "./timeline";

// Reads of the replay (public.parcel_weather_hourly, public.parcel_weather_events)
// as the signed-in user: owners, viewers, org staff and the demo visitor of a
// parcel; anyone else gets forbidden (thrown like any other error).

export async function loadReplayHours(
  supabase: Client,
  parcelId: string,
  range: ReplayRange,
): Promise<HourlyRow[]> {
  const { data, error } = await supabase.rpc("parcel_weather_hourly", {
    p_parcel_id: parcelId,
    p_from: new Date(range.from).toISOString(),
    p_to: new Date(range.to).toISOString(),
  });
  if (error) throw error;
  return (data ?? []) as HourlyRow[];
}

const KINDS: readonly EventKind[] = ["late_frost", "downpour", "hot"];

export async function loadReplayEvents(
  supabase: Client,
  parcelId: string,
): Promise<WeatherEvent[]> {
  const { data, error } = await supabase.rpc("parcel_weather_events", { p_parcel_id: parcelId });
  if (error) throw error;
  return (data ?? []).flatMap((r) =>
    KINDS.includes(r.kind as EventKind)
      ? [
          {
            kind: r.kind as EventKind,
            firstDay: r.first_day,
            lastDay: r.last_day,
            peakValue: r.peak_value,
            peakHourUtc: Date.parse(r.peak_hour_utc),
          },
        ]
      : [],
  );
}
