#!/usr/bin/env node
/**
 * fdcdash — CLI entry: subcommands + Pace Preview dashboard.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { loadAllPlugins } from './lib/plugin-catalog.js';
import { readSubscriptionIds } from './lib/subscriptions.js';
import { runAdd } from './add.js';
import { runRemove } from './remove.js';
import { runLoginForActiveSubscription } from './lib/login-flow.js';
import { runInterval } from './interval.js';
import { runDashboard } from './dashboard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUBCOMMANDS = new Set(['supported', 'list', 'add', 'remove', 'login', 'interval']);

const args = process.argv.slice(2);
const first = args[0];

if (first && !first.startsWith('-')) {
  if (!SUBCOMMANDS.has(first)) {
    console.error(`Unknown command: ${first}`);
    console.error('Try: fdcdash supported | list | add | remove <id> | login <id> | interval <dur>');
    process.exit(1);
  }

  try {
    if (first === 'supported') {
      const plugins = await loadAllPlugins(path.join(__dirname, 'plugins'));
      console.log('\n  Supported subscriptions (catalog):\n');
      for (const p of plugins) {
        console.log(`    ${p.id.padEnd(16)} ${p.name}`);
      }
      console.log('');
    } else if (first === 'list') {
      const ids = readSubscriptionIds();
      const plugins = await loadAllPlugins(path.join(__dirname, 'plugins'));
      const byId = new Map(plugins.map(p => [p.id, p]));
      console.log('\n  Active subscriptions:\n');
      if (ids.length === 0) {
        console.log('    (none — run fdcdash add)\n');
      } else {
        for (const id of ids) {
          const label = byId.get(id)?.name || '(unknown plugin)';
          console.log(`    ${id.padEnd(16)} ${label}`);
        }
        console.log('');
      }
    } else if (first === 'add') {
      await runAdd();
    } else if (first === 'remove') {
      await runRemove(args[1]);
    } else if (first === 'login') {
      await runLoginForActiveSubscription(__dirname, args[1], { complete: args.includes('--complete') });
    } else if (first === 'interval') {
      await runInterval(args[1]);
    }
  } catch (err) {
    console.error(err.message || String(err));
    process.exit(1);
  }
  process.exit(0);
}

await runDashboard();
