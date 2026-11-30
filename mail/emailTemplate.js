const escape = value => String(value ?? '').replace(/[&<>"']/g, c => (
{
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
} [c]));

export const digestCopy = language => language === 'ar' ?
{
    title: 'اختيارات من مكتبتك تستحق القراءة',
    intro: 'أفكار حفظتها، ووقت هادئ للرجوع لها.',
    cta: 'افتح في Knozo',
    library: 'افتح مكتبتي',
    settings: 'إعدادات البريد',
    unsubscribe: 'إلغاء الاشتراك',
    close: 'مكتبتك، على راحتك.',
    related: 'مرتبط بمقالات حفظتها مؤخرًا',
    saved: 'حفظته في',
    minutes: 'دقيقة قراءة',
    unknown: 'وقت القراءة غير متاح',
    empty: 'لا توجد مقالات مناسبة الآن. احفظ مقالات لها ملخص، ثم ارجع للمعاينة بعد مرور مدة الترشيح.',
    test: 'رسالة اختبار من Knozo'
} :
{
    title: 'From your library, worth reading',
    intro: 'A few saved ideas to return to this week.',
    cta: 'Open in Knozo',
    library: 'Open my library',
    settings: 'Email settings',
    unsubscribe: 'Unsubscribe',
    close: 'Your library, at your pace.',
    related: 'Related to articles you saved recently',
    saved: 'Saved on',
    minutes: 'min read',
    unknown: 'Reading time unavailable',
    empty: 'No eligible articles yet. Save articles with summaries and return after the recommendation waiting period.',
    test: 'Knozo test email'
};

const baseOrigin = options => new URL(options.origin || process.env.WEB_ORIGIN || 'http://localhost:3000').origin;

export function digestReason(pick, language = 'en')
{
    const copy = digestCopy(language);

    if (pick.reasonType === 'related')
    {
        return copy.related;
    }

    const date = new Date(pick.savedAt);

    if (Number.isFinite(+date))
    {
        return `${copy.saved} ${new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)}`;
    }

    return pick.reason || '';
}

const time = (p, language) => Number.isFinite(p.readMinutes) && p.readMinutes >= 1 ? `${new Intl.NumberFormat(language).format(Math.ceil(p.readMinutes))} ${digestCopy(language).minutes}` : digestCopy(language).unknown;

const linkFor = (p, options) =>
{
    const base = baseOrigin(options);
    const fallback = `${base}/web/?content=${encodeURIComponent(p.contentId)}`;

    try
    {
        const url = new URL(options.articleUrls?.[p.contentId]);

        return url.origin === base && url.pathname === '/web/' ? url.href : fallback;
    }
    catch
    {
        return fallback;
    }
};

export const weeklyEmailSubject = (picks, options = {}) => options.test ? digestCopy(options.language).test : digestCopy(options.language).title;

export function weeklyEmailTemplate(picks, options = {})
{
    const language = options.language === 'ar' ? 'ar' : 'en',
        copy = digestCopy(language),
        rtl = language === 'ar',
        base = baseOrigin(options);
    const rows = picks.slice(0, 3).map(p => `<tr><td style="padding:20px 0;border-top:1px solid #e5e9e1"><h2 style="font-size:18px;line-height:1.5;margin:0" dir="auto">${escape(p.title)}</h2><p dir="auto" style="font-size:14px;line-height:1.7;color:#5e665f;margin:8px 0">${escape(String(p.summary || '').replace(/\s+/gu, ' ').slice(0, 180))}</p><p style="font-size:13px;color:#5e665f">${escape(p.domain)} · ${escape(time(p, language))}</p><p style="font-size:13px;color:#76531b">${escape(digestReason(p, language))}</p><a href="${escape(linkFor(p, options))}" style="display:inline-block;background:#0e7c5f;color:#fff;border-radius:8px;padding:11px 18px;text-decoration:none;font-size:14px">${copy.cta}</a></td></tr>`).join('');

    return `<!doctype html><html lang="${language}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#eef1ea;font-family:Arial,Helvetica,sans-serif;color:#1b1f1c"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#fff;border-radius:16px;text-align:${rtl ? 'right' : 'left'}"><tr><td style="padding:22px 24px;border-bottom:1px solid #e5e9e1"><img src="${escape(base)}/web/assets/knozo-wordmark.png" width="108" alt="Knozo"></td></tr><tr><td style="padding:24px"><h1 style="font-size:23px;line-height:1.5;margin:0 0 10px">${copy.title}</h1><p style="font-size:14px;color:#5e665f;line-height:1.7">${picks.length ? copy.intro : copy.empty}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table><p style="font-size:14px;color:#5e665f">${copy.close}</p><a href="${base}/web/#library" style="color:#0b6a52">${copy.library}</a></td></tr><tr><td style="background:#f1f3ee;padding:18px 24px;font-size:12px;color:#5e665f"><a style="color:#0b6a52" href="${base}/web/#settings">${copy.settings}</a>${options.unsubscribeUrl ? ` · <a style="color:#0b6a52" href="${escape(options.unsubscribeUrl)}">${copy.unsubscribe}</a>` : ''}</td></tr></table></td></tr></table></body></html>`;
}

export function weeklyEmailText(picks, options = {})
{
    const language = options.language === 'ar' ? 'ar' : 'en',
        copy = digestCopy(language),
        base = baseOrigin(options);

    return [copy.title, picks.length ? copy.intro : copy.empty, ...picks.slice(0, 3).map(p => `${p.title}\n${String(p.summary || '').slice(0, 180)}\n${digestReason(p, language)}\n${time(p, language)}\n${copy.cta}: ${linkFor(p, options)}`), `${copy.library}: ${base}/web/#library`, `${copy.settings}: ${base}/web/#settings`, options.unsubscribeUrl ? `${copy.unsubscribe}: ${options.unsubscribeUrl}` : ''].filter(Boolean).join('\n\n');
}
