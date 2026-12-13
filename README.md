<!-- README template: Solvro/pm-testownik/docs/readme/template.md -->

<p align="center">
  <a href="https://testownik.solvro.pl">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/logo-full-dark.svg">
      <img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/logo-full.svg" width="285" alt="Testownik">
    </picture>
  </a>
</p>

<h1 align="center">Web app</h1>

<p align="center">Turn your course material into quizzes and practice until it sticks, with AI help when you need it.</p>

<p align="center">
  <a href="https://testownik.solvro.pl">Open Testownik</a> ·
  <a href="https://testownik.solvro.pl/api/">API documentation</a> ·
  <a href="https://github.com/Solvro/web-testownik/issues/new/choose">Report a problem</a>
</p>

## <img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/terminal.svg" alt=""> Local setup

Use **Node.js 22** and **pnpm 10**. The exact pnpm version is set in [package.json](./package.json). Run all commands from the repository root.

```bash
git clone https://github.com/Solvro/web-testownik.git
cd web-testownik
pnpm install
cp apps/web/.env.example apps/web/.env.local
```

Start the [backend](https://github.com/Solvro/backend-testownik) and check the settings in `apps/web/.env.local`.

- `NEXT_PUBLIC_API_URL` points to `http://localhost:8000/api` by default.
- Set `NEXT_PUBLIC_SITE_URL` to `http://localhost:3000`.
- Set `JWT_SECRET` and `INTERNAL_API_KEY` to the same local values as in the backend's `.env` file.

```bash
pnpm dev
```

Open [localhost:3000](http://localhost:3000).

## <img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/book-open.svg" alt=""> Project structure

- [`apps/web`](./apps/web) contains the Next.js app. The interface uses React, Tailwind CSS and shadcn/ui. TanStack Query fetches data from the API, and PeerJS syncs sessions between devices.
- [`packages/core`](./packages/core) contains the TypeScript types, validation schemas and quiz logic published as the `@testownik/core` workspace package.

## <img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/list-checks.svg" alt=""> Useful commands

| Task                               | Command                          |
| ---------------------------------- | -------------------------------- |
| Start the development server       | `pnpm dev`                       |
| Run the Vitest tests once          | `pnpm test --run`                |
| Check types and ESLint rules       | `pnpm typecheck` and `pnpm lint` |
| Check formatting                   | `pnpm format:check`              |
| Format files                       | `pnpm format`                    |
| Build and start the production app | `pnpm build` and `pnpm start`    |

## <img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/git-pull-request.svg" alt=""> Contributing

1. [Report a bug, suggest an idea or ask a question](https://github.com/Solvro/web-testownik/issues/new/choose). If the problem only affects the API or database, [report it in the backend repository](https://github.com/Solvro/backend-testownik/issues/new).
2. If you don't have write access, create a fork. Name your branch `type/number-description`, e.g. `fix/87-date-display`. Leave out the number if there is no issue.
3. Follow [Conventional Commits](https://www.conventionalcommits.org/), e.g. `fix(quiz): correct date format`.
4. Run the tests and check types, ESLint rules and formatting. In the pull request, describe what changed and how to verify it.

<details>
<summary>Branch names and commit format</summary>

Use the prefixes `feat/`, `fix/`, `hotfix/`, `design/`, `refactor/`, `test/` or `docs/`. For example, a branch for editor changes could be `design/45-quiz-editor`.

Commit messages follow the format `type(scope): description`. The scope is optional. The most common types are `feat`, `fix`, `docs`, `refactor`, `test` and `chore`.

</details>

---

<p align="center">
  <strong>Web</strong> ·
  <a href="https://github.com/Solvro/mobile-testownik">Mobile</a> ·
  <a href="https://github.com/Solvro/backend-testownik">Backend</a> ·
  <a href="https://github.com/Solvro/emails-testownik">Emails</a> ·
  <a href="https://github.com/Solvro/pm-testownik">Project Management</a>
</p>

<p align="center">
  <a href="https://solvro.pwr.edu.pl/"><img src="https://raw.githubusercontent.com/Solvro/pm-testownik/main/docs/readme/powered-by-solvro.svg" alt="Powered by KN Solvro"></a><br>
  Wrocław University of Science and Technology · <a href="mailto:testownik@solvro.pl">testownik@solvro.pl</a>
</p>
