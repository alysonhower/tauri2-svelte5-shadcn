#!/usr/bin/env node
// Helper for the update-deps skill.
//   node deps.mjs snapshot <out.json>          record npm outdated, npm audit and key Cargo versions
//   node deps.mjs report <before.json> <after.json>   print Markdown tables comparing two snapshots
// Run from the repository root.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const run = (cmd) => {
	try {
		return execSync(cmd, {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			maxBuffer: 64 << 20
		});
	} catch (e) {
		return e.stdout ?? ''; // npm outdated/audit exit non-zero when they find something
	}
};
const json = (cmd) => {
	try {
		return JSON.parse(run(cmd) || '{}');
	} catch {
		return {};
	}
};

const CRATES = [
	'tauri',
	'tauri-build',
	'tauri-plugin-log',
	'wry',
	'serde',
	'serde_json',
	'thiserror',
	'log'
];

function cargoVersions() {
	const lock = readFileSync('src-tauri/Cargo.lock', 'utf8');
	const out = {};
	for (const m of lock.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)) {
		if (CRATES.includes(m[1])) out[m[1]] = m[2];
	}
	return out;
}

function snapshot(file) {
	const outdated = json('npm outdated --json');
	const audit = json('npm audit --json');
	const vulns = Object.entries(audit.vulnerabilities ?? {}).map(([name, v]) => ({
		name,
		severity: v.severity,
		direct: v.isDirect,
		fix: v.fixAvailable === true ? 'semver-safe' : v.fixAvailable ? 'major' : 'none'
	}));
	const data = {
		date: new Date().toISOString().slice(0, 10),
		outdated,
		vulnTotals: audit.metadata?.vulnerabilities ?? {},
		vulns,
		cargo: cargoVersions()
	};
	writeFileSync(file, JSON.stringify(data, null, '\t'));
	console.log(
		`snapshot -> ${file}: ${Object.keys(outdated).length} outdated, ${vulns.length} vulnerable`
	);
}

const major = (v) => String(v ?? '').split('.')[0];

function report(beforeFile, afterFile) {
	const b = JSON.parse(readFileSync(beforeFile, 'utf8'));
	const a = JSON.parse(readFileSync(afterFile, 'utf8'));
	const lines = [];
	const t = (o) =>
		['critical', 'high', 'moderate', 'low'].map((s) => `${o[s] ?? 0} ${s}`).join(', ');

	lines.push(
		'## Vulnerabilities',
		'',
		`- Before: ${t(b.vulnTotals)}`,
		`- After: ${t(a.vulnTotals)}`,
		''
	);
	if (a.vulns.length) {
		lines.push('Remaining:', '', '| Package | Severity | Fix |', '| --- | --- | --- |');
		for (const v of a.vulns) lines.push(`| ${v.name} | ${v.severity} | ${v.fix} |`);
		lines.push('');
	}

	lines.push('## npm packages updated', '', '| Package | Before | After |', '| --- | --- | --- |');
	let n = 0;
	for (const [name, o] of Object.entries(b.outdated)) {
		const now = a.outdated[name]?.current ?? o.wanted;
		if (now !== o.current) {
			lines.push(`| ${name} | ${o.current} | ${now} |`);
			n++;
		}
	}
	if (!n) lines.push('| (none) | | |');
	lines.push('');

	lines.push('## Rust crates (key)', '', '| Crate | Before | After |', '| --- | --- | --- |');
	for (const c of CRATES) {
		if (b.cargo[c] || a.cargo[c])
			lines.push(`| ${c} | ${b.cargo[c] ?? '-'} | ${a.cargo[c] ?? '-'} |`);
	}
	lines.push('');

	const majors = Object.entries(a.outdated).filter(([, o]) => major(o.latest) !== major(o.current));
	lines.push('## Major updates not applied', '');
	if (majors.length) {
		lines.push('| Package | Current | Latest |', '| --- | --- | --- |');
		for (const [name, o] of majors) lines.push(`| ${name} | ${o.current} | ${o.latest} |`);
	} else lines.push('None.');
	lines.push('');
	console.log(lines.join('\n'));
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'snapshot' && args[0]) snapshot(args[0]);
else if (cmd === 'report' && args[1]) report(args[0], args[1]);
else {
	console.error('usage: deps.mjs snapshot <out.json> | report <before.json> <after.json>');
	process.exit(1);
}
