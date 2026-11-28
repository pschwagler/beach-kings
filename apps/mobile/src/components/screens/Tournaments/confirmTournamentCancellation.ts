import { Alert } from "react-native";

export function confirmTournamentCancellation(name: string, onCancelTournament: () => void) {
  Alert.alert(
    "Are you sure?",
    `Cancelling ${name} can’t be undone.`,
    [
      { text: "Keep tournament", style: "cancel" },
      { text: "Cancel tournament", style: "destructive", onPress: onCancelTournament },
    ],
  );
}
