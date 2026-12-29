/** Stops the running Longshelf cleanly and waits until it has ended. */
import { config } from './config.ts';
import { stopRunning } from './instance.ts';

const was = await stopRunning(config.dataDir);
console.log(was ? 'Longshelf stopped.' : 'Longshelf is not running.');
