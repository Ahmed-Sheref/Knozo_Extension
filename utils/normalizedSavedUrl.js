export function normalizedSavedUrl(value)
{
    try
    {
        const url = new URL(value);

        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
        {
            return null;
        }

        url.hash = "";
        url.hostname = url.hostname.toLowerCase();

        for (const key of [...url.searchParams.keys()])
        {
            if (/^utm_/i.test(key) || ["fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid"].includes(key.toLowerCase()))
            {
                url.searchParams.delete(key);
            }
        }

        url.searchParams.sort();
        url.pathname = url.pathname.replace(/\/+$/, "") || "/";

        return url.href.replace(/\/(?=\?|$)/, "");
    }
    catch
    {
        return null;
    }
}
