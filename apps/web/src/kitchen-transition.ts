import { useLayoutEffect, useRef } from "react";
import type { LocalStore } from "@mise/sync";
import { continuous, block, gateKey, grants, stillPublished } from "./access";

const freeze = "mise-kitchen-freeze";
const editing = "mise-kitchen-edit";
const finish =
  "Guarda o cancela las ediciones de todas las pestañas y vuelve a intentarlo.";
export class TransitionBlocked extends Error {}

// Each interactive window holds a reader lock. Queue the writer first. Clean
// windows become inert before relinquishing their lock, then queue behind it.
// A dirty, frozen or unresponsive window prevents the transition.
export function useKitchenLock(dirty: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(dirty);
  const pause = useRef<(own?: boolean) => void>(() => {});
  useLayoutEffect(() => {
    busy.current = dirty;
  }, [dirty]);
  useLayoutEffect(() => {
    const shell = root.current!;
    const dialog = shell.querySelector("dialog")!;
    shell.inert = dialog.inert = true;
    const channel =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel(editing)
        : null;
    let stopped = false;
    function listen() {
      void navigator.locks.request(editing, { mode: "shared" }, async () => {
        if (stopped) return;
        shell.inert = dialog.inert = false;
        await new Promise<void>((release) => {
          pause.current = (own = false) => {
            if (
              !stopped &&
              (busy.current || (!own && dialog.querySelector("[data-editing]")))
            )
              return;
            shell.inert = dialog.inert = true;
            pause.current = () => {};
            release();
            // Wait on the coordinator, not behind a writer that may time out
            // while another tab still holds its shared lock.
            if (!stopped)
              void navigator.locks.request(freeze, { mode: "shared" }, () => {
                if (!stopped) listen();
              });
          };
        });
      });
    }
    if (channel) channel.onmessage = () => pause.current();
    listen();
    return () => {
      stopped = true;
      channel?.close();
      pause.current();
    };
  }, []);
  const exclusive = async (work: () => Promise<void>) => {
    if (busy.current) throw new TransitionBlocked(finish);
    await navigator.locks.request(
      freeze,
      { ifAvailable: true },
      async (coordinator) => {
        if (!coordinator) throw new TransitionBlocked(finish);
        await navigator.locks.request(
          "mise-update",
          { ifAvailable: true },
          async (lock) => {
            if (!lock) throw new TransitionBlocked(finish);
            const timeout = AbortSignal.timeout(1800);
            const pending = navigator.locks.request(
              editing,
              { signal: timeout },
              work,
            );
            if (typeof BroadcastChannel === "function") {
              const peers = new BroadcastChannel(editing);
              peers.postMessage("pause");
              peers.close();
            }
            pause.current(true);
            try {
              await pending;
            } catch (error) {
              if (error === timeout.reason) throw new TransitionBlocked(finish);
              throw error;
            }
          },
        );
      },
    );
  };
  return { root, exclusive };
}

export async function transition(
  db: LocalStore,
  check: () => void,
  rediscover: () => void,
  send: () => Promise<void>,
  report: (error: unknown) => void,
) {
  // Same lock order as loadAccess/prepareOwner. No sync turn inside either lock.
  await navigator.locks.request(
    gateKey,
    { ifAvailable: true },
    async (gate) => {
      if (!gate)
        throw new TransitionBlocked(
          "Se está comprobando tu sesión. Vuelve a intentarlo.",
        );
      await navigator.locks.request(
        db.name,
        { ifAvailable: true },
        async (turn) => {
          if (!turn)
            throw new TransitionBlocked(
              "Espera a que termine la sincronización y vuelve a intentarlo.",
            );
          check();
          if (!(await stillPublished(db.account)))
            throw new TransitionBlocked("Comprueba tu sesión.");
          let marked = false,
            hidden = false;
          try {
            // Serialize with every local mutation. Later writers fail assertActive.
            await db.transaction("rw", db.tables, async () => {
              if (
                (await db.outbox.count()) ||
                (await db.drafts.count()) ||
                (await db.meta.get("review")) !== undefined
              )
                throw new TransitionBlocked(
                  "Hay cambios pendientes o en conflicto. Revisa tus cambios y sincroniza antes de continuar.",
                );
              check();
              block("checking");
              marked = true;
            });
            await grants.access.delete("active");
            if (
              localStorage.getItem(gateKey) !== "checking" ||
              !continuous(db.account) ||
              !navigator.onLine
            )
              return;
            // Unmount before dispatch. A new loadAccess waits for gateKey even
            // after a timeout. Never retry a command with a newly discovered grant.
            hidden = true;
            rediscover();
            try {
              await send();
            } catch (error) {
              report(error);
            }
          } finally {
            if (marked && !hidden) rediscover();
          }
        },
      );
    },
  );
}
