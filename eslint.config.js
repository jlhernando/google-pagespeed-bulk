export default [{
  rules: {
    'no-unused-vars': ['error', { args: 'none' }],
    'no-unreachable': 'error',
    'no-undef': 'error',
    'no-eval': 'error',
  },
  languageOptions: {
    globals: Object.fromEntries(
      ['process', 'console', 'URL', 'fetch', 'AbortSignal', 'Response'].map(name => [name, 'readonly'])
    ),
  },
}];
