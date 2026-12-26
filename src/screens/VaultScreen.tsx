import React, {useEffect, useState} from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
  ChevronLeft,
  Fingerprint,
  Lock,
  ShieldCheck,
  Unlock,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import type {RootStackParamList} from '../navigation/types';
import {ActionButton} from '../components/ActionButton';
import {DocumentRow} from '../components/DocumentRow';
import {EmptyState} from '../components/EmptyState';
import {
  decryptVaultDocumentToTemp,
  isVaultPinConfigured,
  purgeVaultTempPreviews,
  removeDocumentFromVault,
  setupVaultPin,
  verifyVaultPin,
} from '../features/vault/vaultService';
import {unfoldNative} from '../services/nativeBridge';
import type {DocumentRecord} from '../types/document';

export function VaultScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const vaultUnlocked = useAppStore(s => s.vaultUnlocked);
  const setVaultUnlocked = useAppStore(s => s.setVaultUnlocked);
  const setVaultConfigured = useAppStore(s => s.setVaultConfigured);
  const vaultDocuments = useAppStore(s => s.vaultDocuments);
  const refreshVaultDocuments = useAppStore(s => s.refreshVaultDocuments);
  const hydrate = useAppStore(s => s.hydrate);

  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [biometricReady, setBiometricReady] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const configured = await isVaultPinConfigured();
      setHasPin(configured);
      setVaultConfigured(configured);
      const bio = await unfoldNative.isBiometricAvailable();
      setBiometricReady(bio);
    })();
  }, [setVaultConfigured]);

  const handleSetup = async () => {
    if (pinInput.trim().length < 4) {
      setError('PIN must be at least 4 characters.');
      return;
    }
    if (pinInput !== confirmPinInput) {
      setError('PIN entries do not match.');
      return;
    }
    try {
      await setupVaultPin(pinInput);
      setHasPin(true);
      setVaultConfigured(true);
      setVaultUnlocked(true);
      setPinInput('');
      setConfirmPinInput('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save PIN.');
    }
  };

  const handleUnlockPin = async () => {
    const ok = await verifyVaultPin(pinInput);
    if (!ok) {
      setError('Incorrect vault PIN.');
      return;
    }
    setError(null);
    setPinInput('');
    setVaultUnlocked(true);
    refreshVaultDocuments();
  };

  const handleBiometric = async () => {
    const ok = await unfoldNative.authenticateBiometric(
      'Unlock unfold Vault',
      'Authenticate to access encrypted documents',
    );
    if (ok) {
      setVaultUnlocked(true);
      refreshVaultDocuments();
    }
  };

  const handleLockNow = async () => {
    await purgeVaultTempPreviews();
    setVaultUnlocked(false);
  };

  const handleOpenVaultDoc = async (doc: DocumentRecord) => {
    try {
      const tempDoc = await decryptVaultDocumentToTemp(doc);
      // Temporarily register path or pass via Reader: store temp path in DB? Better: write temporary decrypted file and open directly, wait Reader takes documentId!
      // Let's update localPath in memory? Wait: Reader reads from store! Instead, let's let Reader decrypt vault docs automatically if isInVault=true and vaultUnlocked=true!
      await purgeVaultTempPreviews();
      void tempDoc;
      navigation.navigate('Reader', {documentId: doc.id});
    } catch (err) {
      Alert.alert(
        'Cannot decrypt document',
        err instanceof Error ? err.message : 'Decryption error.',
      );
    }
  };

  const handleRestoreFromVault = (doc: DocumentRecord) => {
    Alert.alert(
      'Remove from Vault',
      `Decrypt "${doc.name}" back into your regular library?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Decrypt & Move',
          onPress: async () => {
            await removeDocumentFromVault(doc);
            hydrate();
          },
        },
      ],
    );
  };

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.border,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text style={[styles.title, {color: theme.colors.text}]}>
          Encrypted Vault
        </Text>
        {vaultUnlocked ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Lock vault now"
            onPress={handleLockNow}
            style={styles.lockPill}>
            <Lock size={15} color={theme.colors.accentText} />
            <Text style={[styles.lockText, {color: theme.colors.accentText}]}>
              Lock
            </Text>
          </Pressable>
        ) : null}
      </View>

      {hasPin === false ? (
        <View style={styles.authBox}>
          <ShieldCheck size={36} color={theme.colors.accentText} />
          <Text style={[styles.authTitle, {color: theme.colors.text}]}>
            Create your Vault PIN
          </Text>
          <Text style={[styles.authDesc, {color: theme.colors.textSecondary}]}>
            Files moved into the Vault are encrypted at rest with AES-256-GCM
            and PBKDF2-HMAC-SHA256. The vault auto-locks when you leave the app.
          </Text>
          <TextInput
            accessibilityLabel="New Vault PIN"
            secureTextEntry
            value={pinInput}
            onChangeText={setPinInput}
            placeholder="Enter PIN (min 4 characters)"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          <TextInput
            accessibilityLabel="Confirm Vault PIN"
            secureTextEntry
            value={confirmPinInput}
            onChangeText={setConfirmPinInput}
            placeholder="Confirm PIN"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          {error ? (
            <Text style={[styles.error, {color: theme.colors.danger}]}>
              {error}
            </Text>
          ) : null}
          <ActionButton label="Create Vault" onPress={handleSetup} />
        </View>
      ) : !vaultUnlocked ? (
        <View style={styles.authBox}>
          <Lock size={36} color={theme.colors.accentText} />
          <Text style={[styles.authTitle, {color: theme.colors.text}]}>
            Vault Locked
          </Text>
          <Text style={[styles.authDesc, {color: theme.colors.textSecondary}]}>
            Enter your Vault PIN or use biometric authentication.
          </Text>
          <TextInput
            accessibilityLabel="Vault PIN"
            secureTextEntry
            value={pinInput}
            onChangeText={setPinInput}
            placeholder="Enter PIN"
            placeholderTextColor={theme.colors.textSecondary}
            onSubmitEditing={handleUnlockPin}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          {error ? (
            <Text style={[styles.error, {color: theme.colors.danger}]}>
              {error}
            </Text>
          ) : null}
          <ActionButton
            label="Unlock with PIN"
            icon={<Unlock size={17} color={theme.colors.accentOnAccent} />}
            onPress={handleUnlockPin}
          />
          {biometricReady ? (
            <ActionButton
              label="Use Biometrics"
              variant="secondary"
              icon={<Fingerprint size={18} color={theme.colors.text} />}
              onPress={handleBiometric}
            />
          ) : null}
        </View>
      ) : vaultDocuments.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck size={36} color={theme.colors.accentText} />}
          title="No encrypted documents yet"
          description="From the Files tab, open any document menu (⋮) and choose 'Move to Encrypted Vault'."
        />
      ) : (
        <FlatList
          data={vaultDocuments}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({item}) => (
            <DocumentRow
              document={item}
              onPress={() => handleOpenVaultDoc(item)}
              onMorePress={() => handleRestoreFromVault(item)}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  topBar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {...TYPOGRAPHY.h2, flex: 1},
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
  },
  lockText: {...TYPOGRAPHY.caption, fontWeight: '700'},
  authBox: {
    padding: SPACING.lg,
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  authTitle: {...TYPOGRAPHY.h1},
  authDesc: {...TYPOGRAPHY.body},
  input: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  error: {...TYPOGRAPHY.caption},
  listContent: {
    padding: SPACING.md,
    gap: SPACING.xs,
  },
});
