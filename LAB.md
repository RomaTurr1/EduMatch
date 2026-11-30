# Лабораторная работа 2: Модуль «Умный подбор и сборка команд» (Smart Team Builder)

## Что сделано

1. **База данных и Seed (Prisma + PostgreSQL)**
   - В `apps/api/prisma/schema.prisma` добавлены модели:
     - `Skill` — справочник навыков (`name`, `category`).
     - `UserSkill` — навыки студента (`level` 1–5, `verified`, `evidenceType`, `evidenceUrl`).
     - `UserAvailability` — доступность студента (`hoursPerWeek`).
     - `ProjectRole` — роли проекта (`title`, `hoursPerWeek`).
     - `RoleRequirement` — требования роли по навыкам (`minLevel`, `weight` 1–3).
     - `Invite` — приглашения и отклики (`direction`: `invite` / `apply`, `status`).
     - `PeerReview` — оценки участников друг другом по 4 шкалам (1–5: `contribution`, `deadlines`, `communication`, `quality`, `comment`).
     - В `User` добавлено поле `avgPeerScore`, модель `ProjectMember` связана с `ProjectRole` (`roleId`).
   - Подготовлена SQL-миграция `apps/api/prisma/migrations/20261130000000_smart_team_builder/migration.sql`.
   - Написан seed-скрипт `apps/api/prisma/seed.ts`: 18 навыков, 28 студентов + демо-лидер (`demo@edumatch.local`, пароль `password123`) со случайными навыками/подтверждениями/часами, 2 проекта с 3–4 ролями.

2. **Алгоритмы подбора (TypeScript + тесты)**
   - `apps/api/src/matching/scoreCandidate.ts`:
     - Формула: `0.6 * S_skills + 0.2 * S_time + 0.2 * S_reliability`.
     - Неподтверждённый навык умножается на `0.6`, у новичков без отзывов надёжность `0.6`.
     - Отсекаются кандидаты с `score < 40` или `>= 2` активными проектами; возвращается список причин (`+`, `~`, `−`).
   - `apps/api/src/matching/buildTeams.ts`:
     - Берёт топ-4 кандидата на роль, перебирает комбинации без повторов студента на разных ролях и возвращает 3 лучших варианта по формуле `0.7 * avg + 0.3 * min`.
     - Если на роль нет кандидатов, возвращает сообщение `«Роль X не закрыта»`.
   - Написано 6 юнит-тестов в `apps/api/src/matching/matching.test.ts` (3 на `scoreCandidate`, 3 на `buildTeams`).

3. **API и логика Peer Review**
   - `GET /api/skills` — список навыков.
   - `POST /api/projects` — создание проекта с ролями и требованиями.
   - `GET /api/roles/:id/candidates` — рейтинг кандидатов на роль с метриками и причинами.
   - `GET /api/projects/:id/team-variants` — 3 варианта команды с `teamScore`.
   - `POST /api/roles/:id/invites`, `POST /api/projects/:id/invites/bulk`, `GET /api/invites/my`, `POST /api/invites/:id/accept` — приглашения/отклики; при принятии остальные `PENDING` инвайты на роль закрываются (`CLOSED`).
   - `POST /api/projects/:id/complete` — завершение проекта и открытие Peer Review.
   - `GET /api/projects/:id/peer-reviews`, `POST /api/projects/:id/peer-reviews` — запрещены самооценка, оценка чужих команд и дубликаты. Когда все оценили всех (или прошло 7 дней), пересчитывается `avgPeerScore`, навыки со средним `quality >= 4` получают `verified = true` (`evidenceType = 'peer_review'`), уровень навыка повышается на `+1` (если требовался выше).
   - `GET /api/users/:id/profile` — расширенный профиль (подтверждённые навыки, часы, `avgPeerScore`, трек-рекорд проектов).

4. **Фронтенд (React + Vite)**
   - Форма создания проекта с настройкой ролей, часов и требований по навыкам (`ProjectsPage.tsx`).
   - Панель `SmartTeamBuilderPanel.tsx` в карточке проекта:
     - Вкладка **«Подбор на роль»**: карточки кандидатов с `%`, прогресс-барами 3 метрик и цветными причинами (`+` зелёный, `~` жёлтый, `−` красный).
     - Вкладка **«Сборка команды»**: 3 карточки вариантов с `teamScore` и кнопкой «Пригласить всех».
     - Вкладка **«Peer Review»**: 4 шкалы (1–5) после завершения проекта.
   - Баннер входящих приглашений на роли (`RoleInvitesBanner.tsx`) и расширенный профиль (`ExtendedProfileSection.tsx`).

---

## Как запустить

### 1. База данных, миграция и seed
Убедитесь, что PostgreSQL (и Redis, если нужен для основного приложения) запущен и `DATABASE_URL` в `apps/api/.env` указывает на вашу БД:

```bash
npm run prisma:generate
npx prisma migrate deploy --workspace @edumatch/api
# или: npx prisma db push --workspace @edumatch/api
npm run seed
```

### 2. Юнит-тесты и проверка сборки
```bash
npm test
npm run typecheck && npm run build
```

### 3. Запуск проекта (API + Web)
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000/api`
- Демо-аккаунт владельца проекта: `demo@edumatch.local` / `password123`
- Аккаунты студентов: `student1@edumatch.local` … `student28@edumatch.local` / `password123`

---

## Пошаговый сценарий для живого демо преподавателю

1. **Создание проекта с ролями и требованиями**
   - Войдите как `demo@edumatch.local` (`password123`).
   - На вкладке **Projects** нажмите **New**, создайте проект «Сервис аренды» с ролями `Frontend`, `Backend`, `Дизайн`, задайте часы и требования по навыкам.
2. **Подбор кандидатов с объяснением**
   - Внутри проекта откройте **Smart Team Builder → Подбор на роль**, выберите роль `Frontend`.
   - Покажите карточки кандидатов: процент совпадения, 3 шкалы (`Навыки 60%`, `Время 20%`, `Надёжность 20%`) и цветные причины (`+`, `~`, `−`). Объясните, почему первый кандидат выше второго (например, подтверждённый навык против неподтверждённого).
3. **Сборка 3 вариантов команды**
   - Перейдите на вкладку **«Сборка команды»**.
   - Покажите 3 варианта с `teamScore`, убедитесь, что ни один студент не повторяется на двух ролях. Нажмите **«Пригласить всех»**.
4. **Принятие приглашений и завершение проекта**
   - Войдите под приглашёнными студентами (`studentX@edumatch.local` / `password123`) и нажмите **«Принять»** в баннере приглашений на Dashboard/Projects.
   - Вернитесь под владельцем проекта и нажмите **«Завершить проект»**.
5. **Peer Review и подтверждение навыков**
   - Участники проекта переходят на вкладку **«Peer Review»** и выставляют оценки по 4 шкалам друг другу.
   - После сбора всех оценок система автоматически подтверждает навыки (`verified = true`, `evidenceType = 'peer_review'`) и обновляет `avgPeerScore`.
6. **Проверка результата**
   - Откройте профиль участника: навык отображается со значком подтверждения, а завершённый проект — в трек-рекорде. При повторном подборе в новом проекте `score` этого студента выше.
