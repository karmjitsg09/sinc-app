import React from 'react';
import { Alert, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { answerFollow, fetchFollowState, requestFollow, stopFollowing, type FollowState, type FollowStatus } from '@/features/follow';
import { useAuth } from '@/providers/AuthProvider';
import { friendlyError } from '@/lib/errors';
import { useTheme } from '@/theme';
import { AppText, Button, Card } from './ui';

/** Follow button for another member's profile, plus the answer to a request from them. `children` sits beside the button. */
export function FollowActions({ userId, name, children }: { userId: string; name: string; children: React.ReactNode }) {
  const t = useTheme();
  const qc = useQueryClient();
  const { profile } = useAuth();
  const key = ['follow', userId];
  // Always fresh: the other member may have answered, and a notification leads here.
  const state = useQuery({ queryKey: key, queryFn: () => fetchFollowState(profile!.id, userId), enabled: !!profile, staleTime: 0 });

  const change = useMutation({
    mutationFn: async (action: 'follow' | 'stop' | 'accept' | 'decline'): Promise<FollowStatus | undefined> => {
      if (action === 'follow') return requestFollow(profile!, userId);
      if (action === 'stop') {
        await stopFollowing(profile!.id, userId);
        return undefined;
      }
      await answerFollow(profile!, userId, action === 'accept');
      return undefined;
    },
    // The button changes at once, and goes back with the message below it if that could not be saved.
    onMutate: async (action) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<FollowState>(key);
      if (before)
        qc.setQueryData<FollowState>(
          key,
          action === 'follow'
            ? { ...before, mine: 'pending' }
            : action === 'stop'
              ? { ...before, mine: 'none' }
              : { ...before, theirs: action === 'accept' ? 'accepted' : 'none' },
        );
      return before;
    },
    onSuccess: (nextMine, action) => {
      if (action === 'follow' && nextMine) {
        qc.setQueryData<FollowState>(key, (current) => (current ? { ...current, mine: nextMine } : current));
      }
    },
    onError: (_error, _action, before) => qc.setQueryData(key, before),
    // Counts and lists change, and following a private profile opens it up.
    onSettled: () => Promise.all([key, ['follow-counts'], ['people'], ['profile', userId], ['posts', 'user', userId]].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });

  const mine = state.data?.mine ?? 'none';
  const press = () => {
    if (mine !== 'accepted') return change.mutate(mine === 'none' ? 'follow' : 'stop');
    Alert.alert(`Unfollow ${name}?`, 'To follow again, you will need to send a new request.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unfollow', style: 'destructive', onPress: () => change.mutate('stop') },
    ]);
  };
  const error = change.error ?? state.error;

  return (
    <>
      {state.data?.theirs === 'pending' ? (
        <Card style={{ gap: t.space[3] }}>
          <AppText variant="bodyStrong">{name} asked to follow you</AppText>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>
            <Button title="Accept" size="sm" style={{ flex: 1 }} disabled={change.isPending} onPress={() => change.mutate('accept')} />
            <Button title="Decline" size="sm" variant="secondary" style={{ flex: 1 }} disabled={change.isPending} onPress={() => change.mutate('decline')} />
          </View>
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: t.space[2] }}>
        <Button
          title={mine === 'accepted' ? 'Following' : mine === 'pending' ? 'Requested' : 'Follow'}
          accessibilityLabel={mine === 'accepted' ? `Following ${name}. Unfollow` : mine === 'pending' ? `Requested to follow ${name}. Cancel request` : `Follow ${name}`}
          icon={mine === 'accepted' ? 'checkmark' : mine === 'pending' ? 'time-outline' : 'person-add-outline'}
          variant={mine === 'none' ? 'primary' : 'secondary'}
          disabled={!state.data || change.isPending}
          onPress={press}
          style={{ flex: 1 }}
        />
        {children}
      </View>
      {error ? (
        <AppText tone="danger" variant="footnote">
          {friendlyError(error)}
        </AppText>
      ) : null}
    </>
  );
}
