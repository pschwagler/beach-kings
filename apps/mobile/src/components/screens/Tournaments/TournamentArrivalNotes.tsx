import React, { useState } from 'react';
import { TextInput, View } from 'react-native';
import type { TeamTournament } from '@beach-kings/shared';
import AppText from '@/components/ui/AppText';
import Button from '@/components/ui/Button';
import { useUpdateTournamentNotes } from '@/features/tournaments/mutations';
import { tournamentError } from '@/features/tournaments/liveDraft';
import { usePaletteColors } from '@/theme/usePaletteColors';

export default function TournamentArrivalNotes({ event }: { event: TeamTournament }) {
  const palette = usePaletteColors();
  const save = useUpdateTournamentNotes();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!event.arrival_notes && !event.viewer_is_director) return null;
  return <View className="mx-4 mt-6">
    <AppText className="text-[16px] font-bold text-default" accessibilityRole="header">From the organizer</AppText>
    {editing ? <View className="mt-3 gap-2">
      <TextInput accessibilityLabel="Arrival notes" testID="tournament-arrival-notes-editor" value={text} onChangeText={setText}
        multiline maxLength={1500} textAlignVertical="top" placeholder="Tell players when to arrive and where to meet. They’ll see these notes, and you can edit them anytime."
        placeholderTextColor={palette.textTertiary} className="min-h-[120px] rounded-xl border border-divider bg-surface p-3 text-[14px] text-default" />
      {error && <AppText accessibilityRole="alert" className="text-[13px] text-danger">{error}</AppText>}
      <Button title="Save arrival notes" variant="secondary" loading={save.isPending} onPress={() => {
        setError(null);
        void save.mutateAsync({ id: event.id, input: { arrival_notes: text.trim() || null } })
          .then(() => setEditing(false)).catch((failure: unknown) => setError(tournamentError(failure)));
      }} />
      <Button title="Cancel" variant="ghost" disabled={save.isPending} onPress={() => setEditing(false)} />
    </View> : <>
      {event.arrival_notes && <AppText className="mt-2 text-[14px] leading-5 text-default">{event.arrival_notes}</AppText>}
      {event.viewer_is_director && <Button title={event.arrival_notes ? 'Edit arrival notes' : 'Add arrival notes'} variant="ghost"
        onPress={() => { setText(event.arrival_notes ?? ''); setError(null); setEditing(true); }} />}
    </>}
  </View>;
}
