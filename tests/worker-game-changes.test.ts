// Changements du jeu relevés le 26/12/2026 : cookie de session sous un autre
// nom, effectif du visiteur dans la page des clubs, images déplacées.
import { afterEach, expect, it, vi } from "vitest";
import worker, { internalCall } from "../worker.d1.js";
import { clubPlayers } from "../worker.bot.js";
import { gameCrest, gamePortrait } from "@/lib/game-images";
import { d1 } from "./d1-mock";

const SUPA = "https://teffakezggfkrlcdlaox.supabase.co";
const at = Date.parse("2026-12-26T15:00:00Z");
const player = (id: string, club: string, overall = 80) => ({
  id, name: `P ${id}`, position: "ST", age: 20, overall, potential: 101, value: 1000, club_id: club,
  attributes: { pac: 80, sho: 80, pas: 80, dri: 80, def: 40, phy: 70, finishing: 81 },
});
async function setup() {
  const mock = d1();
  const env = {
    SITE_TOKEN: "tok", DB: mock.DB, GC_BOT_EMAIL: "l@example.test", GC_BOT_PASSWORD: "pw",
    GC_SUPABASE_URL: SUPA, GC_SUPABASE_ANON: "anon", READER_GAP_MS: 0,
  };
  vi.setSystemTime(at);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  const call = internalCall(env);
  await call("/v1/assign", { limit: 1 }); // crée les tables
  const site = (path: string, method = "GET") =>
    worker.fetch(new Request(`https://index.test${path}`, { method, headers: { Authorization: "Bearer tok" } }), env).then((r: Response) => r.json());
  const tick = async (t: number) => {
    vi.setSystemTime(t);
    const jobs: Promise<unknown>[] = [];
    await worker.scheduled({ scheduledTime: t }, env, { waitUntil: (p: Promise<unknown>) => jobs.push(p) });
    await Promise.all(jobs);
  };
  return { env, mock, call, site, tick };
}
const login = () => Response.json({ access_token: "AT", refresh_token: "RT", expires_in: 36000, user: { id: "u" } });
const urlOf = (input: string | URL | Request) => String(input instanceof Request ? input.url : input);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("finds the renamed session cookie and keeps it for the next runs", async () => {
  const names: string[] = [];
  const s = await setup();
  await s.mock.DB.prepare("INSERT INTO site_requests (team_id, player_id, requested_at) VALUES ('c1', NULL, ?1)").bind(at - 1000).run();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = urlOf(input);
    if (url.startsWith(SUPA)) return login();
    const name = (new Headers(init.headers).get("Cookie") || "").split("=")[0];
    names.push(name);
    if (name !== "sb-api-auth-token")
      return url.includes("/api/") ? new Response("{}", { status: 401 }) : new Response(null, { status: 307, headers: { location: "/login?redirectedFrom=x" } });
    if (url.includes("/gamev2/club/")) return new Response(`1:{"players":${JSON.stringify([player("A", "c1")])}}`);
    return Response.json({ page: 1, total: 0, pageSize: 24, players: [] });
  }));
  await s.tick(at);
  expect(names.slice(0, 2)).toEqual(["sb-teffakezggfkrlcdlaox-auth-token", "sb-api-auth-token"]);
  expect((await s.site("/v1/site/club/c1")).players).toHaveLength(1);
  names.length = 0;
  await s.tick(at + 60e3);
  expect(new Set(names)).toEqual(new Set(["sb-api-auth-token"]));
});

it("still rereads the squad from public sheets when the reader cannot log in", async () => {
  const { mock, call, site, tick } = await setup();
  const squad = Array.from({ length: 30 }, (_, i) => player(`K${i}`, "c1", 70));
  await call("/v1/clubs", { clubs: [{ teamId: "c1", fetchedAt: at - 30 * 86400e3, players: squad }] });
  await mock.DB.prepare("INSERT INTO site_requests (team_id, player_id, requested_at) VALUES ('c1', NULL, ?1)").bind(at - 1000).run();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = urlOf(input);
    if (url.includes("/auth/v1/token")) return Response.json({ error_code: "invalid_credentials" }, { status: 400 });
    expect(new Headers(init.headers).get("Cookie")).toBe(null);
    const id = /\/api\/players\/([^/?]+)$/.exec(url)?.[1];
    if (id === "K0") return Response.json({ message: "Player not found" }, { status: 404 }); // libéré
    if (id === "K1") return Response.json(player("K1", "c2")); // vendu
    if (id) return Response.json(player(id, "c1", 85));
    throw new Error("unexpected " + url);
  }));
  await tick(at);
  await tick(at + 60e3);
  const club = await site("/v1/site/club/c1");
  expect(club.fetchedAt).toBeGreaterThan(at);
  expect(club.requestedAt).toBe(null);
  expect(club.players).toHaveLength(28);
  expect(club.players.every((p: { player: { overall: number } }) => p.player.overall === 85)).toBe(true);
});

it("does not read anything while the game asks to slow down", async () => {
  const { mock, tick } = await setup();
  await mock.DB.prepare("INSERT INTO db_meta (k, v) VALUES ('bot:status', ?1)").bind(JSON.stringify({
    error: "le jeu demande de ralentir", pausedUntil: at + 3600e3,
    cfg: [SUPA, "anon", "l@example.test"].map((x) => x.length + ":" + x.slice(-6)).join("|"),
  })).run();
  await mock.DB.prepare("INSERT INTO site_requests (team_id, player_id, requested_at) VALUES ('c1', NULL, ?1)").bind(at - 1000).run();
  const spy = vi.fn(async () => new Response("{}", { status: 500 }));
  vi.stubGlobal("fetch", spy);
  await tick(at);
  expect(spy).not.toHaveBeenCalled();
});

it("never files the visitor's squad under another club", async () => {
  const mine = [player("M1", "mine"), player("M2", "mine")], theirs = [player("T1", "them"), player("T2", "them")];
  const page = `1:{"players":${JSON.stringify(mine)}}\n2:{"players":${JSON.stringify(theirs)}}`;
  expect(clubPlayers(page, "them")!.map((p: { id: string }) => p.id)).toEqual(["T1", "T2"]);
  expect(clubPlayers(`1:{"players":${JSON.stringify(mine)}}`, "them")).toBe(null);
  const { mock, call, site } = await setup();
  // Une ancienne extension l'envoie quand même : reçu, ignoré.
  expect(await call("/v1/clubs", { clubs: [{ teamId: "them", fetchedAt: at, players: mine }] })).toEqual({ accepted: 1, rejected: 0, ignored: 1 });
  // Déjà enregistré avant le correctif : masqué et redemandé.
  await mock.DB.prepare("INSERT INTO site_clubs (team_id, name, name_norm, updated_at) VALUES ('them', 'Eux', 'eux', ?1)").bind(at).run();
  await mock.DB.prepare("INSERT INTO clubs (team_id, fetched_at, updated_at, players) VALUES ('them', ?1, ?1, ?2)").bind(at - 1000, JSON.stringify(mine)).run();
  const club = await site("/v1/site/club/them");
  expect(club).toMatchObject({ fetchedAt: null, players: [] });
  expect(club.requestedAt).toBeGreaterThan(at - 1000);
});

it("accepts the game's new image addresses only", () => {
  const base = "https://api.gamechase.io/storage/v1/object/public/files/";
  expect(gameCrest(base + "club-crests/upload-1.png")).toBe(base + "club-crests/upload-1.png");
  expect(gameCrest("https://evil.example/x.png")).toBe(null);
  expect(gamePortrait(base + "gamechase/player-portraits/217.png")).toContain("217.png");
  expect(gamePortrait("/portraits/xmas/557.png")).toBe("https://gamechase.io/portraits/xmas/557.png");
  expect(gamePortrait("/portraits/../api/x")).toBe(null);
  expect(gamePortrait("//evil.example/x.png")).toBe(null);
});
