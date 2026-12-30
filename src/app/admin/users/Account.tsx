import { useState } from "react";
import { type AppProfile } from "@/lib/auth";
import { requireSupabase } from "@/lib/cloud";
export default function Account({
  directory,
  user,
  refresh,
  self,
}: {
  directory: { code: string; name: string; assigned?: string }[];
  user: AppProfile;
  refresh: () => Promise<void>;
  self: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(form: HTMLFormElement, action: string) {
    const fields = new FormData(form);
    if (
      action === "delete" &&
      !confirm("Permanently delete " + user.email + "? Accounts with makeup history must be deactivated instead.")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const db = requireSupabase();
      if (action === "edit") {
        const roles = fields.getAll("roles").map(String);
        const role = roles.includes("admin") ? "admin" : roles.includes("monitor") ? "monitor" : roles[0];
        const code = String(fields.get("code") || "").trim();
        const name = String(fields.get("name")).trim();
        if (!role || !name || (roles.includes("teacher") && !code))
          throw Error("Select a role, enter a name and select a timetable teacher.");
        const { error } = await db
          .from("profiles")
          .update({
            display_name: name,
            role,
            extra_roles: roles.filter((r) => r !== role),
            teacher_code: roles.includes("teacher") ? code : null,
            department: fields.get("department"),
            building: fields.get("building"),
          })
          .eq("id", user.id)
          .select("id")
          .single();
        if (error) throw Error(error.message);
      } else {
        const token = (await db.auth.getSession()).data.session?.access_token;
        const res = await fetch("/api/admin/users", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            id: user.id,
            password: action === "reset" ? fields.get("password") : undefined,
          }),
        });
        if (!res.ok) throw Error((await res.json()).error);
      }
      await refresh();
      setError(action === "reset" ? "Password changed." : "Roles and profile updated.");
      const field = form.elements.namedItem("password") as HTMLInputElement;
      if (field) field.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "Account update failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account">
      <button
        className="primary role-toggle"
        type="button"
        aria-expanded={editing}
        onClick={() => {
          setEditing(!editing);
          setError("");
        }}
      >
        {editing ? "Close editor" : "Edit roles"}
      </button>
      {editing && (
        <form
          className="create-user-card"
          onSubmit={(e) => {
            e.preventDefault();
            void save(e.currentTarget, "edit");
          }}
        >
          <label>
            Name
            <input required name="name" defaultValue={user.name} />
          </label>
          <div className="tools">
            {["admin", "teacher", "monitor"].map((r) => (
              <label key={r}>
                <input
                  type="checkbox"
                  name="roles"
                  value={r}
                  disabled={self && r === "admin"}
                  defaultChecked={user.roles.some((role) => role === r)}
                />
                {r}
              </label>
            ))}
          </div>
          {self && <input type="hidden" name="roles" value="admin" />}
          <label>
            Timetable teacher
            <select name="code" defaultValue={user.teacherCode || ""}>
              <option value="">Choose for teacher access</option>
              {user.teacherCode && !directory.some((t) => t.code === user.teacherCode) && (
                <option value={user.teacherCode}>{user.teacherCode} (current)</option>
              )}
              {directory.map((t) => (
                <option key={t.code} value={t.code} disabled={!!t.assigned && t.assigned !== user.id}>
                  {t.name} · {t.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Assigned building
            <input name="building" placeholder="B" defaultValue={user.building} />
          </label>
          <label>
            Assigned department
            <input name="department" placeholder="Computing" defaultValue={user.department} />
          </label>
          <small>Assignments set the monitor’s default filters. Leave blank for all locations.</small>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Saving…" : "Update roles and profile"}
          </button>
          <span role="status">{error}</span>
          {!self && (
            <>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
              </label>
              <button disabled={busy} type="button" onClick={(e) => void save(e.currentTarget.form!, "reset")}>
                Reset password
              </button>
              <button
                disabled={busy}
                className="danger"
                type="button"
                onClick={(e) => void save(e.currentTarget.form!, "delete")}
              >
                Delete account
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
}
