// WCAG contrast check of the generated Silicon themes: node build/contrast.js (exit 1 on failure)
'use strict';
const EXT = require('path').join(__dirname, '..');
const parse = h => { const n = h.slice(1); return [0, 2, 4, 6].map(i => i < n.length ? parseInt(n.slice(i, i + 2), 16) / 255 : 1); };
const over = (fg, bg) => { const f = parse(fg), b = parse(bg); return '#' + [0, 1, 2].map(i => Math.round((f[i] * f[3] + b[i] * (1 - f[3])) * 255).toString(16).padStart(2, '0')).join(''); };
const lum = h => { const [r, g, b] = parse(h).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
let failed = 0;
for (const file of ['silicon-copper-color-theme.json', 'silicon-dark-color-theme.json', 'silicon-light-color-theme.json']) {
	const t = require(`${EXT}/themes/${file}`);
	const c = t.colors;
	const tok = Object.fromEntries(t.tokenColors.filter(r => r.settings.foreground).map(r => [r.name, r.settings.foreground]));
	const rows = [];
	const check = (label, fg, bg, min = 4.5) => {
		const b = bg.length > 7 ? over(bg, c['editor.background']) : bg;
		const r = ratio(over(fg, b), b);
		rows.push([r >= min ? 'ok  ' : 'FAIL', r.toFixed(2).padStart(5), `>=${min}`, label]);
		failed += r < min;
	};
	const bgs = { editor: c['editor.background'], sideBar: c['sideBar.background'], widget: c['editorWidget.background'], shell: c['titleBar.activeBackground'] };
	for (const [n, bg] of Object.entries(bgs)) {
		check(`foreground on ${n}`, c.foreground, bg);
		check(`descriptionForeground on ${n}`, c.descriptionForeground, bg);
	}
	check('editor.foreground', c['editor.foreground'], c['editor.background']);
	check('tab.activeForeground', c['tab.activeForeground'], c['tab.activeBackground']);
	check('tab.inactiveForeground', c['tab.inactiveForeground'], c['tab.inactiveBackground']);
	check('tab.unfocusedInactiveForeground', c['tab.unfocusedInactiveForeground'], c['tab.unfocusedInactiveBackground'], 3);
	check('editorLineNumber.foreground', c['editorLineNumber.foreground'], c['editor.background'], 3);
	check('editorLineNumber.activeForeground', c['editorLineNumber.activeForeground'], c['editor.lineHighlightBackground']);
	check('statusBar.foreground', c['statusBar.foreground'], c['statusBar.background']);
	check('statusBar remote item', c['statusBarItem.remoteForeground'], c['statusBarItem.remoteBackground']);
	check('statusBar debugging', c['statusBar.debuggingForeground'], c['statusBar.debuggingBackground']);
	check('statusBar error item', c['statusBarItem.errorForeground'], c['statusBarItem.errorBackground']);
	check('statusBar warning item', c['statusBarItem.warningForeground'], c['statusBarItem.warningBackground']);
	check('titleBar.activeForeground', c['titleBar.activeForeground'], c['titleBar.activeBackground']);
	check('sideBarSectionHeader.foreground', c['sideBarSectionHeader.foreground'], c['sideBarSectionHeader.background']);
	check('panelTitle.inactiveForeground', c['panelTitle.inactiveForeground'], c['panel.background']);
	check('breadcrumb.foreground', c['breadcrumb.foreground'], c['breadcrumb.background']);
	check('activityBar.inactiveForeground (icons)', c['activityBarTop.inactiveForeground'], c['activityBarTop.background'], 3);
	check('activityBar.foreground (icons)', c['activityBarTop.foreground'], c['activityBarTop.background'], 3);
	check('button', c['button.foreground'], c['button.background']);
	check('button hover', c['button.foreground'], c['button.hoverBackground']);
	check('button.secondary', c['button.secondaryForeground'], c['button.secondaryBackground']);
	check('badge', c['badge.foreground'], over(c['badge.background'], c['sideBar.background']));
	check('activityBarBadge', c['activityBarBadge.foreground'], c['activityBarBadge.background']);
	check('list.activeSelection', c['list.activeSelectionForeground'], over(c['list.activeSelectionBackground'], c['sideBar.background']));
	check('list.highlightForeground', c['list.highlightForeground'], c['sideBar.background']);
	check('quickInputList.focus', c['quickInputList.focusForeground'], over(c['quickInputList.focusBackground'], c['quickInput.background']));
	check('input.foreground', c['input.foreground'], c['input.background']);
	check('input.placeholderForeground', c['input.placeholderForeground'], c['input.background'], 3);
	check('textLink.foreground on editor', c['textLink.foreground'], c['editor.background']);
	check('menu.foreground', c['menu.foreground'], c['menu.background']);
	check('notifications.foreground', c['notifications.foreground'], c['notifications.background']);
	check('keybindingLabel', c['keybindingLabel.foreground'], c['keybindingLabel.background']);
	check('terminal.foreground', c['terminal.foreground'], c['terminal.background']);
	for (const n of ['Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'BrightRed', 'BrightGreen', 'BrightYellow', 'BrightBlue', 'BrightMagenta', 'BrightCyan']) {
		check(`terminal.ansi${n}`, c[`terminal.ansi${n}`], c['terminal.background']);
	}
	check(`terminal.ansi${t.type === 'dark' ? 'White' : 'Black'}`, c[`terminal.ansi${t.type === 'dark' ? 'White' : 'Black'}`], c['terminal.background']);
	check(`terminal.ansiBright${t.type === 'dark' ? 'Black' : 'White'} (dim)`, c[`terminal.ansiBright${t.type === 'dark' ? 'Black' : 'White'}`], c['terminal.background'], 3);
	for (const [name, fg] of Object.entries(tok)) {
		check(`token: ${name}`, fg, c['editor.background'], /Punctuation/.test(name) ? 3 : 4.5);
		if (!/Punctuation/.test(name)) {
			check(`token on line highlight: ${name}`, fg, over(c['editor.lineHighlightBackground'], c['editor.background']), 4.5);
			check(`token on selection: ${name}`, fg, over(c['editor.selectionBackground'], c['editor.background']), 3);
		}
	}
	for (const k of ['charts.red', 'charts.blue', 'charts.yellow', 'charts.orange', 'charts.green', 'charts.purple', 'testing.iconPassed', 'testing.iconFailed', 'testing.iconQueued', 'editorError.foreground', 'editorWarning.foreground', 'editorInfo.foreground']) {
		check(k, c[k], c['editor.background'], 3);
	}
	console.log(`\n== ${t.name}`);
	for (const r of rows.filter(r => process.argv.includes('-v') || r[0] !== 'ok  ')) {
		console.log(r.join('  '));
	}
	console.log(`${rows.filter(r => r[0] === 'ok  ').length}/${rows.length} pass`);
}
process.exit(failed ? 1 : 0);
