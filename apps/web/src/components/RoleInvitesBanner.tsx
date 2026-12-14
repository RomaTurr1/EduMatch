import { Check, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../services/api";
import type { RoleInvite } from "../types/api";

type Props = {
  onAccepted?: (projectId: string) => void;
};

export function RoleInvitesBanner({ onAccepted }: Props) {
  const [invites, setInvites] = useState<RoleInvite[]>([]);

  async function loadInvites() {
    try {
      const res = await api<{ invites: RoleInvite[] }>("/invites/my");
      setInvites(res.invites);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadInvites();
  }, []);

  if (invites.length === 0) return null;

  async function accept(invite: RoleInvite) {
    await api(`/invites/${invite.id}/accept`, { method: "POST" });
    await loadInvites();
    if (invite.role?.project?.id) {
      onAccepted?.(invite.role.project.id);
    }
  }

  async function decline(invite: RoleInvite) {
    await api(`/invites/${invite.id}/decline`, { method: "POST" });
    await loadInvites();
  }

  return (
    <section className="stb-invites-banner">
      <div className="stb-invites-banner-title">
        <Sparkles size={16} />
        <strong>Приглашения на роли в проектах ({invites.length})</strong>
      </div>
      <div className="stb-invites-banner-list">
        {invites.map((inv) => (
          <div key={inv.id} className="stb-invites-banner-item">
            <span>
              Проект <strong>{inv.role?.project?.title}</strong> — роль{" "}
              <strong>{inv.role?.title}</strong> ({inv.role?.hoursPerWeek} ч/нед)
            </span>
            <div style={{ display: "flex", gap: "0.4rem" }}>
              <button type="button" className="primary compact" onClick={() => void accept(inv)}>
                <Check size={14} /> Принять
              </button>
              <button type="button" className="secondary compact" onClick={() => void decline(inv)}>
                <X size={14} /> Отклонить
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
