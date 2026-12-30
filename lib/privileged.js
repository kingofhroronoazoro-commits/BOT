// One place that decides who is "untouchable": owner, sudo users, protected users, and the bot itself.
// WhatsApp now sends group senders as LIDs (e.g. 151750220726427@lid) instead of phone numbers,
// so every check here compares ALL known ids for a person (phone number + LID), not one exact string.
const fs = require('fs');
const path = require('path');
const settings = require('../settings');

// Extra people who can never be warned/kicked (phone numbers or LIDs, digits only)
const PROTECTED = [
    '2349133100238',
    '2348100996979',
    '2348129806136',
    '151750220726427',
    '118769452077294',
    '221255710068799'
];

const num = (jid = '') => String(jid).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

function readSudoList() {
    try {
        const data = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'userGroupData.json'), 'utf8'));
        return Array.isArray(data.sudo) ? data.sudo.map(num).filter(Boolean) : [];
    } catch {
        return [];
    }
}

// All numeric ids this person is known by (phone + LID), using group metadata when available
async function identitiesOf(sock, chatId, jid) {
    const ids = new Set([num(jid)].filter(Boolean));
    if (sock && chatId && chatId.endsWith('@g.us')) {
        try {
            const meta = await sock.groupMetadata(chatId);
            for (const p of meta.participants || []) {
                const pIds = [p.id, p.lid, p.phoneNumber, p.jid].map(num).filter(Boolean);
                if (pIds.some(x => ids.has(x))) pIds.forEach(x => ids.add(x));
            }
        } catch {}
    }
    return ids;
}

function botIds(sock) {
    return [sock?.user?.id, sock?.user?.lid].map(num).filter(Boolean);
}

async function isOwner(sock, chatId, jid) {
    const ids = await identitiesOf(sock, chatId, jid);
    return ids.has(num(settings.ownerNumber)) || botIds(sock).some(b => ids.has(b));
}

async function isSudoUser(sock, chatId, jid) {
    const ids = await identitiesOf(sock, chatId, jid);
    return readSudoList().some(s => ids.has(s));
}

// Owner, sudo, protected, or the bot: no limits for them, and nobody can warn/kick them
async function isPrivileged(sock, chatId, jid) {
    if (!jid) return false;
    const ids = await identitiesOf(sock, chatId, jid);
    const all = new Set([num(settings.ownerNumber), ...PROTECTED, ...readSudoList(), ...botIds(sock)]);
    for (const id of ids) if (all.has(id)) return true;
    return false;
}

module.exports = { isPrivileged, isOwner, isSudoUser, identitiesOf, num, PROTECTED };
