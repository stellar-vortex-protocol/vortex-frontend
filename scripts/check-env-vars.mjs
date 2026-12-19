#!/usr/bin/env node
// Validates that required environment variables are present and that the
// environment config files under config/environments/ share the same key set.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envManifest } from './env-manifest.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const envDir = resolve(root, 'config/environments');
const environments = ['development', 'preview', 'production'];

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
}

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

if (failed) {
  console.error('\nEnvironment config check failed.');
  process.exit(1);
}

console.log('✔ Environment config key sets are consistent.');
