import {
  digitalAddressPlace,
  type GeoPoint,
  mapLink,
  zDigitalAddress,
  zGeoPoint,
} from "@omari/core";
import * as Linking from "expo-linking";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { failureText } from "../lib/auth-form";
import { NeedsNewerApp } from "../lib/capture";
import { currentPoint, LocationRefused } from "../lib/location";
import { manage } from "../lib/runtime";
import { LocateFixed, MapPin } from "./icons";
import { Body, Button, Field } from "./kit";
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
        help="The market, street or landmark, and the town."
        autoCapitalize="sentences"
        maxLength={200}
      />
      {point ? (
        <View style={s.pinned} accessibilityLiveRegion="polite">
          <MapPin size={20} color={color.paid} />
          <Text style={s.pinnedText}>
            {near ? `Pinned on the map, near ${near}.` : "Pinned on the map."}
          </Text>
        </View>
      ) : null}
      {editable ? (
        <>
          <Button
            icon={LocateFixed}
            label={
              point ? "Pin where I am now instead" : "Use my current location"
            }
            tone="secondary"
            busy={finding}
            onPress={locate}
          />
          {note ? (
            <Text style={s.note} accessibilityLiveRegion="polite">
              {note}
            </Text>
          ) : (
            <Body muted>
              Press it while you stand at the branch. It saves the exact spot,
              so you can be found.
            </Body>
          )}
        </>
      ) : null}
      {point ? (
        <View style={s.links}>
          <Button
            label="See it on a map"
            tone="text"
            onPress={() => {
              void Linking.openURL(mapLink(point));
            }}
          />
          {editable ? (
            <Button
              label="Remove the pin"
              tone="text"
              onPress={() => {
                setPoint(null);
                setNear(null);
              }}
            />
          ) : null}
        </View>
      ) : null}
      <Field
        label="GhanaPost digital address (if you have one)"
        value={address}
        onChangeText={setAddress}
        error={problems.address}
        editable={editable}
        placeholder="GA-183-8164"
        help={
          where
            ? `This address is in ${[where.district, where.region].filter(Boolean).join(", ")}.`
            : "From the GhanaPostGPS app: two letters, then seven or eight digits."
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
  links: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  note: { fontSize: font.small, lineHeight: 20, color: color.danger },
  pinned: { flexDirection: "row", alignItems: "center", gap: space.sm },
  pinnedText: {
    flex: 1,
    fontSize: font.body,
    fontWeight: "600",
    color: color.paid,
  },
});
