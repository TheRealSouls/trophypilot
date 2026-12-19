import { installDnsCache } from "./lib/net";

/**
 * Server start-up, Node runtime only:
 * - caches DNS answers, so new connections to PSN skip a slow lookup;
 * - signs in to PSN straight away and keeps the sign-in fresh in the
 *   background, so visitors never wait for a token exchange;
 * - loads the first games list pages into the cache;
 * - syncs members' trophies weekly by itself (src/lib/psn/auto-sync.ts), so it doesn't hang on an outside scheduler.
 */
if (process.env.NEXT_PHASE !== "phase-production-build") {
  installDnsCache();

  setTimeout(() => {
    import("./lib/games-list")
      .then((m) => m.warmGamesList())
      .then(() => import("./lib/leaderboard"))
      .then((m) => m.warmBoards())
      .catch((err) => console.error("[startup] games list warm-up failed", err));
  }, 5_000);

  if (process.env.PSN_NPSSO?.trim()) {
    setTimeout(() => {
      import("./lib/psn/real")
        .then((m) => {
          void m.keepPsnSignedIn();
          setInterval(() => void m.keepPsnSignedIn(), 5 * 60_000).unref();
        })
        .catch((err) => console.error("[startup] PSN sign-in warm-up failed", err));
    }, 2_000);

    // A minute after start-up (once the sign-in is ready), then every 15 minutes.
    setTimeout(() => {
      import("./lib/psn/auto-sync")
        .then((m) => {
          const run = () => void m.runAutoSync().catch((err) => console.error("[auto-sync] failed", err));
          run();
          setInterval(run, m.AUTO_SYNC_EVERY_MS).unref();
        })
        .catch((err) => console.error("[startup] auto-sync failed to start", err));
    }, 60_000);
  }
}
