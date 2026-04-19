import { router } from "expo-router";
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";

import { login } from "../lib/api";
import { saveSession } from "../lib/storage";

const presets = [
  { label: "Owner", sub: "Jua Kali Grill", phone: "0702550190", password: "123" },
  { label: "Manager", sub: "Demo Restaurant", phone: "manager@demo.tableflow.app", password: "Admin@1234" },
  { label: "Cashier", sub: "Demo Restaurant", phone: "cashier@demo.tableflow.app", password: "Admin@1234" },
  { label: "Kitchen", sub: "Demo Restaurant", phone: "kitchen@demo.tableflow.app", password: "Admin@1234" },
];


export default function LoginScreen() {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleLogin() {
    if (!identifier.trim() || !password) {
      Alert.alert("Missing fields", "Enter your phone number or email and password.");
      return;
    }
    try {
      setBusy(true);
      const session = await login(identifier.trim(), password);
      await saveSession(session);
      router.replace("/workspace");
    } catch (error) {
      Alert.alert("Sign in failed", error instanceof Error ? error.message : "Unable to sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Hero brand panel */}
        <View style={styles.hero}>
          <View style={styles.decoBubble1} />
          <View style={styles.decoBubble2} />
          <View style={styles.decoBubble3} />
          <View style={styles.heroContent}>
            <Text style={styles.eyebrow}>TableFlow</Text>
            <Text style={styles.headline}>Kenya-first restaurant operations.</Text>
            <Text style={styles.tagline}>
              From the kitchen to the table, orders, payments, inventory, and staff access stay in one workspace.
            </Text>
            <View style={styles.badgeRow}>
              {["Orders", "Kitchen", "Payments", "Offline"].map((b) => (
                <View key={b} style={styles.badge}>
                  <Text style={styles.badgeText}>{b}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* Form card */}
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>Sign in to workspace</Text>
          <Text style={styles.formSub}>Quick-fill an account or enter your credentials.</Text>

          {/* Preset buttons */}
          <View style={styles.presetGrid}>
            {presets.map((preset) => (
              <Pressable
                key={preset.phone}
                style={({ pressed }) => [styles.presetBtn, pressed && styles.presetBtnPressed]}
                onPress={() => { setIdentifier(preset.phone); setPassword(preset.password); }}
              >
                <Text style={styles.presetRole}>{preset.label}</Text>
                <Text style={styles.presetSub}>{preset.sub}</Text>
              </Pressable>
            ))}
          </View>

          {/* Divider */}
          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or enter manually</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Fields */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Phone number or email</Text>
            <TextInput
              style={styles.input}
              autoCapitalize="none"
              keyboardType="default"
              autoComplete="off"
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="e.g. 0702550190 or user@email.com"
              placeholderTextColor="#9a8e85"
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor="#9a8e85"
              secureTextEntry
            />
          </View>

          <Pressable
            style={({ pressed }) => [styles.submitBtn, pressed && styles.submitBtnPressed, busy && styles.submitBtnDisabled]}
            onPress={handleLogin}
            disabled={busy}
          >
            <Text style={styles.submitText}>{busy ? "Signing in..." : "Enter workspace"}</Text>
          </Pressable>

          <View style={styles.noteRow}>
            <View style={styles.noteDot} />
            <Text style={styles.noteText}>Works offline — data syncs when connection returns</Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const PRIMARY = "#a64b2a";
const PRIMARY_DARK = "#7f351d";
const BG = "#f4efe7";
const SURFACE = "#fffbf5";
const TEXT = "#1f1a16";
const MUTED = "#6e6257";
const LINE = "rgba(89,69,47,0.14)";

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PRIMARY_DARK,
  },
  scroll: {
    flexGrow: 1,
  },

  /* Hero */
  hero: {
    backgroundColor: PRIMARY_DARK,
    paddingHorizontal: 28,
    paddingTop: 72,
    paddingBottom: 48,
    position: "relative",
    overflow: "hidden",
  },
  decoBubble1: {
    position: "absolute",
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: "rgba(255,255,255,0.07)",
    top: -80,
    right: -60,
  },
  decoBubble2: {
    position: "absolute",
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: "rgba(255,255,255,0.05)",
    bottom: -40,
    left: -50,
  },
  decoBubble3: {
    position: "absolute",
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "rgba(255,255,255,0.06)",
    top: 60,
    left: 30,
  },
  heroContent: {
    position: "relative",
    zIndex: 1,
  },
  eyebrow: {
    color: "rgba(255,255,255,0.6)",
    textTransform: "uppercase",
    letterSpacing: 3,
    fontSize: 11,
    marginBottom: 12,
  },
  headline: {
    color: "white",
    fontSize: 30,
    fontWeight: "700",
    lineHeight: 34,
    marginBottom: 12,
  },
  tagline: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 20,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  badgeText: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 12,
    fontWeight: "600",
  },

  /* Form card */
  formCard: {
    flex: 1,
    backgroundColor: BG,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 28,
    gap: 16,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 12,
  },
  formTitle: {
    color: TEXT,
    fontSize: 22,
    fontWeight: "700",
  },
  formSub: {
    color: MUTED,
    fontSize: 14,
    marginTop: -8,
    lineHeight: 20,
  },

  /* Presets */
  presetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetBtn: {
    flex: 1,
    minWidth: "45%",
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  presetBtnPressed: {
    backgroundColor: "rgba(166,75,42,0.08)",
    borderColor: "rgba(166,75,42,0.28)",
  },
  presetRole: {
    color: PRIMARY_DARK,
    fontWeight: "700",
    fontSize: 13,
  },
  presetSub: {
    color: MUTED,
    fontSize: 11,
    marginTop: 2,
  },

  /* Divider */
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: LINE,
  },
  dividerText: {
    color: MUTED,
    fontSize: 12,
  },

  /* Fields */
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: MUTED,
    fontSize: 13,
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    backgroundColor: SURFACE,
    color: TEXT,
    fontSize: 15,
  },

  /* Submit */
  submitBtn: {
    backgroundColor: PRIMARY,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: 4,
  },
  submitBtnPressed: {
    backgroundColor: PRIMARY_DARK,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitText: {
    color: "white",
    fontWeight: "700",
    fontSize: 16,
    letterSpacing: 0.3,
  },

  /* Note */
  noteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 8,
  },
  noteDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#2f6b3d",
  },
  noteText: {
    color: MUTED,
    fontSize: 12,
    flex: 1,
  },
});
