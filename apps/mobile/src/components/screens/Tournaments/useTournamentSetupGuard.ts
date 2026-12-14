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
  const [pendingNavigation, setPendingNavigation] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (ready && baseline == null) setBaseline(snapshot);
  }, [ready, baseline, snapshot]);
  const childOpenRef = useRef(childOpen);
  childOpenRef.current = childOpen;
  const dirty = ready && baseline != null && snapshot !== baseline;
  const navigateAway = (navigate: () => void) => {
    setPendingNavigation((current) => current ?? navigate);
  };
  const confirmLeave = (action?: NavigationAction) => {
    Alert.alert(
      "Discard setup?",
      "Your tournament details and teams haven’t been saved.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Discard setup",
          style: "destructive",
          onPress: () => navigateAway(action ? () => navigation.dispatch(action) : leave),
        },
      ],
    );
  };
  const disablePrevention = usePreventRemove(
    (dirty || saving) && !childOpen && pendingNavigation == null,
    ({ data }) => {
      if (!childOpenRef.current && !saving) confirmLeave(data.action);
    },
  );
  useEffect(() => {
    if (!pendingNavigation) return;
    // Release removal prevention before dispatching to avoid blocking the same action again.
    disablePrevention();
    pendingNavigation();
  }, [disablePrevention, pendingNavigation]);

  return {
    onBack: () => {
      if (!saving && pendingNavigation == null) {
        if (dirty) confirmLeave();
        else leave();
      }
    },
    navigateAway,
  };
}
