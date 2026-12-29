"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CalendarDays, CalendarCheck, FileSpreadsheet, Users, LogOut, GraduationCap } from "lucide-react";
import { signOut } from "@/lib/auth";

const pages = [
  ["/admin/timetable", "Timetable", CalendarDays],
  ["/makeups", "Makeup approvals", CalendarCheck],
  ["/admin/users", "Users", Users],
  ["/excel", "Excel export", FileSpreadsheet],
] as const;

export default function PageHeader({ title, portal = "Administration", children }: {
  title: string; portal?: string; children?: ReactNode;
}) {
  const path = usePathname();
  const [leaving, setLeaving] = useState(false);
  async function logout() {
    setLeaving(true);
    try {
      await signOut();
      window.location.replace("/login");
    } catch (error) {
      setLeaving(false);
      alert(error instanceof Error ? error.message : "Could not sign out.");
    }
  }
  return <header className="page-head">
    <div className="app-bar">
      <strong><GraduationCap size={24} /> RIUS</strong>
      {portal === "Administration" && <nav aria-label="Administration">
        {pages.map(([href, label, Icon]) => <a key={href} href={href} aria-current={path === href ? "page" : undefined}>
          <Icon size={17} />{label}
        </a>)}
      </nav>}
      <button type="button" disabled={leaving} onClick={logout}><LogOut size={16} />{leaving ? "Signing out…" : "Sign out"}</button>
    </div>
    <div className="page-title">
      <div><p className="eyebrow">{portal}</p><h1>{title}</h1></div>
      {children}
    </div>
  </header>;
}
