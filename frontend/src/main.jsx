import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App.jsx";

const navigationType =
  performance.getEntriesByType("navigation")[0]?.type;
if (
  window.location.pathname === "/dashboard" &&
  !window.location.hash &&
  navigationType !== "back_forward"
) {
  window.addEventListener(
    "pageshow",
    () => {
      window.scrollTo({ top: 0, behavior: "instant" });
    },
    { once: true }
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.error("AIGuard service worker registration failed:", error);
    });
  });
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
