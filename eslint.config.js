// Flat config (ESLint 9+) with Expo's recommended rules.
const expoConfig = require('eslint-config-expo/flat');
module.exports = [
  ...expoConfig,
  { ignores: ['node_modules/**', 'widgets/**', 'scripts/**'] },
  {
    rules: {
      // Apostrophes in user-facing copy are fine as-is.
      'react/no-unescaped-entities': 'off',
      // tsc already verifies every import; this rule false-positives
      // on expo-notifications' AndroidImportance re-export.
      'import/namespace': 'off',
      // React Compiler advisory rules: this codebase deliberately
      // uses refs as render-time caches (documented at each site).
      // Keep them visible as warnings, not build blockers.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/use-memo': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/immutability': 'warn',
    },
  },
];
