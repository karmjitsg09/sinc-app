import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Modal, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { attachmentKind, formatBytes, type ChatAttachment } from '@sinc/shared';
import { AppText, IconButton, PressableScale } from '@/components/ui';
import { useAttachmentUrl, useAttempt, useChat } from '@/hooks/useChat';
import { useTheme } from '@/theme';

/** Opens the file with the system, which offers to save or share it. */
export function useOpenFile() {
  const { client } = useChat();
  const attempt = useAttempt();
  return (a: ChatAttachment) => attempt(client.downloadUrl(a).then((url) => Linking.openURL(url)));
}

/** A photo or video in a message. `localUri` shows a file that is still being sent. */
export function MediaThumb({ attachment: a, localUri, width, height, radius = 14, onPress }: { attachment: Pick<ChatAttachment, 'path' | 'name' | 'mime'>; localUri?: string; width: number; height: number; radius?: number; onPress?: () => void }) {
  const t = useTheme();
  const signed = useAttachmentUrl(localUri ? '' : a.path);
  const uri = localUri ?? signed.data;
  const video = attachmentKind(a.mime) === 'video';
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={`${video ? 'Video' : 'Photo'}, ${a.name}`}
      scaleTo={0.98}
      style={{ width, height, borderRadius: radius, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: video ? '#101010' : t.c.bgSurfaceSecondary }}
    >
      {video ? (
        <Ionicons name="play-circle" size={44} color="#FFFFFF" />
      ) : uri ? (
        <Image source={{ uri, cacheKey: a.path || undefined }} style={{ width, height }} contentFit="cover" transition={120} accessible={false} />
      ) : signed.isError ? (
        <Ionicons name="image-outline" size={28} color={t.c.textMuted} />
      ) : null}
    </PressableScale>
  );
}

export function FileRow({ attachment: a, onPress, onBrand }: { attachment: Pick<ChatAttachment, 'name' | 'size'>; onPress?: () => void; onBrand?: boolean }) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`File ${a.name}, ${formatBytes(a.size)}${onPress ? '. Open' : ''}`}
      scaleTo={0.98}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 52, padding: t.space[2], borderRadius: 14, borderWidth: 1, borderColor: onBrand ? 'rgba(255,255,255,0.3)' : t.x.hairline }}
    >
      <Ionicons name="document-text-outline" size={26} color={onBrand ? t.c.textOnBrand : t.x.accent} />
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <AppText variant="footnote" tone={onBrand ? 'onBrand' : 'primary'} numberOfLines={1}>{a.name}</AppText>
        <AppText variant="caption" style={{ color: onBrand ? 'rgba(255,255,255,0.8)' : t.c.textMuted }}>{formatBytes(a.size)}</AppText>
      </View>
    </PressableScale>
  );
}

function VideoPage({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls />;
}

function Page({ attachment: a, width, height, active }: { attachment: ChatAttachment; width: number; height: number; active: boolean }) {
  const url = useAttachmentUrl(a.path);
  if (url.isError) return <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}><AppText style={{ color: '#FFFFFF' }}>This file is no longer available.</AppText></View>;
  if (!url.data) return <View style={{ width, height, justifyContent: 'center' }}><ActivityIndicator color="#FFFFFF" /></View>;
  if (attachmentKind(a.mime) === 'video') return <View style={{ width, height }}>{active ? <VideoPage uri={url.data} /> : null}</View>;
  return (
    // Pinch to zoom comes with the iOS scroll view.
    <ScrollView style={{ width, height }} maximumZoomScale={4} centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
      <Image source={{ uri: url.data, cacheKey: a.path }} style={{ width, height }} contentFit="contain" accessibilityLabel={a.name} />
    </ScrollView>
  );
}

/** Full-screen photos and videos. Swipe sideways between them. */
export function MediaViewer({ items, index, onClose }: { items: ChatAttachment[]; index: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const openFile = useOpenFile();
  const [at, setAt] = useState(index);
  const current = items[at] ?? items[index];
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: '#000000' }}>
        <FlatList
          horizontal
          pagingEnabled
          data={items}
          keyExtractor={(a) => a.path}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item, index: i }) => <Page attachment={item} width={width} height={height} active={i === at} />}
        />
        <View style={{ position: 'absolute', top: insets.top + 8, left: 8, right: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconButton icon="close" label="Close" variant="plain" color="#FFFFFF" onPress={onClose} />
          <AppText variant="footnote" numberOfLines={1} style={{ flex: 1, color: '#FFFFFF', textAlign: 'center' }}>{items.length > 1 ? `${at + 1} of ${items.length}` : current.name}</AppText>
          <IconButton icon="download-outline" label="Save or share" variant="plain" color="#FFFFFF" onPress={() => openFile(current)} />
        </View>
      </View>
    </Modal>
  );
}
