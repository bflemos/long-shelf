import type { Connector, LibraryItem } from './types.ts';
import { AuthError, UpstreamError, date, type Http } from './http.ts';

const API = 'https://api.steampowered.com';
const url = (path: string, q: Record<string, string>) => `${API}/${path}?${new URLSearchParams(q)}`;

async function steamCall<T>(http: Http, path: string, q: Record<string, string>): Promise<T> {
  try {
    return (await http.json<{ response: T }>(url(path, q))).response;
  } catch (e) {
    if (e instanceof AuthError) throw new AuthError('Steam rejected the API key. Check it at steamcommunity.com/dev/apikey.');
    throw e;
  }
}

/** Accepts a SteamID64, a profile URL or a custom profile name. */
export async function resolveSteamId(input: string, key: string, http: Http): Promise<string> {
  const v = input.trim().replace(/\/+$/, '');
  const id = v.match(/(?:^|\/profiles\/)(7656119\d{10})(?:$|\/)/)?.[1];
  if (id) return id;
  const vanity = v.match(/\/id\/([^/?#]+)/)?.[1] ?? v;
  if (!/^[\w-]{2,64}$/.test(vanity)) throw new AuthError('That does not look like a Steam profile. Paste your profile URL.');
  const r = await steamCall<{ success: number; steamid?: string }>(http, 'ISteamUser/ResolveVanityURL/v1/', { key, vanityurl: vanity });
  if (r.success !== 1 || !r.steamid) throw new AuthError(`Steam has no profile called "${vanity}".`);
  return r.steamid;
}

export const steam: Connector = {
  platform: 'steam',
  access: 'official',
  accessNote: 'Uses the official Steam Web API with your own key.',
  steps: [
    { text: 'Create or copy your Web API key. Any domain name works, for example "localhost".', url: 'https://steamcommunity.com/dev/apikey' },
    { text: 'Copy the address of your own profile page.', url: 'https://steamcommunity.com/my/profile' },
  ],
  fields: [
    { name: 'apiKey', label: 'Web API key', type: 'secret', placeholder: '32 letters and digits' },
    { name: 'profile', label: 'Profile URL or SteamID64', type: 'text', placeholder: 'https://steamcommunity.com/id/yourname' },
  ],

  async authorize(input, http) {
    const apiKey = (input.apiKey ?? '').trim();
    if (!/^[0-9a-f]{32}$/i.test(apiKey)) throw new AuthError('A Steam Web API key is 32 letters and digits.');
    const steamId = await resolveSteamId(input.profile ?? '', apiKey, http);
    const r = await steamCall<{ players: { personaname: string }[] }>(http, 'ISteamUser/GetPlayerSummaries/v2/', { key: apiKey, steamids: steamId });
    const player = r.players?.[0];
    if (!player) throw new AuthError('Steam has no account with that ID.');
    return { credentials: { apiKey, steamId }, accountId: steamId, accountName: player.personaname };
  },

  async fetchLibrary(credentials, { http, progress }) {
    const { apiKey, steamId } = credentials as { apiKey: string; steamId: string };
    progress('Reading library', 0, null);
    const r = await steamCall<{ game_count?: number; games?: any[] }>(http, 'IPlayerService/GetOwnedGames/v1/', {
      key: apiKey, steamid: steamId, include_appinfo: 'true', include_played_free_games: 'true', language: 'english', format: 'json',
    });
    // Steam answers {} instead of an error when "Game details" is not public.
    if (r.game_count === undefined) throw new UpstreamError('Steam returned no library. In Steam, set Profile > Privacy > Game details to Public, then sync again.');
    const items: LibraryItem[] = (r.games ?? []).filter((g) => g.name).map((g) => ({
      externalId: String(g.appid),
      title: g.name,
      storeUrl: `https://store.steampowered.com/app/${g.appid}/`,
      playtimeMin: g.playtime_forever ?? 0,
      lastPlayedAt: date(g.rtime_last_played),
    }));
    return { items, complete: true, warnings: [] };
  },
};
