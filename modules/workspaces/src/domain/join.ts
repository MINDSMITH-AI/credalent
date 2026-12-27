// Colleagues with the company's email ask to join (AIV-P2-218). The domain is only ever an admin's own verified one.

/** An open request nobody answered ends this long after it was asked. */
export const JOIN_REQUEST_DAYS = 30;
export const joinRequestExpiry = (now: Date) => new Date(now.getTime() + JOIN_REQUEST_DAYS * 86_400_000);

/**
 * `ended`: the workspace turned asking off, or the person joined by an invitation or was removed. A lapsed one stays
 * `open` past its `expiresAt` and counts as no request.
 */
export const JOIN_REQUEST_STATUSES = ['open', 'accepted', 'declined', 'ended'] as const;
export type JoinRequestStatus = (typeof JOIN_REQUEST_STATUSES)[number];

/** A request waiting for an answer: who asked, by opaque user id only. */
export type JoinRequest = { id: string; userId: string; askedAt: Date; expiresAt: Date };

/** What a person sees before they are in any workspace: its name, and whether their request to it is waiting. */
export type JoinOffer = { workspaceId: string; name: string; waiting: boolean };

/**
 * Mailboxes anyone can open, so the domain says nothing about a company: turning asking on for one would offer the
 * workspace to strangers.
 * shortcut: a list in code of the common providers and the Gulf's; use a maintained list if a missing one shows up.
 */
const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'privaterelay.appleid.com',
  'users.noreply.github.com',
  'aol.com',
  'aim.com',
  'ymail.com',
  'rocketmail.com',
  'proton.me',
  'pm.me',
  'protonmail.com',
  'protonmail.ch',
  'tutanota.com',
  'tutanota.de',
  'tuta.io',
  'tuta.com',
  'tutamail.com',
  'keemail.me',
  'mail.com',
  'email.com',
  'usa.com',
  'post.com',
  'consultant.com',
  'engineer.com',
  'fastmail.com',
  'fastmail.fm',
  'hushmail.com',
  'hey.com',
  'duck.com',
  'mozmail.com',
  'zoho.com',
  'windowslive.com',
  'passport.com',
  'passmail.net',
  'simplelogin.com',
  'inbox.com',
  'inbox.lv',
  'zohomail.com',
  'zohomail.eu',
  'zohomail.in',
  'rediffmail.com',
  'yandex.com',
  'yandex.ru',
  'ya.ru',
  'mail.ru',
  'bk.ru',
  'list.ru',
  'inbox.ru',
  'internet.ru',
  'rambler.ru',
  'ukr.net',
  'web.de',
  't-online.de',
  'freenet.de',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'sfr.fr',
  'laposte.net',
  'libero.it',
  'virgilio.it',
  'wp.pl',
  'o2.pl',
  'onet.pl',
  'seznam.cz',
  'btinternet.com',
  'sky.com',
  'virginmedia.com',
  'talktalk.net',
  'ntlworld.com',
  'comcast.net',
  'verizon.net',
  'att.net',
  'sbcglobal.net',
  'bellsouth.net',
  'cox.net',
  'charter.net',
  'bigpond.com',
  'optusnet.com.au',
  'qq.com',
  'foxmail.com',
  '163.com',
  '126.com',
  'yeah.net',
  'sina.com',
  'sohu.com',
  'naver.com',
  'hanmail.net',
  'daum.net',
  'saudi.net.sa',
  'nesma.net.sa',
  'awalnet.net.sa',
  'qualitynet.net',
  'emirates.net.ae',
  'eim.ae',
  'maktoob.com',
  'batelco.com.bh',
  'qatar.net.qa',
  'omantel.net.om',
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'temp-mail.org',
  'yopmail.com',
]);
/** The providers with a domain per country: yahoo.co.uk, hotmail.fr, outlook.sa, live.com. */
const PUBLIC_IN_EVERY_COUNTRY = /^(?:yahoo|hotmail|outlook|live|msn|gmx)\.(?:com?\.)?[a-z]{2,3}$/;

export const isPublicEmailDomain = (domain: string) =>
  PUBLIC_EMAIL_DOMAINS.has(domain) || PUBLIC_IN_EVERY_COUNTRY.test(domain);

/**
 * The company's domain in a verified email, lower-case; null for a public provider. The whole domain, so a subdomain is
 * another one: what a company gives out under it (students, guests) is not known here.
 * shortcut: "verified" is verified when the account was made; someone who has since lost the mailbox keeps the domain, and
 * once a company's own provider signs people in (AIV-P1-057) it may only assert its own domains, or it could name
 * anyone's. Check again here if either shows up.
 */
export function companyDomain(email: string): string | null {
  const domain = email
    .trim()
    .toLowerCase()
    .slice(email.trim().lastIndexOf('@') + 1);
  return email.includes('@') && domain && !isPublicEmailDomain(domain) ? domain : null;
}
