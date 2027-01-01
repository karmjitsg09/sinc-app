import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native';
import { Stack } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { POST_MAX_LENGTH, TOPICS, fieldErrors, postSchema } from '@sinc/shared';
import { AppText, Avatar, Button, Chip, FormError } from '@/components/ui';
import { goBack } from '@/components/HeaderCancel';
import { useDiscardGuard } from '@/hooks/useDiscardGuard';
import { useToast } from '@/providers/ToastProvider';
import { createPost } from '@/features/api';
import { useAuth } from '@/providers/AuthProvider';
import { useCommunityTerms } from '@/components/CommunityTermsConsent';
import { friendlyError } from '@/lib/errors';
import { fonts, textStyle, contentFrame, useTheme } from '@/theme';

export default function Compose() {
  const t = useTheme();
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const [content, setContent] = useState('');
  const [domain, setDomain] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);
  const terms = useCommunityTerms();
  const toast = useToast();
  const allowLeave = useDiscardGuard(!!content.trim() && !posted, { title: 'Discard this post?', body: 'What you wrote will be lost.' });
  const used = content.length / POST_MAX_LENGTH;

  const publish = useMutation({
    mutationFn: async () => {
      await terms.record();
      await createPost(user!.id, content.trim(), domain);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['posts'] });
      setPosted(true);
      allowLeave();
      goBack();
      toast('Post published');
    },
    onError: (e) => setError(friendlyError(e)),
  });

  const submit = () => {
    setError(null);
    if (!domain) return setError('Choose a topic for your post.');
    const parsed = postSchema.safeParse({ content, domain });
    if (!parsed.success) return setError(Object.values(fieldErrors(parsed.error))[0] ?? 'Check your post');
    publish.mutate();
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.c.bgApp }} behavior="padding">
      <Stack.Screen options={{ headerRight: () => <Button title="Post" size="sm" onPress={submit} loading={publish.isPending} disabled={!content.trim() || terms.loading || (terms.needed && !terms.checked)} /> }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ ...contentFrame, padding: t.space[4], gap: t.space[5] }}>
        <View style={{ flexDirection: 'row', gap: t.space[3] }}>
          <Avatar uri={profile?.avatar_url} name={profile?.name} size={44} />
          <View style={{ flex: 1, gap: t.space[1] }}>
            <AppText variant="bodyStrong">{profile?.name ?? 'You'}</AppText>
            <AppText variant="caption" tone="muted">
              Visible to the SINC community
            </AppText>
            <TextInput
              value={content}
              onChangeText={setContent}
              placeholder="Share an idea, a project or a question…"
              placeholderTextColor={t.c.textMuted}
              accessibilityLabel="Post content"
              multiline
              autoFocus
              maxLength={POST_MAX_LENGTH}
              style={[textStyle('callout'), { fontFamily: fonts.regular, minHeight: 180, color: t.c.textPrimary, textAlignVertical: 'top', marginTop: t.space[2] }]}
            />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: t.c.bgSurfaceSecondary, overflow: 'hidden' }}>
            <View style={{ width: `${Math.min(100, used * 100)}%`, height: '100%', backgroundColor: used > 0.9 ? t.c.danger : t.c.brand }} />
          </View>
          <AppText variant="caption" tone={used > 0.9 ? 'danger' : 'muted'} style={{ fontVariant: ['tabular-nums'] }}>
            {content.length} / {POST_MAX_LENGTH}
          </AppText>
        </View>
        {/* Next to what it is about: the text above, or publishing it. */}
        <FormError message={error} />
        {terms.element}
        <View style={{ gap: t.space[3] }}>
          <View>
            <AppText variant="bodyStrong">Topic</AppText>
            <AppText variant="footnote" tone="muted">
              Choose one, so the right people find your post.
            </AppText>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
            {TOPICS.map((c) => (
              <Chip key={c.id} label={c.name} selected={domain === c.id} onPress={() => setDomain(c.id)} />
            ))}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
