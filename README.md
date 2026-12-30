# Ready

A short emergency prep guide and a kanban board, based on The Prepared.

- `data.js`: all guide text and starter tasks. Edit this to change content. Keep task `id`s and checklist order stable, since saved progress refers to them.
- `picks.js`: The Prepared's product picks and store links, by task id.
- `WHY` in `data.js` opens the Guide. `$` on a task is a rough cost range, `m` a rough time, `n` puts it in Next ten, `buy` is the product you chose: [name, link].
- `app.js`, `style.css`, `index.html`: the app. No build step.
- `api/board.js`: reads and writes the shared board in a private Vercel Blob store.
- `/raw` (`raw.html`, `api/raw.js`): hidden page and API for the board's raw JSON. GET `/api/raw` returns it, PUT replaces it. Send the `BOARD_ADMIN_KEY` env var's value in an `x-admin-key` header, or open `/raw?key=...`. Changed records get a new time so devices pick them up; removed ones come back reset.
- `sw.js`: keeps the site working offline.

Anyone with the site link can see and change the board.
