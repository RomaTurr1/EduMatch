import { Award, CheckCircle2, Sparkles, UserPlus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../services/api";
import type {
  CandidateScore,
  PeerReviewTeammate,
  Project,
  TeamVariantsResponse,
  User
} from "../types/api";

type Props = {
  project: Project;
  user: User;
  onProjectUpdated: () => Promise<void>;
  onOpenUserProfile?: (userId: string) => void;
};

type Tab = "matching" | "teams" | "peer-review";

export function SmartTeamBuilderPanel({ project, user, onProjectUpdated, onOpenUserProfile }: Props) {
  const roles = project.roles ?? [];
  const isOwner = project.owner.id === user.id;
  const isMember = project.members.some((m) => m.user.id === user.id);

  const [tab, setTab] = useState<Tab>(project.status === "COMPLETED" ? "peer-review" : "matching");
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id ?? "");
  const [candidates, setCandidates] = useState<CandidateScore[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  const [teamVariants, setTeamVariants] = useState<TeamVariantsResponse | null>(null);
  const [loadingTeams, setLoadingTeams] = useState(false);

  const [peerData, setPeerData] = useState<{
    submittedCount: number;
    expectedCount: number;
    teammates: PeerReviewTeammate[];
  } | null>(null);
  const [reviewDrafts, setReviewDrafts] = useState<
    Record<string, { contribution: number; deadlines: number; communication: number; quality: number; comment: string }>
  >({});

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selectedRoleId && roles.length > 0) {
      setSelectedRoleId(roles[0].id);
    }
  }, [roles, selectedRoleId]);

  async function loadCandidates(roleId: string) {
    if (!roleId) return;
    setLoadingCandidates(true);
    setError("");
    try {
      const res = await api<{ candidates: CandidateScore[] }>(`/roles/${roleId}/candidates`);
      setCandidates(res.candidates);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить кандидатов");
    } finally {
      setLoadingCandidates(false);
    }
  }

  async function loadTeamVariants() {
    setLoadingTeams(true);
    setError("");
    try {
      const res = await api<TeamVariantsResponse>(`/projects/${project.id}/team-variants`);
      setTeamVariants(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось собрать варианты команды");
    } finally {
      setLoadingTeams(false);
    }
  }

  async function loadPeerReviews() {
    setError("");
    try {
      const res = await api<{
        submittedCount: number;
        expectedCount: number;
        teammates: PeerReviewTeammate[];
      }>(`/projects/${project.id}/peer-reviews`);
      setPeerData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить peer review");
    }
  }

  useEffect(() => {
    if (tab === "matching" && selectedRoleId) {
      void loadCandidates(selectedRoleId);
    } else if (tab === "teams") {
      void loadTeamVariants();
    } else if (tab === "peer-review" && project.status === "COMPLETED") {
      void loadPeerReviews();
    }
  }, [tab, selectedRoleId, project.id, project.status]);

  async function handleInviteOrApply(roleId: string, targetUserId?: string) {
    setNotice("");
    setError("");
    try {
      await api(`/roles/${roleId}/invites`, {
        method: "POST",
        body: JSON.stringify(
          isOwner ? { userId: targetUserId, direction: "invite" } : { direction: "apply" }
        )
      });
      setNotice(isOwner ? "Приглашение отправлено!" : "Отклик отправлен!");
      await loadCandidates(roleId);
      await onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка отправки приглашения");
    }
  }

  async function handleAcceptInvite(inviteId: string) {
    setNotice("");
    setError("");
    try {
      await api(`/invites/${inviteId}/accept`, { method: "POST" });
      setNotice("Приглашение/отклик принят, участник добавлен в команду!");
      await loadCandidates(selectedRoleId);
      await onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось принять приглашение");
    }
  }

  async function handleBulkInvite(assignments: Array<{ roleId: string; userId: string }>) {
    setNotice("");
    setError("");
    try {
      const res = await api<{ count: number }>(`/projects/${project.id}/invites/bulk`, {
        method: "POST",
        body: JSON.stringify({ assignments })
      });
      setNotice(`Отправлено приглашений: ${res.count}`);
      await onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить приглашения");
    }
  }

  async function handleCompleteProject() {
    setNotice("");
    setError("");
    try {
      await api(`/projects/${project.id}/complete`, { method: "POST" });
      setNotice("Проект завершён! Теперь участники могут оставить Peer Review.");
      setTab("peer-review");
      await onProjectUpdated();
      await loadPeerReviews();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось завершить проект");
    }
  }

  function getDraft(targetId: string) {
    return (
      reviewDrafts[targetId] ?? {
        contribution: 5,
        deadlines: 5,
        communication: 5,
        quality: 5,
        comment: ""
      }
    );
  }

  function updateDraft(
    targetId: string,
    patch: Partial<{ contribution: number; deadlines: number; communication: number; quality: number; comment: string }>
  ) {
    setReviewDrafts((prev) => ({
      ...prev,
      [targetId]: { ...getDraft(targetId), ...patch }
    }));
  }

  async function handleSubmitReview(targetId: string) {
    setNotice("");
    setError("");
    const draft = getDraft(targetId);
    try {
      const res = await api<{ finalized: boolean }>(`/projects/${project.id}/peer-reviews`, {
        method: "POST",
        body: JSON.stringify({ targetId, ...draft })
      });
      setNotice(
        res.finalized
          ? "Оценка сохранена! Все отзывы собраны — навыки подтверждены и рейтинг обновлён."
          : "Оценка сохранена!"
      );
      await loadPeerReviews();
      await onProjectUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить отзыв");
    }
  }

  if (roles.length === 0 && project.status !== "COMPLETED") {
    return null;
  }

  const selectedRole = roles.find((r) => r.id === selectedRoleId);

  return (
    <section className="stb-panel">
      <div className="stb-header">
        <div>
          <h2><Sparkles size={18} /> Smart Team Builder</h2>
          <p>Умный подбор кандидатов на роли, сборка сбалансированных команд и Peer Review</p>
        </div>
        <div className="stb-tabs">
          {roles.length > 0 && (
            <>
              <button
                type="button"
                className={tab === "matching" ? "primary compact" : "secondary compact"}
                onClick={() => setTab("matching")}
              >
                Подбор на роль
              </button>
              <button
                type="button"
                className={tab === "teams" ? "primary compact" : "secondary compact"}
                onClick={() => setTab("teams")}
              >
                <Users size={15} /> Сборка команды
              </button>
            </>
          )}
          <button
            type="button"
            className={tab === "peer-review" ? "primary compact" : "secondary compact"}
            onClick={() => setTab("peer-review")}
          >
            <Award size={15} /> Peer Review
          </button>
          {isOwner && project.status !== "COMPLETED" && (
            <button type="button" className="secondary compact" onClick={() => void handleCompleteProject()}>
              <CheckCircle2 size={15} /> Завершить проект
            </button>
          )}
        </div>
      </div>

      {notice && <p className="stb-notice">{notice}</p>}
      {error && <p className="error">{error}</p>}

      {tab === "matching" && roles.length > 0 && (
        <div className="stb-section">
          <div className="stb-role-pills">
            {roles.map((r) => {
              const filled = (r.members?.length ?? 0) > 0;
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`stb-role-pill ${r.id === selectedRoleId ? "active" : ""}`}
                  onClick={() => setSelectedRoleId(r.id)}
                >
                  <strong>{r.title}</strong>
                  <span>{r.hoursPerWeek} ч/нед</span>
                  {filled && <em className="stb-filled-badge">Закрыта</em>}
                </button>
              );
            })}
          </div>

          {selectedRole && (
            <div className="stb-req-summary">
              <span>Требования роли «{selectedRole.title}»:</span>
              {selectedRole.requirements.map((req) => (
                <span key={req.id} className="stb-req-chip">
                  {req.skill.name} · ур. {req.minLevel}/5 (вес {req.weight})
                </span>
              ))}
              {!isOwner && !isMember && (
                <button
                  type="button"
                  className="primary compact"
                  onClick={() => void handleInviteOrApply(selectedRole.id)}
                >
                  Откликнуться на роль
                </button>
              )}
            </div>
          )}

          {loadingCandidates ? (
            <p className="muted">Считаем рейтинг кандидатов...</p>
          ) : candidates.length === 0 ? (
            <p className="muted">Подходящих кандидатов (score ≥ 40, &lt; 2 активных проектов) не найдено.</p>
          ) : (
            <div className="stb-candidates-grid">
              {candidates.map((c) => (
                <article key={c.userId} className="stb-candidate-card">
                  <div className="stb-candidate-top">
                    <div>
                      <button
                        type="button"
                        className="stb-user-link"
                        onClick={() => onOpenUserProfile?.(c.userId)}
                        title="Открыть профиль студента"
                      >
                        <strong>{c.realName || c.name}</strong>
                      </button>
                      <small>
                        {c.email ? `${c.email} · ` : `@${c.name} · `}
                        {c.hoursPerWeek} ч/нед · рейтинг{" "}
                        {c.avgPeerScore ? `${c.avgPeerScore.toFixed(1)}/5` : "новичок"}
                      </small>
                    </div>
                    <div className="stb-score-badge">{c.score}%</div>
                  </div>

                  <div className="stb-metrics">
                    <MetricBar label="Навыки (60%)" value={c.parts.sSkills} />
                    <MetricBar label="Время (20%)" value={c.parts.sTime} />
                    <MetricBar label="Надёжность (20%)" value={c.parts.sRel} />
                  </div>

                  <ul className="stb-reasons">
                    {c.reasons.map((reason, idx) => {
                      const cls = reason.startsWith("+")
                        ? "pos"
                        : reason.startsWith("~")
                        ? "neu"
                        : "neg";
                      return (
                        <li key={idx} className={`stb-reason ${cls}`}>
                          {reason}
                        </li>
                      );
                    })}
                  </ul>

                  {isOwner && (
                    <div className="stb-card-actions">
                      {c.inviteStatus === "PENDING" ? (
                        <span className="stb-status-chip">Приглашён / Ожидает</span>
                      ) : c.inviteStatus === "ACCEPTED" ? (
                        <span className="stb-status-chip accepted">В команде</span>
                      ) : (
                        <button
                          type="button"
                          className="primary compact"
                          onClick={() => void handleInviteOrApply(selectedRoleId, c.userId)}
                        >
                          <UserPlus size={14} /> Пригласить
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {isOwner && selectedRole && (selectedRole.invites?.length ?? 0) > 0 && (
            <div className="stb-invites-box">
              <h4>Приглашения и отклики на роль «{selectedRole.title}»</h4>
              <div className="stb-invites-list">
                {selectedRole.invites?.map((inv) => (
                  <div key={inv.id} className="stb-invite-row">
                    <span>
                      {inv.user?.realName || inv.user?.name} ({inv.direction === "apply" ? "отклик" : "приглашение"}) —{" "}
                      <strong>{inv.status}</strong>
                    </span>
                    {inv.direction === "apply" && inv.status === "PENDING" && (
                      <button
                        type="button"
                        className="primary compact"
                        onClick={() => void handleAcceptInvite(inv.id)}
                      >
                        Принять
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "teams" && (
        <div className="stb-section">
          {loadingTeams ? (
            <p className="muted">Подбираем оптимальные составы команды...</p>
          ) : teamVariants?.message ? (
            <div className="stb-warning">{teamVariants.message}</div>
          ) : (
            <div className="stb-variants-grid">
              {teamVariants?.variants.map((variant, index) => (
                <article key={index} className="stb-variant-card">
                  <div className="stb-variant-head">
                    <div>
                      <span className="stb-variant-label">Вариант #{index + 1}</span>
                      <small>avg {variant.avgScore}% · min {variant.minScore}%</small>
                    </div>
                    <div className="stb-score-badge">{variant.teamScore}%</div>
                  </div>
                  <div className="stb-variant-members">
                    {variant.members.map((m) => (
                      <div key={m.roleId} className="stb-variant-member">
                        <span>{m.roleTitle}</span>
                        <button
                          type="button"
                          className="stb-user-link"
                          onClick={() => onOpenUserProfile?.(m.userId)}
                          title="Открыть профиль студента"
                        >
                          <strong>{m.realName || m.name || m.userId}</strong>
                        </button>
                        <em>{m.score}%</em>
                      </div>
                    ))}
                  </div>
                  {isOwner && (
                    <button
                      type="button"
                      className="primary compact"
                      onClick={() =>
                        void handleBulkInvite(
                          variant.members.map((m) => ({ roleId: m.roleId, userId: m.userId }))
                        )
                      }
                    >
                      <UserPlus size={14} /> Пригласить всех
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "peer-review" && (
        <div className="stb-section">
          {project.status !== "COMPLETED" ? (
            <p className="muted">
              Peer Review откроется после завершения проекта (кнопка «Завершить проект» доступна владельцу).
            </p>
          ) : !isMember ? (
            <p className="muted">Только участники команды могут оставлять Peer Review.</p>
          ) : !peerData ? (
            <p className="muted">Загрузка формы Peer Review...</p>
          ) : (
            <>
              <p className="muted">
                Собрано отзывов: <strong>{peerData.submittedCount}</strong> из{" "}
                <strong>{peerData.expectedCount}</strong>. После сбора всех оценок (или через 7 дней) навыки со
                средним баллом за качество ≥ 4 автоматически подтверждаются.
              </p>
              <div className="stb-review-grid">
                {peerData.teammates.map((tm) => {
                  const draft = getDraft(tm.userId);
                  return (
                    <article key={tm.userId} className="stb-review-card">
                      <div className="stb-review-head">
                        <button
                          type="button"
                          className="stb-user-link"
                          onClick={() => onOpenUserProfile?.(tm.userId)}
                          title="Открыть профиль студента"
                        >
                          <strong>{tm.user.realName || tm.user.name}</strong>
                        </button>
                        <span>{tm.role}</span>
                      </div>
                      {tm.alreadyReviewed ? (
                        <p className="stb-notice">✓ Вы уже оценили этого участника</p>
                      ) : (
                        <div className="stb-review-scales">
                          {(
                            [
                              ["contribution", "Вклад"],
                              ["deadlines", "Дедлайны"],
                              ["communication", "Коммуникация"],
                              ["quality", "Качество"]
                            ] as const
                          ).map(([field, label]) => (
                            <label key={field} className="stb-scale-row">
                              <span>{label}: <strong>{draft[field]}/5</strong></span>
                              <input
                                type="range"
                                min={1}
                                max={5}
                                value={draft[field]}
                                onChange={(e) =>
                                  updateDraft(tm.userId, { [field]: Number(e.target.value) })
                                }
                              />
                            </label>
                          ))}
                          <input
                            placeholder="Комментарий (необязательно)"
                            value={draft.comment}
                            onChange={(e) => updateDraft(tm.userId, { comment: e.target.value })}
                          />
                          <button
                            type="button"
                            className="primary compact"
                            onClick={() => void handleSubmitReview(tm.userId)}
                          >
                            Отправить отзыв
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function MetricBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="stb-metric-row">
      <div className="stb-metric-label">
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <div className="stb-metric-track">
        <div className="stb-metric-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
