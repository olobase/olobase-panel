/**
 * Receives the panel's feedback form (multipart/form-data) and sends it as an
 * email. Nothing is stored, and neither messages nor addresses are logged.
 *
 * Any origin may post: the panel runs on many addresses.
 */
const PICTURE_MAX = 5 * 1024 * 1024;
const BODY_MAX = PICTURE_MAX + 64 * 1024;
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };

const reply = (status, code, message) =>
  Response.json(status < 400 ? { ok: true } : { error: { code, message } }, { status, headers: HEADERS });

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...HEADERS, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'POST') return reply(405, 'method_not_allowed', 'Send the form with POST.');
    // Without a length the size is unknown before the body is in memory.
    const length = Number(request.headers.get('Content-Length'));
    if (!length) return reply(411, 'length_required', 'Content-Length is missing.');
    if (length > BODY_MAX) return reply(413, 'too_large', 'The picture is larger than 5 MB.');

    const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.PER_ADDRESS.limit({ key: address })).success || !(await env.OVERALL.limit({ key: 'all' })).success) {
      return reply(429, 'too_many', 'Too many messages. Try again in a minute.');
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return reply(400, 'invalid_form', 'The form could not be read.');
    }
    // A field people do not see; programs fill it in.
    if (form.get('website')) return reply(200);

    const name = line(form.get('name'), 100);
    const email = line(form.get('email'), 254);
    const message = text(form.get('message'), 5000);
    if (!name || !email || !message) return reply(422, 'incomplete', 'Name, email and message are required.');
    if (!/^[^\s@<>"(),:;\\[\]]+@[^\s@<>"(),:;\\[\]]+\.[^\s@<>"(),:;\\[\]]+$/.test(email)) return reply(422, 'invalid_email', 'The email address is not valid.');

    const attachments = [];
    const picture = form.get('screenshot');
    if (picture && typeof picture !== 'string' && picture.size) {
      if (picture.size > PICTURE_MAX) return reply(413, 'too_large', 'The picture is larger than 5 MB.');
      const content = await picture.arrayBuffer();
      const kind = pictureKind(new Uint8Array(content));
      if (!kind) return reply(422, 'invalid_picture', 'The picture must be a PNG, JPEG or WebP file.');
      attachments.push({ content, filename: `screenshot.${kind}`, type: `image/${kind === 'jpg' ? 'jpeg' : kind}`, disposition: 'attachment' });
    }

    const details = [
      ['Page', line(form.get('page'), 300)],
      ['Panel', line(form.get('version'), 40)],
      ['Browser', line(request.headers.get('User-Agent'), 300)],
    ].filter(([, v]) => v);
    try {
      await env.EMAIL.send({
        from: { email: env.FROM, name: 'Olobase feedback' },
        to: env.TO,
        replyTo: { email, name },
        subject: `Feedback: ${line(message, 70)}`,
        text: `${message}\n\n--\nFrom: ${name} <${email}>\n${details.map(([k, v]) => `${k}: ${v}`).join('\n')}\n`,
        attachments,
      });
    } catch (e) {
      console.error('sending failed', e?.code ?? e?.name);
      return reply(502, 'not_sent', 'The message could not be sent.');
    }
    return reply(200);
  },
};

/** One line, without control characters: safe in a mail header. */
function line(value, max) {
  return typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, max) : '';
}

function text(value, max) {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim().slice(0, max) : '';
}

/** By its first bytes: the type a client states proves nothing. */
function pictureKind(b) {
  const is = (at, ...bytes) => bytes.every((x, i) => b[at + i] === x);
  if (is(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (is(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (is(0, 0x52, 0x49, 0x46, 0x46) && is(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return null;
}
