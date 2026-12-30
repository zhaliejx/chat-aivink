# Aivink AI Agent

Browser-based AI workspace with Discord OAuth, a server-enforced daily request allowance, and an admin console at `/#admin`.

## Credit accounting

The backend stores request units (1 unit = 1 model request). The UI displays credits as request units / 50. A plan with 10 daily credits therefore receives 500 requests per PHT calendar day. Resets are checked server-side using `Asia/Manila`; unused allowance does not roll over.

## Setup

1. Create a PostgreSQL database.
2. Copy `.env.example` to `.env.local` and configure the database, Discord OAuth app, auth secret, administrator Discord ID, and OpenAI-compatible model provider.
3. In the Discord Developer Portal, add the exact redirect URL from `DISCORD_REDIRECT_URI` to OAuth2 Redirects. Local default: `http://localhost:3000/api/auth/discord/callback`.
4. Install and initialize:

```bash
npm install
npx prisma db push
npm run dev
```

5. For production, set the same environment variables in your hosting provider. Set `DISCORD_REDIRECT_URI` to `https://aivink.xyz/api/auth/discord/callback` if deploying on the main domain.

## Admin

Set `ADMIN_DISCORD_IDS` to a comma-separated list of Discord user IDs. Admins sign in normally, then open `/#admin`. Admin APIs verify the Discord ID server-side.

## AI provider

The chat endpoint uses an OpenAI-compatible `POST {AI_BASE_URL}/chat/completions` streaming API. Configure `AI_BASE_URL`, `AI_API_KEY`, and `AI_MODEL`. The API key stays server-side.

## Production notes

- Use PostgreSQL; do not deploy with a local ephemeral database.
- Configure HTTPS and a strong `AUTH_SECRET`.
- The first version includes plan creation and global prompt management. Plan assignment, model/provider controls, user search, and usage analytics are follow-on admin features.
- A failed provider request is refunded. Successful requests consume one request unit (1/50 credit).


## Personal workspace features

The workspace includes account-scoped projects, project categories, reusable skills, and personal settings.

- Projects and categories are private to the signed-in Discord account.
- Skills contain reusable instructions. Enabled skills selected in the workspace are added to the system context for chat requests.
- Opening a project attaches its title and description as context to the chat request.
- Settings persist theme, accent color, Enter-to-send behavior, compact layout, and prompt suggestions.
- New Prisma models are defined in \`prisma/schema.prisma\`.

After deploying the schema changes, run this once against the production database:

\`\`\`bash
npx prisma db push
\`\`\`

Do not run the migration against a different database than the one configured by the production \`DATABASE_URL\`.
