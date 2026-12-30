// Shared helper for .vv and hmm: find the replied-to media and download it,
// retrying through WhatsApp's re-upload when the media link has expired.
const { downloadContentFromMessage, downloadMediaMessage } = require('@whiskeysockets/baileys');

const MEDIA_TYPES = [
    { key: 'imageMessage', streamType: 'image', sendKey: 'image', fallbackName: 'image.jpg' },
    { key: 'videoMessage', streamType: 'video', sendKey: 'video', fallbackName: 'video.mp4' },
    { key: 'audioMessage', streamType: 'audio', sendKey: 'audio', fallbackName: 'audio.mp3' },
    { key: 'documentMessage', streamType: 'document', sendKey: 'document', fallbackName: 'file' },
    { key: 'stickerMessage', streamType: 'sticker', sendKey: 'sticker', fallbackName: 'sticker.webp' }
];

function getContextInfo(message) {
    const m = message?.message || {};
    for (const k of Object.keys(m)) {
        if (m[k] && typeof m[k] === 'object' && m[k].contextInfo?.quotedMessage) return m[k].contextInfo;
    }
    return null;
}

function unwrap(q) {
    for (let i = 0; i < 4 && q; i++) {
        const inner = q.viewOnceMessage?.message || q.viewOnceMessageV2?.message
            || q.viewOnceMessageV2Extension?.message || q.ephemeralMessage?.message
            || q.documentWithCaptionMessage?.message;
        if (!inner) break;
        q = inner;
    }
    return q;
}

// Returns { ctx, quoted, type, media } or null
function findQuotedMedia(message) {
    const ctx = getContextInfo(message);
    if (!ctx) return null;
    const quoted = unwrap(ctx.quotedMessage);
    const type = MEDIA_TYPES.find(t => quoted?.[t.key]);
    return { ctx, quoted, type, media: type ? quoted[type.key] : null };
}

async function streamToBuffer(stream) {
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
    return buffer;
}

// Throws an Error with a readable .reason when it cannot download
async function downloadQuoted(sock, chatId, found) {
    const { ctx, quoted, type, media } = found;
    if (!media.mediaKey || (media.mediaKey.length === 0)) {
        const e = new Error('no media key');
        e.reason = 'WhatsApp did not give the bot the key for this media. View-once photos are often not delivered to linked devices, so the bot cannot open them.';
        throw e;
    }
    const errors = [];
    try {
        return await streamToBuffer(await downloadContentFromMessage(media, type.streamType));
    } catch (err) { errors.push(err?.message || String(err)); }
    try {
        const fakeMsg = {
            key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
            message: { [type.key]: media }
        };
        const buf = await downloadMediaMessage(fakeMsg, 'buffer', {}, {
            logger: undefined,
            reuploadRequest: sock.updateMediaMessage
        });
        if (buf && buf.length) return buf;
        errors.push('empty buffer after reupload');
    } catch (err) { errors.push(err?.message || String(err)); }
    console.error('quoted media download failed:', errors.join(' | '));
    const e = new Error(errors.join(' | '));
    e.reason = `Could not download it (${errors[errors.length - 1]}). It may have expired or been opened already.`;
    throw e;
}

function buildOutgoing(type, media, buffer) {
    const out = { [type.sendKey]: buffer, mimetype: media.mimetype, fileName: media.fileName || type.fallbackName };
    if (media.caption && ['image', 'video', 'document'].includes(type.sendKey)) out.caption = media.caption;
    if (type.sendKey === 'audio' && media.ptt) out.ptt = true;
    return out;
}

module.exports = { findQuotedMedia, downloadQuoted, buildOutgoing, MEDIA_TYPES };
