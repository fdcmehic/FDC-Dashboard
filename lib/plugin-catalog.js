import { readdirSync } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

/**
 * Load every `plugins/*.js` module (sorted by plugin id).
 */
export async function loadAllPlugins(pluginRoot) {
  const names = readdirSync(pluginRoot).filter(f => f.endsWith('.js'));
  const plugins = [];
  for (const file of names) {
    const mod = await import(pathToFileURL(path.join(pluginRoot, file)).href);
    if (mod.default?.id) plugins.push(mod.default);
  }
  plugins.sort((a, b) => a.id.localeCompare(b.id));
  return plugins;
}
