import { Award, CheckCircle2, Clock3, Plus, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../services/api";
import type { ExtendedUserProfile, Skill } from "../types/api";

type Props = {
  userId: string;
  editable?: boolean;
};

export function ExtendedProfileSection({ userId, editable = false }: Props) {
  const [ext, setExt] = useState<ExtendedUserProfile | null>(null);
  const [allSkills, setAllSkills] = useState<Skill[]>([]);
  const [hoursPerWeek, setHoursPerWeek] = useState<number>(10);
  const [newSkillId, setNewSkillId] = useState("");
  const [newSkillLevel, setNewSkillLevel] = useState(3);
  const [message, setMessage] = useState("");

  async function loadExtended() {
    try {
      const res = await api<{ profile: ExtendedUserProfile }>(`/users/${userId}/profile`);
      setExt(res.profile);
      setHoursPerWeek(res.profile.hoursPerWeek);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadExtended();
    if (editable) {
      api<{ skills: Skill[] }>("/skills")
        .then((res) => {
          setAllSkills(res.skills);
          if (res.skills[0]) setNewSkillId(res.skills[0].id);
        })
        .catch(console.error);
    }
  }, [userId, editable]);

  async function saveAvailability() {
    setMessage("");
    await api("/profile/me/smart-skills", {
      method: "PUT",
      body: JSON.stringify({ hoursPerWeek })
    });
    setMessage("Доступность обновлена");
    await loadExtended();
  }

  async function addOrUpdateSkill() {
    if (!newSkillId) return;
    setMessage("");
    await api("/profile/me/smart-skills", {
      method: "PUT",
      body: JSON.stringify({
        skills: [{ skillId: newSkillId, level: newSkillLevel }]
      })
    });
    setMessage("Навык сохранён");
    await loadExtended();
  }

  if (!ext) return null;

  return (
    <section className="stb-ext-profile">
      <div className="stb-ext-header">
        <div>
          <h2><Award size={18} /> Подтверждённые навыки и трек-рекорд</h2>
          <p>
            <Clock3 size={14} /> Доступность: <strong>{ext.hoursPerWeek} ч/нед</strong>
            {" · "}
            Средний Peer Score:{" "}
            <strong>{ext.avgPeerScore ? `${ext.avgPeerScore.toFixed(2)}/5` : "пока нет отзывов"}</strong>
          </p>
        </div>
        {editable && (
          <div className="stb-avail-editor">
            <label>
              <span>Ч/нед:</span>
              <input
                type="number"
                min={1}
                max={60}
                value={hoursPerWeek}
                onChange={(e) => setHoursPerWeek(Number(e.target.value))}
              />
            </label>
            <button type="button" className="secondary compact" onClick={() => void saveAvailability()}>
              <Save size={14} /> Сохранить часы
            </button>
          </div>
        )}
      </div>

      {message && <p className="stb-notice">{message}</p>}

      <div className="stb-ext-grid">
        <div className="stb-ext-card">
          <h3>Навыки ({ext.userSkills.length})</h3>
          {ext.userSkills.length === 0 ? (
            <p className="muted">Навыки пока не добавлены.</p>
          ) : (
            <div className="stb-skill-badges">
              {ext.userSkills.map((sk) => (
                <div key={sk.id} className={`stb-skill-badge ${sk.verified ? "verified" : ""}`}>
                  <div className="stb-skill-badge-top">
                    <strong>{sk.name}</strong>
                    <span>ур. {sk.level}/5</span>
                  </div>
                  {sk.verified ? (
                    <small className="stb-verified-tag">
                      <CheckCircle2 size={13} /> Подтверждён ({sk.evidenceType})
                    </small>
                  ) : (
                    <small className="stb-unverified-tag">Заявлен ({sk.evidenceType})</small>
                  )}
                </div>
              ))}
            </div>
          )}

          {editable && allSkills.length > 0 && (
            <div className="stb-add-skill-row">
              <select value={newSkillId} onChange={(e) => setNewSkillId(e.target.value)}>
                {allSkills.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
              <select
                value={newSkillLevel}
                onChange={(e) => setNewSkillLevel(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <option key={lvl} value={lvl}>
                    Уровень {lvl}/5
                  </option>
                ))}
              </select>
              <button type="button" className="primary compact" onClick={() => void addOrUpdateSkill()}>
                <Plus size={14} /> Добавить/обновить
              </button>
            </div>
          )}
        </div>

        <div className="stb-ext-card">
          <h3>Пройденные проекты ({ext.trackRecord.length})</h3>
          {ext.trackRecord.length === 0 ? (
            <p className="muted">Завершённых проектов пока нет.</p>
          ) : (
            <div className="stb-track-list">
              {ext.trackRecord.map((item) => (
                <div key={item.projectId} className="stb-track-item">
                  <div>
                    <strong>{item.title}</strong>
                    <small>Роль: {item.role}</small>
                  </div>
                  <div className="stb-track-score">
                    {item.avgScore ? `${item.avgScore.toFixed(1)}/5` : "Без оценки"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
