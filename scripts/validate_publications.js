#!/usr/bin/env node
// Validates the site's JSON data before it reaches the build.
//  - every file in public/jsons/ must parse
//  - publications.json entries must have the fields the site and resume rely on
// Exits 1 on any error; unknown keys are only warned about.

const fs = require('fs');
const path = require('path');

const JSON_DIR = path.join(__dirname, '..', 'public', 'jsons');
const PUB_TYPES = new Set(['conference', 'workshop', 'preprint', 'poster', 'journal']);
const KNOWN_KEYS = new Set([
    'title', 'authors', 'total_authors', 'equal_contribution', 'type', 'conference', 'description',
    'tags', 'links', 'bibtex', 'badge', 'spotlight',
    'show_on_website', 'show_in_resume', 'show_in_resume_short',
]);
const BOOL_KEYS = ['show_on_website', 'show_in_resume', 'show_in_resume_short'];

const errors = [];
const warnings = [];

function isNonEmptyString(v) {
    return typeof v === 'string' && v.trim().length > 0;
}

function isStringArray(v) {
    return Array.isArray(v) && v.every(isNonEmptyString);
}

function checkPublication(pub, i, seenTitles) {
    const where = `publications.json[${i}]${isNonEmptyString(pub.title) ? ` "${pub.title.slice(0, 50)}"` : ''}`;
    const err = (msg) => errors.push(`${where}: ${msg}`);

    if (!isNonEmptyString(pub.title)) err('missing or empty "title"');
    if (!isStringArray(pub.authors) || pub.authors.length === 0) err('"authors" must be a non-empty list of names');
    if (!PUB_TYPES.has(pub.type)) err(`"type" must be one of ${[...PUB_TYPES].join(', ')} (got ${JSON.stringify(pub.type)})`);
    if (!isNonEmptyString(pub.conference)) err('missing or empty "conference" (venue)');

    if (pub.equal_contribution !== undefined) {
        const eq = pub.equal_contribution;
        if (!isStringArray(eq) || eq.length < 2) {
            err('"equal_contribution" must list at least two names');
        } else if (Array.isArray(pub.authors)) {
            for (const name of eq) {
                if (!pub.authors.includes(name)) err(`equal_contribution name "${name}" is not spelled exactly as in "authors"`);
            }
        }
    }

    if (pub.links !== undefined) {
        if (typeof pub.links !== 'object' || pub.links === null || Array.isArray(pub.links)) {
            err('"links" must be an object of label -> URL');
        } else {
            for (const [label, url] of Object.entries(pub.links)) {
                if (typeof url !== 'string' || !/^https?:\/\/\S+$/.test(url)) err(`link "${label}" is not an http(s) URL: ${JSON.stringify(url)}`);
            }
        }
    }

    if (pub.total_authors !== undefined
        && !(Number.isInteger(pub.total_authors) && Array.isArray(pub.authors) && pub.total_authors > pub.authors.length)) {
        err('"total_authors" must be a whole number larger than the shortened "authors" list');
    }
    if (pub.tags !== undefined && !isStringArray(pub.tags)) err('"tags" must be a list of strings');
    if (pub.bibtex !== undefined && !(isNonEmptyString(pub.bibtex) && pub.bibtex.trim().startsWith('@'))) err('"bibtex" must start with @');
    for (const key of BOOL_KEYS) {
        if (pub[key] !== undefined && typeof pub[key] !== 'boolean') err(`"${key}" must be true or false`);
    }

    for (const key of Object.keys(pub)) {
        if (!KNOWN_KEYS.has(key)) warnings.push(`${where}: unknown key "${key}" (typo?)`);
    }

    if (isNonEmptyString(pub.title)) {
        const norm = pub.title.trim().toLowerCase();
        if (seenTitles.has(norm)) err(`duplicate title (also entry ${seenTitles.get(norm)})`);
        seenTitles.set(norm, i);
    }
}

function main() {
    const parsed = {};
    for (const file of fs.readdirSync(JSON_DIR).filter((f) => f.endsWith('.json')).sort()) {
        try {
            parsed[file] = JSON.parse(fs.readFileSync(path.join(JSON_DIR, file), 'utf8'));
        } catch (e) {
            errors.push(`${file}: invalid JSON (${e.message})`);
        }
    }

    const pubs = parsed['publications.json'];
    if (pubs !== undefined) {
        if (!Array.isArray(pubs)) {
            errors.push('publications.json: top level must be a list');
        } else {
            const seenTitles = new Map();
            pubs.forEach((pub, i) => checkPublication(pub, i, seenTitles));
        }
    }

    for (const w of warnings) console.warn(`warning: ${w}`);
    for (const e of errors) console.error(`error: ${e}`);
    if (errors.length > 0) {
        console.error(`\n${errors.length} error(s) in site data.`);
        process.exit(1);
    }
    console.log(`Site data OK (${Object.keys(parsed).length} JSON files, ${Array.isArray(pubs) ? pubs.length : 0} publications).`);
}

main();
