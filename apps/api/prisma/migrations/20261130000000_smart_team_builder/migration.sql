-- Smart Team Builder migration for EduMatch

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "avgPeerScore" DOUBLE PRECISION;

ALTER TABLE "ProjectMember"
  ADD COLUMN IF NOT EXISTS "roleId" TEXT;

CREATE TABLE IF NOT EXISTS "Skill" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Skill_name_key" ON "Skill"("name");

CREATE TABLE IF NOT EXISTS "UserSkill" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "skillId" TEXT NOT NULL,
  "level" INTEGER NOT NULL DEFAULT 1,
  "evidenceType" TEXT NOT NULL DEFAULT 'none',
  "evidenceUrl" TEXT,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "UserSkill_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserSkill_userId_skillId_key" ON "UserSkill"("userId", "skillId");
CREATE INDEX IF NOT EXISTS "UserSkill_skillId_idx" ON "UserSkill"("skillId");

CREATE TABLE IF NOT EXISTS "UserAvailability" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "hoursPerWeek" INTEGER NOT NULL DEFAULT 10,
  CONSTRAINT "UserAvailability_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserAvailability_userId_key" ON "UserAvailability"("userId");

CREATE TABLE IF NOT EXISTS "ProjectRole" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "hoursPerWeek" INTEGER NOT NULL,
  CONSTRAINT "ProjectRole_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ProjectRole_projectId_idx" ON "ProjectRole"("projectId");

CREATE TABLE IF NOT EXISTS "RoleRequirement" (
  "id" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "skillId" TEXT NOT NULL,
  "minLevel" INTEGER NOT NULL DEFAULT 1,
  "weight" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "RoleRequirement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "RoleRequirement_roleId_skillId_key" ON "RoleRequirement"("roleId", "skillId");

CREATE TABLE IF NOT EXISTS "Invite" (
  "id" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Invite_roleId_status_idx" ON "Invite"("roleId", "status");
CREATE INDEX IF NOT EXISTS "Invite_userId_status_idx" ON "Invite"("userId", "status");

CREATE TABLE IF NOT EXISTS "PeerReview" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "contribution" INTEGER NOT NULL,
  "deadlines" INTEGER NOT NULL,
  "communication" INTEGER NOT NULL,
  "quality" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PeerReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PeerReview_projectId_authorId_targetId_key" ON "PeerReview"("projectId", "authorId", "targetId");
CREATE INDEX IF NOT EXISTS "PeerReview_projectId_idx" ON "PeerReview"("projectId");
CREATE INDEX IF NOT EXISTS "PeerReview_targetId_idx" ON "PeerReview"("targetId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProjectMember_roleId_fkey') THEN
    ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_roleId_fkey"
      FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserSkill_userId_fkey') THEN
    ALTER TABLE "UserSkill" ADD CONSTRAINT "UserSkill_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserSkill_skillId_fkey') THEN
    ALTER TABLE "UserSkill" ADD CONSTRAINT "UserSkill_skillId_fkey"
      FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserAvailability_userId_fkey') THEN
    ALTER TABLE "UserAvailability" ADD CONSTRAINT "UserAvailability_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProjectRole_projectId_fkey') THEN
    ALTER TABLE "ProjectRole" ADD CONSTRAINT "ProjectRole_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoleRequirement_roleId_fkey') THEN
    ALTER TABLE "RoleRequirement" ADD CONSTRAINT "RoleRequirement_roleId_fkey"
      FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoleRequirement_skillId_fkey') THEN
    ALTER TABLE "RoleRequirement" ADD CONSTRAINT "RoleRequirement_skillId_fkey"
      FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Invite_roleId_fkey') THEN
    ALTER TABLE "Invite" ADD CONSTRAINT "Invite_roleId_fkey"
      FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Invite_userId_fkey') THEN
    ALTER TABLE "Invite" ADD CONSTRAINT "Invite_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PeerReview_projectId_fkey') THEN
    ALTER TABLE "PeerReview" ADD CONSTRAINT "PeerReview_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PeerReview_authorId_fkey') THEN
    ALTER TABLE "PeerReview" ADD CONSTRAINT "PeerReview_authorId_fkey"
      FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PeerReview_targetId_fkey') THEN
    ALTER TABLE "PeerReview" ADD CONSTRAINT "PeerReview_targetId_fkey"
      FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
