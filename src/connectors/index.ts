import type { Platform } from '../shared/types.ts';
import type { Connector } from './types.ts';
import { steam } from './steam.ts';
import { epic } from './epic.ts';
import { gog } from './gog.ts';
import { humble } from './humble.ts';
import { itch } from './itch.ts';

/** Adding a platform = one file implementing Connector, plus one entry here. */
export const connectors: Connector[] = [steam, epic, gog, humble, itch];
export const connectorFor = (p: Platform) => connectors.find((c) => c.platform === p);
