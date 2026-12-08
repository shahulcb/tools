# Admin panel

`/admin` is a separate area with its own username and password sign-in. It has nothing to do with the main website's
launch token that opens the tools. **There is only ever one admin account.** The panel itself is empty for now, with
three pages: **Panel**, **Login activity** and **Settings**. The Panel page is where the ID types are managed.

## Set it up

1. **A signing key** for the session cookie: set `ADMIN_SESSION_SECRET` to at least 32 random characters
   (`openssl rand -base64 48`). Without it sign-in is switched off and says so.
2. **A MongoDB database**: set `MONGODB_URI` to its connection string (for example from MongoDB Atlas) and, if you like,
   `MONGODB_DB` (default `counter_tools`). Locally put both in `.env.local`, which git ignores. In production set them in
   your host's dashboard (on Atlas, allow the host's IP addresses under Network Access). Never put a real connection
   string in `.env.example` or any file that is committed.
3. **Create the admin** (asks for the password, hidden):

       pnpm admin:create <username>

   It prints a **recovery code once**. Write it down. Usernames are 3 to 32 lowercase letters, digits, dots, dashes or
   underscores. Passwords need 12 characters or more. A second admin cannot be created: the database refuses it.

Then open `/admin/login`.

## Forgot the password

On the sign-in page choose **Forgot password?**, then enter the username, the recovery code and a new password. That
sets the password, signs the admin out everywhere, and shows a **new recovery code once**; the old one stops working.
Typing the code in lower case, or without the dashes, is fine.

If the recovery code is lost too, someone with access to the server's settings can run `pnpm admin:create --reset`.

## ID types

**Built-in types.** Below the added types, the Panel lists every ID type that comes with the tools (each once, with the tools
that list it, marked Default or Adjusted). When a document's layout changes, choose **Adjust**, open a new sample, mark front
and back, and save. The tools then cut that type with the marked boxes instead of their own layout reader, the next time
staff open the tool. **Reset to the tool's own** removes the rule. Only the boxes are saved (collection `builtin_overrides`);
the name, tools and id stay as written in code, and the sample is never uploaded.

The **Panel** page (`/admin`) shows the ID types an admin added as cards, each with Edit and Delete, and a **New ID type**
button. They are added to **ID Lamination** and **ID PVC Print**, with their own cutting rules. (`/admin/id-types` still
works as an address and leads to the Panel; the editor is at `/admin/id-types/new` and `/admin/id-types/<id>`.)

- **The fixed types are not touched.** Each tool's built-in types (written in code, with their own tested cutting
  rules) stay exactly as they are. Types added here come **after** them in the tool's picker, in the tool or tools chosen.
  In ID PVC Print, "Other (Auto detect)" stays last.
- **Adding one.** On the Panel, choose **New ID type**, give it a name and tick where it is listed. Then **open a sample document** (a
  PDF or an image) and mark the **front** and the **back** on it with the same four-corner marking tool staff use for a
  manual crop. **Find the cards for me** gives a first guess. The picture under each side is exactly what staff will get
  from a file laid out the same way. A card with no back can be saved with just a front.
- **The sample is never kept.** It is opened in the admin's browser only to draw the boxes on, and is never uploaded.
  Only the name, where it is listed, and the box corners (as fractions of a page) are saved, in the `id_types`
  collection. To change a rule later, open a sample again; the saved rule is shown on it straight away, so it doubles as a
  check against another sample.
- **How the tools use it.** A saved rule is that type's official layout, so it comes before a remembered crop or the
  automatic one. A portrait card is turned to landscape, as for the fixed types. A file with fewer pages than the rule
  needs simply gives the cards it can. Staff can still adjust a crop by hand for one file.
- **How the tools find them.** The tools ask `/id-types` (it needs the same session as the tools) for a list of names and
  corner positions. If that fails, or no database is configured, the tools carry on with their fixed types.
- **Limits.** Names are 2 to 40 characters and can't repeat (the database refuses a repeat, whatever the case), nor
  reuse a fixed type's name. At most 100 added types. Every field is checked again on the server.
- **Fixed positions.** The rule is a fixed place on the page. It suits documents that always have the same layout. A PDF
  that moves the card around from file to file would need something smarter.

## Settings

`/admin/settings` holds the account changes. Both ask for the current password again, and wrong passwords count toward the
same lock as signing in.

- **Change username.** The admin stays signed in under the new name.
- **Change password.** It refuses a weak password and one that is the same as the current one. When it works, **every
  session ends, this browser included**, and the sign-in page says why. The recovery code stays as it was.

## Login activity

`/admin/activity` lists the latest 100 entries, newest first, each with the time (in the viewer's own time zone), what
happened, the username typed, the IP address and the device (for example "Chrome on macOS"):

- signed in, a wrong username or password, and a lock after too many wrong tries (written down once, when it starts,
  so someone hammering a locked name can't fill the list)
- signed out
- password changed, username changed, password reset with the recovery code, and a wrong recovery code

Passwords and recovery codes are never recorded, only the name that was typed. The IP address is the one the host
reports for the visitor (the first `x-forwarded-for` address, as on Vercel); on a laptop it shows as `::1` or "unknown".
A visitor can make up that header on a host that doesn't set it itself, so treat it as a clue, not proof. MongoDB
removes entries after 90 days by itself.

## What is stored

Only the one admin: a username, a salted scrypt hash of the password, a salted hash of the recovery code, and a few
counters. The password and the recovery code are never stored, so they can't be looked up again, only replaced. Nothing
about the tools' users, and nothing from the files they open, which stay in their browser. Four collections are created
the first time they are needed: `admin` (one document, under the fixed id `admin`), `login_attempts` (wrong-try counts,
removed by MongoDB after 24 hours), `login_activity` (the list above, removed after 90 days) `builtin_overrides` (new cutting for built-in types) and `id_types` (the ID types
added in the panel: a name, where each is listed and its cutting coordinates, never a document).

## How it is protected

- **Passwords** are hashed with scrypt, and the cost is stored with the hash so it can be raised later.
- **Wrong tries** are counted for each name typed at sign-in, whether or not it exists, and separately for password
  recovery. Five lock that name (or recovery) for 15 minutes. A wrong name and a wrong password get the same answer, so
  nobody can find out which name is real.
- **Changing the username or password** needs the current password, and wrong ones count toward the same lock.
- **The session cookie** is signed, `HttpOnly`, `SameSite=Strict`, only sent to `/admin`, and `Secure` over HTTPS. It
  lasts `ADMIN_SESSION_HOURS` (8 by default).
- **Every admin page and action checks the sign-in against the database,** so a changed password ends every session
  already open, and so does a changed username in any other browser. The proxy only does a quick first look, to send
  visitors with no cookie to the sign-in page.
- **Admin pages** are never cached and cannot be put in a frame. Forms start empty each time you arrive at them, so a typed
  but unsent password or a half-made change doesn't reappear (see `src/app/admin/fresh-on-visit.tsx`).
- **Sign out** removes the cookie from that browser. It does not end the same session in another browser; changing the
  password does that.

## Tests

Unit tests run the rules against an in-memory store. To also run them against a real MongoDB, which is how the
one-admin guarantee is proved, point `MONGODB_TEST_URI` at a cluster; it works in a database of its own that it
deletes afterwards:

    MONGODB_TEST_URI="mongodb+srv://…" pnpm test

The browser tests in `e2e/admin.spec.ts` need `E2E_MONGODB_URI` and skip themselves without it. They use a database
called `tools_e2e`, emptied and given a fresh admin before every run.

## Where the code is

| | |
|---|---|
| `src/lib/admin/admins.ts` | the rules: sign-in, lockout, one admin, change username and password, forgot password |
| `src/lib/admin/activity.ts` | writes the login activity (never lets a failure get in the way of signing in) |
| `src/lib/admin/mongo-store.ts` | the MongoDB storage (and `memory-store.ts` for tests) |
| `src/lib/admin/` (rest) | password hashing, recovery codes, the session cookie, the guard used by pages |
| `src/app/admin/` | the sign-in, forgot-password, panel, settings, login-activity and ID type pages, and their actions |
| `src/app/admin/admin-frame.tsx` | the layout every signed-in page shares: a dark sidebar (a slide-in menu on phones), a slim top bar with the theme switch, and the account block with Sign out |
| `src/features/id-card/custom-types.ts` | what an added ID type is, its validation, and how a rule becomes cut-outs (shared by the panel, the server and the tools) |
| `src/lib/id-types/` | where added ID types are kept, and `src/app/id-types/route.ts` is what the tools read |
| `src/proxy.ts` | the quick first check for `/admin` |
| `scripts/create-admin.mjs` | the command that creates the admin and resets the password |
