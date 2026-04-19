import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { loadSession } from "../lib/storage";

export default function IndexPage() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    loadSession().then((session) => {
      setTarget(session ? "/workspace" : "/login");
    });
  }, []);

  if (!target) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }

  return <Redirect href={target as "/login" | "/workspace"} />;
}
