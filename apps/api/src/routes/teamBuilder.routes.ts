import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import {
  acceptInvite,
  bulkInviteTeam,
  completeProject,
  createRoleInvite,
  declineInvite,
  getExtendedUserProfile,
  getProjectPeerReviews,
  getProjectTeamVariants,
  getRoleCandidates,
  listMyRoleInvites,
  listSkills,
  submitPeerReview,
  updateMySkillsAndAvailability
} from "../controllers/teamBuilder.controller.js";

export const teamBuilderRouter = Router();

teamBuilderRouter.get("/skills", requireAuth, listSkills);
teamBuilderRouter.get("/roles/:id/candidates", requireAuth, getRoleCandidates);
teamBuilderRouter.post("/roles/:id/invites", requireAuth, createRoleInvite);
teamBuilderRouter.get("/invites/my", requireAuth, listMyRoleInvites);
teamBuilderRouter.post("/invites/:id/accept", requireAuth, acceptInvite);
teamBuilderRouter.post("/invites/:id/decline", requireAuth, declineInvite);
teamBuilderRouter.get("/projects/:id/team-variants", requireAuth, getProjectTeamVariants);
teamBuilderRouter.post("/projects/:id/invites/bulk", requireAuth, bulkInviteTeam);
teamBuilderRouter.post("/projects/:id/complete", requireAuth, completeProject);
teamBuilderRouter.get("/projects/:id/peer-reviews", requireAuth, getProjectPeerReviews);
teamBuilderRouter.post("/projects/:id/peer-reviews", requireAuth, submitPeerReview);
teamBuilderRouter.get("/users/:id/profile", requireAuth, getExtendedUserProfile);
teamBuilderRouter.put("/profile/me/smart-skills", requireAuth, updateMySkillsAndAvailability);
