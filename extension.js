'use strict';

const { GLib, Gio, Soup, St, Clutter, GObject } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const ExtensionUtils = imports.misc.extensionUtils;

// ─── GraphQL query ────────────────────────────────────────────────────────────

function buildQuery(projectId, cursor = null) {
    const after = cursor ? `, after: "${cursor}"` : '';
    return `
    query {
      node(id: "${projectId}") {
        ... on ProjectV2 {
          title
          items(first: 100${after}) {
            pageInfo { hasNextPage endCursor }
            nodes {
              fieldValues(first: 20) {
                nodes {
                  ... on ProjectV2ItemFieldIterationValue {
                    title
                    startDate
                    duration
                    field { ... on ProjectV2IterationField { name } }
                  }
                  ... on ProjectV2ItemFieldSingleSelectValue {
                    name
                    field { ... on ProjectV2SingleSelectField { name } }
                  }
                }
              }
              content {
                ... on Issue {
                  number
                  title
                  url
                  state
                  issueType { name }
                  assignees(first: 5) { nodes { login } }
                  labels(first: 10)   { nodes { name color } }
                }
              }
            }
          }
        }
      }
    }`;
}

function buildProjectIdQuery(owner, projectNumber, ownerType) {
    if (ownerType === 'user') {
        return `query { user(login: "${owner}") { projectV2(number: ${projectNumber}) { id title } } }`;
    }
    return `query { organization(login: "${owner}") { projectV2(number: ${projectNumber}) { id title } } }`;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function _statusDot(status, issueState) {
    if (status) {
        const s = status.toLowerCase();
        if (s === 'todo' || s === 'to do')       return '○';
        if (s.includes('progress'))              return '◑';
        if (s.includes('review'))                return '◔';
        if (s === 'done' || s === 'closed')      return '●';
    }
    return issueState === 'OPEN' ? '○' : '●';
}

// ─── Indicator widget ────────────────────────────────────────────────────────

const SprintIndicator = GObject.registerClass(
class SprintIndicator extends PanelMenu.Button {

    _init(extension) {
        super._init(0.0, 'GitHub Sprint Issues');
        this._ext = extension;
        this._settings = extension.getSettings();
        this._issues = [];
        this._loading = false;
        this._projectId = null;
        this._projectTitle = null;
        this._refreshTimer = null;
        this._errorMessage = null;

        // ── Top-bar label ──────────────────────────────────────────────────
        this._box = new St.BoxLayout({ style_class: 'panel-status-menu-box' });

        this._icon = new St.Icon({
            icon_name: 'system-software-update-symbolic',
            style_class: 'system-status-icon',
        });

        this._label = new St.Label({
            text: '…',
            y_align: Clutter.ActorAlign.CENTER,
            style: 'margin-left: 4px;',
        });

        this._box.add_child(this._icon);
        this._box.add_child(this._label);
        this.add_child(this._box);

        // ── Popup menu ─────────────────────────────────────────────────────
        this._buildMenu();

        // ── HTTP session ───────────────────────────────────────────────────
        this._session = new Soup.Session();

        // ── Initial fetch ──────────────────────────────────────────────────
        this._scheduleRefresh(0);
    }

    // ── Menu construction ──────────────────────────────────────────────────

    _buildMenu() {
        this.menu.removeAll();

        this._headerItem = new PopupMenu.PopupMenuItem('GitHub Sprint Issues', {
            reactive: false,
            style_class: 'popup-menu-item github-sprint-header',
        });
        this._headerItem.label.style = 'font-weight: bold; font-size: 1.1em;';
        this.menu.addMenuItem(this._headerItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._statusItem = new PopupMenu.PopupMenuItem('Loading…', { reactive: false });
        this.menu.addMenuItem(this._statusItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const refreshItem = new PopupMenu.PopupMenuItem('⟳  Refresh now');
        refreshItem.connect('activate', () => this._fetch());
        this.menu.addMenuItem(refreshItem);

        const prefsItem = new PopupMenu.PopupMenuItem('⚙  Preferences');
        prefsItem.connect('activate', () => this._ext.openPreferences());
        this.menu.addMenuItem(prefsItem);
    }

    // ── Rendering ──────────────────────────────────────────────────────────

    _renderIssues() {
        this.menu.removeAll();

        const title = this._projectTitle ? `Sprint — ${this._projectTitle}` : 'GitHub Sprint Issues';
        const projectUrl = this._projectUrl();
        const header = new PopupMenu.PopupMenuItem(title, {
            reactive: !!projectUrl,
            style_class: 'popup-menu-item',
        });
        header.label.style = 'font-weight: bold; font-size: 1.05em;';
        if (projectUrl)
            header.connect('activate', () => Gio.AppInfo.launch_default_for_uri(projectUrl, null));
        this.menu.addMenuItem(header);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        if (this._errorMessage) {
            const errItem = new PopupMenu.PopupMenuItem(`⚠ ${this._errorMessage}`, { reactive: false });
            errItem.label.style = 'color: #e74c3c;';
            this.menu.addMenuItem(errItem);
        } else if (this._issues.length === 0) {
            const empty = new PopupMenu.PopupMenuItem('No open issues in current sprint', { reactive: false });
            empty.label.style = 'color: #888;';
            this.menu.addMenuItem(empty);
        } else {
            const showAssignee = this._settings.get_boolean('show-assignee');
            const showLabels   = this._settings.get_boolean('show-labels');

            for (const issue of this._issues) {
                const item = new PopupMenu.PopupMenuItem('');
                item.label.clutter_text.ellipsize = 2; // PANGO_ELLIPSIZE_END

                const dot = _statusDot(issue.status, issue.state);
                item.label.text = `${dot}  #${issue.number}  ${issue.title}`;

                const parts = [];
                if (issue.status)
                    parts.push(issue.status);
                if (showAssignee && issue.assignees.length > 0)
                    parts.push(`@${issue.assignees.join(', @')}`);
                if (showLabels && issue.labels.length > 0)
                    parts.push(issue.labels.map(l => `[${l}]`).join(' '));

                if (parts.length > 0) {
                    const sub = new St.Label({
                        text: parts.join('  ·  '),
                        style: 'color: #aaa; font-size: 0.85em; margin-left: 24px;',
                    });
                    item.add_child(sub);
                }

                item.connect('activate', () => {
                    Gio.AppInfo.launch_default_for_uri(issue.url, null);
                });

                this.menu.addMenuItem(item);
            }
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const refreshItem = new PopupMenu.PopupMenuItem('⟳  Refresh now');
        refreshItem.connect('activate', () => this._fetch());
        this.menu.addMenuItem(refreshItem);

        const prefsItem = new PopupMenu.PopupMenuItem('⚙  Preferences');
        prefsItem.connect('activate', () => this._ext.openPreferences());
        this.menu.addMenuItem(prefsItem);
    }

    _updateLabel() {
        if (this._loading) {
            this._label.text = '…';
            return;
        }
        if (this._errorMessage) {
            this._label.text = '⚠';
            return;
        }
        const open = this._issues.filter(i => i.state === 'OPEN').length;
        this._label.text = `${open} issue${open !== 1 ? 's' : ''}`;
    }

    _projectUrl() {
        const owner     = this._settings.get_string('github-owner');
        const num       = this._settings.get_int('project-number');
        const ownerType = this._settings.get_string('owner-type');
        if (!owner || !num) return null;
        if (ownerType === 'user')
            return `https://github.com/${owner}/projects/${num}`;
        return `https://github.com/orgs/${owner}/projects/${num}`;
    }

    // ── GitHub API ────────────────────────────────────────────────────────

    _graphql(query) {
        return new Promise((resolve, reject) => {
            const token = this._settings.get_string('github-token');
            if (!token) {
                reject(new Error('No GitHub token — open Preferences to configure'));
                return;
            }

            const message = Soup.Message.new('POST', 'https://api.github.com/graphql');
            message.request_headers.append('Authorization', `Bearer ${token}`);
            message.request_headers.append('User-Agent', 'gnome-github-sprint/1.0');

            const encoded = new TextEncoder().encode(JSON.stringify({ query }));
            message.set_request_body_from_bytes('application/json', GLib.Bytes.new(encoded));

            this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (_session, result) => {
                try {
                    const bytes = _session.send_and_read_finish(result);
                    const text = new TextDecoder().decode(bytes.get_data());
                    if (message.status_code !== 200) {
                        reject(new Error(`GitHub API error ${message.status_code}: ${text.slice(0, 200)}`));
                        return;
                    }
                    const json = JSON.parse(text);
                    if (json.errors?.length > 0) {
                        reject(new Error(json.errors[0].message));
                        return;
                    }
                    resolve(json);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async _resolveProjectId() {
        const owner      = this._settings.get_string('github-owner');
        const projectNum = this._settings.get_int('project-number');
        const ownerType  = this._settings.get_string('owner-type');

        if (!owner) throw new Error('GitHub owner not configured');

        const json = await this._graphql(buildProjectIdQuery(owner, projectNum, ownerType));
        const root = ownerType === 'user' ? json.data.user : json.data.organization;
        if (!root || !root.projectV2)
            throw new Error(`Project #${projectNum} not found for ${owner}`);

        this._projectId    = root.projectV2.id;
        this._projectTitle = root.projectV2.title;
    }

    async _fetch() {
        this._loading = true;
        this._errorMessage = null;
        this._updateLabel();

        try {
            if (!this._projectId)
                await this._resolveProjectId();

            const allItems = [];
            let cursor = null;
            do {
                const json = await this._graphql(buildQuery(this._projectId, cursor));
                const itemsData = json?.data?.node?.items;
                allItems.push(...(itemsData?.nodes ?? []));
                cursor = itemsData?.pageInfo?.hasNextPage ? itemsData.pageInfo.endCursor : null;
            } while (cursor);

            this._issues = this._parseIssues(allItems);
        } catch (e) {
            logError(e, 'gnome-github-sprint');
            this._errorMessage = e.message;
            if (e.message.includes('not found') || e.message.includes('token'))
                this._projectId = null;
        }

        this._loading = false;
        this._updateLabel();
        this._renderIssues();

        this._scheduleRefresh(this._settings.get_int('refresh-interval'));
    }

    _parseIssues(items) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const filterMe      = this._settings.get_boolean('filter-assigned-to-me');
        const myLogin       = this._settings.get_string('my-github-login').toLowerCase();
        const excludedTypes = new Set(
            this._settings.get_string('excluded-types')
                .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
        );

        const result = [];

        for (const item of items) {
            const content = item.content;
            if (!content || !content.number) continue;

            const fieldNodes = item.fieldValues?.nodes ?? [];
            const iterValue  = fieldNodes.find(fv => fv && fv.startDate !== undefined);
            if (!iterValue) continue;

            const start = new Date(iterValue.startDate);
            const end   = new Date(start);
            end.setDate(end.getDate() + (iterValue.duration ?? 14));
            if (today < start || today >= end) continue;

            if (excludedTypes.size > 0) {
                const issueType = content.issueType?.name?.toLowerCase();
                if (issueType && excludedTypes.has(issueType)) continue;
                if (fieldNodes.find(fv => fv && fv.name && excludedTypes.has(fv.name.toLowerCase()))) continue;
            }

            const assignees = (content.assignees?.nodes ?? []).map(a => a.login);
            if (filterMe && myLogin && !assignees.map(l => l.toLowerCase()).includes(myLogin)) continue;

            const statusFv = fieldNodes.find(fv => fv && fv.name !== undefined && fv.field?.name);

            result.push({
                number:    content.number,
                title:     content.title,
                url:       content.url,
                state:     content.state,
                status:    statusFv?.name ?? null,
                assignees,
                labels:    (content.labels?.nodes ?? []).map(l => l.name),
                sprint:    iterValue.title,
            });
        }

        result.sort((a, b) => {
            if (a.state !== b.state) return a.state === 'OPEN' ? -1 : 1;
            return a.number - b.number;
        });

        return result;
    }

    // ── Timer ──────────────────────────────────────────────────────────────

    _scheduleRefresh(seconds) {
        this._clearTimer();
        if (seconds <= 0) {
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._fetch();
                return GLib.SOURCE_REMOVE;
            });
        } else {
            this._refreshTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
                this._fetch();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _clearTimer() {
        if (this._refreshTimer !== null) {
            GLib.source_remove(this._refreshTimer);
            this._refreshTimer = null;
        }
    }

    destroy() {
        this._clearTimer();
        this._session.abort();
        this._session = null;
        super.destroy();
    }
});

// ─── Extension lifecycle ──────────────────────────────────────────────────────

class GitHubSprintExtension {
    enable() {
        this._indicator = new SprintIndicator(this);
        Main.panel.addToStatusArea('gnome-github-sprint@henrik-andreasson', this._indicator);
    }

    disable() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    getSettings() {
        return ExtensionUtils.getSettings();
    }

    openPreferences() {
        ExtensionUtils.openPrefs();
    }
}

function init() {
    return new GitHubSprintExtension();
}
