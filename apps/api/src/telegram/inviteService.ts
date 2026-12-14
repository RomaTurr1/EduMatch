import { prisma } from "../config/prisma.js";
import { getTelegramClient } from "./client.js";
import { sendAndLogTelegramMessage } from "./deliveryService.js";
import type { TelegramApiClient } from "./types.js";

export type InviteDecision = "accepted" | "declined";

export class InviteActionError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "InviteActionError";
  }
}

export async function acceptInviteInDb(inviteId: string, actorUserId: string) {
  const invite = await prisma.invite.findUnique({
    where: { id: inviteId },
    include: {
      user: { select: { id: true, name: true, realName: true } },
      role: {
        include: {
          project: {
            include: {
              owner: {
                select: {
                  id: true,
                  name: true,
                  telegramChatId: true,
                  telegramNotificationsEnabled: true
                }
              }
            }
          }
        }
      }
    }
  });

  if (!invite) {
    throw new InviteActionError(404, "Invite not found");
  }
  if (invite.status !== "PENDING") {
    throw new InviteActionError(409, `Invite is already ${invite.status}`);
  }
  if (invite.direction === "invite" && invite.userId !== actorUserId) {
    throw new InviteActionError(403, "You can only accept your own invitation");
  }
  if (invite.direction === "apply" && invite.role.project.ownerId !== actorUserId) {
    throw new InviteActionError(403, "Only project owner can accept applications");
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
        userId: actorUserId,
        action: "role_filled",
        message: `Role "${invite.role.title}" was filled`
      }
    });

    const recipientId = invite.direction === "invite" ? invite.role.project.ownerId : invite.userId;
    const candidateName = invite.user.realName || invite.user.name;
    await tx.notification.create({
      data: {
        userId: recipientId,
        actorId: actorUserId,
        projectId: invite.role.projectId,
        type: "INVITE_ACCEPTED",
        message:
          invite.direction === "invite"
            ? `${candidateName} принял(а) приглашение на роль «${invite.role.title}» в проекте «${invite.role.project.title}»`
            : `Ваш отклик на роль «${invite.role.title}» в проекте «${invite.role.project.title}» принят`
      }
    });

    return { accepted, member };
  });

  return { ...result, invite };
}

export async function declineInviteInDb(inviteId: string, actorUserId: string) {
  const invite = await prisma.invite.findUnique({
    where: { id: inviteId },
    include: {
      user: { select: { id: true, name: true, realName: true } },
      role: {
        include: {
          project: {
            include: {
              owner: {
                select: {
                  id: true,
                  name: true,
                  telegramChatId: true,
                  telegramNotificationsEnabled: true
                }
              }
            }
          }
        }
      }
    }
  });

  if (!invite) {
    throw new InviteActionError(404, "Invite not found");
  }
  if (invite.status !== "PENDING") {
    throw new InviteActionError(409, `Invite is already ${invite.status}`);
  }
  if (invite.direction === "invite" && invite.userId !== actorUserId) {
    throw new InviteActionError(403, "You can only decline your own invitation");
  }
  if (invite.direction === "apply" && invite.role.project.ownerId !== actorUserId) {
    throw new InviteActionError(403, "Only project owner can decline applications");
  }

  const declined = await prisma.$transaction(async (tx) => {
    const updated = await tx.invite.update({
      where: { id: invite.id },
      data: { status: "DECLINED" }
    });

    const recipientId = invite.direction === "invite" ? invite.role.project.ownerId : invite.userId;
    const candidateName = invite.user.realName || invite.user.name;
    await tx.notification.create({
      data: {
        userId: recipientId,
        actorId: actorUserId,
        projectId: invite.role.projectId,
        type: "INVITE_DECLINED",
        message:
          invite.direction === "invite"
            ? `${candidateName} отклонил(а) приглашение на роль «${invite.role.title}» в проекте «${invite.role.project.title}»`
            : `Ваш отклик на роль «${invite.role.title}» в проекте «${invite.role.project.title}» отклонён`
      }
    });

    return updated;
  });

  return { declined, invite };
}

export async function notifyCandidateAboutInvite(
  inviteId: string,
  client: TelegramApiClient | null = getTelegramClient()
): Promise<boolean> {
  if (!client) return false;

  const invite = await prisma.invite.findUnique({
    where: { id: inviteId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          telegramChatId: true,
          telegramNotificationsEnabled: true
        }
      },
      role: {
        include: {
          project: {
            include: {
              owner: { select: { name: true, realName: true } }
            }
          }
        }
      }
    }
  });

  if (!invite || invite.direction !== "invite") return false;
  if (!invite.user.telegramChatId || !invite.user.telegramNotificationsEnabled) return false;

  const ownerName = invite.role.project.owner.realName || invite.role.project.owner.name;
  const deadlineLine = invite.role.project.deadlineAt
    ? `\nДедлайн проекта: ${invite.role.project.deadlineAt.toLocaleDateString("ru-RU")}`
    : "";

  const text =
    `📩 Новое приглашение в проект!\n\n` +
    `Проект: «${invite.role.project.title}»\n` +
    `Роль: ${invite.role.title} (${invite.role.hoursPerWeek} ч/нед)\n` +
    `Автор: ${ownerName}${deadlineLine}`;

  try {
    return await sendAndLogTelegramMessage(client, {
      userId: invite.user.id,
      chatId: invite.user.telegramChatId,
      kind: "INVITE",
      referenceId: invite.id,
      text,
      options: {
        reply_markup: {
          inline_keyboard: [
            [
              { text: "✅ Принять", callback_data: `invite:accept:${invite.id}` },
              { text: "❌ Отказаться", callback_data: `invite:decline:${invite.id}` }
            ]
          ]
        }
      }
    });
  } catch (err) {
    console.error("Failed to send Telegram invite notification:", err);
    return false;
  }
}

export async function notifyOwnerAboutInviteResponse(
  inviteId: string,
  decision: InviteDecision,
  client: TelegramApiClient | null = getTelegramClient()
): Promise<boolean> {
  if (!client) return false;

  const invite = await prisma.invite.findUnique({
    where: { id: inviteId },
    include: {
      user: { select: { name: true, realName: true } },
      role: {
        include: {
          project: {
            include: {
              owner: {
                select: {
                  id: true,
                  telegramChatId: true,
                  telegramNotificationsEnabled: true
                }
              }
            }
          }
        }
      }
    }
  });

  if (!invite || invite.direction !== "invite") return false;
  const owner = invite.role.project.owner;
  if (!owner.telegramChatId || !owner.telegramNotificationsEnabled) return false;

  const candidateName = invite.user.realName || invite.user.name;
  const text =
    decision === "accepted"
      ? `🎉 ${candidateName} принял(а) приглашение на роль «${invite.role.title}» в проекте «${invite.role.project.title}»!`
      : `ℹ️ ${candidateName} отказался(лась) от приглашения на роль «${invite.role.title}» в проекте «${invite.role.project.title}».`;

  try {
    return await sendAndLogTelegramMessage(client, {
      userId: owner.id,
      chatId: owner.telegramChatId,
      kind: "INVITE_RESPONSE",
      referenceId: invite.id,
      text
    });
  } catch (err) {
    console.error("Failed to notify owner in Telegram:", err);
    return false;
  }
}
