// Live map: destination marker + racer dots + selected route polyline.
import { View, Text, Pressable } from "react-native";
import MapView, { Marker, Polyline, type Region } from "react-native-maps";
import { colors, spacing, radius } from "../../lib/theme";
import type { LocationPing } from "./useMeetSync";

export type RouteVariant = {
  label: "fastest" | "fewest_lights" | "fewest_turns";
  distance_m: number;
  duration_s: number;
  lights: number;
  turns: number;
  geometry: string; // encoded polyline (Mapbox polyline6)
};

const LABELS: Record<RouteVariant["label"], string> = {
  fastest: "Fastest",
  fewest_lights: "Fewest lights",
  fewest_turns: "Fewest turns",
};

export function decodePolyline(encoded: string): { latitude: number; longitude: number }[] {
  const points: { latitude: number; longitude: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ latitude: lat / 1e6, longitude: lng / 1e6 });
  }
  return points;
}

export function MapViewLive({
  destination,
  pings,
  variants,
  selected,
  onSelect,
}: {
  destination: { lat: number; lng: number } | null;
  pings: LocationPing[];
  variants: RouteVariant[];
  selected: number;
  onSelect: (i: number) => void;
}) {
  const region: Region | undefined = destination
    ? {
        latitude: destination.lat,
        longitude: destination.lng,
        latitudeDelta: 0.05,
        longitudeDelta: 0.05,
      }
    : undefined;

  const selectedVariant = variants[selected];

  return (
    <View style={{ flex: 1 }}>
      <MapView style={{ flex: 1 }} region={region} provider="google">
        {destination && (
          <Marker coordinate={{ latitude: destination.lat, longitude: destination.lng }} title="Destination" />
        )}
        {pings.map((p) => (
          <Marker
            key={p.user_id}
            coordinate={{ latitude: p.lat, longitude: p.lng }}
            title="Racer"
            description={`${Math.round(p.speed_mph)} mph`}
          />
        ))}
        {selectedVariant && (
          <Polyline
            coordinates={decodePolyline(selectedVariant.geometry)}
            strokeColor={colors.neon}
            strokeWidth={4}
          />
        )}
      </MapView>

      {variants.length > 0 && (
        <View style={{ flexDirection: "row", gap: spacing.sm, padding: spacing.sm, backgroundColor: colors.bg }}>
          {variants.map((v, i) => (
            <Pressable
              key={i}
              onPress={() => onSelect(i)}
              style={{
                flex: 1,
                backgroundColor: i === selected ? colors.neon : colors.surface,
                borderRadius: radius.sm,
                padding: spacing.sm,
                alignItems: "center",
              }}
            >
              <Text style={{ color: i === selected ? colors.bg : colors.text, fontWeight: "800", fontSize: 13 }}>
                {LABELS[v.label]}
              </Text>
              <Text style={{ color: i === selected ? colors.bg : colors.textDim, fontSize: 11 }}>
                {Math.round(v.duration_s / 60)} min · {v.lights} lights · {v.turns} turns
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}