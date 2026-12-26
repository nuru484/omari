import {
  digitalAddressPlace,
  type GeoPoint,
  zDigitalAddress,
  zGeoPoint,
} from "@omari/core";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { NeedsNewerApp } from "../lib/capture";
import { currentPoint, LocationRefused } from "../lib/location";
import { manage } from "../lib/runtime";
import { LocateFixed, MapPin } from "./icons";
import { Button, Field } from "./kit";
import { Text } from "./text";
import { color, font, space } from "./theme";

export interface Place {
  digitalAddress: null | string;
  location: string;
  point: GeoPoint | null;
}

/**
 * Where a branch is: the words for it, its spot on the map from the
 * phone's own position, and its GhanaPost digital address. `fields` goes
 * in the form; `read` gives what was entered, or null after saying what
 * is wrong with it.
 */
export function usePlace(
  initial:
    | {
        digitalAddress: null | string;
        location: null | string;
        point: GeoPoint | null;
      }
    | null
    | undefined,
  editable = true,
) {
  const [location, setLocation] = useState(initial?.location ?? "");
  const [address, setAddress] = useState(initial?.digitalAddress ?? "");
  const [point, setPoint] = useState(initial?.point ?? null);
  const [near, setNear] = useState<null | string>(null);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState<string>();
  const [problems, setProblems] = useState<{
    address?: string;
    location?: string;
  }>({});

  const locate = () => {
    setFinding(true);
    setNote(undefined);
    currentPoint()
      .then(async (found) => {
        const parsed = zGeoPoint.safeParse(found);
        if (!parsed.success) {
          setNote(
            "Your phone says it is outside Ghana. Try again in the open, or type where the branch is.",
          );
          return;
        }
        setPoint(parsed.data);
        // The name is a help, not a need: the spot is kept without it.
        const place = await manage
          .placeNear(parsed.data)
          .then((answer) => answer.place)
          .catch(() => null);
        setNear(place);
        if (place)
          setLocation((typed) => (typed.trim() === "" ? place : typed));
      })
      .catch((error: unknown) => {
        setNote(
          error instanceof LocationRefused
            ? "Omari cannot see where this phone is. Allow location in your phone's settings, or type where the branch is."
            : error instanceof NeedsNewerApp
              ? "Update Omari to use your location. For now, type where the branch is."
              : failureText(error),
        );
      })
      .finally(() => {
        setFinding(false);
      });
  };

  const where = digitalAddressPlace(address);
  const fields = (
    <>
      <Field
        label="Where is it?"
        value={location}
        onChangeText={setLocation}
        error={problems.location}
        editable={editable}
        placeholder="Makola Market, shed 14, Accra"
        autoCapitalize="sentences"
        maxLength={200}
      />
      <View style={s.map}>
        <View style={s.mapHead}>
          <View style={[s.pin, point && s.pinOn]}>
            <MapPin size={20} color={point ? color.paid : color.muted} />
          </View>
          <View style={s.mapWords} accessibilityLiveRegion="polite">
            <Text style={s.mapTitle}>
              {point ? "On the map" : "Not on the map yet"}
            </Text>
            <Text style={s.mapHelp}>
              {point
                ? near
                  ? `Near ${near}`
                  : "Customers can find it."
                : "Stand at the branch, then pin it."}
            </Text>
          </View>
          {point && editable ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take it off the map"
              hitSlop={10}
              onPress={() => {
                setPoint(null);
                setNear(null);
              }}
            >
              <Text style={s.mapAct}>Remove</Text>
            </Pressable>
          ) : null}
        </View>
        {editable ? (
          <Button
            icon={LocateFixed}
            label={point ? "Pin it here instead" : "Pin where I am"}
            tone="secondary"
            busy={finding}
            onPress={locate}
          />
        ) : null}
        {note ? (
          <Text style={s.note} accessibilityLiveRegion="polite">
            {note}
          </Text>
        ) : null}
      </View>
      <Field
        label="GhanaPost address (optional)"
        value={address}
        onChangeText={setAddress}
        error={problems.address}
        editable={editable}
        placeholder="GA-183-8164"
        help={
          where
            ? `In ${[where.district, where.region].filter(Boolean).join(", ")}.`
            : "From the GhanaPostGPS app."
        }
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={14}
      />
    </>
  );

  const read = (): null | Place => {
    const typed = address.trim();
    const parsed = typed === "" ? null : zDigitalAddress.safeParse(typed);
    const found = {
      ...(location.trim().length < 2
        ? { location: "Say where it is, so you can be found." }
        : {}),
      ...(parsed && !parsed.success
        ? {
            address:
              "That is not a GhanaPost digital address. It looks like GA-183-8164: check it in the GhanaPostGPS app, or leave this empty.",
          }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length > 0) return null;
    return {
      digitalAddress: parsed?.success ? parsed.data : null,
      location: location.trim(),
      point,
    };
  };

  return { fields, read };
}

const s = StyleSheet.create({
  note: { fontSize: font.small, lineHeight: 20, color: color.danger },
  map: {
    gap: space.md,
    padding: space.lg,
    borderRadius: 12,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  mapHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  pin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.bg,
  },
  pinOn: { backgroundColor: color.paidSoft },
  mapWords: { flex: 1, minWidth: 0 },
  mapTitle: { fontSize: font.body, fontWeight: "600", color: color.text },
  mapHelp: { fontSize: font.small, lineHeight: 20, color: color.muted },
  mapAct: { fontSize: font.small, fontWeight: "700", color: color.danger },
});
