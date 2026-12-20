// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

// Runs before first paint so the saved theme and sidebar layout never flash.
(() => {
  const root = document.documentElement;
  root.dataset.theme = localStorage.getItem("rp150-theme") === "light" ? "light" : "dark";
  const width = Number(localStorage.getItem("rp150-sidebar-width"));
  if (width > 0) root.style.setProperty("--sidebar-width", `${width}px`);
  if (localStorage.getItem("rp150-sidebar-collapsed") === "true") root.dataset.sidebar = "collapsed";
})();
