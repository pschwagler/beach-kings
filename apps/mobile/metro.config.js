const { withNativeWind } = require('nativewind/metro');
const path = require('path');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getSentryExpoConfig(projectRoot);

// Monorepo support: retain Expo's defaults and add the workspace root.
config.watchFolders = [
  ...new Set([
    ...(config.watchFolders ?? []),
    monorepoRoot,
    // Optional dependency root for local previews in linked Git worktrees.
    ...(process.env.EXPO_WORKSPACE_DEPENDENCIES_ROOT
      ? [process.env.EXPO_WORKSPACE_DEPENDENCIES_ROOT]
      : []),
  ]),
];

// Resolve modules from both the project and the monorepo root
config.resolver.nodeModulesPaths = [
  ...new Set([
    ...(config.resolver.nodeModulesPaths ?? []),
    path.resolve(projectRoot, 'node_modules'),
    path.resolve(monorepoRoot, 'node_modules'),
  ]),
];

const nativeWindConfig = withNativeWind(config, {
  input: path.resolve(projectRoot, 'global.css'),
  configPath: path.resolve(projectRoot, 'tailwind.config.ts'),
  projectRoot,
  // Optional fallback for Metro versions whose file-change event shape differs
  // from NativeWind v4's virtual module watcher. Useful for native QA runs.
  forceWriteFileSystem: process.env.BEACH_LEAGUE_METRO_FILESYSTEM_CSS === '1',
});

// Sentry's serializer emits the debug IDs needed to match production bundles
// with source maps. Build credentials are supplied only through EAS variables.
module.exports = nativeWindConfig;
