import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { loadAllPlugins } from './lib/plugin-catalog.js';
import { readSubscriptionIds, writeSubscriptionIds } from './lib/subscriptions.js';
import { performHeadedLogin } from './lib/login-flow.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runAdd() {
  const catalog = await loadAllPlugins(path.join(__dirname, 'plugins'));
  const active = new Set(readSubscriptionIds());
  const available = catalog.filter(p => !active.has(p.id));

  if (available.length === 0) {
    console.log('\n  Every catalog subscription is already active. Use fdcdash remove <id> to remove one first.\n');
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = q => new Promise(r => rl.question(q, r));

  try {
    console.log('\n  Add a subscription — pick a catalog entry:\n');
    available.forEach((p, i) => {
      console.log(`    ${i + 1}) ${p.name}  (${p.id})`);
    });

    const raw = (await ask('\n  Enter number or plugin id: ')).trim();

    let chosen = null;
    const n = parseInt(raw, 10);
    if (raw === String(n) && n >= 1 && n <= available.length) {
      chosen = available[n - 1];
    } else {
      chosen = available.find(p => p.id === raw || p.id.toLowerCase() === raw.toLowerCase());
    }

    if (!chosen) {
      console.error(`\n  Unknown choice: ${raw}\n`);
      process.exit(1);
    }

    await performHeadedLogin(chosen, { ask });

    const ids = readSubscriptionIds();
    if (ids.includes(chosen.id)) {
      console.log(`  subscriptions.json already listed ${chosen.id}; session file was updated.\n`);
      return;
    }
    ids.push(chosen.id);
    writeSubscriptionIds(ids);
    console.log(`  Added ${chosen.id} to subscriptions.json\n`);
  } finally {
    rl.close();
  }
}
