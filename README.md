# wishlist.exe

A shared, customizable wishlist app for gift-giving groups and individual lists. The visual design extends Isaac's original wishlist: textured bone paper, olive window bars, three-circle controls, hard shadows, dashed cards, Instrument Sans and Space Mono.

## What people can do

- Create or join a group using a name, with no password required on the device where a guest joins.
- Share a group link so everyone can find a person and claim a gift anonymously.
- Save a guest wishlist as a reusable account with a unique username and password, preserving its gifts and group memberships.
- Start a private personal draft before signing up, then create an account when ready to save or share it. Drafts expire after seven days.
- Build a quick wishlist from optional interests, gift preferences and drink choices, with a selectable set of suggested gift ideas. Full customization is available afterwards.
- Create a personal wishlist with a permanent sharing link, or join several groups with the same list.
- Customize a theme, accent colors, headline font, card layout, moodboard and favorite color swatches.
- Answer optional prompts about routines, interests, gift preferences, sizes and style. Music lovers can link their Discogs collection or wantlist.
- Add product links and ideas, try product metadata auto-fill, upload photos and mark favorites.
- Keep gift reservations hidden in Surprise Mode. No claim notifications are sent.
- Run a Secret Santa draw inside a group: the group creator sets a title, optional budget, deadline and note, blocks pairs who shouldn't draw each other (couples, partners), then draws names. Each participant privately reveals their own recipient, and nobody draws themselves. A draw with missing or unpublished participants requires the organizer to reset it before revealing recipients again.
- Play White Elephant in a group with a randomized number draw, configurable budget and steal limit, optional final exchange, live turn and gift tracking, and a shareable game board. Group members may take their own turns and the organizer can record turns for guests without wishlists.
- Use Pinterest Beta to select public Pins, suggest gift categories, and import a moodboard and palette when the developer integration is enabled.

A group-only wishlist is editable with the private browser session established at creation. Saving it as an account enables access on additional devices and a separate sharing link. Anyone can browse published groups and lists; only the owner can modify their own list.

## Local development

Requires Node.js 24 or newer.

~~~sh
npm ci
npm run build
npm start
~~~

Open http://127.0.0.1:8080. The default database is `data/wishlist.sqlite` (ignored by Git).

For hot reload, run `npm run dev:api` and `npm run dev` in separate terminals. Vite proxies API requests to port 8080.

~~~sh
npm test
~~~

Tests cover owner privacy, anonymous claims and undo, duplicate reservations, public group lookup, passwordless guest creation, converting a guest to a reusable account, cross-account protection, recovery, theme/Discogs validation, product metadata and the mocked Pinterest OAuth flow, plus Secret Santa draws (derangements, exclusions, recipient privacy and reset).

## Deploy on the NAS

The Docker image serves the React app and its Express API together. SQLite and photos are stored in the persistent `/app/data` volume. Keep the data volume when recreating the container.

Add the new service to the existing UGOS Docker project on the same network as the Cloudflare connector. The UGOS builder may lack Git, so use a local build context and install Git inside the image before cloning the public repository. This follows the inline Dockerfile setup used by the other NAS apps.

~~~yaml
  wishlist:
    build:
      context: .
      dockerfile_inline: |
        FROM node:24-bookworm-slim AS base
        RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
        WORKDIR /app

        FROM base AS build
        RUN git clone --depth 1 --branch main https://github.com/isaacolivamoreno/wishlist.exe.git .
        RUN npm ci --no-audit --no-fund && npm run build

        FROM base
        ENV NODE_ENV=production PORT=8080
        COPY --from=build /app/package.json /app/package-lock.json ./
        RUN npm ci --omit=dev --no-audit --no-fund
        COPY --from=build /app/dist ./dist
        COPY --from=build /app/server ./server
        COPY --from=build /app/shared ./shared
        RUN mkdir -p /app/data /app/releases && chown -R node:node /app
        USER node
        EXPOSE 8080
        HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
        CMD ["node","server/supervisor.mjs"]
    environment:
      APP_ORIGIN: https://wishlist.isaacoliva.io
      DATABASE_PATH: /app/data/wishlist.sqlite
      AUTO_UPDATE: "true"
      UPDATE_INTERVAL: "300"
    volumes:
      - wishlist-data:/app/data
    restart: unless-stopped
    stop_grace_period: 25s
~~~

Add `wishlist-data:` to the existing top-level `volumes:` section. In the existing Cloudflare tunnel, add the public hostname `wishlist.isaacoliva.io` with service type HTTP and the address `wishlist:8080`. Leave the other applications' services and volumes in place. The new app uses its own database and owner sessions. Use a no-cache rebuild when updating the inline Dockerfile or the updater itself so the image contains the latest repository revision.

After recreating the service, check `https://wishlist.isaacoliva.io/api/health` for `ok: true` and the active revision.

The checked-in Docker Compose file also supports a standalone deployment. Set `APP_ORIGIN` to the correct HTTPS hostname. Use the actual HTTPS address in production so session cookies and same-origin checks work correctly.

## Automatic updates

The Docker image starts the wishlist server with its update supervisor. With `AUTO_UPDATE=true` (the default), the running container checks the public GitHub `main` branch every `UPDATE_INTERVAL` seconds (300 by default). It prepares new commits in a separate directory, installs locked dependencies, builds the website, and runs the tests while the current server continues serving requests. A successful build is switched into service after a health check. Failed builds leave the previous release running, and failed startups restore it automatically.

The SQLite database and photos are stored at `/app/data`; release folders are separate from that data. The active release and the previous release are retained in the container, so ordinary container restarts reuse the last healthy revision. Recreating the container starts from the image and fetches later revisions as needed. Changes to the Dockerfile, OS packages or the supervisor require an image rebuild. Set `AUTO_UPDATE=false` to stop polling.

Push to `main` only after the owner approves the change, because the NAS will pick up successful updates automatically.

## Pinterest Beta

Public Pin links are supported without an account connection. To enable the board and Pin picker, register the app through [Pinterest Developers](https://developers.pinterest.com/docs/getting-started/connect-app/) and obtain approval for the integration. For production use, [request Standard access](https://developers.pinterest.com/docs/key-concepts/access-tiers/).

Configure this exact redirect URI with Pinterest:

`https://wishlist.isaacoliva.io/api/pinterest/callback`

Provide the approved app's `PINTEREST_CLIENT_ID` and `PINTEREST_CLIENT_SECRET` as private container environment variables. The app requests only `boards:read,pins:read` and reads public boards. The OAuth connection is temporary and tokens are held only in server memory. For initial Trial access, the connected picker displays public Pins, gift-type filters and a temporary moodboard and palette preview. When a selected Pin has no color metadata, its public thumbnail can be sampled in memory. Manual public Pin references can be added separately.

The connected import features require Pinterest's approval for saving selected public Pin metadata, displaying it on shared wishlists and applying suggested colors. Set `PINTEREST_IMPORT_APPROVED=true` in the container environment only after receiving that permission. Until then, connected browsing is read-only.

The privacy page is `/privacy`. Describe the Pin picker, public moodboard and gift classification in the Pinterest app review. The connection feature is disabled until the application credentials are supplied. See the [Pinterest OAuth setup guide](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/) and [developer guidelines](https://developers.pinterest.com/terms/).

## Why the setup questions are designed this way

The prompts help recipients express what they actually want without turning setup into a long survey.

- Specific wishes, current needs and a few desired gifts are based on research showing that recipients value gifts they expressly request. [Gino and Flynn, 2011](https://www.gsb.stanford.edu/insights/give-them-gift-theyre-expecting).
- Questions about routine, size, preferred materials, brands and things to avoid support practical gift choices. [Baskin et al., 2014](https://academic.oup.com/jcr/article-abstract/41/1/169/1810280).
- Experience, handmade and shared-activity options reflect research about the relationship benefits of experiential gifts. [Chan and Mogilner, 2017](https://academic.oup.com/jcr/article-abstract/43/6/913/2632328).

All prompts are optional. The hobby and drink selections suggest starting gift ideas; they never publish automatically.
