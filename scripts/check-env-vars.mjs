import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { envManifest } from './env-manifest.mjs';
import { dirname, resolve } from 'node:path';
import * as manifest from './env-manifest.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const envExamplePath = resolve(rootDir, '.env.example');

// Env files are loaded in order of precedence; the first file that defines a
// variable wins, and the process environment always takes precedence.
const envFiles = ['.env.local', '.env'];

let failed = false;

function fail(message) {
  failed = true;
  console.error(`✖ ${message}`);
}

function parseEnvFile(file) {
  const values = {};
  const content = readFileSync(file, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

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

// Track where each variable's value came from so failures can name the source.
const valueSources = new Map();

for (const envFile of envFiles) {
  const file = resolve(root, envFile);
  if (!existsSync(file)) continue;
  let values;
  try {
    values = parseEnvFile(file);
  } catch (error) {
    fail(`Could not read ${envFile}: ${error.message}`);
    continue;
  }
  for (const [key, value] of Object.entries(values)) {
    if (valueSources.has(key)) continue;
    valueSources.set(key, { value, source: envFile });
  }
}

for (const [key, value] of Object.entries(process.env)) {
  if (value === undefined) continue;
  valueSources.set(key, { value, source: 'the process environment' });
}

function loadEnvConfig(name) {
  const file = resolve(envDir, `${name}.json`);
  if (!existsSync(file)) {
    fail(`Missing environment config: config/environments/${name}.json`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    fail(`Invalid JSON in config/environments/${name}.json: ${error.message}`);
    return null;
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

// 3. Validate that required runtime env vars are set (existing behavior).
const requiredVars = allKeys.size > 0 ? [...allKeys] : [];
for (const name of requiredVars) {
  const entry = valueSources.get(name);
  if (!entry || !entry.value) {
    console.warn(`⚠ Environment variable ${name} is not set`);
    continue;
  }
  const expected = envManifest?.[name];
  if (!expected) continue;
  const isValid =
    typeof expected === 'function'
      ? expected(entry.value)
      : expected instanceof RegExp
        ? expected.test(entry.value)
        : true;
  if (!isValid) {
    fail(
      `Invalid value for ${name} (read from ${entry.source}): expected ${
        expected instanceof RegExp ? expected.toString() : 'a valid value'
      }`,
    );
  }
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
