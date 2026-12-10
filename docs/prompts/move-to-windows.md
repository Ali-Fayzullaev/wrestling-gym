# Промпт: перенос работы над проектом на компьютер с Windows

## Что переносится, а что нет

Проект живёт не на этом Mac, а в облаке. Переносить данные не нужно, на Windows нужно только настроить рабочее место.

| Что | Где живёт | Нужно ли переносить |
| --- | --- | --- |
| Код, документы, история | GitHub, `Ali-Fayzullaev/wrestling-gym` | Нет, достаточно `git clone` |
| Данные клиентов, оплаты | Supabase, проект `iefenyuzpuigsytndfoy` | Нет, база в облаке |
| Сайт | Vercel, `adilkhan-club.vercel.app` | Нет |
| Деплой | GitHub Actions, секреты в настройках репозитория | Нет, работает сам после слияния в `main` |
| `.env.local` | Только на Mac, локальные ключи | Нет, на Windows создаётся заново |

## Что сделать на Mac до переезда

1. Закоммитить или скопировать папку `docs/prompts/`, её пока нет в git.
2. Удалить с Mac временные файлы со списками учеников: `~/Desktop/utrennyaya-gruppa-import.csv`. В них есть имена и телефоны, переносить их не нужно.
3. На Windows понадобятся логины: GitHub, Supabase и Vercel (аккаунт владельца), Claude.
   Пароли и ключи никуда не пересылать: ни в чат, ни в мессенджер.

## Промпт для Claude Code на Windows

Сначала установите Claude Code на Windows. Откройте его в пустой папке и отправьте промпт ниже.

```
Привет. Я переношу работу над проектом на этот компьютер с Windows. Настрой рабочее место
так, чтобы здесь можно было делать всё то же, что на Mac: править код, запускать тесты,
вносить учеников в production и следить за деплоем.

Проект: внутренний сервис учёта абонементов зала борьбы (Next.js 16, TypeScript, Supabase,
Vercel). Репозиторий: https://github.com/Ali-Fayzullaev/wrestling-gym
Production: сайт https://adilkhan-club.vercel.app, Supabase-проект iefenyuzpuigsytndfoy
(eu-central-1). Деплой только через GitHub Actions: зелёный CI на main, потом миграции, потом
Vercel. Данные уже в облаке, ничего копировать не нужно.

Работаем внутри WSL2 (Ubuntu), не в обычном Windows. Причины: скрипты бэкапа написаны на bash,
локальному Supabase нужен Docker, Prettier ждёт окончания строк LF, а PowerShell портит вывод
`pnpm db:types` (пишет UTF-16).

Порядок. После каждого пункта проверь, что он сработал. Если нужно моё действие (установщик,
вход в аккаунт, перезагрузка), остановись и скажи, что нажать.

1. Проверь, что есть WSL2 с Ubuntu (`wsl -l -v`). Если нет: `wsl --install -d Ubuntu`,
   перезагрузка, создание пользователя.
2. Docker Desktop для Windows: включи "Use the WSL 2 based engine" и интеграцию с Ubuntu
   (Settings → Resources → WSL integration). Проверь `docker run hello-world` внутри Ubuntu.
3. Внутри Ubuntu:
   - git, curl, unzip, build-essential;
   - nvm и Node 24 (версия в .nvmrc);
   - `corepack enable` (pnpm возьмётся из packageManager в package.json);
   - GitHub CLI (gh);
   - postgresql-client (нужен для scripts/backup).
4. `git config --global core.autocrlf input`, затем клонируй репозиторий в домашнюю папку Linux
   (~/wrestling-gym), НЕ в /mnt/c: там всё медленно и ломаются окончания строк.
5. Код открывай через VS Code с расширением WSL (`code .` из Ubuntu), Claude Code тоже запускай
   внутри Ubuntu в папке проекта. Дальше прочитай CLAUDE.md и следуй ему.
6. `pnpm install`, затем `pnpm exec playwright install --with-deps chromium`.
7. Входы (каждый делаю я сам в браузере; токены и пароли в чат не пиши и у меня не проси):
   - `gh auth login`;
   - `pnpm supabase login`;
   - `pnpm dlx vercel@65.14.0 login`, потом `pnpm dlx vercel@65.14.0 link --project adilkhan-club`.
8. Локальная база: `pnpm supabase start -x studio,imgproxy,vector,logflare,edge-runtime,storage-api,realtime,supavisor,postgres-meta`,
   затем `pnpm db:reset`. Создай .env.local: значения API_URL, PUBLISHABLE_KEY, SECRET_KEY из
   `pnpm supabase status` запиши в SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY.
   Это локальные ключи, не production.
9. `pnpm check` должен быть зелёным: типы, линтер, формат, unit, интеграция, сборка, e2e.
   Если что-то падает только здесь, а на CI зелёное, ищи причину в окружении (CRLF, Docker,
   память WSL) и не меняй код и тесты, чтобы стало зелено.
10. Проверка доступа к production, только чтение:
    - `pnpm supabase projects list`: проект iefenyuzpuigsytndfoy виден;
    - `pnpm -s supabase db query --remote=iefenyuzpuigsytndfoy --yes --read-only "select count(*) from public.clients"`: число, не ошибка;
    - `gh run list --workflow "Deploy production" -L 3`: последние деплои видны.
11. Подключи MCP, которые описаны в CLAUDE.md (context7, playwright; supabase и vercel через
    коннекторы claude.ai, если они есть). Если какой-то не подключается, просто сообщи.

Правила, пока настраиваешь:
- В production ничего не меняй: только запросы на чтение (--read-only).
- Не коммить .env.local и любые ключи. Перед коммитом:
  `git diff --cached | grep -iE "service_role|secret|password|eyJ"` должно быть пусто.
- Имена и телефоны учеников не выводи в логи и не сохраняй в файлы проекта.

В конце дай короткий отчёт: что установлено, какие версии (node, pnpm, supabase, gh, docker),
что прошло в pnpm check, что виден production, и что осталось сделать мне.
```

## После настройки

Вносить учеников по фото тетради можно так же, как раньше: промпт в
[notebook-photo-import.md](notebook-photo-import.md), готовый список отправить в Claude Code на Windows.
