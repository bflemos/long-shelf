/** Runs the API (restarts on change) and the Vite dev server together. */
import { spawn } from 'node:child_process';

const run = (args: string[]) => spawn(process.execPath, args, { stdio: 'inherit' });
const children = [run(['--watch', '--watch-preserve-output', 'src/server/main.ts']), run(['node_modules/vite/bin/vite.js'])];
const stop = () => { for (const c of children) c.kill(); };
for (const c of children) c.on('exit', stop);
process.on('SIGINT', stop);
