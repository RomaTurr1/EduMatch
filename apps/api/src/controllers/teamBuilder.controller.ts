import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { publicUserSelect } from "../utils/selects.js";
import { rankCandidatesForRole, type CandidateInput, type RoleInput } from "../matching/scoreCandidate.js";
import { buildTeams } from "../matching/buildTeams.js";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const inviteSchema = z.object({
  userId: z.string().min(1).optional(),
  direction: z.enum(["invite", "apply"]).default("invite")
});

const bulkInviteSchema = z.object({
  assignments: z.array(
    z.object({
      roleId: z.string().min(1),
      userId: z.string().min(1)
    })
  ).min(1)
});

const peerReviewSchema = z.object({
  targetId: z.string().min(1),
  contribution: z.number().int().min(1).max(5),
  deadlines: z.number().int().min(1).max(5),
  communication: z.number().int().min(1).max(5),
  quality: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional()
});

const updateSkillsSchema = z.object({
  hoursPerWeek: z.number().int().min(1).max(60).optional(),
  skills: z.array(
    z.object({
      skillId: z.string().min(1),
      level: z.number().int().min(1).max(5),
      evidenceType: z.enum(["none", "github", "portfolio", "certificate", "peer_review"]).optional(),
      evidenceUrl: z.string().trim().max(500).nullable().optional()
    })
  ).optional()
});

async function loadCandidatesPool(excludeUserIds: Set<string>, excludeProjectId: string): Promise<CandidateInput[]> {
  const users = await prisma.user.findMany({
    where: {
      id: { notIn: Array.from(excludeUserIds) }
    },
    select: {
      ...publicUserSelect,
      availability: true,
      userSkills: {
        include: { skill: true }
      },
      memberships: {
        where: {
          projectId: { not: excludeProjectId },
          project: { status: { in: ["OPEN", "IN_PROGRESS"] } }
        },
        select: { id: true }
      }
    }
  });

  return users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    realName: u.realName,
    hoursPerWeek: u.availability?.hoursPerWeek ?? 10,
    avgPeerScore: u.avgPeerScore,
    activeProjectsCount: u.memberships.length,
    skills: u.userSkills.map((us) => ({
      skillId: us.skillId,
      level: us.level,
      verified: us.verified
    }))
  }));
}

function toRoleInput(role: {
  id: string;
  title: string;
  hoursPerWeek: number;
  requirements: Array<{ skillId: string; minLevel: number; weight: number; skill: { name: string } }>;
}): RoleInput {
  return {
    id: role.id,
    title: role.title,
    hoursPerWeek: role.hoursPerWeek,
    requirements: role.requirements.map((req) => ({
      skillId: req.skillId,
      skillName: req.skill.name,
      minLevel: req.minLevel,
      weight: req.weight
    }))
  };
}

export const listSkills = asyncHandler(async (_req, res) => {
  const skills = await prisma.skill.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }]
  });
  res.json({ skills });
});

export const getRoleCandidates = asyncHandler(async (req, res) => {
  const role = await prisma.projectRole.findUnique({
    where: { id: req.params.id },
    include: {
      project: {
        include: {
          members: { select: { userId: true } }
        }
      },
      requirements: { include: { skill: true } },
      invites: true
    }
  });

  if (!role) {
    return res.status(404).json({ message: "Role not found" });
  }

  const excludeIds = new Set<string>([
    role.project.ownerId,
    ...role.project.members.map((m) => m.userId)
  ]);

  const pool = await loadCandidatesPool(excludeIds, role.projectId);
  const ranked = rankCandidatesForRole(toRoleInput(role), pool);
  const inviteByUserId = new Map(role.invites.map((inv) => [inv.userId, inv]));

  const candidates = ranked.map((item) => {
    const existingInvite = inviteByUserId.get(item.userId);
    return {
      userId: item.userId,
      email: item.user.email ?? "",
      name: item.user.name ?? "",
      realName: item.user.realName ?? null,
      hoursPerWeek: item.user.hoursPerWeek,
      avgPeerScore: item.user.avgPeerScore ?? null,
      score: item.score,
      parts: item.parts,
      reasons: item.reasons,
      inviteStatus: existingInvite?.status ?? null,
      inviteId: existingInvite?.id ?? null
    };
  });

  return res.json({
    role: {
      id: role.id,
      title: role.title,
      hoursPerWeek: role.hoursPerWeek,
      projectId: role.projectId
    },
    candidates
  });
});

export const getProjectTeamVariants = asyncHandler(async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: {
      members: { select: { userId: true, roleId: true } },
      roles: {
        include: {
          requirements: { include: { skill: true } }
        }
      }
    }
  });

  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }

  const filledRoleIds = new Set(project.members.map((m) => m.roleId).filter(Boolean));
  const openRoles = project.roles.filter((r) => !filledRoleIds.has(r.id));

  if (openRoles.length === 0) {
    return res.json({
      variants: [],
      unclosedRoles: [],
      message: project.roles.length === 0 ? "В проекте нет ролей" : "Все роли в проекте уже закрыты"
    });
  }

  const excludeIds = new Set<string>([
    project.ownerId,
    ...project.members.map((m) => m.userId)
  ]);
  const pool = await loadCandidatesPool(excludeIds, project.id);

  const rolesWithCandidates = openRoles.map((role) => {
    const ranked = rankCandidatesForRole(toRoleInput(role), pool);
    return {
      roleId: role.id,
      roleTitle: role.title,
      candidates: ranked.map((item) => ({
        userId: item.userId,
        score: item.score,
        reasons: item.reasons,
        name: item.user.name,
        realName: item.user.realName
      }))
    };
  });

  const result = buildTeams(rolesWithCandidates);
  return res.json(result);
});

export const createRoleInvite = asyncHandler(async (req, res) => {
  const input = inviteSchema.parse(req.body);
  const role = await prisma.projectRole.findUnique({
    where: { id: req.params.id },
    include: { project: true }
  });

  if (!role) {
    return res.status(404).json({ message: "Role not found" });
  }

  const targetUserId = input.direction === "apply" ? req.user!.userId : input.userId;
  if (!targetUserId) {
    return res.status(400).json({ message: "userId is required for invite" });
  }

  if (input.direction === "invite" && role.project.ownerId !== req.user!.userId) {
    return res.status(403).json({ message: "Only project owner can send role invitations" });
  }

  const existing = await prisma.invite.findFirst({
    where: { roleId: role.id, userId: targetUserId, status: "PENDING" }
  });
  if (existing) {
    return res.status(409).json({ message: "Invitation or application is already pending" });
  }

  const invite = await prisma.invite.create({
    data: {
      roleId: role.id,
      userId: targetUserId,
      direction: input.direction,
      status: "PENDING"
    },
    include: {
      user: { select: publicUserSelect },
      role: { include: { project: { select: { id: true, title: true } } } }
    }
  });

  const notifyUserId = input.direction === "invite" ? targetUserId : role.project.ownerId;
  await prisma.notification.create({
    data: {
      userId: notifyUserId,
      actorId: req.user!.userId,
      projectId: role.projectId,
      type: input.direction === "invite" ? "ROLE_INVITE" : "ROLE_APPLY",
      message:
        input.direction === "invite"
          ? `Вас пригласили на роль «${role.title}» в проекте «${role.project.title}»`
          : `Новый отклик на роль «${role.title}» в проекте «${role.project.title}»`
    }
  });

  return res.status(201).json({ invite });
});

export const bulkInviteTeam = asyncHandler(async (req, res) => {
  const input = bulkInviteSchema.parse(req.body);
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: { roles: { select: { id: true, title: true } } }
  });

  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }
  if (project.ownerId !== req.user!.userId) {
    return res.status(403).json({ message: "Only project owner can bulk-invite a team" });
  }

  const roleMap = new Map(project.roles.map((r) => [r.id, r]));
  const createdInvites = [];

  for (const item of input.assignments) {
    const role = roleMap.get(item.roleId);
    if (!role) continue;

    const existing = await prisma.invite.findFirst({
      where: { roleId: item.roleId, userId: item.userId, status: "PENDING" }
    });
    if (existing) continue;

    const invite = await prisma.invite.create({
      data: {
        roleId: item.roleId,
        userId: item.userId,
        direction: "invite",
        status: "PENDING"
      }
    });
    await prisma.notification.create({
      data: {
        userId: item.userId,
        actorId: req.user!.userId,
        projectId: project.id,
        type: "ROLE_INVITE",
        message: `Вас пригласили на роль «${role.title}» в проекте «${project.title}»`
      }
    });
    createdInvites.push(invite);
  }

  return res.status(201).json({ invites: createdInvites, count: createdInvites.length });
});

export const listMyRoleInvites = asyncHandler(async (req, res) => {
  const invites = await prisma.invite.findMany({
    where: {
      userId: req.user!.userId,
      direction: "invite",
      status: "PENDING"
    },
    include: {
      role: {
        include: {
          project: {
            select: { id: true, title: true, description: true, status: true, owner: { select: publicUserSelect } }
          }
        }
      }
    },
    orderBy: { createdAt: "desc" }
  });

  res.json({ invites });
});

export const acceptInvite = asyncHandler(async (req, res) => {
  const invite = await prisma.invite.findUnique({
    where: { id: req.params.id },
    include: {
      role: { include: { project: true } }
    }
  });

  if (!invite) {
    return res.status(404).json({ message: "Invite not found" });
  }
  if (invite.status !== "PENDING") {
    return res.status(409).json({ message: `Invite is already ${invite.status}` });
  }

  const currentUserId = req.user!.userId;
  if (invite.direction === "invite" && invite.userId !== currentUserId) {
    return res.status(403).json({ message: "You can only accept your own invitation" });
  }
  if (invite.direction === "apply" && invite.role.project.ownerId !== currentUserId) {
    return res.status(403).json({ message: "Only project owner can accept applications" });
  }

  const result = await prisma.$transaction(async (tx) => {
    const accepted = await tx.invite.update({
      where: { id: invite.id },
      data: { status: "ACCEPTED" }
    });

    await tx.invite.updateMany({
      where: {
        roleId: invite.roleId,
        id: { not: invite.id },
        status: "PENDING"
      },
      data: { status: "CLOSED" }
    });

    const member = await tx.projectMember.upsert({
      where: {
        projectId_userId: {
          projectId: invite.role.projectId,
          userId: invite.userId
        }
      },
      update: {
        role: invite.role.title,
        roleId: invite.roleId
      },
      create: {
        projectId: invite.role.projectId,
        userId: invite.userId,
        role: invite.role.title,
        roleId: invite.roleId
      }
    });

    await tx.projectHistory.create({
      data: {
        projectId: invite.role.projectId,
        userId: currentUserId,
        action: "role_filled",
        message: `Role "${invite.role.title}" was filled`
      }
    });

    return { accepted, member };
  });

  return res.json(result);
});

export const completeProject = asyncHandler(async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id }
  });

  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }
  if (project.ownerId !== req.user!.userId) {
    return res.status(403).json({ message: "Only project owner can complete the project" });
  }

  const updated = await prisma.project.update({
    where: { id: project.id },
    data: {
      status: "COMPLETED",
      completedAt: new Date()
    }
  });

  await prisma.projectHistory.create({
    data: {
      projectId: project.id,
      userId: req.user!.userId,
      action: "completed",
      message: "Project completed and opened for peer review"
    }
  });

  return res.json({ project: updated });
});

/**
 * Recalculates avgPeerScore and verifies/upgrades skills when all teammates
 * have reviewed each other or 7 days have passed since completion.
 */
async function tryFinalizePeerReviews(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      members: {
        include: {
          projectRole: {
            include: { requirements: true }
          }
        }
      },
      peerReviews: true
    }
  });

  if (!project || project.status !== "COMPLETED") return false;

  const memberCount = project.members.length;
  const expectedCount = memberCount > 1 ? memberCount * (memberCount - 1) : 0;
  const sevenDaysElapsed =
    project.completedAt != null && Date.now() - project.completedAt.getTime() >= SEVEN_DAYS_MS;

  if (expectedCount === 0 || (project.peerReviews.length < expectedCount && !sevenDaysElapsed)) {
    return false;
  }

  const targetIds = Array.from(new Set(project.peerReviews.map((r) => r.targetId)));

  for (const targetId of targetIds) {
    // 1. Update overall avgPeerScore across all projects
    const allUserReviews = await prisma.peerReview.findMany({
      where: { targetId }
    });
    if (allUserReviews.length > 0) {
      const totalAvg =
        allUserReviews.reduce(
          (sum, r) => sum + (r.contribution + r.deadlines + r.communication + r.quality) / 4,
          0
        ) / allUserReviews.length;
      await prisma.user.update({
        where: { id: targetId },
        data: { avgPeerScore: Number(totalAvg.toFixed(2)) }
      });
    }

    // 2. Check quality >= 4 in this project -> verify & level-up role skills
    const projectReviewsForTarget = project.peerReviews.filter((r) => r.targetId === targetId);
    const avgQuality =
      projectReviewsForTarget.reduce((sum, r) => sum + r.quality, 0) /
      projectReviewsForTarget.length;

    if (avgQuality >= 4) {
      const membership = project.members.find((m) => m.userId === targetId);
      const requirements = membership?.projectRole?.requirements ?? [];

      for (const req of requirements) {
        const existingSkill = await prisma.userSkill.findUnique({
          where: { userId_skillId: { userId: targetId, skillId: req.skillId } }
        });

        if (existingSkill) {
          const nextLevel =
            existingSkill.level < req.minLevel
              ? Math.min(existingSkill.level + 1, req.minLevel, 5)
              : existingSkill.level;

          await prisma.userSkill.update({
            where: { id: existingSkill.id },
            data: {
              verified: true,
              evidenceType: "peer_review",
              level: nextLevel
            }
          });
        } else {
          await prisma.userSkill.create({
            data: {
              userId: targetId,
              skillId: req.skillId,
              level: 1,
              verified: true,
              evidenceType: "peer_review"
            }
          });
        }
      }
    }
  }

  return true;
}

export const getProjectPeerReviews = asyncHandler(async (req, res) => {
  const project = await prisma.project.findUnique({
    where: { id: req.params.id },
    include: {
      members: { include: { user: { select: publicUserSelect }, projectRole: true } },
      peerReviews: true
    }
  });

  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }

  const currentUserId = req.user!.userId;
  const myReviews = project.peerReviews.filter((r) => r.authorId === currentUserId);
  const memberCount = project.members.length;
  const expectedCount = memberCount > 1 ? memberCount * (memberCount - 1) : 0;

  return res.json({
    status: project.status,
    submittedCount: project.peerReviews.length,
    expectedCount,
    myReviewedTargetIds: myReviews.map((r) => r.targetId),
    teammates: project.members
      .filter((m) => m.userId !== currentUserId)
      .map((m) => ({
        userId: m.userId,
        role: m.projectRole?.title ?? m.role,
        user: m.user,
        alreadyReviewed: myReviews.some((r) => r.targetId === m.userId)
      }))
  });
});

export const submitPeerReview = asyncHandler(async (req, res) => {
  const input = peerReviewSchema.parse(req.body);
  const authorId = req.user!.userId;
  const projectId = req.params.id;

  if (authorId === input.targetId) {
    return res.status(400).json({ message: "Нельзя оценивать самого себя" });
  }

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { members: { select: { userId: true } } }
  });

  if (!project) {
    return res.status(404).json({ message: "Project not found" });
  }
  if (project.status !== "COMPLETED") {
    return res.status(400).json({ message: "Peer review доступен только после завершения проекта" });
  }

  const memberIds = new Set(project.members.map((m) => m.userId));
  if (!memberIds.has(authorId) || !memberIds.has(input.targetId)) {
    return res.status(403).json({ message: "Можно оценивать только участников своей команды" });
  }

  const duplicate = await prisma.peerReview.findUnique({
    where: { projectId_authorId_targetId: { projectId, authorId, targetId: input.targetId } }
  });
  if (duplicate) {
    return res.status(409).json({ message: "Вы уже оценили этого участника в данном проекте" });
  }

  const review = await prisma.peerReview.create({
    data: {
      projectId,
      authorId,
      targetId: input.targetId,
      contribution: input.contribution,
      deadlines: input.deadlines,
      communication: input.communication,
      quality: input.quality,
      comment: input.comment
    }
  });

  const finalized = await tryFinalizePeerReviews(projectId);

  return res.status(201).json({ review, finalized });
});

export const getExtendedUserProfile = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    select: {
      ...publicUserSelect,
      availability: true,
      userSkills: {
        include: { skill: true },
        orderBy: [{ verified: "desc" }, { level: "desc" }]
      },
      memberships: {
        where: {
          project: { status: "COMPLETED" }
        },
        include: {
          project: {
            select: {
              id: true,
              title: true,
              completedAt: true,
              peerReviews: {
                where: { targetId: req.params.id }
              }
            }
          },
          projectRole: { select: { title: true } }
        },
        orderBy: { joinedAt: "desc" }
      }
    }
  });

  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const trackRecord = user.memberships.map((m) => {
    const reviews = m.project.peerReviews;
    const avgScore =
      reviews.length > 0
        ? Number(
            (
              reviews.reduce(
                (sum, r) => sum + (r.contribution + r.deadlines + r.communication + r.quality) / 4,
                0
              ) / reviews.length
            ).toFixed(2)
          )
        : null;

    return {
      projectId: m.project.id,
      title: m.project.title,
      role: m.projectRole?.title ?? m.role,
      completedAt: m.project.completedAt,
      avgScore
    };
  });

  return res.json({
    profile: {
      id: user.id,
      email: user.email,
      name: user.name,
      realName: user.realName,
      specialty: user.specialty,
      bio: user.bio,
      course: user.course,
      university: user.university,
      avatarUrl: user.avatarUrl,
      avgPeerScore: user.avgPeerScore,
      hoursPerWeek: user.availability?.hoursPerWeek ?? 10,
      userSkills: user.userSkills.map((us) => ({
        id: us.id,
        skillId: us.skillId,
        name: us.skill.name,
        category: us.skill.category,
        level: us.level,
        verified: us.verified,
        evidenceType: us.evidenceType,
        evidenceUrl: us.evidenceUrl
      })),
      trackRecord
    }
  });
});

export const updateMySkillsAndAvailability = asyncHandler(async (req, res) => {
  const input = updateSkillsSchema.parse(req.body);
  const userId = req.user!.userId;

  if (input.hoursPerWeek !== undefined) {
    await prisma.userAvailability.upsert({
      where: { userId },
      update: { hoursPerWeek: input.hoursPerWeek },
      create: { userId, hoursPerWeek: input.hoursPerWeek }
    });
  }

  if (input.skills !== undefined) {
    for (const item of input.skills) {
      await prisma.userSkill.upsert({
        where: { userId_skillId: { userId, skillId: item.skillId } },
        update: {
          level: item.level,
          evidenceType: item.evidenceType ?? "none",
          evidenceUrl: item.evidenceUrl ?? null
        },
        create: {
          userId,
          skillId: item.skillId,
          level: item.level,
          evidenceType: item.evidenceType ?? "none",
          evidenceUrl: item.evidenceUrl ?? null,
          verified: false
        }
      });
    }
  }

  return res.json({ ok: true });
});
