/** Run by the installer with the language the user picked and, when it has to change, the port. */
import { isLanguage } from '../shared/i18n.ts';
import { config } from './config.ts';
import { isPort } from './port.ts';
import { Settings } from './settings.ts';

const [language, given] = process.argv.slice(2);
if (!isLanguage(language)) throw new Error(`Unknown language: ${language}`);
const port = given ? Number(given) : undefined;
if (port !== undefined && !isPort(port)) throw new Error(`Not a usable port: ${given}`);
new Settings(config.dataDir).save({ language, ...(port !== undefined && { port }) });
