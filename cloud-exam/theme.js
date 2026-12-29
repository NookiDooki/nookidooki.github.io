// The light and dark switch. It follows the visitor's system until they choose.
// Loaded before the page is drawn, so a dark page never flashes white first.
(() => {
  const KEY = "practice-theme";
  const system = matchMedia("(prefers-color-scheme: dark)");
  let chosen = null;
  try { chosen = localStorage.getItem(KEY); } catch { /* no storage: follow the system */ }

  const current = () => chosen ?? (system.matches ? "dark" : "light");
  function apply() {
    document.documentElement.dataset.theme = current();
    const button = document.getElementById("theme");
    if (button) {
      const label = current() === "dark" ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", label);
      button.title = label;
    }
  }

  apply();
  system.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    apply();
    document.getElementById("theme").addEventListener("click", () => {
      chosen = current() === "dark" ? "light" : "dark";
      try { localStorage.setItem(KEY, chosen); } catch { /* lasts until the page closes */ }
      apply();
    });
  });
})();
