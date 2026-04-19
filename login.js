#!/usr/bin/env node
/**
 * Legacy entry point — prefer: fdcdash login <plugin-id>
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { runLoginForActiveSubscription } from './lib/login-flow.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];

if (!id) {
  console.error('\n  Usage: fdcdash login <plugin-id>');
  console.error('     or: node login.js <plugin-id>\n');
  console.error('  Active ids: fdcdash list\n');
  process.exit(1);
}

await runLoginForActiveSubscription(__dirname, id);
