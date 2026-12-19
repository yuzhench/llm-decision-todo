# LLM Decision Making: team to-do list

A static page for GitHub Pages. The list is stored encrypted in `data/vault.json` (AES-256-GCM, key from the team password with PBKDF2, 600,000 rounds). Without the password nobody can read it, even though the repository is public.

- **Use:** open the page, enter your name and the team password. Changes save by themselves. If two people edit at once, both edits are kept; if both change the same field of the same task, the later one wins.
- **Set up once (owner):** create a fine-grained GitHub token limited to this repository with "Contents: read and write", then paste it under Settings. It is stored inside the encrypted list, so everyone with the password can save. Anyone who has the password can therefore write to this repository, and to nothing else.
- **Files:** `config.json` (repository), `vault.js` (encryption and merging), `tools/make_vault.mjs` (creates the first encrypted list).
