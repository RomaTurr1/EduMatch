export type User = {
  id: string;
  email: string;
  name: string;
  realName?: string | null;
  age?: number | null;
  specialty?: string | null;
  bio?: string | null;
  course?: string | null;
  university?: string | null;
  avatarUrl?: string | null;
  skills: string[];
  rating: number;
  avgPeerScore?: number | null;
  projects?: ProfileProject[];
};

export type ProfileProject = {
  id: string;
  title: string;
  description: string;
  status: Project["status"];
  techStack: string[];
  requiredSkills: string[];
  memberCount: number;
  role: string;
};

export type Project = {
  id: string;
  title: string;
  description: string;
  techStack: string[];
  requiredSkills: string[];
  status: "OPEN" | "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "ARCHIVED";
  isOpenToJoin: boolean;
  inviteCode?: string | null;
  owner: User;
  members: Array<{ id: string; role: string; user: User }>;
  applications?: Application[];
  files?: ProjectFile[];
  history?: ProjectHistory[];
  messages?: ChatMessage[];
  deadlineAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  matchScore?: number;
  matchPercent?: number;
  matchSkills?: string[];
  matchReasons?: string[];
  hasPersonalInvite?: boolean;
  roles?: ProjectRole[];
};

export type Skill = {
  id: string;
  name: string;
  category: string;
};

export type RoleRequirement = {
  id: string;
  roleId: string;
  skillId: string;
  minLevel: number;
  weight: number;
  skill: Skill;
};

export type RoleInvite = {
  id: string;
  roleId: string;
  userId: string;
  direction: "invite" | "apply";
  status: string;
  createdAt: string;
  user?: User;
  role?: {
    id: string;
    title: string;
    hoursPerWeek: number;
    project?: { id: string; title: string; description: string; status: string };
  };
};

export type ProjectRole = {
  id: string;
  projectId: string;
  title: string;
  hoursPerWeek: number;
  requirements: RoleRequirement[];
  invites?: RoleInvite[];
  members?: Array<{ id: string; userId: string }>;
};

export type CandidateScore = {
  userId: string;
  email?: string;
  name: string;
  realName?: string | null;
  hoursPerWeek: number;
  avgPeerScore?: number | null;
  score: number;
  parts: {
    sSkills: number;
    sTime: number;
    sRel: number;
  };
  reasons: string[];
  inviteStatus?: string | null;
  inviteId?: string | null;
};

export type TeamVariant = {
  teamScore: number;
  avgScore: number;
  minScore: number;
  members: Array<{
    roleId: string;
    roleTitle: string;
    userId: string;
    score: number;
    name?: string;
    realName?: string | null;
  }>;
};

export type TeamVariantsResponse = {
  variants: TeamVariant[];
  unclosedRoles: string[];
  message: string | null;
};

export type PeerReviewTeammate = {
  userId: string;
  role: string;
  user: User;
  alreadyReviewed: boolean;
};

export type ExtendedUserProfile = {
  id: string;
  email: string;
  name: string;
  realName?: string | null;
  specialty?: string | null;
  bio?: string | null;
  course?: string | null;
  university?: string | null;
  avatarUrl?: string | null;
  avgPeerScore?: number | null;
  hoursPerWeek: number;
  userSkills: Array<{
    id: string;
    skillId: string;
    name: string;
    category: string;
    level: number;
    verified: boolean;
    evidenceType: string;
    evidenceUrl?: string | null;
  }>;
  trackRecord: Array<{
    projectId: string;
    title: string;
    role: string;
    completedAt?: string | null;
    avgScore?: number | null;
  }>;
};

export type Application = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "WITHDRAWN";
  note?: string | null;
  project: Project;
  user?: User;
};

export type ChatMessage = {
  id: string;
  body: string;
  createdAt: string;
  editedAt?: string | null;
  user: User;
  files?: ProjectFile[];
};

export type ProjectFile = {
  id: string;
  originalName: string;
  filename: string;
  mimeType: string;
  size: number;
  url: string;
  isPinned: boolean;
  createdAt: string;
  uploader: User;
};

export type ProjectHistory = {
  id: string;
  action: string;
  message: string;
  createdAt: string;
  user: User;
};

export type Notification = {
  id: string;
  type: string;
  message: string;
  readAt?: string | null;
  createdAt: string;
  actor?: User | null;
  project?: Project | null;
};

export type AuthPayload = {
  user: User;
  accessToken: string;
  refreshToken: string;
};
