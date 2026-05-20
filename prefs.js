'use strict';

const { Adw, Gtk, Gio } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;

function init() {}

function fillPreferencesWindow(window) {
    const settings = ExtensionUtils.getSettings();
    window.set_default_size(620, 580);

    // ── Page ──────────────────────────────────────────────────────────
    const page = new Adw.PreferencesPage({
        title: 'GitHub Sprint Issues',
        icon_name: 'system-software-update-symbolic',
    });
    window.add(page);

    // ── Group: Connection ─────────────────────────────────────────────
    const connGroup = new Adw.PreferencesGroup({
        title: 'GitHub Connection',
        description: 'Credentials and project to fetch sprint issues from',
    });
    page.add(connGroup);

    // GitHub Token
    const tokenRow = new Adw.PasswordEntryRow({ title: 'Personal Access Token' });
    settings.bind('github-token', tokenRow, 'text', Gio.SettingsBindFlags.DEFAULT);
    tokenRow.set_tooltip_text('Scopes required: read:project  +  repo (or public_repo)');
    connGroup.add(tokenRow);

    // Owner type (org / user)
    const ownerTypeRow = new Adw.ComboRow({ title: 'Owner type' });
    const ownerTypeModel = new Gtk.StringList();
    ownerTypeModel.append('organization');
    ownerTypeModel.append('user');
    ownerTypeRow.set_model(ownerTypeModel);
    const ownerTypeSync = () => {
        const v = settings.get_string('owner-type');
        ownerTypeRow.selected = v === 'user' ? 1 : 0;
    };
    ownerTypeSync();
    ownerTypeRow.connect('notify::selected', () => {
        settings.set_string('owner-type', ownerTypeRow.selected === 1 ? 'user' : 'organization');
    });
    settings.connect('changed::owner-type', ownerTypeSync);
    connGroup.add(ownerTypeRow);

    // GitHub Owner
    const ownerRow = new Adw.EntryRow({ title: 'Organization / Username' });
    settings.bind('github-owner', ownerRow, 'text', Gio.SettingsBindFlags.DEFAULT);
    ownerRow.set_tooltip_text('e.g. "myorg" or "myusername"');
    connGroup.add(ownerRow);

    // Project Number
    const projectSpin = new Gtk.SpinButton({
        adjustment: new Gtk.Adjustment({
            lower: 1, upper: 9999, step_increment: 1, value: 1,
        }),
        valign: Gtk.Align.CENTER,
    });
    settings.bind('project-number', projectSpin, 'value', Gio.SettingsBindFlags.DEFAULT);
    const projectRow = new Adw.ActionRow({
        title: 'Project number',
        subtitle: 'The number shown in the project URL',
        activatable_widget: projectSpin,
    });
    projectRow.add_suffix(projectSpin);
    connGroup.add(projectRow);

    // ── Group: Display ────────────────────────────────────────────────
    const displayGroup = new Adw.PreferencesGroup({ title: 'Display' });
    page.add(displayGroup);

    const assigneeSwitch = new Gtk.Switch({ valign: Gtk.Align.CENTER });
    settings.bind('show-assignee', assigneeSwitch, 'active', Gio.SettingsBindFlags.DEFAULT);
    const assigneeRow = new Adw.ActionRow({
        title: 'Show assignee',
        activatable_widget: assigneeSwitch,
    });
    assigneeRow.add_suffix(assigneeSwitch);
    displayGroup.add(assigneeRow);

    const labelsSwitch = new Gtk.Switch({ valign: Gtk.Align.CENTER });
    settings.bind('show-labels', labelsSwitch, 'active', Gio.SettingsBindFlags.DEFAULT);
    const labelsRow = new Adw.ActionRow({
        title: 'Show labels',
        activatable_widget: labelsSwitch,
    });
    labelsRow.add_suffix(labelsSwitch);
    displayGroup.add(labelsRow);

    const refreshSpin = new Gtk.SpinButton({
        adjustment: new Gtk.Adjustment({
            lower: 60, upper: 3600, step_increment: 30, value: 300,
        }),
        valign: Gtk.Align.CENTER,
    });
    settings.bind('refresh-interval', refreshSpin, 'value', Gio.SettingsBindFlags.DEFAULT);
    const refreshRow = new Adw.ActionRow({
        title: 'Refresh interval',
        subtitle: 'Seconds between automatic refreshes (min 60)',
        activatable_widget: refreshSpin,
    });
    refreshRow.add_suffix(refreshSpin);
    displayGroup.add(refreshRow);

    // ── Group: Filter ─────────────────────────────────────────────────
    const filterGroup = new Adw.PreferencesGroup({
        title: 'Filter',
        description: 'Optionally limit which issues appear',
    });
    page.add(filterGroup);

    const filterMeSwitch = new Gtk.Switch({ valign: Gtk.Align.CENTER });
    settings.bind('filter-assigned-to-me', filterMeSwitch, 'active', Gio.SettingsBindFlags.DEFAULT);
    const filterMeRow = new Adw.ActionRow({
        title: 'Only show issues assigned to me',
        activatable_widget: filterMeSwitch,
    });
    filterMeRow.add_suffix(filterMeSwitch);
    filterGroup.add(filterMeRow);

    const myLoginRow = new Adw.EntryRow({ title: 'My GitHub login' });
    settings.bind('my-github-login', myLoginRow, 'text', Gio.SettingsBindFlags.DEFAULT);
    myLoginRow.set_tooltip_text('Only used when "Only show my issues" is enabled');
    filterGroup.add(myLoginRow);

    const excludedTypesRow = new Adw.EntryRow({ title: 'Exclude item types' });
    settings.bind('excluded-types', excludedTypesRow, 'text', Gio.SettingsBindFlags.DEFAULT);
    excludedTypesRow.set_tooltip_text('Comma-separated type values to hide, e.g. "epic,initiative"');
    filterGroup.add(excludedTypesRow);

    // ── Help banner ───────────────────────────────────────────────────
    const helpGroup = new Adw.PreferencesGroup({ title: 'How to get a token' });
    page.add(helpGroup);

    const helpRow = new Adw.ActionRow({
        title: 'github.com → Settings → Developer settings → Personal access tokens → Tokens (classic)',
        subtitle: 'Required scopes: read:project  +  repo (or public_repo for public repos)',
        activatable: false,
    });
    helpGroup.add(helpRow);
}
