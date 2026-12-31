/** Run by the installer, which warns when this prints "none". */
import { findBrowser } from './browser.ts';

console.log(findBrowser() ?? 'none');
