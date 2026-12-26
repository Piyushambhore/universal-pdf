module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['<rootDir>/jest.setup.js'],
  transformIgnorePatterns: [
    'node_modules/(?!(react-native|@react-native|@react-navigation|react-native-.*|@react-native-documents/.*|@op-engineering/.*|lucide-react-native|@cantoo/pdf-lib|marked|fflate)/)',
  ],
};
