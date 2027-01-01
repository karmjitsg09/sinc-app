import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  attachmentKind, CHAT_MAX_ATTACHMENTS, CHAT_MIME_TYPES, chatErrorText, checkAttachment, MESSAGE_MAX_LENGTH, messageText,
  type ChatMessage, type OutgoingFile,
} from '@sinc/shared';
import { AppText, IconButton, PressableScale } from '@/components/ui';
import { useChat } from '@/hooks/useChat';
import { useToast } from '@/providers/ToastProvider';
import { textStyle, useTheme } from '@/theme';
import { ActionList, Sheet, useSheet } from './Sheet';

export type ComposerMode = { type: 'reply' | 'edit'; message: ChatMessage } | null;

const DOCUMENT_TYPES = [...new Set(Object.values(CHAT_MIME_TYPES))];

interface Picked {
  uri: string;
  name: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
}

/** Whether the keyboard is up, so the space kept for the home indicator is not added on top of it. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setOpen(true)), Keyboard.addListener('keyboardDidHide', () => setOpen(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return open;
}

export function ChatComposer({ conversationId, recipient, mode, onModeChange, onTyping, onStopped, authorName }: {
  conversationId: string;
  recipient: string;
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  onTyping: () => void;
  onStopped: () => void;
  authorName: (id: string) => string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const toast = useToast();
  const { client } = useChat();
  const attach = useSheet<true>();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState(() => client.drafts.get(conversationId) ?? '');
  const [files, setFiles] = useState<OutgoingFile<string>[]>([]);
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const editing = mode?.type === 'edit' ? mode.message : null;

  // Editing borrows the box; the draft comes back afterwards.
  const [editFor, setEditFor] = useState<string | null>(null);
  if ((editing?.id ?? null) !== editFor) {
    setEditFor(editing?.id ?? null);
    setText(editing ? editing.content : client.drafts.get(conversationId) ?? '');
  }
  useEffect(() => {
    if (mode) input.current?.focus();
  }, [mode]);
  useEffect(() => onStopped, [onStopped]);

  const change = (value: string) => {
    setText(value);
    if (editing) return;
    if (value) client.drafts.set(conversationId, value);
    else client.drafts.delete(conversationId);
    if (value.trim()) onTyping();
    else onStopped();
  };

  const add = async (picked: Picked[]) => {
    const accepted: OutgoingFile<string>[] = [];
    for (const p of picked) {
      // Some providers do not report a size, so it is measured.
      const size = p.size ?? (await (await fetch(p.uri)).blob()).size;
      const result = checkAttachment({ name: p.name, size, type: p.mime });
      if ('error' in result) toast(result.error, 'error');
      else if (files.length + accepted.length >= CHAT_MAX_ATTACHMENTS) toast(`You can send up to ${CHAT_MAX_ATTACHMENTS} files at once.`, 'error');
      else accepted.push({ source: p.uri, name: p.name, mime: result.mime, size, width: p.width, height: p.height, previewUrl: attachmentKind(result.mime) === 'file' ? undefined : p.uri });
    }
    setFiles((old) => [...old, ...accepted]);
  };
  const pickMedia = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.8, exif: false, allowsMultipleSelection: true, selectionLimit: CHAT_MAX_ATTACHMENTS - files.length });
    if (res.canceled) return;
    await add(res.assets.map((a) => ({ uri: a.uri, name: a.fileName ?? (a.type === 'video' ? 'video.mp4' : 'photo.jpg'), mime: a.mimeType, size: a.fileSize, width: a.width, height: a.height })));
  };
  const pickFiles = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: DOCUMENT_TYPES, multiple: true });
    if (res.canceled) return;
    await add(res.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType, size: a.size })));
  };
  const pick = (from: () => Promise<void>) => attach.closeThen(() => void from().catch((e) => toast(chatErrorText(e), 'error')));

  const trimmed = text.trim();
  const canSend = editing ? !!trimmed && trimmed !== editing.content && !saving : !!trimmed || files.length > 0;
  const submit = async () => {
    if (!canSend) return;
    onStopped();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (editing) {
      setSaving(true);
      try {
        await client.edit(editing, trimmed);
        onModeChange(null);
      } catch (e) {
        toast(chatErrorText(e), 'error');
      }
      setSaving(false);
      return;
    }
    client.send({ conversationId, text: trimmed, files, replyTo: mode?.message });
    client.drafts.delete(conversationId);
    setText('');
    setFiles([]);
    onModeChange(null);
  };

  const left = MESSAGE_MAX_LENGTH - text.length;
  return (
    <View style={{ paddingHorizontal: t.space[2], paddingTop: t.space[2], paddingBottom: Math.max(keyboard ? 0 : insets.bottom, t.space[2]), borderTopWidth: 1, borderTopColor: t.x.hairline, backgroundColor: t.x.chrome }}>
      {mode ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingLeft: t.space[3], paddingBottom: t.space[1] }}>
          <Ionicons name={mode.type === 'edit' ? 'pencil' : 'arrow-undo'} size={18} color={t.x.accent} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="footnote" tone="brand">{mode.type === 'edit' ? 'Edit message' : `Reply to ${authorName(mode.message.sender_id)}`}</AppText>
            <AppText variant="footnote" tone="muted" numberOfLines={1}>{messageText(mode.message)}</AppText>
          </View>
          <IconButton icon="close" label={mode.type === 'edit' ? 'Cancel editing' : 'Cancel reply'} variant="plain" onPress={() => onModeChange(null)} />
        </View>
      ) : null}
      {files.length && !editing ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: t.space[2], paddingHorizontal: t.space[1], paddingBottom: t.space[2], paddingTop: t.space[2] }}>
          {files.map((f) => {
            const kind = attachmentKind(f.mime);
            return (
              <View key={f.source} style={{ width: 76, height: 76 }}>
                <View style={{ flex: 1, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', padding: kind === 'file' ? 6 : 0, backgroundColor: kind === 'video' ? '#101010' : t.c.bgSurfaceSecondary }}>
                  {kind === 'image' ? <Image source={{ uri: f.source }} style={{ width: 76, height: 76 }} contentFit="cover" accessibilityLabel={f.name} />
                    : kind === 'video' ? <Ionicons name="play" size={26} color="#FFFFFF" />
                    : <><Ionicons name="document-text-outline" size={24} color={t.x.accent} /><AppText variant="caption" numberOfLines={1}>{f.name}</AppText></>}
                </View>
                <PressableScale onPress={() => setFiles((old) => old.filter((x) => x !== f))} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} hitSlop={10} bg={t.c.textPrimary} style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="close" size={15} color={t.c.bgApp} />
                </PressableScale>
              </View>
            );
          })}
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[1] }}>
        {!editing ? <IconButton icon="add" label="Attach photos, videos or files" variant="plain" size={46} onPress={() => { Keyboard.dismiss(); attach.open(true); }} /> : null}
        <TextInput
          ref={input}
          value={text}
          onChangeText={change}
          placeholder={`Message ${recipient}`}
          placeholderTextColor={t.c.textMuted}
          accessibilityLabel={`Message ${recipient}`}
          multiline
          maxLength={MESSAGE_MAX_LENGTH}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); onStopped(); }}
          style={[textStyle('body'), { flex: 1, maxHeight: 132, minHeight: 46, color: t.c.textPrimary, paddingHorizontal: t.space[4], paddingTop: 11, paddingBottom: 11, borderRadius: 23, borderWidth: 1, borderColor: focused ? t.c.focusRing : t.x.hairline, backgroundColor: focused ? t.c.bgCard : t.c.bgSurfaceSecondary }]}
        />
        <PressableScale
          onPress={() => void submit()}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Save changes' : 'Send'}
          accessibilityState={{ disabled: !canSend }}
          bg={canSend ? t.c.brand : t.c.bgCardHover}
          pressedBg={t.c.brandHover}
          scaleTo={0.92}
          style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name={editing ? 'checkmark' : 'arrow-up'} size={21} color={canSend ? t.c.textOnBrand : t.c.textMuted} />
        </PressableScale>
      </View>
      {left <= 100 ? <AppText variant="caption" tone={left <= 20 ? 'danger' : 'muted'} style={{ alignSelf: 'flex-end', marginTop: 4, marginRight: t.space[3] }}>{left} characters left</AppText> : null}
      <Sheet {...attach.props} title="Attach">
        <ActionList actions={[
          { label: 'Photos and videos', icon: 'image-outline', onPress: () => pick(pickMedia) },
          { label: 'Files', icon: 'document-outline', onPress: () => pick(pickFiles) },
        ]} />
      </Sheet>
    </View>
  );
}
