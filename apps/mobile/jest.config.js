/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.ts?(x)'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  transform: {
    '^.+\\.(t|j)sx?$': ['babel-jest', { configFile: './babel.config.js' }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^expo-secure-store$': '<rootDir>/tests/mocks/expo-secure-store',
    '^expo-constants$': '<rootDir>/tests/mocks/expo-constants',
    '^expo/virtual/env$': '<rootDir>/tests/mocks/expo-virtual-env',
    '^expo-auth-session$': '<rootDir>/tests/mocks/expo-auth-session',
    '^react-native-get-random-values$': '<rootDir>/tests/mocks/react-native-get-random-values.ts',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(expo-auth-session|expo-web-browser|expo-constants|expo-secure-store|expo-modules-core)/)',
  ],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/.expo/', '<rootDir>/android/', '<rootDir>/ios/'],
  clearMocks: true,
};
