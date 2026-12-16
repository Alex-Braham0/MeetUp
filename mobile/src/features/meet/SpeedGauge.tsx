// Live speed display. Red when above limit * 1.10 — display only,
// no penalties, no game mechanics.
import { Text, View } from "react-native";
import { colors } from "../../lib/theme";
import { isOverLimit } from "../../lib/speed";

export function SpeedGauge({ speedMph, limitMph }: { speedMph: number; limitMph: number }) {
  const over = isOverLimit(speedMph, limitMph);
  return (
    <View style={{ alignItems: "center" }}>
      <Text
        style={{
          fontSize: 44,
          fontWeight: "800",
          color: over ? colors.danger : colors.neon,
        }}
      >
        {Math.round(speedMph)}
      </Text>
      <Text style={{ color: colors.textDim, fontSize: 13 }}>
        mph {limitMph > 0 ? `· limit ${limitMph}` : ""}
        {over ? " · over limit!" : ""}
      </Text>
    </View>
  );
}