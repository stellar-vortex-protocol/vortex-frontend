#!/usr/bin/env node
'use strict';

const { execFileSync } = require('child_process');

const HOOKS_PATH = '.husky';

function getCurrentHooksPath() {
  try {
    return execFileSync('git', ['config', '--get', 'core.hooksPath'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (err) {
    return '';
  }
}

function setHooksPath() {
  execFileSync('git', ['config', 'core.hooksPath', HOOKS_PATH], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

function main() {
  if (getCurrentHooksPath() === HOOKS_PATH) {
    return;
  }

  try {
    setHooksPath();
  } catch (err) {
    const detail = err && err.stderr ? String(err.stderr).trim() : '';
    console.error(
      `Failed to set core.hooksPath to ${HOOKS_PATH}.` +
        (detail ? `\n${detail}` : '')
    );
    console.error(
      `Run \`git config core.hooksPath ${HOOKS_PATH}\` manually to enable hooks.`
    );
    process.exit(1);
  }
}

main();
