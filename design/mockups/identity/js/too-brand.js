// Danaco Too — zachowania makiet: przełączanie motywu, przełączniki-węzły, wybór opcji, wiązanie decyzji.
(function () {
  const b = document.body;
  const q = new URLSearchParams(location.search).get("motyw");
  if (q === "jasny" || q === "ciemny") b.dataset.motyw = q;
  document.querySelectorAll("[data-przelacz-motyw]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    b.dataset.motyw = b.dataset.motyw === "ciemny" ? "jasny" : "ciemny";
  }));
  document.querySelectorAll(".przelacznik").forEach((p) => p.addEventListener("click", () => {
    p.setAttribute("aria-checked", p.getAttribute("aria-checked") === "true" ? "false" : "true");
    const opis = p.closest("[data-uprawnienie]")?.querySelector(".tryb");
    if (opis) opis.textContent = p.getAttribute("aria-checked") === "true" ? "zrobi samo i powie" : "najpierw zapyta";
  }));
  document.querySelectorAll(".wybor").forEach((w) => w.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    w.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === t ? "true" : "false"));
  }));
  document.querySelectorAll(".opcja").forEach((o) => o.addEventListener("click", () => {
    o.parentElement.querySelectorAll(".opcja").forEach((x) => x.classList.toggle("wybrana", x === o));
  }));
  document.querySelectorAll("[data-zwiaz]").forEach((btn) => btn.addEventListener("click", () => {
    const karta = btn.closest(".luzny"); if (!karta) return;
    karta.classList.add("zwiazana");
    btn.textContent = "Zawiązane";
  }));
})();
