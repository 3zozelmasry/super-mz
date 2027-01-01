// Finds real mistakes (undefined names, unused code, forgotten awaits); style is left to the eye.
const globals = Object.fromEntries(['process', 'Buffer', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'URL', 'AbortController', 'WebAssembly', 'structuredClone'].map((n) => [n, 'readonly']));

export default [{
  files: ['**/*.mjs'],
  languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals },
  linterOptions: { reportUnusedDisableDirectives: true },
  rules: {
    'no-undef': 'error', 'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true }], 'no-unreachable': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error',
    'no-dupe-args': 'error', 'no-duplicate-case': 'error', 'no-self-assign': 'error', 'no-self-compare': 'error', 'no-redeclare': 'error', 'no-shadow-restricted-names': 'error', 'no-import-assign': 'error',
    'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error', 'no-unsafe-optional-chaining': 'error', 'use-isnan': 'error', 'valid-typeof': 'error', 'no-constant-condition': ['error', { checkLoops: false }],
    'no-empty': ['error', { allowEmptyCatch: false }], 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', 'no-var': 'error', 'prefer-const': 'error', eqeqeq: ['error', 'always'], 'require-atomic-updates': 'off', 'no-async-promise-executor': 'error', 'no-loss-of-precision': 'error', 'no-useless-escape': 'error', 'no-fallthrough': 'error', 'no-inner-declarations': 'error',
  },
}];
