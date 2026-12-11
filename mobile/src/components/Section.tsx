import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { s } from "../theme/styles";

/** Tarjeta con titulo. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}
