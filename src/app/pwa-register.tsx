"use client";

import { useEffect } from "react";

export default function PwaRegister() {
  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem("theme") || "light";
    const sync = () => {
      if (navigator.onLine && location.pathname !== "/login")
        void import("@/lib/sync").then((m) => m.syncNow()).catch(() => {});
    };
    window.addEventListener("online", sync);
    const timer = setInterval(sync, 60000);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      window.removeEventListener("online", sync);
      clearInterval(timer);
    };
  }, []);

  return null;
}
