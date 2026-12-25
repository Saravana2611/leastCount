# Least Count

A browser-based Least Count game with solo practice and PeerJS live rooms. The game can be hosted as static files on GitHub Pages; you do not need to run the included Node server to play online.

## Play online

1. Publish `index.html`, `style.css`, and `game.js` from your GitHub repository with GitHub Pages enabled.
2. Open the GitHub Pages HTTPS address and select **Create live room**.
3. Share the room invite link or six-character room code.
4. Friends open the link, enter their names, and join. The host starts once at least one other player has joined.

Rooms support 2–6 players. The host's browser deals cards, validates moves, and keeps the room state. Keep that browser tab open for the entire game; closing or refreshing it ends the room. A guest can reconnect to the same host session with the invite link and the same browser storage.

PeerJS uses its public signaling service to establish browser-to-browser WebRTC connections. Some restrictive networks block direct WebRTC connections; those networks may need a TURN relay service and corresponding PeerJS configuration. Room state is not stored on GitHub Pages or a persistent server.

## Run locally

Open `index.html` directly for solo practice. For local live-room testing, Node.js 18+ can serve the files:

```sh
npm start
```

Then open [http://localhost:3000](http://localhost:3000). Internet play still depends on PeerJS connectivity, not on this local server.

## Rules

On a turn, a rank match or a suited sequence touching the discard rank can be played without drawing. Otherwise, play the valid card/set/sequence first, then choose a card from the deck or the previous top discard (under the card just played) to finish your turn.

## Tests

Run the built-in server and rules tests with:

```sh
npm test
```
