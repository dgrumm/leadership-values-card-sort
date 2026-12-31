import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * F12: journey tests can't take shortcuts. Anything in e2e/journeys must drive the real UI
 * the way a person would: no test hooks, no direct API calls, no dev-only buttons.
 */
const JOURNEY_SHORTCUTS = [
  { selector: "Property[key.name='request']", message: 'Journey tests may not use the request fixture: drive the real UI instead of calling the API.' },
  { selector: "MemberExpression[property.name='request']", message: 'Journey tests may not call the API directly (page.request / context.request).' },
  { selector: "CallExpression[callee.name='fetch']", message: 'Journey tests may not call the API directly (fetch).' },
  { selector: "NewExpression[callee.name='WebSocket']", message: 'Journey tests may not open their own socket: use the real UI.' },
  { selector: "MemberExpression[property.name=/^(evaluate|evaluateHandle|addInitScript|exposeFunction|exposeBinding|route|routeFromHAR|setExtraHTTPHeaders)$/]", message: 'Journey tests may not reach into the page or reroute it (test hook).' },
  { selector: "MemberExpression[property.name=/^(localStorage|sessionStorage|indexedDB|cookies|addCookies|storageState)$/]", message: 'Journey tests may not read or seed storage (test hook).' },
  { selector: "Identifier[name=/^__/]", message: 'Journey tests may not use __test hooks.' },
  { selector: 'Literal[value=/(^|[^a-z])(dev|debug|quick create|test only|__)/i]', message: 'Journey tests may not press dev-only or test-only controls.' },
  { selector: 'TemplateElement[value.raw=/(^|[^a-z])(dev|debug|quick create|test only|__)/i]', message: 'Journey tests may not press dev-only or test-only controls.' },
  { selector: "CallExpression[callee.property.name='getByTestId']", message: 'Journey tests find things the way a person does (role, label, text), not by test id.' },
];

export default tseslint.config(
  {
    ignores: ['.claude/**', '**/dist/**', '**/dist-samples/**', '**/node_modules/**', '**/.wrangler/**', 'playwright-report/**', 'test-results/**', 'scripts/fixtures/**', 'coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs', 'eslint.config.js', '.claude/hooks/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['app/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['e2e/journeys/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...JOURNEY_SHORTCUTS],
      'no-restricted-imports': ['error', { patterns: [{ group: ['**/app/src/**', '**/party/src/**', '**/shared/src/**', '@values-cards/*'], message: 'Journey tests may not import app internals.' }] }],
    },
  },
  {
    // F7: no screen decides where it is from a saved flag. Only the credentials module may
    // touch browser storage, and screens never read the address bar.
    files: ['app/src/**/*.{ts,tsx}'],
    ignores: ['app/src/session/credentials.ts', 'app/src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-globals': ['error', { name: 'localStorage', message: 'Only session/credentials.ts may use storage (F7).' }, { name: 'sessionStorage', message: 'Only session/credentials.ts may use storage (F7).' }, { name: 'indexedDB', message: 'Only session/credentials.ts may use storage (F7).' }],
      'no-restricted-properties': ['error', { object: 'window', property: 'localStorage', message: 'Only session/credentials.ts may use storage (F7).' }, { object: 'window', property: 'sessionStorage', message: 'Only session/credentials.ts may use storage (F7).' }, { object: 'document', property: 'cookie', message: 'Only session/credentials.ts may use storage (F7).' }],
    },
  },
  {
    files: ['app/src/screens/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': ['error', { name: 'location', message: 'Screens come from the player state, never the address bar (F7).' }, { name: 'localStorage', message: 'Only session/credentials.ts may use storage (F7).' }, { name: 'sessionStorage', message: 'Only session/credentials.ts may use storage (F7).' }],
    },
  },
);
