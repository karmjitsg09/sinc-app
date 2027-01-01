import { Stack } from 'expo-router';
import { MemberNotices } from '@/components/MemberNotices';
import { HeaderCancel } from '@/components/HeaderCancel';
import { useMessagingSession } from '@/hooks/useChat';
import { textStyle, useTheme } from '@/theme';

/** Screens opened from a link get the tabs underneath, so their back button always leads somewhere. */
export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  const t = useTheme();
  useMessagingSession();
  return (
    <>
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.c.bgApp },
        headerTintColor: t.x.accent,
        headerTitleStyle: { ...textStyle('title3'), color: t.c.textPrimary },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: t.c.bgApp },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="compose" options={{ presentation: 'modal', title: 'New post', headerLeft: () => <HeaderCancel /> }} />
      <Stack.Screen name="post/[id]" options={{ title: 'Post' }} />
      <Stack.Screen name="user/[id]" options={{ title: 'Profile' }} />
      <Stack.Screen name="conversation/[id]" options={{ title: 'Messages' }} />
      <Stack.Screen name="conversation-info/[id]" options={{ title: 'Details' }} />
      <Stack.Screen name="new-message" options={{ presentation: 'modal', title: 'New message', headerLeft: () => <HeaderCancel /> }} />
      <Stack.Screen name="domain/[domainId]/index" options={{ title: 'Domain' }} />
      <Stack.Screen name="domain/[domainId]/[channelId]" options={{ title: 'Channel' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
      <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
      <Stack.Screen name="story-compose" options={{ presentation: 'modal', title: 'New update', headerLeft: () => <HeaderCancel /> }} />
      <Stack.Screen name="stories/[userId]" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }} />
      <Stack.Screen name="edit-profile" options={{ presentation: 'modal', title: 'Edit profile', headerLeft: () => <HeaderCancel /> }} />
      <Stack.Screen name="people/[userId]" options={{ title: 'People' }} />
      <Stack.Screen name="blocked" options={{ title: 'Blocked accounts' }} />
      <Stack.Screen name="saved" options={{ title: 'Saved posts' }} />
    </Stack>
    <MemberNotices />
    </>
  );
}
