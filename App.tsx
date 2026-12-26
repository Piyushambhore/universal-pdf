import React, { useEffect, useRef } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  StatusBar,
  StyleSheet,
} from 'react-native';
import {
  NavigationContainer,
  type NavigationContainerRef,
} from '@react-navigation/native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppNavigator } from './src/navigation/AppNavigator';
import type { RootStackParamList } from './src/navigation/types';
import { useAppTheme } from './src/hooks/useAppTheme';
import { useAppStore } from './src/state/useAppStore';
import { showFileError, importExternalUri } from './src/services/fileService';
import { unfoldNative } from './src/services/nativeBridge';
import { purgeVaultTempPreviews } from './src/features/vault/vaultService';

function RootShell(): React.JSX.Element {
  const theme = useAppTheme();
  const hydrate = useAppStore(s => s.hydrate);
  const setVaultUnlocked = useAppStore(s => s.setVaultUnlocked);
  const navRef = useRef<NavigationContainerRef<RootStackParamList>>(null);

  useEffect(() => {
    hydrate();

    const openIncomingUri = async (uri: string | null) => {
      if (!uri) {
        return;
      }
      try {
        const doc = await importExternalUri(uri);
        hydrate();
        if (doc && navRef.current?.isReady()) {
          navRef.current.navigate('Reader', { documentId: doc.id });
        }
      } catch (error) {
        showFileError(error);
      }
    };

    unfoldNative
      .getInitialSharedUri()
      .then(openIncomingUri)
      .catch(() => {});
    const uriSub = DeviceEventEmitter.addListener(
      'UnfoldIncomingUri',
      openIncomingUri,
    );

    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'background' || state === 'inactive') {
        setVaultUnlocked(false);
        purgeVaultTempPreviews().catch(() => {});
      }
    });

    return () => {
      uriSub.remove();
      appStateSub.remove();
    };
  }, [hydrate, setVaultUnlocked]);

  return (
    <>
      <StatusBar barStyle={theme.isDark ? 'light-content' : 'dark-content'} />
      <NavigationContainer ref={navRef}>
        <AppNavigator />
      </NavigationContainer>
    </>
  );
}

export default function App(): React.JSX.Element {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <RootShell />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
