import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";

const options = { skip: !process.env.TEST_DATABASE_URL, timeout: 60000 };
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first();
const click = (p, name) => button(p, name).click();
const see = (p, name) => p.getByText(name, { exact: true }).first().waitFor();
const field = (p, name) => p.getByLabel(name, { exact: true }).first();
const amount = (p) => field(p, "Total comprado g");
const print = (p) => click(p, "Imprimir o guardar PDF");
async function openList(p) {
  await click(p, "Planes");
  await click(p, "Menú privado");
  await click(p, "Lista de compras y PDF");
  await p
    .getByRole("combobox", { name: "Alcance" })
    .selectOption({ label: "Día" });
  await p.getByText("Opciones de Pollo", { exact: true }).click();
  await amount(p).waitFor();
}
async function setup(t, port, staticMiddleware) {
  const env = await fixture(t, port, undefined, undefined, staticMiddleware);
  const { url, c } = env;
  const p = await c.newPage();
  await p.goto(url);
  await p.getByRole("button", { name: "Recetas", exact: true }).click();
  await see(p, "Sincronizado");
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await click(p, "Nueva receta");
  await field(p, "Nombre de la receta").fill("Pollo al horno");
  await field(p, "Desayuno").check();
  await field(p, "Buscar o crear ingrediente").fill("Pollo");
  await click(p, "Crear y añadir «Pollo»");
  await field(p, "Cantidad").fill("800");
  await field(p, "Buscar o crear ingrediente").fill("Sal");
  await click(p, "Crear y añadir «Sal»");
  await p
    .getByRole("combobox", { name: "Unidad" })
    .nth(1)
    .selectOption("taste");
  await field(p, "Paso 1").fill("Paso privado");
  await click(p, "Guardar receta");
  await see(p, "Pollo al horno");
  await see(p, "Sincronizado");
  await click(p, "Planes");
  await click(p, "Nuevo plan");
  await field(p, "Nombre del plan (opcional)").fill("Menú privado");
  await field(p, "Almuerzo (0)").uncheck();
  await field(p, "Merienda (0)").uncheck();
  await p
    .getByRole("combobox", { name: "Repetición" })
    .selectOption("ALLOW_REPEAT");
  await click(p, "Generar plan");
  await click(p, "Lista de compras y PDF");
  await see(p, "Sincronizado");
  await p
    .getByRole("combobox", { name: "Alcance" })
    .selectOption({ label: "Día" });
  await p.getByText("Opciones de Pollo", { exact: true }).click();
  await p.getByText(/Pendiente 800 g/).waitFor();
  return { ...env, p };
}
async function observe(p) {
  await p.evaluate(() => {
    window.leaks = [];
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.leaks.push("blob");
      return create(blob);
    };
    const open = window.open.bind(window);
    window.open = (...args) => {
      window.leaks.push("popup");
      return open(...args);
    };
    window.printCount = 0;
    window.print = () => {
      window.printCount++;
    };
    new MutationObserver((records) => {
      if (
        /Iniciar sesión|Hola, Bea|Otra cocina|Acceso local bloqueado|Sesión que requiere|sesión venció/i.test(
          document.body.innerText,
        )
      ) {
        if (
          document.querySelector("#print-plan,iframe") ||
          document.body.textContent.includes("Paso privado") ||
          records.some((r) =>
            [...r.addedNodes].some((n) =>
              n.textContent?.includes("Paso privado"),
            ),
          )
        )
          window.leaks.push("documento");
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}
async function assertClean(p) {
  assert.deepEqual(
    await p.evaluate(() => [
      window.leaks,
      document.querySelectorAll("#print-plan,iframe").length,
      document.body.textContent.includes("Paso privado"),
    ]),
    [[], 0, false],
  );
}
async function documentReady(p) {
  await print(p);
  await p.locator("#print-plan").waitFor({ state: "attached" });
  assert.equal(await p.locator("#print-plan").count(), 1);
}
export {
  options,
  setup,
  amount,
  openList,
  observe,
  documentReady,
  click,
  field,
  see,
  assertClean,
  print,
  button,
};
