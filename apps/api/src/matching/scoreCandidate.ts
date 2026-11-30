export const MATCHING_WEIGHTS = {
  skills: 0.6,
  time: 0.2,
  reliability: 0.2
} as const;

export const UNVERIFIED_FACTOR = 0.6;
export const NEWBIE_RELIABILITY = 0.6;
export const MIN_ELIGIBLE_SCORE = 40;
export const MAX_ACTIVE_PROJECTS = 2;

export interface RoleRequirementInput {
  skillId: string;
  skillName: string;
  minLevel: number;
  weight: number;
}

export interface RoleInput {
  id?: string;
  title?: string;
  hoursPerWeek: number;
  requirements: RoleRequirementInput[];
}

export interface CandidateSkillInput {
  skillId: string;
  level: number;
  verified: boolean;
}

export interface CandidateInput {
  id: string;
  email?: string;
  name?: string;
  realName?: string | null;
  hoursPerWeek: number;
  avgPeerScore?: number | null;
  activeProjectsCount?: number;
  skills: CandidateSkillInput[];
}

export interface ScoreParts {
  sSkills: number;
  sTime: number;
  sRel: number;
}

export interface CandidateScoreResult {
  userId: string;
  score: number;
  parts: ScoreParts;
  reasons: string[];
  eligible: boolean;
}

/**
 * Scores a student candidate against a project role using weighted skills,
 * weekly availability, and peer review reliability.
 */
export function scoreCandidate(role: RoleInput, user: CandidateInput): CandidateScoreResult {
  const reasons: string[] = [];
  let weighted = 0;
  let totalWeight = 0;

  for (const req of role.requirements) {
    const userSkill = user.skills.find((s) => s.skillId === req.skillId);
    totalWeight += req.weight;

    if (!userSkill) {
      reasons.push(`− нет навыка ${req.skillName}`);
      continue;
    }

    const levelFit = req.minLevel > 0 ? Math.min(userSkill.level / req.minLevel, 1) : 1;
    const factor = userSkill.verified ? 1 : UNVERIFIED_FACTOR;
    weighted += req.weight * levelFit * factor;

    if (levelFit >= 1 && userSkill.verified) {
      reasons.push(`+ ${req.skillName} ${userSkill.level}/5, подтверждён`);
    } else if (levelFit >= 1) {
      reasons.push(`~ ${req.skillName} ${userSkill.level}/5, не подтверждён`);
    } else {
      reasons.push(`− ${req.skillName}: ${userSkill.level} из нужных ${req.minLevel}`);
    }
  }

  const sSkills = totalWeight > 0 ? weighted / totalWeight : 1;
  const sTime = role.hoursPerWeek > 0 ? Math.min(user.hoursPerWeek / role.hoursPerWeek, 1) : 1;

  if (sTime < 1) {
    reasons.push(`− готов ${user.hoursPerWeek} ч/нед из ${role.hoursPerWeek}`);
  } else {
    reasons.push(`+ время ${user.hoursPerWeek} ч/нед (нужно ${role.hoursPerWeek})`);
  }

  const sRel = user.avgPeerScore && user.avgPeerScore > 0 ? user.avgPeerScore / 5 : NEWBIE_RELIABILITY;
  reasons.push(
    user.avgPeerScore && user.avgPeerScore > 0
      ? `+ надёжность ${user.avgPeerScore.toFixed(1)}/5`
      : "~ пока нет отзывов"
  );

  const rawScore =
    MATCHING_WEIGHTS.skills * sSkills +
    MATCHING_WEIGHTS.time * sTime +
    MATCHING_WEIGHTS.reliability * sRel;
  const score = Math.round(rawScore * 100);

  const activeProjects = user.activeProjectsCount ?? 0;
  if (activeProjects >= MAX_ACTIVE_PROJECTS) {
    reasons.push(`− уже в ${activeProjects} активных проектах`);
  }

  const eligible = score >= MIN_ELIGIBLE_SCORE && activeProjects < MAX_ACTIVE_PROJECTS;

  return {
    userId: user.id,
    score,
    parts: {
      sSkills: Number(sSkills.toFixed(3)),
      sTime: Number(sTime.toFixed(3)),
      sRel: Number(sRel.toFixed(3))
    },
    reasons,
    eligible
  };
}

/**
 * Scores and filters eligible candidates for a role, sorted by score descending.
 */
export function rankCandidatesForRole(
  role: RoleInput,
  users: CandidateInput[]
): Array<CandidateScoreResult & { user: CandidateInput }> {
  return users
    .map((user) => ({ ...scoreCandidate(role, user), user }))
    .filter((item) => item.eligible)
    .sort((a, b) => b.score - a.score);
}
