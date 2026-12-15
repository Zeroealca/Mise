import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";

test("Spanish entry page loads compiled JS and CSS from local assets", async () => {
  const entry = new URL("../dist/index.html", import.meta.url);
  const html = await readFile(entry, "utf8");
  assert.match(html, /<html lang="es">/);
  assert.match(html, /<div id="root">/);
  for (const extension of ["js", "css"]) {
    const path = html.match(
      new RegExp('(?:src|href)="(/assets/[^"]+[.]' + extension + ')"'),
    )?.[1];
    assert.ok(path);
    assert.ok((await stat(new URL("." + path, entry))).size > 0);
  }
});
