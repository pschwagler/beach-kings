/** Protect local setup without introducing a second store for tournament data. */
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { useNavigation } from "expo-router";
import {
  usePreventRemove,
  type NavigationAction,
} from "expo-router/react-navigation";
import { useBack } from "@/hooks/useBack";

export function useTournamentSetupGuard(
  snapshot: string,
  ready: boolean,
  saving: boolean,
  childOpen = false,
) {
  const navigation = useNavigation();
  const leave = useBack();
  const [baseline, setBaseline] = useState<string | null>(null);
  const bypass = useRef(false);
  useEffect(() => {
    if (ready && baseline == null) setBaseline(snapshot);
  }, [ready, baseline, snapshot]);
  const childOpenRef = useRef(childOpen);
  childOpenRef.current = childOpen;
  const dirty = ready && baseline != null && snapshot !== baseline;
  const confirmLeave = (action?: NavigationAction) => {
    Alert.alert(
      "Discard setup?",
      "Your tournament details and teams haven’t been saved.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Discard setup",
          style: "destructive",
          onPress: () => {
            bypass.current = true;
            if (action) navigation.dispatch(action);
            else leave();
          },
        },
      ],
    );
  };
  usePreventRemove((dirty || saving) && !childOpen, ({ data }) => {
    // Presenting our own full-screen picker is not leaving setup.
    if (childOpenRef.current) return;
    if (bypass.current) navigation.dispatch(data.action);
    else if (!saving) confirmLeave(data.action);
  });
  return {
    onBack: () => {
      if (!saving) {
        if (dirty) confirmLeave();
        else leave();
      }
    },
    allowNextNavigation: () => {
      bypass.current = true;
    },
  };
}
