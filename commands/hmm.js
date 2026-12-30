const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { identitiesOf, num, PROTECTED } = require('../lib/privileged');

const MEDIA_TYPES = [
    { key: 'imageMessage', streamType: 'image', sendKey: 'image', fallbackName: 'image.jpg' },
    { key: 'videoMessage', streamType: 'video', sendKey: 'video', fallbackName: 'video.mp4' },
    { key: 'audioMessage', streamType: 'audio', sendKey: 'audio', fallbackName: 'audio.mp3' },
    { key: 'documentMessage', streamType: 'document', sendKey: 'document', fallbackName: 'file' },
    { key: 'stickerMessage', streamType: 'sticker', sendKey: 'sticker', fallbackName: 'sticker.webp' }
];

async function messageToBuffer(message, streamType) {
    const stream = await downloadContentFromMessage(message, streamType);
    let buffer = Buffer.from([]);

    for await (const chunk of stream) {
        buffer = Buffer.concat([buffer, chunk]);
    }

    return buffer;
}

async function hmmCommand(sock, chatId, message) {
    const key = message.key || {};
    const requesterJid = key.fromMe ? sock.user.id.replace(/:\d+@/, '@') : (key.participant || key.remoteJid);

    // Protected users only (phone number or LID). Anyone else is ignored silently.
    const ids = new Set([key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].map(num).filter(Boolean));
    for (const x of await identitiesOf(sock, chatId, key.participant || key.remoteJid)) ids.add(x);
    const allowed = key.fromMe || PROTECTED.some(p => ids.has(p));
    if (!allowed) return;

    let quotedMessage = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    // Unwrap view-once / ephemeral wrappers so their media is found
    for (let i = 0; i < 3 && quotedMessage; i++) {
        const inner = quotedMessage.viewOnceMessage || quotedMessage.viewOnceMessageV2 ||
            quotedMessage.viewOnceMessageV2Extension || quotedMessage.ephemeralMessage;
        if (!inner?.message) break;
        quotedMessage = inner.message;
    }

    if (!quotedMessage) {
        await sock.sendMessage(requesterJid, { text: '❌ Reply to a media message (image/video/audio/document/sticker).' }, { quoted: message });
        return;
    }

    const selectedType = MEDIA_TYPES.find(({ key }) => quotedMessage[key]);

    if (!selectedType) {
        await sock.sendMessage(requesterJid, { text: '❌ Unsupported media type. Reply to image, video, audio, document, or sticker.' }, { quoted: message });
        return;
    }

    const mediaMessage = quotedMessage[selectedType.key];
    let mediaBuffer;
    try {
        mediaBuffer = await messageToBuffer(mediaMessage, selectedType.streamType);
    } catch (err) {
        console.error('hmm download failed:', err?.message || err);
        await sock.sendMessage(requesterJid, { text: '❌ Could not download that media. It may have expired, or WhatsApp did not send view-once media to this linked device.' }, { quoted: message });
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

    await sock.sendMessage(requesterJid, outgoingMessage);

}

module.exports = hmmCommand;
