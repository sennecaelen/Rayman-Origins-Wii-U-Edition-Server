# Rayman Origins: Wii U Edition - server

The room server for online co-op in [Rayman Origins: Wii U Edition](https://github.com/sennecaelen/Rayman-Origins-Wii-U-Edition), a
fan-made native Wii U version. It runs on Cloudflare Workers, so there is no machine to look after and no port to open.

Two players join a room with a 4-letter code, and the server passes their button presses on to each other over a WebSocket. Both
consoles run the game themselves. There is no game data here, no accounts, and nothing is stored.

Online co-op is still being tested and is not in a release of the game yet.

## Put it on Cloudflare

1. In the Cloudflare dashboard: **Workers & Pages** > **Create** > import a repository, and choose this one.
2. Name the Worker `rayman-origins-server`, the same name as in `wrangler.jsonc`. No build command is needed; the deploy command is
   `npx wrangler deploy`.
3. Open the address you get. It should say that the server is running. From then on each push to `main` updates it.

With your own domain: add it to the Worker under **Settings** > **Domains & Routes**. The console connects over plain `ws://`, so
**Always Use HTTPS** has to be off for that address.

Then check it the way the game uses it (Python 3.8 or newer, no packages):

    python3 check.py rayman-origins-server.your-name.workers.dev

## In the game

`sd:/rayman/online.txt`:

    server = ws://rayman-origins-server.your-name.workers.dev

## How much it can handle

Each console sends about 60 small messages per second. Cloudflare counts 20 messages as one request, so a room uses about 21,600
requests per hour. The free plan has 100,000 a day, which is roughly 4.5 hours of play per day for all rooms together.

## Good to know

- Traffic is not encrypted: the Wii U's own TLS does not get along with today's web servers. It holds button presses and which
  level and character were chosen.
- Whoever knows a room's code can take the free place in it. A player who loses the connection keeps the place for a minute.
- Players never get each other's IP address.

## Tests

    python3 -m http.server

and open `http://localhost:8000/test/test.html`. The messages are described at the top of `src/worker.js`.
