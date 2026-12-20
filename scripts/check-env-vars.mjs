import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as manifest from './env-manifest.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const envExamplePath = resolve(rootDir, '.env.example');

function parseEnvExample(content) {
  const keys = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    if (key) keys.push(key);
  }
  return keys;
}

function checkManifestParity(envExampleKeys, manifestKeys) {
  const envSet = new Set(envExampleKeys);
  const manifestSet = new Set(manifestKeys);

  const missingFromManifest = envExampleKeys.filter((key) => !manifestSet.has(key));
  const missingFromEnvExample = manifestKeys.filter((key) => !envSet.has(key));

  const errors = [];
  if (missingFromManifest.length > 0) {
    errors.push(
      `Variables in .env.example missing from scripts/env-manifest.mjs: ${missingFromManifest.join(', ')}`
    );
  }
  if (missingFromEnvExample.length > 0) {
    errors.push(
      `Manifest entries in scripts/env-manifest.mjs missing from .env.example: ${missingFromEnvExample.join(', ')}`
    );
  }
  return errors;
}

function validateValues(manifestEntries) {
  const errors = [];
  for (const [key, entry] of Object.entries(manifestEntries)) {
    if (!entry || typeof entry !== 'object') continue;
    const value = process.env[key];
    if (value === undefined) {
      if (entry.required) {
        errors.push(`Missing required environment variable: ${key}`);
      }
      continue;
    }
    if (entry.type === 'boolean' && !['true', 'false'].includes(value)) {
      errors.push(`Environment variable ${key} must be "true" or "false" (got "${value}")`);
    }
    if (entry.type === 'url') {
      try {
        new URL(value);
      } catch {
        errors.push(`Environment variable ${key} must be a valid URL (got "${value}")`);
      }
    }
    if (Array.isArray(entry.allowedValues) && !entry.allowedValues.includes(value)) {
      errors.push(
        `Environment variable ${key} must be one of: ${entry.allowedValues.join(', ')} (got "${value}")`
      );
    }
  }
  return errors;
}

function main() {
  const envExampleContent = readFileSync(envExamplePath, 'utf8');
  const envExampleKeys = parseEnvExample(envExampleContent);
  const manifestKeys = Object.keys(manifest);

  const errors = [
    ...checkManifestParity(envExampleKeys, manifestKeys),
    ...validateValues(manifest),
  ];

  if (errors.length > 0) {
    console.error('Environment check failed:');
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }

  console.log('Environment check passed.');
}

main();
