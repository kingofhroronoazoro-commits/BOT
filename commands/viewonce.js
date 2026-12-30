const { jidNormalizedUser } = require('@whiskeysockets/baileys');
const { identitiesOf, num } = require('../lib/privileged');
const { findQuotedMedia, downloadQuoted, buildOutgoing } = require('../lib/quotedMedia');

// Who may use .vv (phone numbers or LIDs, digits only)
const VIEW_ONCE_ALLOWED_USERS = new Set([
    '2349133100238',
    '2348100996979',
    '151750220726427',
    '118769452077294'
]);

const normalize = jid => (jid ? (jidNormalizedUser ? jidNormalizedUser(jid) : jid.replace(/:\d+@/, '@')) : '');

async function viewonceCommand(sock, chatId, message) {
    const key = message?.key || {};
    const senderJidRaw = key.fromMe ? sock.user.id : (key.participantAlt || key.participant || key.remoteJidAlt || key.remoteJid);
    const senderJid = normalize(senderJidRaw);

    const ids = new Set([key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].map(num).filter(Boolean));
    for (const x of await identitiesOf(sock, chatId, key.participant || key.remoteJid)) ids.add(x);
    if (!(key.fromMe || [...ids].some(x => VIEW_ONCE_ALLOWED_USERS.has(x)))) {
        await sock.sendMessage(chatId, { text: '❌ You are not allowed to use this command.' }, { quoted: message });
        return;
    }

    const found = findQuotedMedia(message);
    if (!found || !found.type) {
        await sock.sendMessage(chatId, { text: '❌ Reply to a view-once photo, video or voice note with .vv' }, { quoted: message });
        return;
    }

    try {
        const buffer = await downloadQuoted(sock, chatId, found);
        await sock.sendMessage(senderJid, buildOutgoing(found.type, found.media, buffer));
        if (chatId !== senderJid) {
            await sock.sendMessage(chatId, { text: '✅ Media sent to your private chat.' }, { quoted: message });
        }
    } catch (err) {
        await sock.sendMessage(chatId, { text: '❌ ' + (err.reason || err.message) }, { quoted: message });
    }
}

module.exports = viewonceCommand;
