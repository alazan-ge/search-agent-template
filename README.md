# Search Agent templates

Templates for the Search Agent app. The app lists them under Templates → Library and installs or updates them from here.

## Layout

- `index.json` lists every template: id, name, description, domain, file and `updatedAt`. It is generated; do not edit it by hand.
- `templates/<domain>/<name>.json` holds one template each, in the shape the app exports.

## Adding or changing a template

1. Put the template file under `templates/<domain>/`.
2. Raise `updatedAt` (epoch milliseconds) when you change an existing template, so installed copies see an update.
3. Run `node scripts/library.mjs index`, then `node scripts/library.mjs check`.
4. Open a pull request. The same check runs there.

## No credentials

A template must not carry a login. The check rejects:

- `authorization`, `cookie`, API-key and similar headers with a literal value
- JSON Web Tokens anywhere in the file
- literal values for names like `access_token`, `password` or `secret`

If a site needs a token, reference a secret variable instead, for example `authorization: Bearer {{global.myToken}}`, and say so in the description.

## Telegram templates

`templates/t.me/` holds the Telegram templates. They name the `telegram` provider and its settings, with the channel as a variable (`channel`), and carry no login: the api_id, api_hash and session are entered in the app and stay on the phone. A user must connect Telegram in the app before such a template can run.

## Your own repository

The app reads this repository by default and can read others as well (Library → repositories). Another repository needs the same layout: an `index.json` and the template files under `templates/`. Copy `scripts/library.mjs` to build the index and run the check.

Templates may contain scripts that run on the phone. Only templates merged into `main` are served to the app.
