import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { AppRole } from "@/lib/db";

const roles: AppRole[] = ["admin", "monitor", "teacher"];

function isAppRole(value: unknown): value is AppRole {
  return typeof value === "string" && roles.includes(value as AppRole);
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceKey) {
    return NextResponse.json({ error: "Supabase server credentials are not configured." }, { status: 503 });
  }

  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Sign in is required." }, { status: 401 });

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) {
    return NextResponse.json({ error: "Your session is invalid or expired." }, { status: 401 });
  }

  const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: adminProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("role, active")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) return NextResponse.json({ error: profileError.message }, { status: 500 });
  if (adminProfile?.role !== "admin" || !adminProfile.active) {
    return NextResponse.json({ error: "Only active administrators can create accounts." }, { status: 403 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return NextResponse.json({ error: "The request body must be a JSON object." }, { status: 400 });
  }

  const body = parsedBody as { name?: unknown; email?: unknown; password?: unknown; role?: unknown; teacherCode?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role = isAppRole(body.role) ? body.role : null;
  const teacherCode = typeof body.teacherCode === "string" ? body.teacherCode.trim() : "";
  if (!name || !email || password.length < 8 || !role || !roles.includes(role)) {
    return NextResponse.json({ error: "Provide a name, valid email, password of at least 8 characters, and valid role." }, { status: 400 });
  }
  if (role === "teacher" && !teacherCode) {
    return NextResponse.json({ error: "A teacher code is required for teacher accounts." }, { status: 400 });
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createError || !created.user) {
    return NextResponse.json({ error: createError?.message || "Could not create the authentication account." }, { status: 400 });
  }

  const { error: insertError } = await adminClient.from("profiles").insert({
    id: created.user.id,
    display_name: name,
    email,
    role,
    teacher_code: role === "teacher" ? teacherCode : null,
    active: true,
  });
  if (insertError) {
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(created.user.id);
    if (deleteError) {
      return NextResponse.json({ error: `Profile creation failed: ${insertError.message}. Account cleanup failed: ${deleteError.message}` }, { status: 500 });
    }
    return NextResponse.json({ error: insertError.message }, { status: 400 });
  }

  return NextResponse.json({ id: created.user.id }, { status: 201 });
}
