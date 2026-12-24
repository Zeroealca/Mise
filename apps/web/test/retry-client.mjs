import { Engine, LocalStore } from "@mise/sync";
import { request } from "../src/session.ts";

window.start = async (account) => {
  const db = new LocalStore(account);
  await db.meta.put("initial", "cursor");
  window.states = [];
  const engine = new Engine(db, request, async () => {});
  window.direct = () => engine.run();
  window.turnLock = db.name;
  window.control = engine.start((state) => window.states.push(state));
  window.control.setShopping(true);
};
