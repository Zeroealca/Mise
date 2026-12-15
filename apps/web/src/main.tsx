import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router";
import "./styles.css";

function Welcome() {
  return (
    <main className="grid min-h-dvh place-content-center bg-orange-50 p-6 text-center text-stone-900 dark:bg-stone-950 dark:text-orange-50">
      <svg
        aria-hidden="true"
        className="mx-auto mb-5 size-16 text-orange-700 dark:text-orange-400"
        viewBox="0 0 64 64"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 32h52c-2 15-12 23-26 23S8 47 6 32ZM21 56h22M20 24c-7-7 6-10 0-17m12 17c-7-7 6-10 0-17m12 17c-7-7 6-10 0-17" />
      </svg>
      <h1 className="font-serif text-7xl tracking-tight sm:text-8xl">Mise</h1>
      <p className="mt-3 text-lg">Todo en su lugar</p>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Welcome />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
