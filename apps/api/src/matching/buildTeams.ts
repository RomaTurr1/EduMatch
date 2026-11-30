export interface RoleCandidate {
  userId: string;
  score: number;
  reasons?: string[];
  name?: string;
  realName?: string | null;
}

export interface RoleWithCandidates {
  roleId: string;
  roleTitle: string;
  candidates: RoleCandidate[];
}

export interface TeamMemberPick extends RoleCandidate {
  roleId: string;
  roleTitle: string;
}

export interface TeamVariant {
  teamScore: number;
  avgScore: number;
  minScore: number;
  members: TeamMemberPick[];
}

export interface BuildTeamsResult {
  variants: TeamVariant[];
  unclosedRoles: string[];
  message: string | null;
}

/**
 * Generates up to `variantsCount` best non-overlapping team combinations
 * from top-N candidates per role using `0.7 * avg + 0.3 * min`.
 */
export function buildTeams(
  rolesWithCandidates: RoleWithCandidates[],
  topN = 4,
  variantsCount = 3
): BuildTeamsResult {
  if (rolesWithCandidates.length === 0) {
    return {
      variants: [],
      unclosedRoles: [],
      message: "В проекте нет ролей для подбора"
    };
  }

  const unclosedRoles = rolesWithCandidates
    .filter((r) => r.candidates.length === 0)
    .map((r) => `Роль ${r.roleTitle} не закрыта`);

  if (unclosedRoles.length > 0) {
    return {
      variants: [],
      unclosedRoles,
      message: unclosedRoles.join("; ")
    };
  }

  const pools = rolesWithCandidates.map((r) => ({
    roleId: r.roleId,
    roleTitle: r.roleTitle,
    candidates: [...r.candidates].sort((a, b) => b.score - a.score).slice(0, topN)
  }));

  const results: TeamVariant[] = [];

  function walk(index: number, picked: TeamMemberPick[], used: Set<string>) {
    if (index === pools.length) {
      const scores = picked.map((p) => p.score);
      const avg = scores.reduce((sum, x) => sum + x, 0) / scores.length;
      const min = Math.min(...scores);
      const teamScore = Math.round(0.7 * avg + 0.3 * min);
      results.push({
        teamScore,
        avgScore: Math.round(avg),
        minScore: min,
        members: [...picked]
      });
      return;
    }

    const pool = pools[index];
    for (const candidate of pool.candidates) {
      if (used.has(candidate.userId)) continue;
      used.add(candidate.userId);
      picked.push({
        roleId: pool.roleId,
        roleTitle: pool.roleTitle,
        ...candidate
      });
      walk(index + 1, picked, used);
      picked.pop();
      used.delete(candidate.userId);
    }
  }

  walk(0, [], new Set());

  if (results.length === 0) {
    return {
      variants: [],
      unclosedRoles: [],
      message: "Не удалось собрать команду без повторения одного студента на нескольких ролях"
    };
  }

  return {
    variants: results.sort((a, b) => b.teamScore - a.teamScore).slice(0, variantsCount),
    unclosedRoles: [],
    message: null
  };
}
