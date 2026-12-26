/**
 * Images du jeu. Depuis décembre 2026, elles sont servies par
 * api.gamechase.io ; les anciennes adresses restent acceptées, et les cartes
 * à thème (Noël…) ont un chemin relatif au jeu.
 */
const HOSTS = [
  /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//,
  /^https:\/\/api\.gamechase\.io\/storage\/v1\/object\/public\//,
];

/** Logo de club, ou null si l’adresse n’est pas une image du jeu. */
export function gameCrest(url: string | null | undefined) {
  return url && HOSTS.some((host) => host.test(url)) ? url : null;
}

const PORTRAITS = [
  "https://oqax3ftrhi4czkta.public.blob.vercel-storage.com/gamechase/",
  "https://api.gamechase.io/storage/v1/object/public/files/gamechase/",
];

/** Portrait de joueur en adresse complète, ou null. */
export function gamePortrait(url: string | null | undefined) {
  if (!url) return null;
  if (/^\/portraits\/[\w./-]+$/.test(url) && !url.includes(".."))
    return `https://gamechase.io${url}`;
  return PORTRAITS.some((prefix) => url.startsWith(prefix)) ? url : null;
}
