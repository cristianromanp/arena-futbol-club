import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Para que el panel abra aunque se vaya el internet
if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// Si se publica una versión nueva, aparece un aviso para actualizar con un toque
(function revisarVersion() {
  const actual = [...document.scripts].map((s) => s.src).find((s) => /\/assets\/index-.*\.js/.test(s));
  if (!actual) return;
  const nombre = (u) => (u.match(/index-[^/"']+\.js/) || [])[0];
  const revisar = async () => {
    try {
      const html = await (await fetch("/index.html?v=" + Date.now(), { cache: "no-store" })).text();
      const nueva = nombre(html);
      if (nueva && nueva !== nombre(actual) && !document.getElementById("aviso-version")) {
        const b = document.createElement("button");
        b.id = "aviso-version";
        b.textContent = "🔄 Hay una versión nueva del sistema. Toque aquí para actualizar";
        b.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;background:#16a34a;color:#fff;border:0;border-radius:12px;padding:14px 20px;font-size:17px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,.3)";
        b.onclick = () => location.reload();
        document.body.appendChild(b);
      }
    } catch { /* sin internet: se revisa después */ }
  };
  setInterval(revisar, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });
})();
