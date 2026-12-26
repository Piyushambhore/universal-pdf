import React, {useState} from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {ActionButton} from './ActionButton';

interface PasswordModalProps {
  visible: boolean;
  title: string;
  description: string;
  errorText?: string | null;
  confirmLabel?: string;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}

export function PasswordModal({
  visible,
  title,
  description,
  errorText,
  confirmLabel = 'Unlock',
  onCancel,
  onSubmit,
}: PasswordModalProps): React.JSX.Element {
  const theme = useAppTheme();
  const [value, setValue] = useState('');

  const handleConfirm = () => {
    const pwd = value;
    setValue('');
    onSubmit(pwd);
  };

  const handleCancel = () => {
    setValue('');
    onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleCancel}>
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.title, {color: theme.colors.text}]}>
            {title}
          </Text>
          <Text style={[styles.desc, {color: theme.colors.textSecondary}]}>
            {description}
          </Text>
          <TextInput
            accessibilityLabel={title}
            autoFocus
            secureTextEntry
            value={value}
            onChangeText={setValue}
            placeholder="Enter password"
            placeholderTextColor={theme.colors.textSecondary}
            onSubmitEditing={handleConfirm}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: errorText
                  ? theme.colors.danger
                  : theme.colors.border,
                backgroundColor: theme.colors.background,
              },
            ]}
          />
          {errorText ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.error, {color: theme.colors.danger}]}>
              {errorText}
            </Text>
          ) : null}
          <View style={styles.actions}>
            <ActionButton
              label="Cancel"
              variant="secondary"
              onPress={handleCancel}
              style={styles.flexBtn}
            />
            <ActionButton
              label={confirmLabel}
              variant="primary"
              disabled={value.length === 0}
              onPress={handleConfirm}
              style={styles.flexBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 17, 20, 0.72)',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  dialog: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: SPACING.lg,
  },
  title: {
    ...TYPOGRAPHY.h2,
  },
  desc: {
    ...TYPOGRAPHY.body,
    marginTop: SPACING.xs,
  },
  input: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    marginTop: SPACING.md,
    ...TYPOGRAPHY.body,
  },
  error: {
    ...TYPOGRAPHY.caption,
    marginTop: SPACING.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  flexBtn: {
    flex: 1,
  },
});
