import React, { memo } from 'react';
import { Linking, Platform, ScrollView, Share, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { categoryForDomainValue, compactNumber, relativeTime } from '@sinc/shared';
import { AppText, Avatar, Card, PressableScale, Tag, type IconName } from './ui';
import { fonts, useTheme } from '@/theme';
import { firstImage, usePostImage, type FeedPost } from '@/features/api';
import { useAuth } from '@/providers/AuthProvider';
import { useModeration } from '@/providers/ModerationProvider';
import { env } from '@/lib/env';
import { VerifiedBadge } from '@/components/VerifiedBadge';

function Action({
  icon,
  label,
  count,
  active,
  onPress,
  color,
  pop,
}: {
  icon: IconName;
  label: string;
  count?: number;
  active?: boolean;
  onPress: () => void;
  color: string;
  pop?: boolean;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <PressableScale
      onPress={() => {
        if (pop && !reduce) s.set(withSequence(withTiming(1.3, { duration: 110 }), withSpring(1, { damping: 8, stiffness: 300 })));
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={count != null ? `${label}, ${count}` : label}
      accessibilityState={{ selected: !!active }}
      bg="rgba(0,0,0,0)"
      pressedBg={t.c.bgCardHover}
      scaleTo={0.94}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: t.touch.min, paddingHorizontal: t.space[3], borderRadius: t.radius.full }}
    >
      <Animated.View style={iconStyle}>
        <Ionicons name={icon} size={20} color={color} />
      </Animated.View>
      {count != null ? (
        <AppText variant="footnote" style={{ color, fontFamily: fonts.semibold, fontVariant: ['tabular-nums'] }}>
          {compactNumber(count)}
        </AppText>
      ) : null}
    </PressableScale>
  );
}

export const PostCard = memo(function PostCard({ post, onToggleLike, onToggleSave, onDeleted }: { post: FeedPost; onToggleLike: (p: FeedPost) => void; onToggleSave: (p: FeedPost) => void; onDeleted?: () => void }) {
  const t = useTheme();
  const category = categoryForDomainValue(post.domain);
  const hasImage = !!firstImage(post.image_url);
  const image = usePostImage(post.image_url);
  const { user } = useAuth();
  const moderation = useModeration();
  const isMine = !!user && post.user_id === user.id;
  const openPost = () => router.push({ pathname: '/post/[id]', params: { id: post.id } });

  const share = () => {
    const link = env.webUrl ? `${env.webUrl}/post/${post.id}` : undefined;
    const excerpt = post.content.length > 140 ? `${post.content.slice(0, 137)}…` : post.content;
    Share.share({ message: link ? `${excerpt}\n\n${link}` : excerpt, url: link, title: `${post.author?.name ?? 'A SINC member'} on SINC` }).catch(() => {});
  };

  return (
    <Card style={{ paddingBottom: t.space[2], gap: t.space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
        <PressableScale
          onPress={() => post.author && router.push({ pathname: '/user/[id]', params: { id: post.author.id } })}
          accessibilityRole="link"
          accessibilityLabel={`${post.author?.name ?? 'Member'}, posted ${relativeTime(post.created_at)} ago. Open profile`}
          scaleTo={0.98}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}
        >
          <Avatar uri={post.author?.avatar_url} name={post.author?.name} size={42} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {post.author?.name ?? 'SINC member'}<VerifiedBadge userId={post.author?.id} />
            </AppText>
            <AppText variant="footnote" tone="muted" numberOfLines={1}>
              {post.author?.role ? `${post.author.role} · ` : ''}
              {relativeTime(post.created_at)}
            </AppText>
          </View>
        </PressableScale>
        {category ? <Tag label={category.name} /> : null}
        <PressableScale
          onPress={() => moderation.openMenu({ type: 'post', id: post.id, authorId: post.user_id, authorName: post.author?.name, onDeleted })}
          accessibilityRole="button"
          accessibilityLabel={isMine ? 'Delete post' : 'Post options'}
          bg="rgba(0,0,0,0)"
          pressedBg={t.c.bgCardHover}
          style={{ width: t.touch.min, height: t.touch.min, borderRadius: t.touch.min / 2, alignItems: 'center', justifyContent: 'center', marginRight: -t.space[2] }}
        >
          <Ionicons name={isMine ? 'trash-outline' : 'ellipsis-horizontal'} size={18} color={t.c.textMuted} />
        </PressableScale>
      </View>

      <PressableScale onPress={openPost} scaleTo={0.99} accessibilityRole="button" accessibilityHint="Opens the post and its comments">
        <AppText variant="callout" style={{ fontFamily: fonts.regular, lineHeight: 24 }} numberOfLines={8}>
          {post.content}
        </AppText>
        {post.code_snippet ? (
          <ScrollView horizontal style={{ marginTop: t.space[3], borderRadius: t.radius.md, backgroundColor: t.c.bgSurfaceSecondary }} contentContainerStyle={{ padding: t.space[3] }}>
            <AppText variant="footnote" style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }} numberOfLines={12}>{post.code_snippet}</AppText>
          </ScrollView>
        ) : null}
        {hasImage ? (
          <Image
            source={image ? { uri: image } : null}
            style={{ marginTop: t.space[3], width: '100%', aspectRatio: 16 / 10, borderRadius: t.radius.lg, backgroundColor: t.c.bgSurfaceSecondary }}
            contentFit="cover"
            transition={200}
            accessibilityLabel="Post image"
          />
        ) : null}
      </PressableScale>

      {post.link_url ? (
        <PressableScale onPress={() => Linking.openURL(post.link_url!).catch(() => {})} accessibilityRole="link" accessibilityLabel={`Open ${post.link_url}`} style={{ minHeight: t.touch.min, justifyContent: 'center' }}>
          <AppText variant="footnote" style={{ color: t.c.brand }} numberOfLines={2}>{post.link_url}</AppText>
        </PressableScale>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: -t.space[3], borderTopWidth: 1, borderTopColor: t.x.hairline, paddingTop: t.space[1] }}>
        <Action
          icon={post.liked_by_me ? 'heart' : 'heart-outline'}
          label={post.liked_by_me ? 'Unlike' : 'Like'}
          count={post.hide_like_count && !isMine ? undefined : post.like_count}
          active={post.liked_by_me}
          pop
          color={post.liked_by_me ? t.c.danger : t.c.textSecondary}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            onToggleLike(post);
          }}
        />
        <Action icon="chatbubble-outline" label="Comments" count={post.comment_count} color={t.c.textSecondary} onPress={openPost} />
        {!post.only_me && (post.allow_sharing || isMine) ? <Action icon="arrow-redo-outline" label="Share" color={t.c.textSecondary} onPress={share} /> : null}
        <View style={{ flex: 1 }} />
        <Action
          icon={post.saved_by_me ? 'bookmark' : 'bookmark-outline'}
          label={post.saved_by_me ? 'Remove from saved' : 'Save'}
          active={post.saved_by_me}
          pop
          color={post.saved_by_me ? t.x.accent : t.c.textSecondary}
          onPress={() => onToggleSave(post)}
        />
      </View>
    </Card>
  );
});
