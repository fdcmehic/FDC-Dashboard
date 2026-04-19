import { existsSync, unlinkSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { readSubscriptionIds, writeSubscriptionIds } from './lib/subscriptions.js';
import { importPluginById } from './lib/login-flow.js';
import { SESSIONS_DIR } from './lib/browser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runRemove(pluginId) {
  if (!pluginId) {
    console.error('Usage: fdcdash remove <plugin-id>\n');
    process.exit(1);
  }

  const ids = readSubscriptionIds();
  if (!ids.includes(pluginId)) {
    console.error(`Not an active subscription: ${pluginId}\nRun: fdcdash list\n`);
    process.exit(1);
  }

  let sessionFile = `${pluginId}.json`;
  try {
    const plugin = await importPluginById(__dirname, pluginId);
    sessionFile = plugin.sessionFile;
  } catch {
    // Plugin file missing — still drop from list and remove conventional session name.
  }

  writeSubscriptionIds(ids.filter(id => id !== pluginId));

  const sessionPath = path.join(SESSIONS_DIR, sessionFile);
  if (existsSync(sessionPath)) {
    unlinkSync(sessionPath);
    console.log(`\n  Removed session file sessions/${sessionFile}`);
  }

  console.log(`  Removed ${pluginId} from subscriptions.json\n`);
}
