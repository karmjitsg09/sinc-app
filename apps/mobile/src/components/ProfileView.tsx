import { supabase } from '@/lib/supabase';
import React, { useEffect, useId, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { brandMark } from '@/brand';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DOMAINS, compactNumber, formatLocation, professionLabel } from '@sinc/shared';
import { AppText, Avatar, Button, EmptyState, EnterItem, ErrorState, IconButton, PostSkeleton, PressableScale, SegmentedControl, Skeleton } from './ui';
import { PostCard } from './PostCard';
import { VerificationCard } from './VerificationCard';
import { VerifiedBadge } from './VerifiedBadge';
import { FollowActions } from './FollowActions';
import { goBack } from './HeaderCancel';
import { fetchFollowCounts, fetchProfile, fetchSavedPosts, fetchUserPosts } from '@/features/api';
import { getOrCreateDirectConversation } from '@/features/messaging';
import { useAuth } from '@/providers/AuthProvider';
import { useModeration } from '@/providers/ModerationProvider';
import { usePostMutations } from '@/hooks/usePostMutations';
import { friendlyError } from '@/lib/errors';
import { contentFrame, fonts, useTheme } from '@/theme';

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  const t = useTheme();
  const body = (
    <>
      <AppText variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
        {compactNumber(value)}
      </AppText>
      <AppText variant="caption" tone={onPress ? 'brand' : 'muted'}>
        {label}
      </AppText>
    </>
  );
  if (!onPress)
    return (
      <View style={{ flex: 1, alignItems: 'center', paddingVertical: t.space[3] }} accessible accessibilityLabel={`${value} ${label}`}>
        {body}
      </View>
    );
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${value} ${label}. Show list`}
      bg="transparent"
      pressedBg={t.c.bgCardHover}
      scaleTo={0.97}
      style={{ flex: 1, alignItems: 'center', paddingVertical: t.space[3], borderRadius: t.radius.lg }}
    >
      {body}
    </PressableScale>
  );
}

function DetailLine({ icon, text, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'link' : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], minHeight: onPress ? t.touch.min : 26 }}
    >
      <Ionicons name={icon} size={16} color={t.c.textMuted} />
      <AppText variant="footnote" tone={onPress ? 'brand' : 'secondary'} numberOfLines={1} style={{ flexShrink: 1 }}>
        {text}
      </AppText>
    </Pressable>
  );
}

const prettyUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

function HeaderSkeleton() {
  const t = useTheme();
  return (
    <View style={{ gap: t.space[4] }}>
      <Skeleton height={140} radius={0} />
      <View style={{ paddingHorizontal: t.space[4], gap: t.space[3] }}>
        <Skeleton width={96} height={96} radius={48} style={{ marginTop: -60 }} />
        <Skeleton width="50%" height={20} />
        <Skeleton width="30%" height={14} />
        <Skeleton height={64} radius={16} />
      </View>
    </View>
  );
}

export function ProfileView({ userId, coverActions, topInset = 0, bottomSpace }: { userId: string; coverActions?: React.ReactNode; topInset?: number; bottomSpace?: number }) {
  const t = useTheme();
  const { user } = useAuth();
  const isMe = user?.id === userId;
  const moderation = useModeration();
  const qc = useQueryClient();
  const { toggleLike, toggleSave } = usePostMutations();
  const [tab, setTab] = useState<'posts' | 'saved'>('posts');

  const instance = useId();
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: () => fetchProfile(userId) });
  useEffect(() => {
    if (!user?.id) return;
    const refresh = () => {
      for (const queryKey of [['follow', userId], ['follow-counts'], ['people'], ['profile', userId], ['posts', 'user', userId]]) {
        void qc.invalidateQueries({ queryKey });
      }
    };
    const channel = supabase.channel('profile-follows-' + userId + ':' + instance)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follow_requests' }, ({ new: row, eventType }) => {
        // DELETE may contain only the primary key.
        if (eventType === 'DELETE' || ('follower_user_id' in row && (row.follower_user_id === userId || row.following_user_id === userId))) refresh();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refresh();
      });
    return () => { void supabase.removeChannel(channel); };
  }, [instance, qc, user?.id, userId]);
  const counts = useQuery({ queryKey: ['follow-counts', userId], queryFn: () => fetchFollowCounts(userId) });
  const posts = useQuery({ queryKey: ['posts', 'user', userId], queryFn: () => fetchUserPosts(userId, user!.id), enabled: !!user });
  const saved = useQuery({ queryKey: ['posts', 'saved', userId], queryFn: () => fetchSavedPosts(userId), enabled: isMe && tab === 'saved' });

  const message = useMutation({
    mutationFn: () => getOrCreateDirectConversation(userId),
    onSuccess: (id) => router.push({ pathname: '/conversation/[id]', params: { id, name: profile.data?.name ?? 'Messages' } }),
  });

  if (profile.isPending) return <HeaderSkeleton />;
  if (profile.isError) return <ErrorState message={friendlyError(profile.error)} onRetry={() => profile.refetch()} />;
  const p = profile.data;
  if (!p) return <EmptyState icon="person-outline" title="Profile not found" body="This account may have been removed." action={<Button title="Go back" variant="secondary" icon="arrow-back" onPress={goBack} />} />;

  const list = tab === 'saved' ? saved : posts;
  const data = list.data ?? [];

  const header = (
    <View style={{ marginBottom: t.space[3] }}>
      <LinearGradient colors={t.x.heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 150 + topInset, justifyContent: 'flex-end', overflow: 'hidden' }}>
        {/* Official emblem as a faint watermark: square box, contentFit contain, so it is never stretched. */}
        <Image source={brandMark} contentFit="contain" accessible={false} pointerEvents="none" style={{ position: 'absolute', right: -36, bottom: -44, width: 190, height: 190, opacity: 0.16 }} />
        {coverActions ? <View style={{ position: 'absolute', top: topInset + t.space[3], right: t.space[4], flexDirection: 'row', gap: t.space[2] }}>{coverActions}</View> : null}
      </LinearGradient>

      <View style={{ ...contentFrame, paddingHorizontal: t.space[4], gap: t.space[4] }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -48 }}>
          <Avatar uri={p.avatar_url} name={p.name} size={96} ring />
          <View style={{ flexDirection: 'row', gap: t.space[2], paddingBottom: t.space[1] }}>
            {isMe ? (
              <Button title="Edit profile" size="sm" variant="secondary" icon="create-outline" onPress={() => router.push('/edit-profile')} />
            ) : (
              <>
                <IconButton icon="flag-outline" label={`Report ${p.name ?? 'this member'}`} onPress={() => moderation.report({ type: 'profile', id: userId, authorId: userId, authorName: p.name })} size={44} />
                <IconButton icon="ban-outline" label={`Block ${p.name ?? 'this member'}`} onPress={() => moderation.block(userId, p.name)} size={44} />
              </>
            )}
          </View>
        </View>

        <View style={{ gap: 2 }}>
          <AppText variant="title1" accessibilityRole="header">
            {p.name}<VerifiedBadge userId={userId} size={22} />
          </AppText>
          <AppText tone="muted">@{p.username}</AppText>
          {p.role ? (
            <AppText variant="callout" tone="secondary" style={{ marginTop: t.space[2], fontFamily: fonts.medium }}>
              {p.role}
            </AppText>
          ) : null}
          {p.bio ? (
            <AppText tone="secondary" style={{ marginTop: t.space[2] }}>
              {p.bio}
            </AppText>
          ) : null}
          {professionLabel(p.profession_type) || formatLocation(p) || p.portfolio_url || p.github_url || p.linkedin_url ? (
            <View style={{ marginTop: t.space[3] }}>
              {professionLabel(p.profession_type) ? <DetailLine icon="briefcase-outline" text={professionLabel(p.profession_type)!} /> : null}
              {formatLocation(p) ? <DetailLine icon="location-outline" text={formatLocation(p)} /> : null}
              {p.portfolio_url ? <DetailLine icon="link-outline" text={prettyUrl(p.portfolio_url)} onPress={() => Linking.openURL(p.portfolio_url!)} /> : null}
              {p.github_url ? <DetailLine icon="logo-github" text={prettyUrl(p.github_url)} onPress={() => Linking.openURL(p.github_url!)} /> : null}
              {p.linkedin_url ? <DetailLine icon="logo-linkedin" text={prettyUrl(p.linkedin_url)} onPress={() => Linking.openURL(p.linkedin_url!)} /> : null}
            </View>
          ) : null}
        </View>

        {!isMe ? (
          <FollowActions userId={userId} name={p.name ?? 'this member'}>
            <Button title="Message" variant="secondary" icon="chatbubble-ellipses-outline" loading={message.isPending} onPress={() => message.mutate()} style={{ flex: 1 }} />
          </FollowActions>
        ) : null}
        {message.isError ? (
          <AppText tone="danger" variant="footnote">
            {friendlyError(message.error)}
          </AppText>
        ) : null}

        <View style={{ flexDirection: 'row', borderRadius: t.radius.xl, backgroundColor: t.c.bgCard, borderWidth: 1, borderColor: t.x.hairline }}>
          <Stat value={posts.data?.length ?? 0} label="Posts" />
          <View style={{ width: 1, marginVertical: t.space[3], backgroundColor: t.x.hairline }} />
          <Stat value={counts.data?.followers ?? 0} label="Followers" onPress={() => router.push({ pathname: '/people/[userId]', params: { userId, kind: 'followers', name: p.name } })} />
          <View style={{ width: 1, marginVertical: t.space[3], backgroundColor: t.x.hairline }} />
          <Stat value={counts.data?.following ?? 0} label="Following" onPress={() => router.push({ pathname: '/people/[userId]', params: { userId, kind: 'following', name: p.name } })} />
        </View>

        {isMe ? <VerificationCard userId={userId} profile={p} /> : null}

        {p.skills && p.skills.length ? (
          <View style={{ gap: t.space[2] }}>
            <AppText variant="overline" tone="muted">
              Skills
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {p.skills.slice(0, 12).map((s) => (
                <View key={s} style={{ paddingHorizontal: t.space[3], paddingVertical: 6, borderRadius: t.radius.full, backgroundColor: t.c.bgSurfaceSecondary }}>
                  <AppText variant="caption" tone="secondary">
                    {s}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {p.domains && p.domains.some((d) => DOMAINS.some((x) => x.id === d)) ? (
          <View style={{ gap: t.space[2] }}>
            <AppText variant="overline" tone="muted">
              Domains
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
              {DOMAINS.filter((d) => p.domains!.includes(d.id)).map((d) => (
                <PressableScale
                  key={d.id}
                  onPress={() => router.push({ pathname: '/domain/[domainId]', params: { domainId: d.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`Open the ${d.name} domain`}
                  bg={t.c.brandSurface}
                  pressedBg={t.c.brandSurfaceStrong}
                  scaleTo={0.95}
                  style={{ minHeight: t.touch.min, justifyContent: 'center', paddingHorizontal: t.space[4], borderRadius: t.radius.full }}
                >
                  <AppText variant="caption" style={{ color: t.x.accent, fontFamily: fonts.semibold }}>
                    {d.name}
                  </AppText>
                </PressableScale>
              ))}
            </View>
          </View>
        ) : null}

        {isMe ? (
          <SegmentedControl
            accessibilityLabel="Show your posts or your saved posts"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'posts', label: 'Posts' },
              { value: 'saved', label: 'Saved' },
            ]}
          />
        ) : (
          <AppText variant="overline" tone="muted">
            Posts
          </AppText>
        )}
      </View>
    </View>
  );

  return (
    <FlatList
      data={data}
      keyExtractor={(x) => x.id}
      refreshControl={
        <RefreshControl
          refreshing={profile.isRefetching || list.isRefetching}
          onRefresh={() => {
            profile.refetch();
            list.refetch();
            counts.refetch();
            if (isMe) void qc.invalidateQueries({ queryKey: ['my-verification', userId] });
            void qc.invalidateQueries({ queryKey: ['verified'] });
            void qc.invalidateQueries({ queryKey: ['follow', userId] });
          }}
          tintColor={t.c.brandBright}
        />
      }
      contentContainerStyle={{ paddingBottom: bottomSpace ?? t.space[8] }}
      ListHeaderComponent={header}
      renderItem={({ item, index }) => (
        <View style={{ ...contentFrame, paddingHorizontal: t.space[4], paddingBottom: t.space[3] }}>
          <EnterItem index={index}>
            <PostCard post={item} onToggleLike={toggleLike} onToggleSave={toggleSave} />
          </EnterItem>
        </View>
      )}
      ListEmptyComponent={
        list.isPending ? (
          <View style={{ paddingHorizontal: t.space[4], gap: t.space[3] }}>
            <PostSkeleton />
          </View>
        ) : list.isError ? (
          <ErrorState message={friendlyError(list.error)} onRetry={() => list.refetch()} />
        ) : tab === 'saved' ? (
          <EmptyState icon="bookmark-outline" title="Nothing saved yet" body="Tap the bookmark on any post to keep it here. Only you can see your saved posts." action={<Button title="Browse the feed" variant="secondary" icon="home-outline" onPress={() => router.navigate('/')} />} />
        ) : (
          <EmptyState
            icon="document-text-outline"
            title={isMe ? 'You have not posted yet' : 'No posts yet'}
            body={isMe ? 'Share what you are working on. It shows up here and in the feed.' : undefined}
            action={isMe ? <Button title="Write your first post" icon="create-outline" onPress={() => router.push('/compose')} /> : undefined}
          />
        )
      }
    />
  );
}

