import React, { useCallback, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { chatErrorText } from '@sinc/shared';
import { AppText, Button, PressableScale, type IconName } from '@/components/ui';
import { useToast } from '@/providers/ToastProvider';
import { contentFrame, useTheme } from '@/theme';

/**
 * State for a sheet. `closeThen` runs work once the sheet is gone, because iOS cannot present a picker
 * or another sheet while this one is still leaving.
 */
export function useSheet<T>() {
  const [state, setState] = useState<{ value: T | null; visible: boolean }>({ value: null, visible: false });
  const next = useRef<(() => void) | null>(null);
  const open = useCallback((value: T) => setState({ value, visible: true }), []);
  // The value stays while the sheet fades out, so it does not go blank.
  const close = useCallback(() => setState((s) => ({ ...s, visible: false })), []);
  const closeThen = useCallback((fn: () => void) => {
    close();
    if (Platform.OS === 'ios') next.current = fn;
    else fn();
  }, [close]);
  const onDismiss = useCallback(() => {
    const fn = next.current;
    next.current = null;
    fn?.();
  }, []);
  return { value: state.value, open, close, closeThen, props: { visible: state.visible, onClose: close, onDismiss } };
}

export function Sheet({ visible, onClose, onDismiss, title, children }: { visible: boolean; onClose: () => void; onDismiss?: () => void; title?: string; children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  return (
    <Modal visible={visible} transparent animationType={reduce ? 'none' : 'fade'} onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={{ flex: 1, minHeight: 80, backgroundColor: 'rgba(0, 0, 0, 0.55)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <View style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', maxHeight: '85%' }}>
        <View accessibilityViewIsModal style={{ ...contentFrame, flexShrink: 1, paddingTop: t.space[4], paddingBottom: Math.max(insets.bottom, t.space[4]), borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg, backgroundColor: t.c.bgCard }}>
          {title ? <AppText variant="title3" accessibilityRole="header" style={{ paddingHorizontal: t.space[4], paddingBottom: t.space[2] }}>{title}</AppText> : null}
          {children}
        </View>
      </View>
    </Modal>
  );
}

export interface SheetAction {
  label: string;
  icon: IconName;
  danger?: boolean;
  onPress: () => void;
}

export function ActionRow({ label, icon, danger, onPress }: SheetAction) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedBg={t.c.bgCardHover}
      scaleTo={1}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4], minHeight: 52, paddingHorizontal: t.space[4] }}
    >
      <Ionicons name={icon} size={22} color={danger ? t.c.danger : t.c.textSecondary} />
      <AppText tone={danger ? 'danger' : 'primary'}>{label}</AppText>
    </PressableScale>
  );
}

export function ActionList({ actions }: { actions: SheetAction[] }) {
  return <ScrollView style={{ flexGrow: 0 }}>{actions.map((a) => <ActionRow key={a.label} {...a} />)}</ScrollView>;
}

/** Asks before something that cannot be undone. Goes inside a Sheet. */
export function Confirm({ body, action, onConfirm, onClose }: { body: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  const t = useTheme();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } catch (e) {
      toast(chatErrorText(e), 'error');
    }
    setBusy(false);
    onClose();
  };
  return (
    <View style={{ paddingHorizontal: t.space[4], gap: t.space[4] }}>
      <AppText tone="secondary">{body}</AppText>
      <View style={{ gap: t.space[2] }}>
        <Button title={action} variant="danger" loading={busy} onPress={() => void run()} />
        <Button title="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </View>
  );
}
