/**
 * Run by the installer, with a port or without one to check the port in use now.
 * Prints "free <port>", or "busy <port> <suggestion>".
 */
import { config } from './config.ts';
import { findRunning } from './instance.ts';
import { isFree, isPort, suggestPort } from './port.ts';
import { DEFAULT_PORT, Settings } from './settings.ts';

const port = process.argv[2] ? Number(process.argv[2]) : config.port ?? new Settings(config.dataDir).port;
// The installer is about to stop this copy, so its port counts as free.
const own = (await findRunning(config.dataDir).catch(() => undefined))?.port;
const ok = port === own || (isPort(port) && await isFree(port));
console.log(ok ? `free ${port}` : `busy ${port} ${await suggestPort(isPort(port) ? port : DEFAULT_PORT - 1) ?? ''}`.trim());
