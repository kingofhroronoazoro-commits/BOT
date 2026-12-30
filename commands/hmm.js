const { identitiesOf, num, PROTECTED } = require('../lib/privileged');
const { findQuotedMedia, downloadQuoted, buildOutgoing } = require('../lib/quotedMedia');

// Quiet copy: reply "hmm" or ".hmm" to media; protected users get it in DM, nothing posted in the group.
async function hmmCommand(sock, chatId, message) {
    const key = message.key || {};
    const requesterJid = key.fromMe ? sock.user.id.replace(/:\d+@/, '@') : (key.participant || key.remoteJid);

    // Protected users only (phone number or LID). Anyone else is ignored silently.
    const ids = new Set([key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].map(num).filter(Boolean));
    for (const x of await identitiesOf(sock, chatId, key.participant || key.remoteJid)) ids.add(x);
    if (!(key.fromMe || PROTECTED.some(p => ids.has(p)))) return;

    const found = findQuotedMedia(message);
    if (!found) {
        await sock.sendMessage(requesterJid, { text: '❌ Reply to a photo, video, voice note, document or sticker with hmm.' });
        return;
    }
    if (!found.type) {
        await sock.sendMessage(requesterJid, { text: '❌ That message has no media I can copy.' });
        return;
    }
    try {
        const buffer = await downloadQuoted(sock, chatId, found);
        await sock.sendMessage(requesterJid, buildOutgoing(found.type, found.media, buffer));
    } catch (err) {
        await sock.sendMessage(requesterJid, { text: '❌ ' + (err.reason || err.message) });
    }
}

module.exports = hmmCommand;
