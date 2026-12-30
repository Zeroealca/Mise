import { useState } from "react";
import { normalizeName } from "@mise/validation";
export function MultiPicker({
  items,
  kind,
  selected,
  change,
}: {
  kind: "acompañamientos" | "ingredientes";
  items: { id: string; name: string }[];
  selected: string[];
  change: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const options = items
    .filter((s) => normalizeName(s.name).includes(normalizeName(search)))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  const remove = (id: string) => change(selected.filter((i) => i !== id));
  return (
    <div className="multi-picker">
      {items.length > 0 && (
        <details
          onToggle={(e) => {
            if (!e.currentTarget.open) setSearch("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary")?.focus();
            }
          }}
        >
          <summary>
            {selected.length
              ? "Cambiar selección (" + selected.length + ")"
              : "Seleccionar " + kind}
          </summary>
          <input
            type="search"
            aria-label={"Buscar " + kind}
            placeholder={"Buscar " + kind}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
          <div role="group" aria-label={kind + " disponibles"}>
            {options.map(({ id, name }) => {
              const active = selected.includes(id);
              return (
                <button
                  type="button"
                  className="secondary"
                  key={id}
                  aria-pressed={active}
                  onClick={() =>
                    active ? remove(id) : change([...selected, id])
                  }
                >
                  {name}
                  <span aria-hidden="true">{active ? "✓" : "+"}</span>
                </button>
              );
            })}
            {!options.length && <small role="status">Sin coincidencias</small>}
          </div>
        </details>
      )}
      {selected.length > 0 && (
        <div className="suggestions">
          {selected.map((id) => {
            const name =
              items.find((s) => s.id === id)?.name ??
              (kind === "ingredientes" ? "Ingrediente" : "Acompañamiento") +
                " no disponible · " +
                id.slice(-8);
            return (
              <button
                key={id}
                type="button"
                className="secondary"
                aria-label={
                  (kind === "ingredientes" ? "Quitar " : "Desvincular ") + name
                }
                onClick={() => remove(id)}
              >
                {name} ×
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
