/* eslint-env jest */
jest.mock('react-native-get-random-values', () => ({}));

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: {
        DocumentDir: '/tmp/unfold_docs',
        CacheDir: '/tmp/unfold_cache',
      },
      exists: jest.fn(async () => true),
      mkdir: jest.fn(async () => true),
      readFile: jest.fn(async () => ''),
      writeFile: jest.fn(async () => true),
      stat: jest.fn(async () => ({size: 0})),
      lstat: jest.fn(async () => []),
      unlink: jest.fn(async () => true),
      mv: jest.fn(async () => true),
      cp: jest.fn(async () => true),
      hash: jest.fn(async () => 'mocksha256'),
    },
  },
}));

jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => ({
    executeSync: () => ({rows: []}),
    execute: async () => ({rows: []}),
  }),
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({children}: {children: React.ReactNode}) => children,
}));

jest.mock('react-native-screens', () => ({
  enableScreens: jest.fn(),
}));

jest.mock('react-native-webview', () => ({
  __esModule: true,
  default: 'WebView',
}));

jest.mock('react-native-share', () => ({
  __esModule: true,
  default: {open: jest.fn(async () => ({}))},
}));

jest.mock('react-native-keychain', () => ({
  ACCESSIBLE: {WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'whenUnlockedThisDeviceOnly'},
  getGenericPassword: jest.fn(async () => false),
  setGenericPassword: jest.fn(async () => true),
}));

jest.mock('@react-native-documents/picker', () => ({
  types: {allFiles: '*/*'},
  pick: jest.fn(async () => []),
  keepLocalCopy: jest.fn(async () => []),
  saveDocuments: jest.fn(async () => []),
}));

jest.mock('lucide-react-native', () => {
  return new Proxy(
    {},
    {
      get: (_target, prop) => String(prop),
    },
  );
});

jest.mock('@react-navigation/native', () => ({
  NavigationContainer: ({children}: {children: React.ReactNode}) => children,
  useNavigation: () => ({
    navigate: jest.fn(),
    replace: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
  }),
  useRoute: () => ({params: {}}),
}));

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: ({children}: {children: React.ReactNode}) => children,
    Screen: () => null,
  }),
}));

jest.mock('@react-navigation/bottom-tabs', () => ({
  createBottomTabNavigator: () => ({
    Navigator: ({children}: {children: React.ReactNode}) => children,
    Screen: () => null,
  }),
}));
