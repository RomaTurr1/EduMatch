import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SKILLS = [
  { name: "React", category: "Frontend" },
  { name: "TypeScript", category: "Frontend" },
  { name: "Next.js", category: "Frontend" },
  { name: "Tailwind CSS", category: "Frontend" },
  { name: "Node.js", category: "Backend" },
  { name: "PostgreSQL", category: "Backend" },
  { name: "Prisma", category: "Backend" },
  { name: "Python", category: "Backend" },
  { name: "FastAPI", category: "Backend" },
  { name: "SQL", category: "Data" },
  { name: "Figma", category: "Design" },
  { name: "UI/UX Design", category: "Design" },
  { name: "Docker", category: "DevOps" },
  { name: "Git", category: "DevOps" },
  { name: "Linux", category: "DevOps" },
  { name: "QA / Testing", category: "QA" },
  { name: "Product Management", category: "Management" },
  { name: "Cisco Networking", category: "Networking" }
];

const FIRST_NAMES = [
  "Алексей", "Мария", "Дмитрий", "Анна", "Иван", "Екатерина", "Никита",
  "София", "Артём", "Полина", "Егор", "Дарья", "Кирилл", "Алина",
  "Максим", "Виктория", "Роман", "Ксения", "Тимур", "Валерия",
  "Даниил", "Ольга", "Сергей", "Татьяна", "Павел", "Юлия", "Андрей", "Наталья"
];

const LAST_NAMES = [
  "Смирнов", "Иванова", "Кузнецов", "Попова", "Соколов", "Лебедева", "Козлов",
  "Новикова", "Морозов", "Петрова", "Волков", "Соловьёва", "Васильев", "Зайцева",
  "Павлов", "Семёнова", "Голубев", "Виноградова", "Богданов", "Воробьёва",
  "Фёдоров", "Михайлова", "Беляев", "Тарасова", "Белов", "Комарова", "Орлов", "Киселёва"
];

const SPECIALTIES = [
  "Frontend-разработчик",
  "Backend-разработчик",
  "UI/UX-дизайнер",
  "Fullstack-разработчик",
  "QA-инженер",
  "Product Manager"
];

const EVIDENCE_TYPES = ["github", "portfolio", "certificate"] as const;

function createRng(seed = 42) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

async function main() {
  const rand = createRng(2026);
  const passwordHash = await bcrypt.hash("password123", 10);

  // Clean Smart Team Builder tables in dependency order for idempotent re-seeding
  await prisma.peerReview.deleteMany();
  await prisma.invite.deleteMany();
  await prisma.roleRequirement.deleteMany();
  await prisma.projectMember.deleteMany();
  await prisma.projectRole.deleteMany();
  await prisma.userSkill.deleteMany();
  await prisma.userAvailability.deleteMany();
  await prisma.project.deleteMany({
    where: {
      title: {
        in: ["Платформа онлайн-курсов EduStream", "Трекер привычек для студентов"]
      }
    }
  });

  // 1. Seed 18 skills
  const skillRecords = [];
  for (const s of SKILLS) {
    const skill = await prisma.skill.upsert({
      where: { name: s.name },
      update: { category: s.category },
      create: s
    });
    skillRecords.push(skill);
  }
  const skillByName = new Map(skillRecords.map((s) => [s.name, s]));

  // 2. Seed demo owner
  const demoOwner = await prisma.user.upsert({
    where: { email: "demo@edumatch.local" },
    update: {
      name: "demo_lead",
      realName: "Тимур Демо",
      specialty: "Product Manager",
      avgPeerScore: 4.8
    },
    create: {
      email: "demo@edumatch.local",
      passwordHash,
      name: "demo_lead",
      realName: "Тимур Демо",
      age: 21,
      specialty: "Product Manager",
      bio: "Тимлид студенческих проектов, организатор хакатонов.",
      course: "3 курс",
      university: "УрФУ",
      skills: ["Product Management", "React", "Git"],
      avgPeerScore: 4.8
    }
  });

  await prisma.userAvailability.upsert({
    where: { userId: demoOwner.id },
    update: { hoursPerWeek: 15 },
    create: { userId: demoOwner.id, hoursPerWeek: 15 }
  });

  // 3. Seed 28 students with random skills & availability
  const students = [];
  for (let i = 0; i < 28; i++) {
    const email = `student${i + 1}@edumatch.local`;
    const realName = `${FIRST_NAMES[i]} ${LAST_NAMES[i]}`;
    const username = `student_${i + 1}`;
    const specialty = SPECIALTIES[i % SPECIALTIES.length];
    const hasReviews = rand() > 0.45;
    const avgPeerScore = hasReviews ? Number((3.6 + rand() * 1.4).toFixed(2)) : null;

    // Pick 4 to 6 unique skills
    const shuffled = [...skillRecords].sort(() => rand() - 0.5);
    const chosen = shuffled.slice(0, 4 + Math.floor(rand() * 3));

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        name: username,
        realName,
        specialty,
        skills: chosen.map((s) => s.name),
        avgPeerScore
      },
      create: {
        email,
        passwordHash,
        name: username,
        realName,
        age: 19 + (i % 4),
        specialty,
        bio: `Студент-разработчик (${specialty}), ищу интересный командный проект.`,
        course: `${1 + (i % 4)} курс`,
        university: i % 2 === 0 ? "УрФУ" : "ИТМО",
        skills: chosen.map((s) => s.name),
        avgPeerScore
      }
    });

    const hoursPerWeek = 6 + Math.floor(rand() * 5) * 4; // 6, 10, 14, 18, 22
    await prisma.userAvailability.create({
      data: { userId: user.id, hoursPerWeek }
    });

    for (const sk of chosen) {
      const level = 2 + Math.floor(rand() * 4); // 2..5
      const verified = rand() > 0.45;
      const evidenceType = verified
        ? EVIDENCE_TYPES[Math.floor(rand() * EVIDENCE_TYPES.length)]
        : "none";

      await prisma.userSkill.create({
        data: {
          userId: user.id,
          skillId: sk.id,
          level,
          verified,
          evidenceType,
          evidenceUrl: verified ? `https://github.com/${username}` : null
        }
      });
    }

    students.push(user);
  }

  // 4. Seed 2 projects with 3-4 roles and requirements
  const project1 = await prisma.project.create({
    data: {
      title: "Платформа онлайн-курсов EduStream",
      description: "Веб-платформа для интерактивных студенческих курсов с видео, тестами и трекингом прогресса.",
      techStack: ["React", "TypeScript", "Node.js", "PostgreSQL", "Figma"],
      requiredSkills: ["React", "Node.js", "Figma", "QA / Testing"],
      status: "OPEN",
      isOpenToJoin: true,
      ownerId: demoOwner.id,
      roles: {
        create: [
          {
            title: "Frontend",
            hoursPerWeek: 14,
            requirements: {
              create: [
                { skillId: skillByName.get("React")!.id, minLevel: 4, weight: 3 },
                { skillId: skillByName.get("TypeScript")!.id, minLevel: 3, weight: 2 },
                { skillId: skillByName.get("Tailwind CSS")!.id, minLevel: 3, weight: 1 }
              ]
            }
          },
          {
            title: "Backend",
            hoursPerWeek: 14,
            requirements: {
              create: [
                { skillId: skillByName.get("Node.js")!.id, minLevel: 4, weight: 3 },
                { skillId: skillByName.get("PostgreSQL")!.id, minLevel: 3, weight: 2 },
                { skillId: skillByName.get("Prisma")!.id, minLevel: 3, weight: 1 }
              ]
            }
          },
          {
            title: "Дизайн",
            hoursPerWeek: 10,
            requirements: {
              create: [
                { skillId: skillByName.get("Figma")!.id, minLevel: 4, weight: 3 },
                { skillId: skillByName.get("UI/UX Design")!.id, minLevel: 3, weight: 2 }
              ]
            }
          },
          {
            title: "QA",
            hoursPerWeek: 8,
            requirements: {
              create: [
                { skillId: skillByName.get("QA / Testing")!.id, minLevel: 3, weight: 3 },
                { skillId: skillByName.get("Git")!.id, minLevel: 3, weight: 1 }
              ]
            }
          }
        ]
      }
    }
  });

  const project2 = await prisma.project.create({
    data: {
      title: "Трекер привычек для студентов",
      description: "Мобильный и веб-сервис для отслеживания учебных привычек, дедлайнов и геймификации.",
      techStack: ["React", "TypeScript", "Python", "FastAPI"],
      requiredSkills: ["React", "Python", "Product Management"],
      status: "OPEN",
      isOpenToJoin: true,
      ownerId: students[0].id,
      roles: {
        create: [
          {
            title: "Frontend",
            hoursPerWeek: 12,
            requirements: {
              create: [
                { skillId: skillByName.get("React")!.id, minLevel: 3, weight: 3 },
                { skillId: skillByName.get("TypeScript")!.id, minLevel: 3, weight: 2 }
              ]
            }
          },
          {
            title: "Backend",
            hoursPerWeek: 12,
            requirements: {
              create: [
                { skillId: skillByName.get("Python")!.id, minLevel: 3, weight: 3 },
                { skillId: skillByName.get("FastAPI")!.id, minLevel: 3, weight: 2 },
                { skillId: skillByName.get("SQL")!.id, minLevel: 3, weight: 1 }
              ]
            }
          },
          {
            title: "PM",
            hoursPerWeek: 8,
            requirements: {
              create: [
                { skillId: skillByName.get("Product Management")!.id, minLevel: 3, weight: 3 },
                { skillId: skillByName.get("Figma")!.id, minLevel: 2, weight: 1 }
              ]
            }
          }
        ]
      }
    }
  });

  console.log(
    `Seeded ${skillRecords.length} skills, ${students.length + 1} users (password: password123), and 2 projects: "${project1.title}", "${project2.title}".`
  );
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
