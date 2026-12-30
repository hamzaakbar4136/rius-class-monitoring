import type { AppRole } from "./db";
import { getSupabase } from "./supabase";

export type AppSession = {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  roles: AppRole[];
  building: string;
  department: string;
  teacherCode: string | null;
};

export type AppProfile = AppSession & {
  active: boolean;
  createdAt: string;
};

function requireSupabase() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase is not configured for this deployment.");
  return supabase;
}

function profileFromRow(row: {
  id: string;
  display_name: string;
  email: string;
  role: AppRole;
  extra_roles?: AppRole[];
  building?: string;
  department?: string;
  teacher_code: string | null;
  active: boolean;
  created_at: string;
}): AppProfile {
  return {
    id: row.id,
    name: row.display_name,
    email: row.email,
    role: row.role,
    roles: [row.role, ...(row.extra_roles || [])],
    building: row.building || "",
    department: row.department || "",
    teacherCode: row.teacher_code,
    active: row.active,
    createdAt: row.created_at,
  };
}

export function homePathForRole(role: AppRole) {
  if (role === "admin") return "/admin";
  if (role === "teacher") return "/makeup-request";
  return "/monitor";
}

export async function getAppSession(): Promise<AppSession | null> {
  const supabase = requireSupabase();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) return null;

  const { data: row, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", sessionData.session.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!row || !row.active) {
    await supabase.auth.signOut();
    return null;
  }
  return profileFromRow(row);
}

export async function signIn(email: string, password: string) {
  const supabase = requireSupabase();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;

  const profile = await getAppSession();
  if (!profile) throw new Error("This account is inactive or has no application role.");
  return profile;
}

export async function signOut() {
  const supabase = getSupabase();
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function listAppUsers(): Promise<AppProfile[]> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(profileFromRow);
}

export async function setAppUserActive(id: string, active: boolean) {
  const supabase = requireSupabase();
  const { error } = await supabase.from("profiles").update({ active }).eq("id", id);
  if (error) throw error;
}

export async function createAppUser(
  name: string,
  email: string,
  password: string,
  role: AppRole,
  teacherCode = "",
) {
  const supabase = requireSupabase();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new Error("Sign in as an administrator to create accounts.");

  const response = await fetch("/api/admin/users", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionData.session.access_token}`,
    },
    body: JSON.stringify({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      role,
      teacherCode: teacherCode.trim(),
    }),
  });
  const result = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(result.error || "Could not create user.");
}
