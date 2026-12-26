"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshSyncedClub, requestClubUpdate } from "@/app/squad/actions";
import {
  CompanionUnavailableError,
  requestCompanionSquad,
} from "@/lib/companion-sync";

const WAITING: Record<string, string> = {
  login:
    "Le serveur n’arrive plus à se connecter au jeu : il relit les joueurs un par un, ça peut prendre plusieurs minutes.",
  slow: "Le jeu demande de ralentir : la lecture reprendra dans l’heure.",
  blocked: "Le jeu refuse la lecture au serveur pour l’instant.",
};

/** Effectif lu tout de suite par l’extension du manager (son propre club). */
async function syncFromCompanion(teamId: string) {
  const payload = (await requestCompanionSquad(teamId)) as {
    clubSync?: { teamId?: string; fetchedAt?: number };
  } | null;
  const sync = payload?.clubSync;
  if (sync?.teamId !== teamId || typeof sync.fetchedAt !== "number")
    throw new Error("GMC Companion n’a pas confirmé l’envoi de l’effectif.");
  await refreshSyncedClub(teamId, sync.fetchedAt);
}

export default function SquadUpdateButton({
  teamId,
  requestedAt,
  own = false,
  title,
  primary = false,
  children,
}: {
  teamId: string;
  requestedAt: number | null;
  /** Club du compte connecté : l’extension peut lire l’effectif directement. */
  own?: boolean;
  /** Texte de gauche (à qui est ce club). */
  title: React.ReactNode;
  /** Bouton principal de la barre. */
  primary?: boolean;
  /** Autres actions, placées avant le bouton de mise à jour. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [since, setSince] = useState(requestedAt);
  // Demande qui traîne (plus de 2 min) : on peut la relancer, ce qui réveille
  // tout de suite le compte lecteur du serveur.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [since]);
  const [relaunched, setRelaunched] = useState(0);
  const stale =
    Boolean(since) && now - Math.max(since ?? 0, relaunched) > 120_000;
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [waiting, setWaiting] = useState("");
  const [companion, setCompanion] = useState("");
  useEffect(() => {
    if (!since) return;
    const controller = new AbortController();
    const started = Date.now();
    let reading = false,
      skip = 0;
    const timer = setInterval(async () => {
      if (Date.now() - started > 45 * 60_000) {
        clearInterval(timer);
        setSince(null);
        setMessage("L’effectif n’a pas encore été relu. Réessaie plus tard.");
        return;
      }
      if (reading || document.hidden) return;
      // Toutes les 5 s les 2 premières minutes, puis toutes les 20 s.
      if (Date.now() - started > 120_000 && ++skip % 4) return;
      reading = true;
      try {
        const response = await fetch(
          `/api/squad/${encodeURIComponent(teamId)}/status`,
          { cache: "no-store", signal: controller.signal },
        );
        const data = await response.json();
        if (!controller.signal.aborted && response.ok)
          setWaiting(WAITING[data.waiting] ?? "");
        if (
          !controller.signal.aborted &&
          response.ok &&
          typeof data.fetchedAt === "number" &&
          data.fetchedAt >= since
        ) {
          clearInterval(timer);
          setSince(null);
          setCompanion("");
          setMessage("Effectif mis à jour.");
          router.refresh();
        }
      } catch {
        /* Next scheduled check, never a second update request. */
      } finally {
        reading = false;
      }
    }, 5_000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [since, teamId, router]);
  async function ask() {
    if (sending || (since && !stale)) return;
    setSending(true);
    setMessage("");
    setCompanion("");
    if (own) {
      setMessage("Lecture de ton effectif par GMC Companion…");
      try {
        await syncFromCompanion(teamId);
        setSince(null);
        setMessage("Effectif mis à jour par GMC Companion.");
        setSending(false);
        router.refresh();
        return;
      } catch (error) {
        // Pas d’extension ici : le serveur s’en charge. Sinon, on dit pourquoi.
        if (!(error instanceof CompanionUnavailableError))
          setCompanion(
            `GMC Companion : ${error instanceof Error ? error.message : "lecture impossible."}`,
          );
        setMessage("");
      }
    }
    try {
      const result = await requestClubUpdate(teamId);
      if (result.ok) {
        setSince(result.requestedAt);
        setRelaunched(Date.now());
        setNow(Date.now());
        router.refresh();
      } else setMessage(result.error);
    } catch {
      setMessage("Demande impossible pour l’instant. Réessaie plus tard.");
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="action-bar">
      <div className="action-bar-title">{title}</div>
      <small className="action-bar-status" role="status">
        {message ||
          (since && stale
            ? waiting || "Toujours en attente : tu peux relancer la demande."
            : since
              ? "Demande envoyée : l’effectif est relu en priorité (en général dans la minute) et s’affichera ici tout seul."
              : "Relit tout l’effectif du club en priorité, même sans extension.")}
        {companion && <> {companion}</>}
      </small>
      <div className="action-bar-actions">
        {children}
        <button
          className={primary ? "button primary" : "button"}
          disabled={sending || (Boolean(since) && !stale)}
          onClick={() => void ask()}
        >
          {sending
            ? "Demande en cours…"
            : since
              ? stale
                ? "Relancer la mise à jour"
                : "Mise à jour demandée"
              : "Demander la mise à jour de l’effectif"}
        </button>
      </div>
    </div>
  );
}
