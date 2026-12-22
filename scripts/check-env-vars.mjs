#!/usr/bin/env node
// Validates that the environment config files under config/environments/ share
// the same key set, and that every schema variable that is set (in the process
// environment or a dotenv file) is well-formed. Failures name the file at fault.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv as parseDotenv } from 'node:util';
import { ENV_SCHEMA, parseEnv } from '../src/lib/env-schema.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const envDir = resolve(root, 'config/environments');
const environments = ['development', 'preview', 'production'];
const PROCESS_ENV = 'process environment';

let failed = false;

function fail(message) {
  failed = true;
  console.error(`✖ ${message}`);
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

/** Problems with the values that are set, each naming the variable and its source. */
export function checkEnvValues(resolved, { production = false } = {}) {
  return Object.entries(resolved).flatMap(([name, { value, source }]) => {
    // Next.js expands $VAR references in dotenv files; the raw text isn't the final value.
    if (source !== PROCESS_ENV && value.includes('$')) return [];
    return parseEnv({ [name]: value }, { production }).errors.map((error) => `${source}: ${error}`);
  });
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

  if (failed) {
    console.error('\nEnvironment config check failed.');
    process.exit(1);
  }

  console.log('✔ Environment config key sets are consistent.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
