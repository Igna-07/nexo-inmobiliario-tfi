import { Text, View } from "react-native";
import { s } from "../theme/styles";

/** Renglon "concepto ... valor". */
export function Line({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={s.line}>
      <Text style={[s.lineLabel, danger && { color: "#b42318" }]}>{label}</Text>
      <Text style={[s.lineValue, danger && { color: "#b42318" }]}>{value}</Text>
    </View>
  );
}
