# Studio PLT screen

In-studio display board: class countdown, member leaderboard, reviews, weather
and staff messages. React + Vite front end, one Express server (`server.js`).

| Page | Purpose |
| --- | --- |
| `/studio-plt/Layer1` | The reception screen (LP, 1720 × 516): all the widgets |
| `/studio-plt/Studio` | The studio screen (1L, 1920 × 1080): only the message |
| `/studio-plt/Admin` | Overview, messages, leaderboard, classes, team and your account |
| `/studio-plt/Login?token=…` | Unlocks a screen (`SCREEN_LOGIN_TOKEN`). Add `&screen=studio` to open the studio screen afterwards. Signed-in admins don't need it |

`/healand-clinic/` is a separate widget (1920 × 1080) for another brand:
Christmas decorations swinging in the top left corner, with snow down the left
side that bounces off them or breaks, on a transparent background. It is a static
page in the `healand-clinic` folder, open to anyone with the link. `npm start`
serves it, `npm run dev` doesn't. `/healand-clinic/snow/` is the same snow over the
whole screen, without the decorations.

The live Nginx only forwards `/studio-plt`, so both links need this in
the same `server` block, then `sudo nginx -t && sudo systemctl reload nginx`:

```nginx
location /healand-clinic {
    proxy_pass http://127.0.0.1:3000;
}
```

Messages, the leaderboard and the class routine are stored in SQLite.
`GOOGLE_API_KEY` and `BRANCH_SHEET_ID` are only needed for the one-time sheet
import and can be removed from `.env` afterwards.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm start` | Front end with hot reload / the server |
| `npm test` | Tests for CSV uploads, messages, accounts and the admin API |
| `npm run admin:master` | Create the master admin, or reset their password |
| `npm run db:import-sheet` | One-time copy of the Google Sheet into SQLite |
| `npm run db:backup -- <folder>` | Copy the database, keeping the newest 14 |

## Messages

A message shows on the reception screen, the studio screen or both. It can have its own fonts, sizes, colours and animation, a countdown to
a date (it goes down at midnight, UK time) and a QR code. The choices are listed
in `server/messageOptions.js`, and how they look is in
`src/component/messageStrip.css`.

QR codes go through `APP_URL`, so scans can be counted. On localhost they hold
the link itself and nothing is counted.

## Admin accounts

The master admin invites staff by email from the Team page, and can switch
them off or remove them. Staff can change everything except the team. People
sign in with their email and password, or with a Google account that uses the
same email. Google alone never gives access: the person has to be invited first.

If nobody can sign in, run `npm run admin:master` on the server.

Settings in `.env` (restart the server after changing them):

```sh
# Public address of the site, no slash at the end. Used in emailed links and
# for Google. Without it, links point to localhost.
APP_URL=https://your-domain/studio-plt

# Google sign-in. Without these two, the button is hidden.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Any SMTP account. Gmail: smtp.gmail.com, port 465 and an App Password.
# Without it, invitation links have to be copied and sent by hand, and
# "Forgot password?" can't send codes.
SMTP_HOST=
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
# Optional: a different sender address and name (default: SMTP_USER, Studio PLT).
MAIL_FROM=
MAIL_FROM_NAME=
```

To get the Google values: in Google Cloud Console, open Google Auth Platform,
create an OAuth client of type "Web application", and add these redirect URIs:

- `https://your-domain/studio-plt/api/admin/google/callback`
- `http://localhost:3000/studio-plt/api/admin/google/callback` (for local use)

Then publish the app under Audience, or only listed test users can sign in.

## CSV files

- Leaderboard: `First name, Last name, Total visits` (Momence's customer
  attendance report). Rows such as `100+` are skipped.
- Class routine: `DayOfWeek, ClassName, Instructor, StartTime, Duration`, with
  times like `6:30 PM` and the duration in minutes.

## First deployment of the SQLite version

Run these on the VPS, as the user that runs the app. Needs Node 20.19 or newer.

1. Create a folder for the database outside the project, owned by that user:

   ```sh
   sudo install -d -m 700 -o "$USER" /var/lib/studio-plt
   ```

2. Add to `.env`:

   ```sh
   DB_PATH=/var/lib/studio-plt/studio-plt.sqlite
   ```

   Also add the settings from [Admin accounts](#admin-accounts).

3. Install, import the sheet, create the master admin and build. Run
   `npm install` on the VPS itself: SQLite has a system-specific part, so don't
   copy `node_modules` from another machine.

   ```sh
   npm install
   npm run db:import-sheet
   npm run admin:master
   npm run build
   ```

4. Restart the server, reload the in-store screens so they pick up the new
   version, then upload the latest Momence CSV at `/studio-plt/Admin`.

5. Add a daily backup with `crontab -e`, using the real project path:

   ```
   0 3 * * * cd /path/to/studio-plt && npm run -s db:backup -- /var/lib/studio-plt/backups
   ```

6. In the site's Nginx `location` block, pass on the visitor's IP (see `nginx`),
   then run `sudo nginx -t && sudo systemctl reload nginx`. Without it, failed
   logins by anyone count against everyone:

   ```nginx
   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
   ```

The admin login needs HTTPS (or `localhost`).

## Later updates

```sh
npm run db:backup -- /var/lib/studio-plt/backups
git pull
npm install
npm run build
```

Then restart the server. The database upgrades itself when the server starts.
