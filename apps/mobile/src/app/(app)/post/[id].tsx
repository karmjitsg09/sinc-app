import React from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COMMENT_MAX_LENGTH, relativeTime } from '@sinc/shared';
import { AppText, Avatar, Button, EmptyState, ErrorState, LoadingState, PostSkeleton } from '@/components/ui';
import { PostCard } from '@/components/PostCard';
import { Composer } from '@/components/Composer';
import { goBack } from '@/components/HeaderCancel';
import { addComment, fetchComments, fetchPost, type Comment } from '@/features/api';
import { useAuth } from '@/providers/AuthProvider';
import { useModeration } from '@/providers/ModerationProvider';
import { usePostMutations } from '@/hooks/usePostMutations';
import { friendlyError } from '@/lib/errors';
import { contentFrame, useTheme } from '@/theme';
import { VerifiedBadge } from '@/components/VerifiedBadge';

export default function PostDetail() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, profile } = useAuth();
  const moderation = useModeration();
  const qc = useQueryClient();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { toggleLike, toggleSave } = usePostMutations();
  const post = useQuery({ queryKey: ['posts', 'detail', id], queryFn: () => fetchPost(id, user!.id), enabled: !!user });
  const comments = useQuery({ queryKey: ['comments', id], queryFn: () => fetchComments(id) });
  const add = useMutation({
    mutationFn: (c: string) => addComment(id, user!.id, c, post.data?.user_id),
    // Shown at once. If it could not be sent, it leaves the list and the text goes back to the box.
    onMutate: async (content) => {
      await qc.cancelQueries({ queryKey: ['comments', id] });
      const draft: Comment = { id: `sending-${Date.now()}`, content, created_at: new Date().toISOString(), author: profile };
      qc.setQueryData<Comment[]>(['comments', id], (old) => [...(old ?? []), draft]);
      return draft.id;
    },
    onError: (_error, _content, draftId) =>
      qc.setQueryData<Comment[]>(['comments', id], (old) => old?.filter((c) => c.id !== draftId)),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['comments', id] });
      qc.invalidateQueries({ queryKey: ['posts'] });
    },
  });

  if (post.isPending) return <View style={{ padding: t.space[4] }}><PostSkeleton /></View>;
  if (post.isError) return <ErrorState message={friendlyError(post.error)} onRetry={() => post.refetch()} />;
  if (!post.data) return <EmptyState icon="document-outline" title="Post unavailable" body="It may have been deleted, or you no longer have access." action={<Button title="Go back" variant="secondary" icon="arrow-back" onPress={goBack} />} />;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <FlatList
        data={comments.data ?? []}
        keyExtractor={(c) => c.id}
        contentContainerStyle={{ ...contentFrame, padding: t.space[4], gap: t.space[4] }}
        ListHeaderComponent={
          <View style={{ gap: t.space[4] }}>
            <PostCard post={post.data} onToggleLike={toggleLike} onToggleSave={toggleSave} onDeleted={goBack} />
            <AppText variant="title3">Comments{comments.data?.length ? <AppText variant="title3" tone="muted"> · {comments.data.length}</AppText> : null}</AppText>
          </View>
        }
        renderItem={({ item }) => {
          const isMine = !!user && item.author?.id === user.id;
          const hasMenu = !!item.author?.id && !item.id.startsWith('sending-');
          const menu = () => moderation.openMenu({ type: 'comment', id: item.id, authorId: item.author?.id, authorName: item.author?.name });
          return (
          <Pressable
            onLongPress={hasMenu ? menu : undefined}
            delayLongPress={350}
            accessibilityActions={hasMenu ? [{ name: 'moderate', label: isMine ? 'Delete' : 'Report or block' }] : undefined}
            onAccessibilityAction={hasMenu ? (e) => e.nativeEvent.actionName === 'moderate' && menu() : undefined}
            style={{ flexDirection: 'row', gap: t.space[3] }}
          >
            <Avatar uri={item.author?.avatar_url} name={item.author?.name} size={34} />
            <View style={{ flex: 1, backgroundColor: t.c.bgCard, borderRadius: t.radius.lg, borderTopLeftRadius: 6, padding: t.space[3], gap: 2, borderWidth: 1, borderColor: t.x.hairline }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[2] }}>
                <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>{item.author?.name ?? 'Member'}<VerifiedBadge userId={item.author?.id} /></AppText>
                <AppText variant="caption" tone="muted">{relativeTime(item.created_at)}</AppText>
              </View>
              <AppText>{item.content}</AppText>
            </View>
          </Pressable>
          );
        }}
        ListEmptyComponent={comments.isPending ? <LoadingState label="Loading comments" /> : comments.isError ? <ErrorState message={friendlyError(comments.error)} onRetry={() => comments.refetch()} /> : <EmptyState icon="chatbubbles-outline" title="No comments yet" body={post.data.may_comment === false ? undefined : "Start the discussion in the box below. Long-press a comment to report it, or to delete your own."} />}
      />
      {add.isError ? <AppText tone="danger" variant="footnote" style={{ paddingHorizontal: t.space[4] }}>{friendlyError(add.error)}</AppText> : null}
      {post.data.may_comment === false ? (
        <AppText variant="footnote" tone="muted" style={{ padding: t.space[4], paddingBottom: Math.max(insets.bottom, t.space[4]), textAlign: 'center' }}>You cannot comment on this post.</AppText>
      ) : (
        <Composer placeholder="Add a comment" maxLength={COMMENT_MAX_LENGTH} onSend={(c) => add.mutateAsync(c)} sending={add.isPending} />
      )}
    </KeyboardAvoidingView>
  );
}
