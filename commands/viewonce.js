const { downloadContentFromMessage, jidNormalizedUser } = require('@whiskeysockets/baileys');
const MEDIA_TYPES = [
    { key: 'imageMessage', streamType: 'image', sendKey: 'image', fallbackName: 'image.jpg' },
    { key: 'videoMessage', streamType: 'video', sendKey: 'video', fallbackName: 'video.mp4' },
    { key: 'audioMessage', streamType: 'audio', sendKey: 'audio', fallbackName: 'audio.mp3' },
    { key: 'documentMessage', streamType: 'document', sendKey: 'document', fallbackName: 'file' },
    { key: 'stickerMessage', streamType: 'sticker', sendKey: 'sticker', fallbackName: 'sticker.webp' }
];

const { identitiesOf, num } = require('../lib/privileged');

// Who may use .vv (phone numbers or LIDs, digits only)
const VIEW_ONCE_ALLOWED_USERS = new Set([
    '2349133100238',
    '2348100996979',
    '151750220726427',
    '118769452077294'
]);

function normalizeUserJid(jid) {
    if (!jid) return '';
    if (typeof jidNormalizedUser === 'function') return jidNormalizedUser(jid);
    return jid.replace(/:\d+@/, '@');
}

// Pull the replied-to message out, unwrapping view-once wrappers
function getQuotedMedia(message) {
    const m = message?.message || {};
    const ctx = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo
        || m.videoMessage?.contextInfo || m.conversation?.contextInfo || {};
    let q = ctx.quotedMessage;
    if (!q) return null;
    for (let i = 0; i < 3; i++) {
        const inner = q.viewOnceMessage?.message || q.viewOnceMessageV2?.message
            || q.viewOnceMessageV2Extension?.message || q.ephemeralMessage?.message;
        if (!inner) break;
        q = inner;
    }
    return q;
}

async function messageToBuffer(message, streamType) {
    const stream = await downloadContentFromMessage(message, streamType);
    let buffer = Buffer.from([]);

    for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
    }

    return buffer;
}
 
async function viewonceCommand(sock, chatId, message) {
    const key = message?.key || {};
    const senderJidRaw = key.fromMe ? sock.user.id : (key.participantAlt || key.participant || key.remoteJidAlt || key.remoteJid);
    const senderJid = normalizeUserJid(senderJidRaw);

    // Match phone number or LID, and the bot's own number
    const ids = new Set([key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].map(num).filter(Boolean));
    for (const x of await identitiesOf(sock, chatId, key.participant || key.remoteJid)) ids.add(x);
    const isAllowedUser = key.fromMe || [...ids].some(x => VIEW_ONCE_ALLOWED_USERS.has(x));

    if (!isAllowedUser) {
        await sock.sendMessage(chatId, { text: '❌ You are not allowed to use this command.' }, { quoted: message });
        return;
    }

    const quotedMessage = getQuotedMedia(message);
    if (!quotedMessage) {
        await sock.sendMessage(chatId, { text: '❌ Reply to a view-once photo or video with .vv' }, { quoted: message });
        return;
    }

    const selectedType = MEDIA_TYPES.find(({ key }) => quotedMessage[key]);

    if (!selectedType) {
        await sock.sendMessage(chatId, { text: '❌ Unsupported media type. Reply to image, video, audio, document, or sticker.' }, { quoted: message });
        return;
    }

    const mediaMessage = quotedMessage[selectedType.key];


    let mediaBuffer;
    try {
        mediaBuffer = await messageToBuffer(mediaMessage, selectedType.streamType);
    } catch (e) {
        await sock.sendMessage(chatId, { text: '❌ Could not download it. It may have expired or already been opened.' }, { quoted: message });
        return;
    }
    const outgoingMessage = {
        [selectedType.sendKey]: mediaBuffer,
        mimetype: mediaMessage.mimetype,
        fileName: mediaMessage.fileName || selectedType.fallbackName
    };

    if (mediaMessage.caption && (selectedType.sendKey === 'image' || selectedType.sendKey === 'video' || selectedType.sendKey === 'document')) {
        outgoingMessage.caption = mediaMessage.caption;
    }

    await sock.sendMessage(senderJid, outgoingMessage);

    if (chatId !== senderJidRaw && chatId !== senderJid) {
        await sock.sendMessage(chatId, { text: '✅ Media sent to your private chat.' }, { quoted: message });
    }
}

module.exports = viewonceCommand;
