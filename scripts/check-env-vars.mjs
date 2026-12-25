#!/usr/bin/env node
// Validates that the environment config files under config/environments/ share
// the same key set, and that every schema variable that is set (in the process
// environment or a dotenv file) is well-formed. Failures name the file at fault.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envManifest } from './env-manifest.mjs';
import { dirname, resolve } from 'node:path';
import * as manifest from './env-manifest.mjs';
import { parseEnv as parseDotenv } from 'node:util';
import { ENV_SCHEMA, parseEnv } from '../src/lib/env-schema.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const envExamplePath = resolve(rootDir, '.env.example');

// Env files are loaded in order of precedence; the first file that defines a
// variable wins, and the process environment always takes precedence.
const envFiles = ['.env.local', '.env'];

const root = resolve(__dirname, '..');
const envDir = resolve(root, 'config/environments');
const environments = ['development', 'preview', 'production'];
const PROCESS_ENV = 'process environment';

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

/**
 * Resolves each schema variable to the value Next.js would use and where it
 * came from. The process environment wins, then the dotenv files in Next.js
 * load order.
 *
 * @returns {Record<string, { value: string, source: string }>}
 */
export function resolveEnvSources({ rootDir = root, env = process.env, production = false } = {}) {
  const mode = production ? 'production' : 'development';
  const files = [`.env.${mode}.local`, '.env.local', `.env.${mode}`, '.env'];
  const layers = [
    { source: PROCESS_ENV, values: env },
    ...files
      .filter((file) => existsSync(join(rootDir, file)))
      .map((file) => ({
        source: file,
        values: parseDotenv(readFileSync(join(rootDir, file), 'utf8')),
      })),
  ];
  const resolved = {};
  for (const { name } of ENV_SCHEMA) {
    const layer = layers.find(({ values }) => values[name] !== undefined);
    if (layer) resolved[name] = { value: layer.values[name], source: layer.source };
  }
  return resolved;
}

const missingFromManifest = envExampleKeys.filter((key) => !manifestSet.has(key));
  const missingFromEnvExample = manifestKeys.filter((key) => !envSet.has(key));

/** Problems with the values that are set, each naming the variable and its source. */
export function checkEnvValues(resolved, { production = false } = {}) {
  return Object.entries(resolved).flatMap(([name, { value, source }]) => {
    // Next.js expands $VAR references in dotenv files; the raw text isn't the final value.
    if (source !== PROCESS_ENV && value.includes('$')) return [];
    return parseEnv({ [name]: value }, { production }).errors.map((error) => `${source}: ${error}`);
  });
}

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

function main() {
  // 1. Load all environment configs.
  const configs = {};
  for (const name of environments) {
    const config = loadEnvConfig(name);
    if (config) configs[name] = config;
  }

  // 2. Compare key sets across the environment files.
  const keySets = {};
  for (const [name, config] of Object.entries(configs)) {
    keySets[name] = new Set(Object.keys(config));
  }

  const allKeys = new Set();
  for (const keys of Object.values(keySets)) {
    for (const key of keys) allKeys.add(key);
  }

  for (const key of [...allKeys].sort()) {
    const missingIn = environments.filter(
      (name) => keySets[name] && !keySets[name].has(key),
    );
    if (missingIn.length > 0) {
      fail(
        `Key "${key}" is missing from: ${missingIn
          .map((name) => `config/environments/${name}.json`)
          .join(', ')}`,
      );
    }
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

  // 3. Validate that required runtime env vars are set (existing behavior).
  const requiredVars = allKeys.size > 0 ? [...allKeys] : [];
  for (const name of requiredVars) {
    if (!process.env[name]) {
      console.warn(`⚠ Environment variable ${name} is not set`);
    }
  }

  // 4. Validate the values that are set, naming the file each one came from.
  const production = process.env.NODE_ENV === 'production';
  for (const error of checkEnvValues(resolveEnvSources({ production }), { production })) {
    fail(error);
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

  if (failed) {
    console.error('\nEnvironment config check failed.');
    process.exit(1);
  }

  console.log('✔ Environment config key sets are consistent.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
