module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      [
        'module-resolver',
        {
          root: ['./'],
          alias: {
            '@shared': '../mobile/src',
            '@web': './src',
            '@': '../mobile/src',
            'expo-secure-store': './src/stubs/secureStore',
          },
        },
      ],
    ],
  };
};
