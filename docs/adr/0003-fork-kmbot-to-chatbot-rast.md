# Fork kmbot into HS2JFW/chatbot-rast for RAST customizations

**Chat.RAST** is maintained as a dedicated fork at `https://github.com/HS2JFW/chatbot-rast` (with `d:\chat.rast.or.th` as its local working tree) and deployed to Coolify from that repository, replacing the earlier upstream-only deployment approach.

## Considered Options

- **Fork into `HS2JFW/chatbot-rast` (chosen)**: Enables RAST-specific customizations in `bot/widget_routes.js` (dynamic `WIDGET_ALLOWED_ORIGINS` for `member.rast.or.th`) and `bot/public/widget.js` (custom launcher and avatar image URLs) without modifying the upstream `bu.ac.th` repository.
- **Deploy directly from upstream `git.bu.ac.th/pornchai.s/kmbot.git`**: We did this initially and dropped it because RAST required widget CORS and branding changes that belong in a RAST-owned repository.

## Consequences

- Upstream `kmbot.git` updates must be merged manually via an `upstream` git remote when desired.
- `.env` must remain gitignored so local Coolify API tokens are never pushed to the public GitHub repository.
