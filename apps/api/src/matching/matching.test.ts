import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scoreCandidate, rankCandidatesForRole, type RoleInput, type CandidateInput } from "./scoreCandidate.js";
import { buildTeams } from "./buildTeams.js";

describe("scoreCandidate", () => {
  const role: RoleInput = {
    id: "role-fe",
    title: "Frontend",
    hoursPerWeek: 12,
    requirements: [
      { skillId: "react", skillName: "React", minLevel: 4, weight: 3 },
      { skillId: "ts", skillName: "TypeScript", minLevel: 3, weight: 2 }
    ]
  };

  it("gives higher score to verified skills than identical unverified skills", () => {
    const verifiedUser: CandidateInput = {
      id: "u1",
      hoursPerWeek: 12,
      avgPeerScore: 4.5,
      skills: [
        { skillId: "react", level: 4, verified: true },
        { skillId: "ts", level: 3, verified: true }
      ]
    };

    const unverifiedUser: CandidateInput = {
      ...verifiedUser,
      id: "u2",
      skills: [
        { skillId: "react", level: 4, verified: false },
        { skillId: "ts", level: 3, verified: false }
      ]
    };

    const resVerified = scoreCandidate(role, verifiedUser);
    const resUnverified = scoreCandidate(role, unverifiedUser);

    assert.ok(resVerified.score > resUnverified.score);
    assert.equal(resVerified.parts.sSkills, 1);
    assert.equal(resUnverified.parts.sSkills, 0.6);
    assert.ok(resVerified.reasons.some((r) => r.startsWith("+ React") && r.includes("подтверждён")));
    assert.ok(resUnverified.reasons.some((r) => r.startsWith("~ React") && r.includes("не подтверждён")));
  });

  it("applies newbie reliability 0.6 and penalizes insufficient hours", () => {
    const newbie: CandidateInput = {
      id: "u3",
      hoursPerWeek: 6,
      avgPeerScore: null,
      skills: [
        { skillId: "react", level: 4, verified: true },
        { skillId: "ts", level: 3, verified: true }
      ]
    };

    const result = scoreCandidate(role, newbie);
    assert.equal(result.parts.sRel, 0.6);
    assert.equal(result.parts.sTime, 0.5);
    assert.equal(result.score, Math.round((0.6 * 1 + 0.2 * 0.5 + 0.2 * 0.6) * 100));
    assert.ok(result.reasons.includes("~ пока нет отзывов"));
    assert.ok(result.reasons.some((r) => r.startsWith("− готов 6 ч/нед из 12")));
  });

  it("marks candidates with score < 40 or 2+ active projects as ineligible", () => {
    const lowSkillUser: CandidateInput = {
      id: "u4",
      hoursPerWeek: 2,
      avgPeerScore: null,
      skills: []
    };

    const busyUser: CandidateInput = {
      id: "u5",
      hoursPerWeek: 20,
      avgPeerScore: 5,
      activeProjectsCount: 2,
      skills: [
        { skillId: "react", level: 5, verified: true },
        { skillId: "ts", level: 5, verified: true }
      ]
    };

    const lowRes = scoreCandidate(role, lowSkillUser);
    const busyRes = scoreCandidate(role, busyUser);

    assert.ok(lowRes.score < 40);
    assert.equal(lowRes.eligible, false);
    assert.equal(busyRes.score, 100);
    assert.equal(busyRes.eligible, false);

    const ranked = rankCandidatesForRole(role, [lowSkillUser, busyUser]);
    assert.equal(ranked.length, 0);
  });
});

describe("buildTeams", () => {
  it("builds up to 3 non-overlapping team variants sorted by teamScore", () => {
    const result = buildTeams([
      {
        roleId: "r1",
        roleTitle: "Frontend",
        candidates: [
          { userId: "u1", score: 95 },
          { userId: "u2", score: 85 },
          { userId: "u3", score: 75 }
        ]
      },
      {
        roleId: "r2",
        roleTitle: "Backend",
        candidates: [
          { userId: "u1", score: 92 },
          { userId: "u4", score: 88 },
          { userId: "u5", score: 80 }
        ]
      }
    ]);

    assert.equal(result.message, null);
    assert.equal(result.variants.length, 3);

    for (const variant of result.variants) {
      const ids = variant.members.map((m) => m.userId);
      assert.equal(new Set(ids).size, ids.length, "No duplicate student across roles");
    }

    // Best combination: u1 (95) + u4 (88) => 0.7 * 91.5 + 0.3 * 88 = 64.05 + 26.4 = 90.45 => 90
    assert.equal(result.variants[0].teamScore, 90);
    assert.deepEqual(
      result.variants[0].members.map((m) => m.userId),
      ["u1", "u4"]
    );
  });

  it("penalizes weak-link teams via 0.7*avg + 0.3*min", () => {
    const result = buildTeams([
      {
        roleId: "r1",
        roleTitle: "Frontend",
        candidates: [
          { userId: "star1", score: 100 },
          { userId: "solid1", score: 80 }
        ]
      },
      {
        roleId: "r2",
        roleTitle: "Backend",
        candidates: [
          { userId: "weak", score: 40 },
          { userId: "solid2", score: 80 }
        ]
      }
    ]);

    // star1(100)+weak(40) => avg=70, min=40 => 0.7*70 + 0.3*40 = 61
    // solid1(80)+solid2(80) => avg=80, min=80 => 80
    // star1(100)+solid2(80) => avg=90, min=80 => 87
    const starWeak = result.variants.find(
      (v) => v.members.some((m) => m.userId === "star1") && v.members.some((m) => m.userId === "weak")
    );
    const solidPair = result.variants.find(
      (v) => v.members.some((m) => m.userId === "solid1") && v.members.some((m) => m.userId === "solid2")
    );
    assert.ok(solidPair);
    assert.equal(solidPair.teamScore, 80);
    if (starWeak) {
      assert.equal(starWeak.teamScore, 61);
      assert.ok(solidPair.teamScore > starWeak.teamScore);
    }
    assert.equal(result.variants[0].teamScore, 87);
  });

  it("returns explicit message when a role has no candidates", () => {
    const result = buildTeams([
      {
        roleId: "r1",
        roleTitle: "Frontend",
        candidates: [{ userId: "u1", score: 90 }]
      },
      {
        roleId: "r2",
        roleTitle: "Cisco",
        candidates: []
      }
    ]);

    assert.equal(result.variants.length, 0);
    assert.deepEqual(result.unclosedRoles, ["Роль Cisco не закрыта"]);
    assert.equal(result.message, "Роль Cisco не закрыта");
  });
});
