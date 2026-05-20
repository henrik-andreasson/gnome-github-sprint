# GitHub Sprint Issues — GNOME Shell Extension

Shows the issues from your **current sprint** in a GitHub Project V2 right in the GNOME top bar. Click the indicator to see the full list; click any issue to open it in your browser.

## Requirements

- GNOME Shell 45, 46, 47, or 48
- `curl` (pre-installed on virtually all Linux distros)
- A GitHub **Personal Access Token**

## Installation

```bash
# 1. Copy the extension to your local extensions folder
cp -r gnome-github-sprint@henrik ~/.local/share/gnome-shell/extensions/

# 2. Compile the GSettings schema
glib-compile-schemas ~/.local/share/gnome-shell/extensions/gnome-github-sprint@henrik/schemas/

# 3. Restart GNOME Shell (Wayland: log out and back in; X11: Alt+F2 → r → Enter)

# 4. Enable the extension
gnome-extensions enable gnome-github-sprint@henrik

# 5. Open preferences to configure your token and project
gnome-extensions prefs gnome-github-sprint@henrik
```

Or use the **GNOME Extensions** app after step 3.

## GitHub Token

1. Go to **GitHub → Settings → Developer settings → Personal access tokens**
2. Create a **Classic token** with scopes:
   - `read:project` — to read Projects V2 data
   - `repo` (or `public_repo` for public repos only) — to read issue details
3. Paste the token into the Preferences dialog

> **Fine-grained tokens:** Grant *Projects (read)* and *Issues (read)* on the relevant repository.

## Configuration

| Setting | Description |
|---|---|
| Owner type | `organization` or `user` |
| Organization / Username | e.g. `myorg` or `myusername` |
| Project number | The number in the project URL (`.../projects/5` → `5`) |
| Refresh interval | How often to poll GitHub (default: 5 min) |
| Show assignee | Display `@login` under each issue |
| Show labels | Display `[label]` tags under each issue |
| Only show my issues | Filter to issues assigned to your login |

## How sprint detection works

The extension reads GitHub Projects V2 **Iteration** field values for each item. It compares each iteration's `startDate` and `duration` (in days) against today's date to determine which is the **current sprint**. Items without an iteration field value are excluded.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `⚠` icon | Hover or open menu — error message shown. Check token and project number. |
| "Project #N not found" | Wrong owner type (org vs user), wrong owner name, or token lacks `read:project` |
| No issues shown | Confirm items in your project have an **Iteration** field set |
| Issues from wrong sprint | Check your project's iteration start dates in GitHub |

## Development / Logs

```bash
# Watch extension logs in real time
journalctl -f -o cat GNOME_SHELL_EXTENSION_UUID=gnome-github-sprint@henrik

# Or full GNOME Shell log
journalctl -f /usr/bin/gnome-shell
```
