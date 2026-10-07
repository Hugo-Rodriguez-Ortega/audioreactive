---
name: project_audioreactive_rescate_arproj
description: "Cómo se rescató PIKOTEO el 2026-09-28 (arproj de 0 bytes) y dónde viven de verdad los proyectos: IndexedDB por perfil de Chrome y por origen."
metadata:
  node_type: memory
  type: project
  originSessionId: 13c0c77a-dd3a-4e93-9749-c2d681794394
  modified: 2026-09-28T17:07:58.990Z
---

On 2026-09-28 Hugo's «⤓ Exportar» of PIKOTEO left `PIKOTEO.arproj` at 0 bytes: Chrome's save dialog creates the file empty, and the 1.3 GB write never landed. The UI said nothing either way. The exact trigger was never pinned down (a tab closed mid-write is the likeliest). The write itself works: 1.3 GB in 3 s in isolation.

The project was intact in IndexedDB and was rescued as `~/Desktop/General/PIKOTEO/Animado/audioreactive/PIKOTEO-rescatado.arproj`. A raw copy of the database is in `~/Desktop/General/PIKOTEO/Animado/RESCATE-IndexedDB-2026-09-28/`.

**Where projects really live:** Chrome IndexedDB, **per profile AND per origin**. Hugo works in **Chrome «Profile 10»** on `http://localhost:5173`. «Profile 2» (the one Claude-in-Chrome and `open` land on) is a different database with old projects. `127.0.0.1` or another port would be yet another database.

**Rescue recipe (no risk to the real profile):**
1. Copy `~/Library/Application Support/Google/Chrome/Profile 10/IndexedDB/http_localhost_5173.indexeddb.{leveldb,blob}` into `<tmp>/Default/IndexedDB/` and delete `LOCK`.
2. Launch it with Playwright: `launchPersistentContext(tmp, { channel: 'chrome' })`. Use real Chrome so the leveldb version matches.
3. Go to `localhost:5173/package.json`, so the app never boots or autosaves.
4. `await import('/src/store/projectFile.ts')`, then `exportProjectFile(id)`. Download it with an `<a download>` and catch it with `page.waitForEvent('download')`.

**Why:** a failed save looks like data loss, but IndexedDB almost always still has everything: the export's `flush()` runs first.

**How to apply:** if Hugo reports a lost or broken project, back up that IndexedDB directory BEFORE opening the app, then follow the recipe. See [[project_audioreactive_stack]].
